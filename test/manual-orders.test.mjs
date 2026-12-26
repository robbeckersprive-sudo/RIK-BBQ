import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { handler } from '../lib/orders.mjs'

const details = {
  guest:'  Proef   Gast ', email:'gast@example.invalid', postcode:'1012ab', town:' Amsterdam ', preference:' Zaterdag '
}
const items = [
  {id:'brisket',qty:1,price:1695}, {id:'pork',qty:1,price:1195},
  {id:'mac',qty:1,price:695}, {id:'corn',qty:1,price:450}
]
const order = (patch = {}) => ({action:'submit', id:randomUUID(), details, items, ...patch})
const receipt = {reference:'RG-123',subtotal:4035}
const ip = '192.0.2.23'

// Alleen de opslag is vervangen. De echte handlers verwerken de verzoeken en maken zelf de cookies.
function fixture(t) {
  const env = process.env
  const password = randomBytes(32).toString('hex')
  process.env = {...env, VERCEL_ENV:'production', ROOK_CHECKOUT:'manual', RIK_ADMIN_SECRET:password,
    RIK_OAUTH_KEY:randomBytes(32).toString('base64')}
  t.after(() => { process.env = env })
  t.mock.method(globalThis,'fetch',async () => { throw new Error('Onverwacht netwerkverzoek') })
  t.after(() => assert.equal(globalThis.fetch.mock.callCount(),0))
  const cache = new Map()
  const db = t.mock.fn(async (command, key, value) => {
    if (command === 'EVAL') return 1
    if (command === 'GET') return cache.get(key) ?? null
    if (command === 'SET') { cache.set(key,value); return 'OK' }
    if (command === 'DEL') return Number(cache.delete(key))
    throw new Error('Onverwachte opslagopdracht')
  })
  const store = {
    ready:t.mock.fn(async () => true),
    submit:t.mock.fn(async input => ({...receipt,...input})),
    status:t.mock.fn(async ({id,owner}) => {
      const saved = store.submit.mock.calls[0]?.arguments[0]
      return saved?.id === id && saved.owner === owner ? {...receipt,...saved} : null
    }),
    list:t.mock.fn(async () => [{...receipt,status:'nieuw'}]),
    update:t.mock.fn(async reference => reference === receipt.reference)
  }
  function endpoint(area) {
    const handle = handler(area,() => store,db)
    return async (body, cookie = '', overrides = {}) => {
      const req = overrides.stream ? Readable.from([body.slice(0,7),body.slice(7)]) : {body}
      req.method = overrides.method || 'POST'
      req.headers = {
        host:'www.rookgoed.nl', origin:'https://www.rookgoed.nl', 'content-type':'application/json; charset=utf-8',
        'sec-fetch-site':'same-origin', 'x-vercel-forwarded-for':ip, cookie, ...overrides.headers
      }
      const headers = {}
      let payload
      const res = {
        setHeader(name,value) { headers[name.toLowerCase()] = value },
        end(raw) { payload = JSON.parse(raw) }
      }
      await handle(req,res)
      assert.match(headers['cache-control'],/no-store/)
      assert.equal(headers['x-content-type-options'],'nosniff')
      assert.match(headers['content-type'],/^application\/json/)
      return {code:res.statusCode,body:payload,cookie:headers['set-cookie']?.split(';')[0],headers}
    }
  }
  const orders = endpoint('orders')
  const kitchen = endpoint('kitchen')
  const guest = async () => (await orders({action:'session'})).cookie
  return {orders,kitchen,guest,db,store,password}
}

test('beide routes eisen JSON, POST en dezelfde toegestane oorsprong', async t => {
  const {orders,kitchen,db} = fixture(t)
  for (const call of [orders,kitchen]) {
    const req = {action:'session'}
    assert.equal((await call(req,'',{method:'GET'})).code,405)
    for (const headers of [
      {origin:undefined}, {origin:'https://rookgoed.nl'}, {'sec-fetch-site':'cross-site'},
      {'content-type':'text/plain'}, {host:'elders.invalid',origin:'https://elders.invalid'}
    ]) assert.equal((await call(req,'',{headers})).code,403)
    assert.equal((await call(req,'',{headers:{'content-length':'8193'}})).code,413)
    assert.equal((await call('geen json')).code,400)
    assert.equal((await call('x'.repeat(8193),'',{stream:true})).code,413)
  }
  process.env.ROOK_CHECKOUT = 'mail'
  assert.equal((await orders({action:'session'})).code,404)
  assert.equal(db.mock.callCount(),0)
})

test('een gast krijgt een beveiligde weekcookie na de opslagcontrole en behoudt die bij herladen', async t => {
  const {orders,store} = fixture(t)
  const result = await orders({action:'session'},'__Host-rgbestellen=ongeldig')
  assert.equal(result.code,200)
  assert.deepEqual(result.body,{ready:true})
  assert.equal(store.ready.mock.callCount(),1)
  assert.match(result.headers['set-cookie'],/^__Host-rgbestellen=[a-f0-9]{64}; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=604800$/)
  assert.equal((await orders({action:'session'},'anders=1; '+result.cookie)).cookie,result.cookie)
  assert.equal((await orders(order())).code,400)
  assert.equal((await orders(order(),'__Host-rgbestellen=onjuist')).code,400)
  assert.equal(store.submit.mock.callCount(),0)
  store.ready.mock.mockImplementation(async () => { throw new Error(details.email) })
  const outage = await orders({action:'session'})
  assert.equal(outage.code,503)
  assert.equal(outage.cookie,undefined)
  assert.ok(!JSON.stringify(outage.body).includes(details.email))
})

test('alleen de eigen gast ziet de referentie en het subtotaal van € 40,35 voor De klassiekers', async t => {
  const {orders,guest,store,db} = fixture(t)
  const cookie = await guest()
  const input = order()
  const status = {action:'status',id:input.id}
  assert.equal((await orders(status,cookie)).code,404)
  const result = await orders(JSON.stringify(input),cookie,{stream:true})
  assert.equal(result.code,200)
  assert.deepEqual(result.body,receipt)
  const [saved] = store.submit.mock.calls[0].arguments
  assert.equal(saved.subtotal,4035)
  assert.deepEqual(saved.items[0],{...items[0],name:'Brisket',weight:250})
  assert.deepEqual(saved.details,{guest:'Proef Gast',email:details.email,postcode:'1012 AB',town:'Amsterdam',preference:'Zaterdag'})
  assert.match(saved.owner,/^[a-f0-9]{64}$/)
  assert.notEqual(saved.owner,cookie.split('=')[1])
  assert.match(saved.signature,/^[a-f0-9]{64}$/)
  await orders(Buffer.from(JSON.stringify(input)),cookie)
  assert.equal(store.submit.mock.calls[1].arguments[0].signature,saved.signature)
  assert.deepEqual((await orders(status,cookie)).body,receipt)
  assert.equal((await orders(status,await guest())).code,404)
  const operations = JSON.stringify(db.mock.calls.map(call => call.arguments))
  for (const secret of [details.email,ip,cookie.split('=')[1]]) assert.ok(!operations.includes(secret))
})

test('de server controleert prijzen, porties, unieke regels en bezorggegevens vóór opslag', async t => {
  const {orders,guest,store} = fixture(t)
  const cookie = await guest()
  const one = patch => [{...items[0],...patch}]
  for (const price of [0,1694,1696,'1695']) {
    const response = await orders(order({items:one({price})}),cookie)
    assert.equal(response.code,409)
    assert.equal(response.body.code,'REVIEW')
  }
  for (const patch of [
    {items:[]}, {items:[items[0],items[0]]}, {items:one({id:'onbekend'})}, {items:one({name:'eigen naam'})},
    ...[0,-1,'1',1.25,26].map(qty => ({items:one({qty})})),
    {id:'geen UUID'}, {subtotal:1}, {owner:'eigenaar'}, {details:null},
    ...[{email:'fout'}, {postcode:'0000AA'}, {guest:' '}, {guest:'<test>'}, {town:' '}, {street:'straat'},
      {preference:'vrijdag\navond'}, {preference:'a'.repeat(101)}].map(part => ({details:{...details,...part}}))
  ]) assert.equal((await orders(order(patch),cookie)).code,400)
  assert.equal(store.submit.mock.callCount(),0)
  const valid = order({items:one({qty:25}),details:{...details,preference:undefined}})
  assert.equal((await orders(valid,cookie)).body.subtotal,25 * 1695)
  assert.equal(store.submit.mock.calls[0].arguments[0].details.preference,'')
})

test('opslagfouten blijven afgeschermd, ook bij onzekere uitkomst en gewijzigde invoer', async t => {
  const {orders,guest,store,password} = fixture(t)
  const cookie = await guest()
  for (const [code,expected] of [['REVIEW',409],['DB',503]]) {
    store.submit.mock.mockImplementation(async () => { throw Object.assign(new Error(details.email + password),{code}) })
    const result = await orders(order(),cookie)
    assert.equal(result.code,expected)
    assert.equal(result.body.code,expected === 409 ? 'REVIEW' : 'RETRY')
    for (const value of [password,details.email]) assert.ok(!JSON.stringify(result.body).includes(value))
  }
  store.submit.mock.mockImplementation(async () => ({reference:'ongeldig',subtotal:0}))
  assert.equal((await orders(order(),cookie)).code,503)
})

test('keukenlogin, bestellijst, statuswijziging en uitloggen gebruiken een eigen sessie', async t => {
  const {kitchen,guest,password,db,store} = fixture(t)
  const list = {action:'list'}
  assert.equal((await kitchen(list,await guest())).code,401)
  assert.equal((await kitchen({action:'login',password:'verkeerd'})).code,401)
  assert.equal(store.list.mock.callCount(),0)
  const result = await kitchen({action:'login',password})
  assert.equal(result.code,200)
  assert.match(result.headers['set-cookie'],/^__Host-rgkeuken=[a-f0-9]{64}; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=14400$/)
  const cookie = result.cookie
  const stored = db.mock.calls.find(call => call.arguments[0] === 'SET').arguments
  assert.deepEqual(stored.slice(2),['1','EX',14400])
  assert.ok(!stored[1].includes(cookie.split('=')[1]))
  assert.deepEqual((await kitchen(list,cookie)).body,{orders:[{...receipt,status:'nieuw'}]})
  const update = {action:'update',reference:'RG-123',status:'contact'}
  assert.equal((await kitchen({...update,status:'betaald'},cookie)).code,400)
  assert.equal((await kitchen(update,cookie)).code,200)
  assert.deepEqual(store.update.mock.calls[0].arguments,['RG-123','contact'])
  assert.equal((await kitchen({...update,reference:'RG-404'},cookie)).code,404)
  const out = await kitchen({action:'logout'},cookie)
  assert.equal(out.code,200)
  assert.match(out.headers['set-cookie'],/Max-Age=0$/)
  assert.equal((await kitchen(list,cookie)).code,401)
})

test('na te veel verzoeken worden inloggen en bestellen geblokkeerd', async t => {
  const {guest,orders,kitchen,password,db,store} = fixture(t)
  const cookie = await guest()
  db.mock.mockImplementation(async () => 99)
  assert.equal((await orders(order(),cookie)).code,429)
  const login = await kitchen({action:'login',password})
  assert.equal(login.code,429)
  assert.equal(login.cookie,undefined)
  assert.equal(store.submit.mock.callCount(),0)
})
