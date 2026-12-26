import test from 'node:test'
import assert from 'node:assert/strict'
import {openDatabase, validateDatabase} from '../postgres.mjs'

// Uitsluitend een testdubbel. Er wordt geen pg-client geladen of verbinding gemaakt.
const endpoint = 'postgresql://rookgoed_mollie_test:fixture%40invalid@db.example.org:5432/rookgoed_mollie_test'
const failure = /^Error: Controleer de afzonderlijke testdatabase\.$/
function mock({verified=1,errors=[],rows=[]}={}) {
  const calls = []
  let config
  const db = openDatabase(endpoint, class {
    constructor(params) { config = params }
    on() {}
    async connect() {
      return {
        async query(sql,args) {
          calls.push({sql,args})
          if (errors.some(re=>re.test(sql))) throw new Error('voorbeeld met gevoelige driverdetails')
          if (sql.includes('identity_marker')) return {rows:[{verified}]}
          return {rows}
        },
        release(discard) { calls.push({sql:'release', discard}) }
      }
    }
  })
  return {db, calls, config}
}

test('Preview-opslag accepteert alleen de aparte rol en database met vaste TLS-instellingen',()=>{
  validateDatabase(endpoint)
  validateDatabase(endpoint.replace('postgresql','postgres').replace(':5432',''))
  for (const invalid of [undefined,{},endpoint+'?',endpoint+'#',endpoint+'?sslmode=disable',
    endpoint+'?host=localhost',endpoint.replace('fixture%40invalid',''),endpoint.replace('%40','%zz'),
    endpoint.replace('rookgoed_mollie_test','postgres'),endpoint.replace('/rookgoed_mollie_test','/postgres'),
    endpoint.replace('5432','6543'),endpoint.replace('postgresql:','http:'),
    ...['127.0.0.1','[::1]','localhost','db.localhost','db.internal','db.local','a..org','foo@db.example.org']
      .map(host=>endpoint.replace('db.example.org',host))]) {
    assert.throws(()=>validateDatabase(invalid),failure)
  }
  const {config}=mock()
  assert.equal(config.user,'rookgoed_mollie_test')
  assert.equal(config.database,config.user)
  assert.equal(config.password,'fixture@invalid')
  assert.equal(config.connectionString,undefined)
  assert.deepEqual(config.ssl,{rejectUnauthorized:true,servername:config.host})
  assert.equal(config.max,2)
})

test('Een ontbrekend kenmerk blokkeert ook lezen vóór de eerste proeffunctie',async()=>{
  const {db,calls}=mock({verified:0})
  await assert.rejects(db.transaction(()=>assert.fail('onverwacht toegang')),failure)
  assert.deepEqual(calls.slice(-2).map(c=>c.sql),['ROLLBACK','release'])
  assert.equal(calls.at(-1).discard,false)
  assert.ok(calls.every(c=>!c.sql.includes('orders')))
})

test('Transactie gebruikt één verbinding, één slot en geparametriseerde queries',async()=>{
  const row={id:'id',owner:'fixture',request:'request',attempt:'attempt',quote:'{"total":500}',
    created:'1700000000000',payment:'tr_test',state:'open',method:null,verified:'start',checkout:null,
    current:1,webhook:0}
  const {db,calls}=mock({rows:[row]})
  const result=await db.transaction(async tx=>{
    const saved=await tx.insert(row)
    assert.equal(saved.quote,row.quote)
    assert.equal(saved.created,Number(row.created))
    for (const found of [await tx.byId(row.id),await tx.byPayment(row.payment),await tx.current(row.owner),
      await tx.byRequest(row.owner,row.request),await tx.byAttempt(row.attempt)]) assert.deepEqual(found,saved)
    await tx.record(row.id,row.state,'start',saved.created)
    return tx.update(saved)
  })
  assert.equal(result.id,row.id)
  assert.match(calls[0].sql,/^BEGIN ISOLATION LEVEL READ COMMITTED/)
  const lock=calls.findIndex(c=>c.sql.includes('pg_advisory_xact_lock'))
  assert.ok(lock>0 && lock<calls.findIndex(c=>c.sql.includes('orders')))
  assert.equal(calls.filter(c=>c.sql.includes('pg_advisory_xact_lock')).length,1)
  assert.ok(calls.every(c=>!c.sql.includes('fixture')))
  assert.deepEqual(calls.find(c=>c.sql.includes('AND request')).args,[row.owner,row.request])
  assert.match(calls.find(c=>c.sql.includes('transitions')).sql,/ON CONFLICT \(order_id,state\) DO NOTHING/)
  assert.doesNotMatch(calls.find(c=>c.sql.startsWith('UPDATE')).sql,/owner|attempt|quote|request|created/)
  assert.deepEqual(calls.slice(-2).map(c=>c.sql),['COMMIT','release'])
})

test('Opslag behoudt domeinfouten en verbergt driverfouten, ook bij mislukte rollback',async()=>{
  const {db,calls}=mock()
  const conflict=new Error('domeinconflict')
  await assert.rejects(db.transaction(async tx=>{
    assert.equal(await tx.byId('id'),undefined)
    throw conflict
  }),e=>e===conflict)
  assert.deepEqual(calls.slice(-2).map(c=>c.sql),['ROLLBACK','release'])
  await assert.rejects(db.transaction(tx=>tx.update({id:'geen rij',current:1,webhook:0})),failure)
  const failed=mock({errors:[/orders/,/ROLLBACK/]})
  await assert.rejects(failed.db.transaction(tx=>tx.byId('id')),failure)
  assert.equal(failed.calls.at(-1).discard,true)
})

test('De sessiepool blijft gebonden aan de testrol en de aparte testdatabase',async()=>{
  const {testConnection}=await import('../setup.mjs')
  const {testParameters,testRef}=await import('../postgres.mjs')
  const env={VERCEL_ENV:'production',VERCEL_PROJECT_ID:'prj_5os0issVF5uuEGOricPTUooYc9nU',ROOK_MOLLIE_TEST:'isolated-v1',
    ROOK_MOLLIE_TEST_DB_PASSWORD:'d'.repeat(72)}
  const connection=testConnection(env)
  const cfg=testParameters(connection.host,connection.password)
  assert.equal(cfg.user,'rookgoed_mollie_test.'+testRef)
  assert.equal(cfg.database,'postgres')
  assert.equal(cfg.port,5432)
  assert.equal(cfg.ssl.rejectUnauthorized,true)
  assert.equal(cfg.ssl.servername,'aws-0-eu-central-1.pooler.supabase.com')
  assert.match(cfg.ssl.ca,/BEGIN CERTIFICATE/)
  for(const host of ['localhost','aws-0-us-east-1.pooler.supabase.com',cfg.host+'.invalid'])
    assert.throws(()=>testParameters(host,connection.password))
  for(const opts of [{ROOK_MOLLIE_TEST_DB_PASSWORD:''},{ROOK_MOLLIE_TEST:'off'},{VERCEL_ENV:'preview'},
    {VERCEL_PROJECT_ID:'elsewhere'},{RGSETUP_X:'unexpected'}])
    assert.throws(()=>testConnection({...env,...opts}))
  let marker
  const mockDb=openDatabase(connection,class {
    on(){}
    async connect(){return {release(){},async query(sql){
      if(sql.includes('identity_marker')) marker=sql
      return {rows:[{verified:1}]}
    }}}
  })
  await mockDb.transaction(async()=>true)
  assert.ok(marker.includes(testRef))
  assert.ok(marker.includes("current_database()='postgres'"))
})
