import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCheckout, quote } from '../checkout.mjs'
import { openStorage } from '../storage.mjs'
import { createMock } from '../mock.mjs'

const origin = 'http://127.0.0.1:4567'
const lines = [{id:'brisket',qty:1},{id:'mac',qty:1}]
const request = (items=lines) => ({items,fingerprint:quote(items).fingerprint,requestId:randomUUID()})

// Elke proef heeft een nieuw OS-tijdelijk bestand. Ook na heropenen blijft dezelfde gast gekoppeld.
function fixture(t) {
  const directory = mkdtempSync(join(realpathSync(tmpdir()), 'rg-hosted-'))
  const guest = randomUUID()
  let now = Date.now()
  let db
  function connect() {
    db?.close()
    db = openStorage('mock',directory)
    const mock = createMock(db,origin)
    const provider = {...mock}
    const checkout = createCheckout(db,provider,origin,()=>now)
    return {
      db, mock, provider, checkout, guest, reopen:connect,
      advance(ms){ now += ms },
      action(name,body={},session=guest){return checkout.action(name,body,session)},
      row(id){return db.get('SELECT * FROM orders WHERE id=?',id)},
      count(sql,...values){return db.get('SELECT count(*) AS n FROM ' + sql,...values).n}
    }
  }
  t.after(()=>{
    db?.close()
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      try { unlinkSync(join(directory, 'mock-orders.sqlite' + suffix)) }
      catch(error) { if (error.code !== 'ENOENT') throw error }
    }
    rmdirSync(directory)
  })
  return connect()
}

test('Server berekent in centen en verwerpt prijsvelden, onbekende of dubbele regels en gewijzigde bonnen', async t=>{
  const f=fixture(t)
  const q=await f.action('quote',{items:lines})
  assert.deepEqual([q.subtotal,q.shipping,q.total],[2390,695,3085])
  assert.deepEqual(quote([...lines].reverse()),q)
  for (const invalid of [[],[lines[0],lines[0]],[{id:'vreemd',qty:1}],[{...lines[0],price:1}],
    ...[0,-1,1.5,6,'1',NaN].map(qty=>[{id:'mac',qty}])]) {
    assert.throws(()=>quote(invalid),{status:400})
  }
  await assert.rejects(f.action('start',{...request(),shipping:0}),{status:400})
  await assert.rejects(f.action('start',{...request(),items:[lines[0]]}),{status:409})
  let observed
  f.provider.methods=async total=>{ observed=total; return ['ideal','paypal','creditcard','bancontact'] }
  const methods=await f.action('methods',{items:lines})
  assert.equal(methods.mode,'mock')
  assert.equal(observed,3085)
  assert.equal(methods.total,3085)
  assert.equal(f.count('orders'),0)
  assert.equal(f.count('mock_provider'),0)
})

test('Gelijktijdige starts, retour, status en dubbele webhooks boeken één proefbetaling',async t=>{
  const f=fixture(t)
  const body=request()
  let creations=0
  f.provider.create=async expected=>{ creations++; return f.mock.create(expected) }
  const started=await Promise.all(Array.from({length:6},()=>f.action('start',body)))
  const {id,checkout,status}=started[0]
  assert.equal(status,'open')
  assert.ok(started.every(order=>order.id===id && order.checkout===checkout))
  assert.equal(creations,1)
  const {attempt,payment}=f.row(id)
  assert.equal(checkout, origin+'/mock/'+payment)
  await assert.rejects(f.action('start',request()),{status:409})
  await assert.rejects(f.action('new',{id}),{status:409})
  f.mock.decide(payment,'paypal','paid')
  const results=await Promise.all([
    f.checkout.webhook(attempt,payment), f.action('return',{id}),
    f.checkout.webhook(attempt,payment), f.action('status',{id}), f.action('start',body)
  ])
  for (const result of results) {
    assert.equal(result.status,'paid')
    assert.equal(result.method,'paypal')
    assert.equal(result.checkout,null)
    assert.equal(result.webhookSeen,true)
    assert.equal(result.verifiedBy,'webhook')
  }
  assert.equal(f.count('orders'),1)
  assert.equal(f.count('mock_provider'),1)
  assert.equal(f.count("transitions WHERE order_id=? AND state='paid'",id),1)
})

test('Andere gast, gewijzigde retour en verkeerde webhook kunnen de status niet bepalen',async t=>{
  const f=fixture(t)
  const {id}=await f.action('start',request())
  const {attempt,payment}=f.row(id)
  const stranger=randomUUID()
  assert.equal((await f.action('setup',{},stranger)).order,null)
  for(const name of ['return','status','new']) {
    await assert.rejects(f.action(name,{id},stranger),{status:404})
    await assert.rejects(f.action(name,{id},'geen-sessie'),{status:403})
  }
  assert.throws(()=>f.checkout.mockOrder(stranger,payment),{status:404})
  await assert.rejects(f.action('return',{id,status:'paid'}),{status:400})
  let reads=0
  f.provider.read=expected=>{reads++;return f.mock.read(expected)}
  await assert.rejects(f.checkout.webhook(attempt,'tr_andere'),{status:404})
  await assert.rejects(f.checkout.webhook(randomUUID(),payment),{status:404})
  assert.equal(reads,0)
  assert.equal((await f.action('return',{id})).status,'open')
  assert.equal((await f.checkout.webhook(attempt,payment)).status,'open')
  assert.equal(reads,2)
  assert.equal(f.count("transitions WHERE state='paid'"),0)
})

test('Een positieve POST is geen bewijs, status komt van de aparte controle',async t=>{
  const f=fixture(t)
  f.provider.create=async expected=>({...await f.mock.create(expected),status:'paid'})
  const created=await f.action('start',request())
  assert.equal(created.status,'open')
  const {attempt,payment}=f.row(created.id)
  f.mock.decide(payment,'creditcard','paid')
  const returned=await f.action('return',{id:created.id})
  assert.equal(returned.status,'paid')
  assert.equal(returned.webhookSeen,false)
  assert.equal(returned.verifiedBy,'return')
  const after=await f.checkout.webhook(attempt,payment)
  assert.equal(after.webhookSeen,true)
  assert.equal(after.verifiedBy,'return')
  assert.equal(f.count("transitions WHERE state='paid'"),1)
})

test('Time-out na POST hergebruikt de poging en bewaart de controlepunten bij tijdelijke leesfouten',async t=>{
  const f=fixture(t)
  const body=request()
  const attempts=[]
  f.provider.create=async expected=>{
    attempts.push(expected.attempt)
    const created=await f.mock.create(expected)
    if(attempts.length===1)throw Error('Fictieve onderbreking')
    return created
  }
  const first=await f.action('start',body)
  assert.equal(first.status,'creating')
  const {attempt}=f.row(first.id)
  const payment=f.db.get('SELECT id FROM mock_provider WHERE attempt=?',attempt).id
  await assert.rejects(f.checkout.webhook(attempt,payment),{status:503})
  const resumed=await f.action('status',{id:first.id})
  assert.equal(resumed.status,'open')
  assert.equal(f.row(first.id).payment,payment)
  assert.deepEqual(attempts,[attempt,attempt])
  f.mock.decide(payment,'ideal','paid')
  f.provider.read=async()=>{throw Error('Fictieve onderbreking')}
  await assert.rejects(f.checkout.webhook(attempt,payment),{status:503})
  assert.equal(f.row(first.id).state,'open')
  f.provider.read=f.mock.read
  assert.equal((await f.checkout.webhook(attempt,payment)).status,'paid')
  assert.equal(f.count('orders'),1)
  assert.equal(f.count('mock_provider'),1)
})

test('Geen nieuwe POST na de veiligheidsmarge voor een onzekere uitkomst',async t=>{
  const f=fixture(t)
  let calls=0
  f.provider.create=async()=>{ calls++;throw Error('Fictieve onderbreking') }
  const {id}=await f.action('start',request())
  f.advance(45*60000)
  assert.equal((await f.action('status',{id})).status,'review')
  await f.checkout.reconcile()
  await assert.rejects(f.action('new',{id}),{status:409})
  assert.equal(calls,1)
})

test('Na herstart herstelt SQLite dezelfde order, gast en betaalpoging zonder nieuwe POST',async t=>{
  const f=fixture(t)
  const body=request()
  const opened=await f.action('start',body)
  const {attempt,payment}=f.row(opened.id)
  f.mock.decide(payment,'bancontact','paid')
  const second=f.reopen()
  assert.deepEqual((await second.action('setup')).order,opened)
  await second.checkout.reconcile()
  const fromPoll=(await second.action('setup')).order
  assert.equal(fromPoll.status,'paid')
  assert.equal(fromPoll.verifiedBy,'poll')
  assert.equal(fromPoll.method,'bancontact')
  assert.equal(fromPoll.webhookSeen,false)
  const third=second.reopen()
  assert.deepEqual(await third.action('start',body),fromPoll)
  assert.equal((await third.checkout.webhook(attempt,payment)).webhookSeen,true)
  assert.equal(third.count('orders'),1)
  assert.equal(third.count('mock_provider'),1)
  assert.equal(third.count("transitions WHERE state='paid'"),1)
})

test('In behandeling en autorisatie zijn geen betaling. Late meldingen draaien de definitieve status niet terug',async t=>{
  const f=fixture(t)
  const {id}=await f.action('start',request())
  const {attempt,payment}=f.row(id)
  for(const status of ['pending','authorized']){
    f.mock.decide(payment,'creditcard',status)
    const current=await f.checkout.webhook(attempt,payment)
    assert.equal(current.status,status)
    assert.equal(current.checkout,null)
    assert.equal(f.count("transitions WHERE state='paid'"),0)
    await assert.rejects(f.action('new',{id}),{status:409})
  }
  const stale=await f.mock.read({paymentId:payment})
  f.provider.read=async()=>({...stale,status:'open'})
  assert.equal((await f.checkout.webhook(attempt,payment)).status,'authorized')
  f.provider.read=f.mock.read
  f.mock.decide(payment,'creditcard','paid')
  assert.equal((await f.checkout.webhook(attempt,payment)).status,'paid')
  f.provider.read=async()=>({...stale,status:'expired'})
  assert.equal((await f.checkout.webhook(attempt,payment)).status,'paid')
  assert.equal(f.count("transitions WHERE state='paid'"),1)
  assert.equal(f.count("transitions WHERE state='conflict'"),1)
})

for (const state of ['failed','canceled','expired']) {
  test(state + ' bewaart de bon. Alleen een expliciete volgende proef krijgt een nieuwe poging',async t=>{
    const f=fixture(t)
    const body=request()
    const {id}=await f.action('start',body)
    const {attempt,payment}=f.row(id)
    f.mock.decide(payment,'ideal',state)
    const ended=await f.action('return',{id})
    assert.equal(ended.status,state)
    assert.equal(ended.checkout,null)
    assert.deepEqual(ended.quote,quote(lines))
    assert.equal((await f.action('start',body)).id,id)
    assert.equal(f.count("transitions WHERE state='paid'"),0)
    await f.action('new',{id})
    await assert.rejects(f.action('start',body),{status:409})
    const next=await f.action('start',request())
    assert.notEqual(next.id,id)
    assert.notEqual(f.row(next.id).attempt,attempt)
    assert.notEqual(f.row(next.id).payment,payment)
    assert.equal((await f.checkout.webhook(attempt,payment)).status,state)
    assert.equal((await f.action('setup')).order.id,next.id)
    assert.equal(f.count('orders WHERE current=1'),1)
  })
}

test('Afwijkende betaalbewijzen en onveilige links gaan naar controle en boeken nooit een betaling',async t=>{
  for (const patch of [
    {id:'tr_other'}, {mode:'live'}, {amount:{currency:'USD',value:'30.85'}},
    {amount:{currency:'EUR',value:'0.01'}}, {metadata:{}}, {checkout:'https://invalid.example/'}
  ]) {
    const f=fixture(t)
    const {id}=await f.action('start',request())
    const {attempt,payment}=f.row(id)
    f.mock.decide(payment,'paypal','paid')
    f.provider.read=async expected=>({...await f.mock.read(expected),...patch})
    await assert.rejects(f.checkout.webhook(attempt,payment),{status:409})
    assert.equal(f.row(id).state,'review')
    assert.equal(f.row(id).checkout,null)
    assert.equal(f.count("transitions WHERE state='paid'"),0)
  }
})
