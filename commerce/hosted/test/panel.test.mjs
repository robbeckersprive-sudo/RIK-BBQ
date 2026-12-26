import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { request } from 'node:http'
import { mkdtempSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { createSession } from '../session.mjs'
import { openStorage } from '../storage.mjs'
import { panelOrigin, controlServer, panelShop, panelConfiguration } from '../panel.mjs'
import { testOrigin, callbackServer } from '../server.mjs'

const isolated='https://contract-fixture.trycloudflare.com'
// Louter synthetische invoer. Uitsluitend geïnjecteerde transporten en HTTP op loopback.
const fixture='test_'+'fixture'.repeat(4)
const methods=['ideal','paypal','creditcard','bancontact']
const hostOf=url=>new URL(url).host
async function serve(server){
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  return server
}
function call(server,origin,path,body,headers={}){
  return new Promise((resolve,reject)=>{
    const req=request({
      host:'127.0.0.1',port:server.address().port,path,method:body===undefined?'GET':'POST',
      headers:{host:hostOf(origin),...headers},agent:false,signal:AbortSignal.timeout(3500)
    },res=>{
      let text=''
      res.setEncoding('utf8').on('data',part=>text+=part).on('error',reject)
      res.on('end',()=>{
        if(text.includes(fixture))return reject(Error('Gevoelige invoer in antwoord'))
        resolve({code:res.statusCode,text,headers:res.headers,body:res.headers['content-type']?.startsWith('application/json')?JSON.parse(text):null})
      })
    })
    req.on('error',reject)
    req.end(body)
  })
}
async function harness(t,options={}){
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'rook-panel-'))
  let time=Date.now(),session,tunnel,created=0,reads=0,remote
  const gateway=await serve(callbackServer({webhook:(...args)=>session.webhook(...args)},()=>session?.address(),testOrigin))
  const send=async(url,init)=>{
    const u=new URL(url)
    if(u.origin===isolated){
      assert.ok(!init.headers?.Authorization)
      if(options.fakeProbe)return init.method==='POST'?new Response('OK'):Response.redirect(testOrigin+u.pathname+u.search,303)
      const r=await call(gateway,isolated,u.pathname+u.search,init.body?.toString(),
        {'content-type':'application/x-www-form-urlencoded'})
      return new Response(r.text,{status:r.code,headers:r.headers})
    }
    assert.equal(u.origin,'https://api.mollie.com')
    assert.ok(init.headers.Authorization==='Bearer '+fixture)
    assert.equal(init.redirect,'error')
    if(u.pathname==='/v2/profiles/me'){
      if(options.profile)return options.profile(init)
      return Response.json({id:'pfl_contract'})
    }
    if(u.pathname==='/v2/methods'){
      assert.equal(u.searchParams.get('amount[value]'),'30.85')
      return Response.json({_embedded:{methods:methods.map(id=>({id}))}})
    }
    if(u.pathname==='/v2/payments' && init.method==='POST'){
      const input=JSON.parse(init.body)
      assert.ok(!Object.hasOwn(input,'method'))
      assert.equal(input.redirectUrl,isolated+'/return?order='+input.metadata.orderId)
      assert.equal(input.webhookUrl,isolated+'/webhook/'+input.metadata.attempt)
      created++
      remote={...input,mode:'test',id:'tr_fixture',status:'open',method:null,
        _links:{checkout:{href:'https://www.mollie.com/checkout/select-method/fixture'}}}
      return Response.json(remote)
    }
    if(u.pathname==='/v2/payments/tr_fixture'){
      reads++
      return Response.json(remote)
    }
    throw Error('Onverwachte route')
  }
  session=createSession({port:gateway.address().port,available:true,
    launch:async args=>{tunnel=args;return isolated},fetchImpl:send,clock:()=>time,attempts:1,
    open:profile=>{assert.equal(profile,'pfl_contract');return openStorage('mollie-test',dir)}})
  const panel=await serve(controlServer(session))
  const store=await serve(panelShop(session))
  t.after(async()=>{
    session.stop()
    for(const s of [store,panel,gateway])await new Promise(resolve=>s.close(resolve))
    try {unlinkSync(join(dir,'mollie-test-orders.sqlite'))}catch(error){if(error.code!=='ENOENT')throw error}
    rmdirSync(dir)
  })
  const home=await call(panel,panelOrigin,'/')
  assert.equal(home.code,200)
  assert.match(home.headers['cache-control'],/no-store/)
  const cookie=home.headers['set-cookie'][0].split(';')[0]
  const api=(name,body={},headers={})=>call(panel,panelOrigin,'/api/'+name,JSON.stringify(body),
    {origin:panelOrigin,cookie,'content-type':'application/json','x-rook-panel':'1',...headers})
  const start=async()=>{
    assert.equal((await api('tunnel')).body.phase,'starting')
    for(let i=0;i<80;i++){
      const phase=(await api('state')).body.phase
      if(phase!=='starting')return phase
      await wait(10)
    }
    throw Error('Time-out')
  }
  return {api,panel,gateway,store,cookie,start,advance:elapsed=>time+=elapsed,
    tunnel:()=>tunnel,counts:()=>[created,reads],remote:()=>remote}
}

test('Paneel weigert productie, dubbelzinnige instellingen en aangeleverde omgevingssleutels',()=>{
  assert.equal(panelConfiguration(['--isolated'],{}),undefined)
  assert.throws(()=>panelConfiguration([],{}))
  for(const name of ['VERCEL','VERCEL_ENV','MOLLIE_TEST_API_KEY','ROOK_CHECKOUT','DATABASE_URL','ROOK_HOSTED_CALLBACK_ORIGIN','NODE_ENV']){
    assert.throws(()=>panelConfiguration(['--isolated'],{[name]:'production'}))
  }
  assert.throws(()=>panelConfiguration(['--isolated'],{NODE_TLS_REJECT_UNAUTHORIZED:'0'}))
})

test('Herkomst, cookies, toegestane bestanden en uitsluitend testinvoer',async t=>{
  const h=await harness(t)
  for(const path of ['/panel.mjs','/.local/','/api/connect','/api/key','/.env']){
    assert.equal((await call(h.panel,panelOrigin,path)).code,404)
  }
  for(const extra of [{origin:'https://example.invalid'},{'x-forwarded-host':'external.invalid'},{'x-rook-panel':''},{cookie:''}]){
    assert.equal((await h.api('state',{},extra)).code,403)
  }
  assert.equal((await h.api('connect',{key:fixture})).code,409)
  assert.equal(await h.start(),'ready')
  assert.equal((await h.api('state',{}, {cookie:'rgPanel='+randomUUID()})).code,409)
  for(const key of ['',false,'live_'+'fixture'.repeat(4),'test_abc',fixture+' ']){
    assert.equal((await h.api('connect',{key})).code,400)
  }
  assert.equal((await h.api('connect',{key:fixture,extra:1})).code,400)
  assert.equal((await h.api('state')).body.phase,'ready')
  assert.deepEqual(h.counts(),[0,0])
})

test('Externe 200 zonder lokale ontvangst telt niet als bereikbare webhook',async t=>{
  const h=await harness(t,{fakeProbe:true})
  assert.equal(await h.start(),'offline')
  assert.equal((await h.api('state')).body.verifiedAt,null)
  assert.ok(h.tunnel().signal.aborted)
})

test('Paneel, proefwinkel, providerfixture, dubbele webhook en verbreken via echte lokale HTTP-routes',async t=>{
  const h=await harness(t)
  assert.equal((await call(h.store,testOrigin,'/',undefined,{cookie:h.cookie})).code,403)
  assert.equal(await h.start(),'ready')
  assert.equal((await call(h.gateway,isolated,'/panel.js')).code,404)
  const connected=(await h.api('connect',{key:fixture})).body
  assert.equal(connected.phase,'connected')
  assert.deepEqual(connected.methods,methods)
  assert.deepEqual(connected.orders,[])
  assert.deepEqual(h.counts(),[0,0])
  assert.equal((await h.api('probe')).body.phase,'connected')
  assert.equal((await call(h.store,testOrigin,'/')).code,403)
  const shop=await call(h.store,testOrigin,'/',undefined,{cookie:h.cookie})
  const cookie=h.cookie+'; '+shop.headers['set-cookie'][0].split(';')[0]
  const act=async(name,data)=>(await call(h.store,testOrigin,'/api/'+name,JSON.stringify(data),
    {origin:testOrigin,cookie,'content-type':'application/json'})).body
  const items=[{id:'brisket',qty:1},{id:'mac',qty:1}]
  const q=await act('quote',{items})
  const order=await act('start',{items,fingerprint:q.fingerprint,requestId:randomUUID()})
  assert.equal(order.status,'open')
  const p=h.remote()
  p.method='paypal'
  p.status='paid'
  p._links={}
  const path=new URL(p.webhookUrl).pathname
  for(let n=0;n<2;n++)assert.equal((await call(h.gateway,isolated,path,'id='+p.id,{'content-type':'application/x-www-form-urlencoded'})).code,200)
  const state=(await h.api('state')).body
  assert.equal(state.orders.length,1)
  assert.deepEqual([state.orders[0].method,state.orders[0].status,state.orders[0].webhookSeen],['paypal','paid',true])
  assert.equal((await act('return',{id:order.id})).status,'paid')
  assert.deepEqual(h.counts(),[1,3])
  const ended=(await h.api('disconnect')).body
  assert.equal(ended.phase,'idle')
  assert.deepEqual(ended.orders,[])
  assert.ok(h.tunnel().signal.aborted)
  assert.equal((await call(h.store,testOrigin,'/',undefined,{cookie})).code,403)
  assert.equal((await call(h.gateway,isolated,path,'id='+p.id,{'content-type':'application/x-www-form-urlencoded'})).code,403)
})

test('Een geweigerd profiel ontgrendelt de winkel niet',async t=>{
  const h=await harness(t,{profile:()=>new Response(fixture,{status:401})})
  await h.start()
  assert.equal((await h.api('connect',{key:fixture})).code,403)
  assert.equal((await h.api('state')).body.phase,'ready')
})

test('Verbreken onderbreekt ook een nog lopende sleutelcontrole',async t=>{
  let started
  const pending=new Promise(resolve=>{started=resolve})
  const h=await harness(t,{profile:({signal})=>new Promise((resolve,reject)=>{
    started()
    signal.addEventListener('abort',()=>reject(Error('Afgebroken')),{once:true})
  })})
  await h.start()
  const check=h.api('connect',{key:fixture})
  await pending
  assert.equal((await h.api('disconnect')).body.phase,'idle')
  assert.equal((await check).body.phase,'idle')
  assert.ok(h.tunnel().signal.aborted)
})

for (const reason of ['Verlooptijd','Tunneluitval'])test(reason+' trekt de toegang van de browser in',async t=>{
  const h=await harness(t)
  await h.start()
  assert.equal((await h.api('connect',{key:fixture})).body.phase,'connected')
  if(reason==='Verlooptijd')h.advance(3600001)
  else h.tunnel().onLost()
  const state=(await h.api('state')).body
  assert.equal(state.phase,reason==='Verlooptijd'?'idle':'offline')
  assert.ok(h.tunnel().signal.aborted)
  assert.equal(state.expiresAt,null)
  assert.deepEqual(state.methods,[])
  assert.equal((await call(h.store,testOrigin,'/',undefined,{cookie:h.cookie})).code,403)
})
