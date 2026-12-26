const {test}=require('node:test')
const assert=require('node:assert/strict')
const http=require('node:http')
const env={ROOK_TEST_MODE:'true',ROOK_PAY_MODE:'mollie-test',ROOK_LOCAL_PANEL:'1',ROOK_WEBHOOK_TOKEN:'a'.repeat(64),
  STOREFRONT_URL:'http://127.0.0.1:4495',MEDUSA_BACKEND_URL:'http://127.0.0.1:9083',
  DATABASE_URL:'postgresql://127.0.0.1/rookgoed_ideal'}
const fake='test_'+'q'.repeat(30)
const portal='127.0.0.1:4497'
const connect=import('../ideal-panel.mjs')

test('Geen sleutel uit configuratie of inzet buiten de lokale proef', async()=>{
  const {createPanel}=await connect
  for(const settings of [{ROOK_LOCAL_PANEL:'0'},{VERCEL_ENV:'production'},{ROOK_TEST_MODE:'false'},
    {MOLLIE_TEST_API_KEY:fake},{ROOK_PAY_MODE:'simulator'},{ROOK_SIM_TOKEN:'local'},
    {DATABASE_URL:'postgresql://127.0.0.1/rookgoed_pay'},{ROOK_WEBHOOK_TOKEN:''}]){
    assert.throws(()=>createPanel({...env,...settings}))
  }
})
test('Live, lege en afwijkende sleutels verlaten de server nooit',async()=>{
  const {inspectKey}=await connect
  let calls=0
  for(const bad of [null,{},'live_'+'p'.repeat(30),fake+'\n','test_x',fake+' ']){
    assert.equal(await inspectKey(bad,()=>{calls++}),'invalid')
  }
  assert.equal(calls,0)
})
test('Ongeldige sleutel, uitval en ontbrekende methode laten geen verbinding toe',async()=>{
  const {inspectKey}=await connect
  for(const [status,code] of [[401,'denied'],[404,'unavailable'],[403,'unavailable'],[502,'offline'],[200,'unavailable']]){
    assert.equal(await inspectKey(fake,async()=>Response.json({id:'paypal'},{status})),code)
  }
  assert.equal(await inspectKey(fake,async()=>{throw Error('offline')}),'offline')
})
async function run(t,origin='https://voorbeeld.trycloudflare.com'){
  const {createPanel}=await connect
  const calls=[]
  const panel=createPanel(env,async(url,options)=>{
    calls.push(url)
    if(url.startsWith('https://api.mollie.com/')){
      assert.equal(options.headers.Authorization,'Bearer '+fake)
      assert.equal(options.redirect,'error')
      return Response.json({id:'ideal'})
    }
    if(url.includes('/terug/'))return new Response(null,{status:303,headers:{location:env.STOREFRONT_URL+'/bestellen?betaling=terug'}})
    return new Response('OK')
  },async path=>path.href.endsWith('.tunnel.private')?origin:'')
  await new Promise(resolve=>panel.server.listen(0,'127.0.0.1',resolve))
  t.after(()=>panel.server.close())
  const port=panel.server.address().port
  const ask=(path,body,headers={})=>new Promise((resolve,reject)=>{
    const req=http.request({hostname:'127.0.0.1',port,path,method:body?'POST':'GET',
      headers:{host:portal,origin:'http://'+portal,'content-type':'application/json',...headers}},res=>{
      let raw=''
      res.on('data',b=>raw+=b)
      res.on('end',()=>resolve({raw,code:res.statusCode,headers:res.headers}))
    })
    req.on('error',reject)
    req.end(body?JSON.stringify(body):undefined)
  })
  const html=await ask('/')
  assert.equal(html.headers['x-frame-options'],'DENY')
  assert.match(html.headers['cache-control'],/no-store/)
  const guard={'x-rook-panel':html.raw.match(/'X-Rook-Panel':'([a-z0-9]+)'/)[1]}
  return {panel,calls,ask,guard}
}
test('Blokkeert vreemde oorsprong, domeinen en ontbrekende beveiliging',async t=>{
  const {calls,ask,guard}=await run(t)
  for(const h of [{},{...guard,host:'example.com'},{...guard,origin:'https://example.com'},{...guard,'content-type':'text/plain'}])
    assert.equal((await ask('/connect',{key:fake},h)).code,403)
  assert.equal((await ask('/connect',{key:fake.repeat(10)},guard)).code,413)
  assert.equal((await ask('/state')).code,404)
  assert.equal(calls.length,0)
})
test('Sleutel uitsluitend in geheugen, gescheiden status en wissen',async t=>{
  const {panel,calls,ask,guard}=await run(t)
  assert.equal(await panel.refresh(),false)
  const r=await ask('/connect',{key:fake},guard)
  assert.equal(r.code,200)
  assert.equal(JSON.parse(r.raw).ready,true)
  assert.equal(panel.config().token,fake)
  assert.deepEqual(JSON.parse((await ask('/ready')).raw),{ready:true})
  for(const raw of [r.raw,(await ask('/state',null,guard)).raw,(await ask('/')).raw]){
    assert.ok(!raw.includes(fake)&&!raw.includes(env.ROOK_WEBHOOK_TOKEN))
  }
  assert.equal((await ask('/connect',{key:fake},guard)).code,409)
  assert.equal(calls.filter(s=>s.includes('api.mollie.com')).length,1)
  await ask('/forget',{},guard)
  assert.equal(panel.config(),undefined)
  assert.equal(await panel.refresh(),false)
})
test('Geen callback naar een willekeurige host en geen activatie zonder HTTPS-proef',async t=>{
  const {panel,calls,ask,guard}=await run(t,'https://voorbeeld.trycloudflare.com.example.invalid')
  assert.equal(JSON.parse((await ask('/connect',{key:fake},guard)).raw).ready,false)
  assert.equal(calls.length,1)
  assert.equal(panel.config(),undefined)
})
