import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {endpoint} from '../handler.mjs'
import {quote} from '../../checkout.mjs'
import {hostedOrigin as host} from '../../provider.mjs'
import {validateDatabase} from '../postgres.mjs'

const items=[{id:'brisket',qty:1},{id:'mac',qty:1}]
const env={VERCEL_ENV:'production',VERCEL_PROJECT_ID:'prj_5os0issVF5uuEGOricPTUooYc9nU',ROOK_CHECKOUT:'manual',
  ROOK_MOLLIE_TEST:'isolated-v1',MOLLIE_TEST_API_KEY:'test_'+'fixture'.repeat(4),
  ROOK_MOLLIE_TEST_DB_PASSWORD:'e'.repeat(72)}
const current=()=> '__Host-rgproef='+randomUUID()
const request=()=>({items,fingerprint:quote(items).fingerprint,requestId:randomUUID()})
function fixture(){
  const orders=new Map(), transitions=new Map()
  const by=fn=>structuredClone([...orders.values()].find(fn))
  const tx={
    current:o=>by(r=>r.owner===o&&r.current),byId:id=>by(r=>r.id===id),
    byRequest:(o,i)=>by(r=>r.owner===o&&r.request===i),byAttempt:a=>by(r=>r.attempt===a),
    byPayment:p=>by(r=>r.payment===p),
    insert:r=>tx.update({...r,state:'creating',current:1,webhook:0,payment:null,checkout:null,method:null,verified:null}),
    update:r=>{orders.set(r.id,structuredClone(r));return r},
    record:(id,state,source)=>{const k=id+state;if(!transitions.has(k))transitions.set(k,source)}
  }
  let lock=Promise.resolve()
  const db={mode:'mollie-test',transaction:fn=>{
    const run=lock.then(()=>fn(tx));lock=run.catch(()=>{});return run
  }}
  const state={posts:[],gets:0,payment:null,allowed:true,access:0,connects:0}
  const fetchImpl=async(url,opt)=>{
    if(url.startsWith('https://api.mollie.com/v2/methods?'))
      return Response.json({_embedded:{methods:['ideal','paypal','creditcard','bancontact'].map(id=>({id}))}})
    if(opt.method==='POST' && url==='https://api.mollie.com/v2/payments'){
      const data=JSON.parse(opt.body)
      state.posts.push(data)
      state.payment={metadata:data.metadata,amount:data.amount,mode:'test',status:'open',method:null,
        id:'tr_fixture',_links:{checkout:{href:'https://www.mollie.com/checkout/fixture'}}}
      if(state.drop) throw Error()
      return Response.json({...state.payment,status:state.claim||'open'})
    }
    assert.equal(url,'https://api.mollie.com/v2/payments/tr_fixture')
    state.gets++
    if(state.outage) throw Error()
    return Response.json(state.payment)
  }
  const guest=current()
  async function call(action,body={},options={}){
    // Elke aanroep krijgt een nieuwe handler, net als bij een koude start.
    const handler=endpoint({env:{...env,...options.env},fetchImpl,connect:url=>{
      validateDatabase(url);state.connects++;return db
    },authenticate:async()=>{state.access++;return state.allowed}})
    const hook=action.startsWith('poging=')
    const req={method:'POST',url:'/api/proef?'+(hook?action:'actie='+action),body,
      headers:{host:'www.rookgoed.nl',...(hook?{'content-type':'application/x-www-form-urlencoded'}:
        {origin:host,cookie:guest,'content-type':'application/json'}),...options.headers}}
    let data
    const headers={}
    const res={setHeader:(k,v)=>headers[k]=v,end:value=>{data=JSON.parse(value)}}
    await handler(req,res)
    assert.match(headers['Cache-Control'],/no-store/)
    assert.equal(JSON.stringify(data).includes(env.MOLLIE_TEST_API_KEY),false)
    return {code:res.statusCode,data,headers}
  }
  const hook=()=>call('poging='+state.payment.metadata.attempt,'id=tr_fixture')
  return {state,orders,transitions,call,hook}
}

test('Host, omgeving, sessie, oorsprong en gescheiden configuratie worden afgedwongen',async()=>{
  const {call,state}=fixture()
  for (const patch of [{VERCEL_ENV:'preview'},{VERCEL_PROJECT_ID:'ander'},{ROOK_CHECKOUT:'pay'}])
    assert.equal((await call('setup',{}, {env:patch})).code,404)
  assert.equal((await call('setup',{}, {headers:{host:'invalid.example'}})).code,404)
  assert.equal((await call('setup',{}, {headers:{origin:'https://invalid.example'}})).code,403)
  state.allowed=false
  assert.equal((await call('setup')).code,401)
  assert.equal((await call('start',request())).code,401)
  state.allowed=true
  for(const patch of [{ROOK_MOLLIE_TEST:''},{RGSETUP_SUPABASE_PROJECT_REF:'unexpected'},{MOLLIE_TEST_API_KEY:'live_'+'fixture'.repeat(4)},
    {ROOK_MOLLIE_TEST_DB_PASSWORD:undefined,ROOK_POSTGRES_URL:'unused'}]){
    const r=await call('setup',{}, {env:patch})
    assert.equal(r.code,503);assert.equal(r.data.code,patch.MOLLIE_TEST_API_KEY?'KEY_TYPE':'CONFIG')
  }
  assert.equal(state.connects,0)
  const missing={env:{MOLLIE_TEST_API_KEY:undefined}}
  assert.equal((await call('setup',{},missing)).data.code,'KEY_REQUIRED')
  assert.equal((await call('start',request(),missing)).code,503)
  assert.equal(state.posts.length,0)
  assert.equal(state.connects,1)
  const result=await call('setup',{}, {headers:{cookie:''}})
  assert.equal(result.code,200)
  assert.match(result.headers['Set-Cookie'],/^__Host-rgproef=.+; Path=\/; HttpOnly; Secure; SameSite=Lax;/)
})

test('De serverbon bepaalt het bedrag en Mollie behoudt de volledige methodekeuze',async()=>{
  const {call,state}=fixture()
  assert.equal((await call('quote',{items})).data.total,3085)
  assert.deepEqual((await call('methods',{items})).data.methods,['ideal','paypal','creditcard','bancontact'])
  assert.equal((await call('start',{...request(),total:1})).code,400)
  assert.equal((await call('start',{...request(),fingerprint:'anders'})).code,409)
  assert.equal(state.posts.length,0)
  state.claim='paid'
  const start=await call('start',request())
  assert.equal(start.data.status,'open')
  const [p]=state.posts
  assert.equal(p.amount.value,'30.85')
  assert.equal(p.redirectUrl,host+'/proef?order='+start.data.id)
  assert.equal(p.webhookUrl,host+'/api/proef?poging='+p.metadata.attempt)
  assert.ok(!('method' in p)&&!('restrictPaymentMethods' in p))
  assert.equal((await call('return',{id:start.data.id},{headers:{cookie:current()}})).code,404)
})

for (const [method,status] of [['ideal','paid'],['paypal','paid'],['creditcard','paid'],['ideal','canceled'],['paypal','failed'],['creditcard','expired']]){
  test(method+' · '+status+' · onafhankelijke instanties, herhaling, retour en webhook',async()=>{
    const {call,hook,state,orders,transitions}=fixture()
    const body=request()
    const starts=await Promise.all(Array.from({length:5},()=>call('start',body)))
    assert.equal(state.posts.length,1);assert.equal(orders.size,1)
    const id=starts[0].data.id
    assert.ok(starts.every(x=>x.data.id===id))
    Object.assign(state.payment,{status,method})
    const before=(await call('return',{id})).data
    assert.equal(before.webhookSeen,false)
    assert.equal(before.status,status)
    state.allowed=false
    const replies=await Promise.all([hook(),hook()])
    assert.ok(replies.every(x=>x.code===200))
    state.allowed=true
    const after=(await call('status',{id})).data
    assert.equal(after.status,status);assert.equal(after.method,method)
    assert.equal(after.webhookSeen,true)
    assert.equal(transitions.get(id+status),'return')
    state.payment.status='open'
    await hook()
    assert.equal(orders.get(id).state,status)
    assert.equal((await call('new',{id})).code,200)
    assert.equal((await call('setup')).data.order,null)
  })
}

test('Onbekende en ongeldige meldingen blijven zonder effect, uitval is herstelbaar',async()=>{
  const {call,hook,state,orders}=fixture()
  const {data:{id}}=await call('start',request())
  const path='poging='+state.payment.metadata.attempt
  for(const body of ['id=tr_fixture&id=tr_fixture',{id:'tr_fixture',status:'paid'}, {id:['tr_fixture']}]){
    assert.equal((await call(path,body)).code,400)
  }
  assert.equal((await call(path,{id:'tr_anders'})).code,404)
  assert.equal(state.gets,1)
  state.outage=true
  assert.equal((await hook()).code,503)
  assert.equal(orders.get(id).webhook,0)
  state.outage=false
  state.payment.status='paid'
  assert.equal((await hook()).code,200)
  assert.equal((await call('return',{id})).data.verifiedBy,'webhook')
})

test('Een verloren POST wordt eenmaal gekoppeld met volledig geverifieerd betaalbewijs',async()=>{
  const {call,state,hook,orders}=fixture()
  state.drop=true
  const body=request(), {data:{id}}=await call('start',body)
  assert.equal((await call('start',body)).data.status,'creating')
  assert.equal(state.posts.length,1)
  Object.assign(state.payment,{status:'paid',mode:'live'})
  assert.equal((await hook()).code,409)
  assert.equal(orders.get(id).payment,null)
  state.payment.mode='test'
  assert.equal((await hook()).code,200)
  assert.equal(orders.get(id).state,'paid')
  assert.equal(orders.get(id).payment,'tr_fixture')
})

test('Een afwijkend bedrag kan nooit betaald opleveren',async()=>{
  const {call,state,hook,orders}=fixture()
  const {data:{id}}=await call('start',request())
  state.payment.status='paid';state.payment.amount.value='0.01'
  assert.equal((await hook()).code,409)
  assert.equal(orders.get(id).state,'review')
  assert.equal((await call('new',{id})).code,409)
})

test('Alleen één volledige testsleutel mag na plakken naar de test-API',async()=>{
  const {inspectProvider}=await import('../diagnose.mjs')
  const good=env.MOLLIE_TEST_API_KEY+'-A_1'
  let calls=0
  const mock=async(url,opt)=>{
    calls++
    assert.equal(opt.headers.Authorization,'Bearer '+good)
    assert.equal(opt.method,'GET')
    return Response.json(url.endsWith('/profiles/me')?{id:'pfl_mock'}:{_embedded:{methods:[]}})
  }
  for(const raw of ['"'+good+'"', " MOLLIE_TEST_API_KEY='"+good+"'\r\n", 'Bearer '+good])
    assert.equal(await inspectProvider(raw,mock),'ACCEPTED NO NO NO')
  assert.equal(calls,6)
  for(const raw of ['"live_'+good+'"','access_'+good,'OTHER='+good,'test_***',good+'\n'+good,good+' other','test_short',good+'!']){
    assert.match(await inspectProvider(raw,mock),/^KEY_(TYPE|FORMAT)$/)
    const {call,state}=fixture()
    const result=await call('start',request(),{env:{MOLLIE_TEST_API_KEY:raw}})
    assert.equal(result.code,503)
    assert.equal(state.connects,0)
    assert.equal(state.posts.length,0)
  }
  assert.equal(calls,6)
})

test('Profielcontrole leest alleen het profiel en de methoden en geeft nooit sleutels terug',async()=>{
  const {inspectProvider}=await import('../diagnose.mjs')
  const seen=[]
  const transport=async(url,opt)=>{
    seen.push([new URL(url).pathname,opt.method])
    return Response.json(url.endsWith('/profiles/me')?{id:'pfl_mock'}:{_embedded:{methods:[{id:'ideal'},{id:'creditcard'},{id:'other'}]}})
  }
  assert.equal(await inspectProvider(undefined,transport),'KEY_REQUIRED')
  assert.equal(await inspectProvider('live_'+'fixture'.repeat(4),transport),'KEY_TYPE')
  assert.equal(await inspectProvider('access_'+'fixture'.repeat(4),transport),'KEY_TYPE')
  assert.equal(seen.length,0)
  assert.equal(await inspectProvider(' '+env.MOLLIE_TEST_API_KEY+'\n',transport),'ACCEPTED YES NO YES')
  assert.deepEqual(seen,[['/v2/profiles/me','GET'],['/v2/methods','GET']])
  assert.equal(await inspectProvider(env.MOLLIE_TEST_API_KEY,async()=>new Response('',{status:401})),'DENIED')
  assert.equal(await inspectProvider(env.MOLLIE_TEST_API_KEY,async()=>{throw Error('private')}),'PROFILE_UNAVAILABLE')
})
