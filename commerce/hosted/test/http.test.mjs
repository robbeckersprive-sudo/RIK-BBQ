import { test } from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs'
import { once } from 'node:events'
import { configuration, callbackServer, shopOrigin, testOrigin, storeServer } from '../server.mjs'
import { createCheckout } from '../checkout.mjs'
import { createMollie } from '../provider.mjs'
import { createMock } from '../mock.mjs'
import { openStorage } from '../storage.mjs'

const host=new URL(shopOrigin).host
const gate='fixture-test.trycloudflare.com'
const form='application/x-www-form-urlencoded'

test('Geen impliciete modus, productie-instellingen of ontbrekende testconfiguratie',()=>{
  const flags=['--isolated','--mock']
  assert.deepEqual(configuration(flags,{}),{mode:'mock'})
  for (const args of [[],['--mock'],['--isolated'],['--isolated','--live'],[...flags,'--mollie-test'],
    ['--isolated','--mollie-test']])assert.throws(()=>configuration(args,{}))
  for (const key of ['NODE_ENV','VERCEL','VERCEL_ENV','ROOK_CHECKOUT','RIK_ORIGIN','DATABASE_URL',
    'ROOK_POSTGRES_URL','UPSTASH_REDIS_REST_TOKEN','MOLLIE_API_KEY','MOLLIE_TEST_API_KEY','ROOK_HOSTED_CALLBACK_ORIGIN']) {
    assert.throws(()=>configuration(flags,{[key]:'production'}))
  }
})

function call(server,authority,path,body,headers={}) {
  return new Promise((resolve,reject)=>{
    const req=request({
      host:'127.0.0.1',port:server.address().port,path,method:body===undefined?'GET':'POST',
      headers:{host:authority,...headers},agent:false,signal:AbortSignal.timeout(3000)
    },res=>{
      let text=''
      res.setEncoding('utf8').on('data',part=>text+=part).on('error',reject)
      res.on('end',()=>resolve({code:res.statusCode,text,headers:res.headers}))
    })
    req.on('error',reject)
    req.end(body)
  })
}

async function fixture(t) {
  const directory=mkdtempSync(join(realpathSync(tmpdir()),'rook-http-'))
  const db=openStorage('mock',directory)
  const mock=createMock(db,shopOrigin)
  let down=false,reads=0
  const provider={...mock, async read(x){reads++;if(down)throw Error('interne fixture');return mock.read(x)}}
  const checkout=createCheckout(db,provider,shopOrigin)
  const store=storeServer(checkout,provider)
  const gateway=callbackServer(checkout,'https://'+gate)
  for(const s of [store,gateway]){
    s.listen(0,'127.0.0.1')
    await once(s,'listening')
  }
  t.after(async()=>{
    for(const s of [store,gateway])await new Promise(resolve=>s.close(resolve))
    db.close()
    unlinkSync(join(directory,'mock-orders.sqlite'))
    rmdirSync(directory)
  })
  const home=await call(store,host,'/')
  const cookie=home.headers['set-cookie'][0].split(';')[0]
  const api=(action,data,headers)=>call(store,host,'/api/'+action,JSON.stringify(data),
    {cookie,origin:shopOrigin,'content-type':'application/json',...headers})
  const items=[{id:'pork',qty:2}]
  const q=JSON.parse((await api('quote',{items})).text)
  const body={items,fingerprint:q.fingerprint,requestId:randomUUID()}
  const order=JSON.parse((await api('start',body)).text)
  const row=db.get('SELECT * FROM orders WHERE id=?',order.id)
  const webhook='/webhook/'+row.attempt
  const notify=(data='id='+row.payment,type=form)=>call(gateway,gate,webhook,data,{'content-type':type})
  return {store,gateway,home,cookie,order,row,db,mock,api,webhook,notify,reads:()=>reads,outage:value=>{down=value}}
}

test('Publieke callback laat uitsluitend de vaste terugkeer en het klassieke formulier toe',async t=>{
  const f=await fixture(t)
  for (const path of ['/','/shop.js','/api/setup','/api/start','/api/orders','/keuken','/.local/mock-orders.sqlite',f.webhook]) {
    assert.equal((await call(f.gateway,gate,path)).code,404)
  }
  const back='/return?order='+f.order.id
  const redirect=await call(f.gateway,gate,back)
  assert.equal(redirect.code,303)
  assert.equal(redirect.headers.location,shopOrigin+back)
  assert.equal((await call(f.gateway,gate,back+'&status=paid')).code,404)
  assert.equal((await call(f.gateway,'unknown.invalid',back)).code,403)
  const n=f.reads()
  assert.equal((await f.notify('{"id":"tr_unsupported"}','application/json')).code,415)
  for (const data of ['', 'status=paid','id=tr_X&id=tr_X','id=tr_X&status=paid','id=tr_%2f','id=other']) {
    assert.equal((await f.notify(data)).code,400)
  }
  assert.equal((await f.notify('id=tr_'+'x'.repeat(160))).code,413)
  assert.equal((await f.notify('id=tr_unknown')).code,404)
  assert.equal(f.reads(),n)
  assert.equal((await f.api('return',{id:f.order.id,status:'paid'})).code,400)
  assert.equal(JSON.parse((await f.api('return',{id:f.order.id})).text).status,'open')
})

test('Webhook herleest het betaalobject en bevestigt pas na opslag, ook bij retry en dubbele melding',async t=>{
  const f=await fixture(t)
  f.mock.decide(f.row.payment,'paypal','paid')
  f.outage(true)
  const result=await f.notify()
  assert.equal(result.code,503)
  assert.doesNotMatch(result.text,/interne fixture/)
  assert.equal(f.db.get('SELECT state FROM orders').state,'open')
  f.outage(false)
  const responses=await Promise.all([f.notify(),f.notify()])
  assert.deepEqual(responses.map(r=>r.code),[200,200])
  assert.equal(f.db.get("SELECT count(*) AS n FROM transitions WHERE state='paid'").n,1)
  const order=JSON.parse((await f.api('return',{id:f.order.id})).text)
  assert.deepEqual([order.status,order.webhookSeen,order.method],['paid',true,'paypal'])
  assert.equal((await f.api('new',{id:order.id})).code,200)
  assert.equal((await f.api('return',{id:order.id})).code,409)
})

test('Alleen de lokale winkel met dezelfde gastcookie kan zijn proef voortzetten',async t=>{
  const f=await fixture(t)
  assert.match(f.home.headers['set-cookie'][0],/HttpOnly; SameSite=Lax/)
  assert.match(f.home.headers['cache-control'],/no-store/)
  for(const url of ['/.local/mock-orders.sqlite','/provider.mjs','/.env','/api/orders','/keuken'])
    assert.equal((await call(f.store,host,url)).code,404)
  assert.equal((await f.api('setup',{}, {origin:'https://www.rookgoed.nl'})).code,403)
  assert.equal((await f.api('status',{id:f.order.id},{cookie:'rgHosted='+randomUUID()})).code,404)
  assert.equal((await f.api('setup',{}, {'x-forwarded-host':'example.invalid'})).code,403)
  const url='/mock/'+f.row.payment
  assert.equal((await call(f.store,host,url)).code,404)
  const response=await call(f.store,host,url,'method=creditcard&status=failed&delivery=none',
    {origin:shopOrigin,cookie:f.cookie,'content-type':form})
  assert.equal(response.code,303)
  assert.equal(response.headers.location,'/return?order='+f.order.id)
  assert.equal(JSON.parse((await f.api('return',{id:f.order.id})).text).status,'failed')
})

// Het transport is altijd een fixture. Geen authenticatie, tunnel of externe netwerkverbinding.
test('Hosted contract met geïnjecteerde antwoorden, eigen database en lokale HTTP-webhook',async t=>{
  const directory=mkdtempSync(join(realpathSync(tmpdir()),'rook-contract-'))
  const db=openStorage('mollie-test',directory)
  const mockDb=openStorage('mock',directory)
  const external=new Map()
  const posted=[]
  const callbackOrigin='https://'+gate
  const provider=createMollie({
    testKey:'test_'+'fixture'.repeat(4),callbackOrigin,
    async fetchImpl(url,options){
      assert.equal(new URL(url).origin,'https://api.mollie.com')
      if(options.method==='POST') {
        const payload=JSON.parse(options.body)
        assert.equal(new URL(url).pathname,'/v2/payments')
        assert.equal(options.headers['Idempotency-Key'],payload.metadata.attempt)
        assert.equal('method' in payload || 'restrictPaymentMethods' in payload || 'testmode' in payload,false)
        assert.deepEqual(payload.amount,{currency:'EUR',value:'30.85'})
        const id='tr_fixture'+posted.length
        const resource={...payload,id,mode:'test',status:'open',method:null,
          _links:{checkout:{href:'https://www.mollie.com/checkout/select-method/'+id}}}
        external.set(id,resource)
        posted.push(resource)
        return Response.json(resource)
      }
      assert.equal(options.method,'GET')
      const resource=external.get(url.split('/').pop())
      assert.ok(resource)
      return Response.json(resource)
    }
  })
  assert.throws(()=>createCheckout(mockDb,provider,shopOrigin))
  assert.throws(()=>createMock(db,shopOrigin))
  const testHost=new URL(testOrigin).host
  const service=createCheckout(db,provider,testOrigin)
  const gateway=callbackServer(service,callbackOrigin,testOrigin)
  const store=storeServer(service,provider,testOrigin)
  for(const s of [store,gateway]) {
    s.listen(0,'127.0.0.1')
    await once(s,'listening')
  }
  t.after(async()=>{
    for(const s of [store,gateway])await new Promise(resolve=>s.close(resolve))
    db.close()
    mockDb.close()
    for(const name of ['mock','mollie-test'])unlinkSync(join(directory,name+'-orders.sqlite'))
    rmdirSync(directory)
  })
  const home=await call(store,testHost,'/')
  const cookie=home.headers['set-cookie'][0].split(';')[0]
  assert.match(cookie,/^rgHostedTest=/)
  const guest=cookie.split('=')[1]
  assert.equal((await call(store,testHost,'/api/setup','{}',{origin:testOrigin,'content-type':'application/json',cookie:'rgHosted='+guest})).code,403)
  const headers={'content-type':form}
  const items=[{id:'brisket',qty:1},{id:'mac',qty:1}]
  const {fingerprint}=await service.action('quote',{items},guest)
  for(const method of ['ideal','paypal','creditcard','bancontact']){
    const start=await service.action('start',{items,fingerprint,requestId:randomUUID()},guest)
    const p=posted.at(-1)
    assert.equal(start.checkout,p._links.checkout.href)
    assert.equal(start.paymentId,p.id)
    assert.equal((await call(store,testHost,'/mock/'+p.id)).code,404)
    assert.equal((await call(store,testHost,'/simulate/'+start.id)).code,404)
    const path=new URL(p.webhookUrl).pathname
    assert.equal(path,'/webhook/'+p.metadata.attempt)
    const back=await call(gateway,gate,new URL(p.redirectUrl).href.slice(callbackOrigin.length))
    assert.equal(back.code,303)
    assert.equal(back.headers.location,testOrigin+'/return?order='+start.id)
    assert.equal((await service.action('return',{id:start.id},guest)).status,'open')
    Object.assign(p,{method,status:'paid',_links:{}})
    assert.equal((await call(gateway,gate,path,'id='+p.id,headers)).code,200)
    assert.equal((await call(gateway,gate,path,'id='+p.id,headers)).code,200)
    const final=await service.action('status',{id:start.id},guest)
    assert.deepEqual([final.status,final.method,final.webhookSeen],['paid',method,true])
    await service.action('new',{id:final.id},guest)
  }
  assert.equal(db.get("SELECT count(*) AS n FROM transitions WHERE state='paid'").n,4)
  assert.equal(mockDb.get('SELECT count(*) AS n FROM orders').n,0)
  assert.equal(posted.length,4)
})
