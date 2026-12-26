import { createHash, randomUUID } from 'node:crypto'
import catalog from '../../public/catalog.js'
import { verifyPayment } from './provider.mjs'

export const products = catalog.products.map(({id,name,price,weight})=>({id,name,price,weight}))
export const shipping = 695 // Uitsluitend een fictief bedrag voor deze proef.
export const terminal = ['paid','failed','expired','canceled']
export const stages = ['creating','open','pending','authorized']
const digest = value => createHash('sha256').update(value).digest('hex')
export const uuid = value => typeof value==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)
export class Problem extends Error {
  constructor(status,message){super(message);this.status=status}
}
export function check(value,message='Controleer je proefbox.',status=400) {
  if (!value) throw new Problem(status,message)
}
export function exact(data,fields){
  check(data && typeof data==='object' && !Array.isArray(data) && Object.keys(data).length===fields.length &&
    fields.every(field=>Object.hasOwn(data,field)))
}

export function quote(lines) {
  check(Array.isArray(lines) && lines.length>0 && lines.length<=products.length)
  const counts=new Map()
  for (const line of lines) {
    exact(line,['id','qty'])
    check(products.some(p=>p.id===line.id) && !counts.has(line.id) &&
      Number.isSafeInteger(line.qty) && line.qty>=1 && line.qty<=5)
    counts.set(line.id,line.qty)
  }
  const items=products.filter(p=>counts.has(p.id)).map(p=>({...p,qty:counts.get(p.id)}))
  const subtotal=items.reduce((sum,p)=>sum+p.price*p.qty,0)
  const total=subtotal+shipping
  check(Number.isSafeInteger(total) && total>0)
  return {items,subtotal,shipping,total,fingerprint:digest(JSON.stringify([items,shipping,'EUR']))}
}

export function view(row){
  if (!row) return null
  return {id:row.id,reference:'TEST-'+row.id.slice(0,8).toUpperCase(),quote:JSON.parse(row.quote),
    status:row.state,paymentId:row.payment,method:row.method,checkout:row.state==='open'?row.checkout:null,
    verifiedBy:row.verified,webhookSeen:!!row.webhook}
}

export function createCheckout(db,provider,origin,clock=Date.now) {
  if (db.mode!==provider.mode || !['mock','mollie-test'].includes(provider.mode)) throw new Error('Controleer de scheiding van testorders.')
  const mock = provider.mode==='mock'
  const queue=new Map()
  // Na een proceswissel is de oorspronkelijke testsleutel niet meer vast te stellen.
  // Een onzekere POST zonder opgeslagen provider-ID wordt dan niet herhaald.
  const startedHere=new Set()
  const byId=id=>db.get('SELECT * FROM orders WHERE id=?',id)
  const current=owner=>db.get('SELECT * FROM orders WHERE owner=? AND current=1',owner)
  const owned=(owner,id)=>{
    check(uuid(id))
    const row=byId(id)
    check(row && row.owner===owner,'Open de proef in dezelfde browser als je box.',404)
    return row
  }
  function serial(id,fn){
    const previous=queue.get(id) || Promise.resolve()
    const result=previous.catch(()=>{}).then(fn).finally(()=>{
      if(queue.get(id)===result)queue.delete(id)
    })
    queue.set(id,result)
    return result
  }
  function record(id,state,source){
    db.run('INSERT OR IGNORE INTO transitions VALUES(?,?,?,?)',id,state,source,clock())
  }
  function review(id) {
    db.transaction(()=>{
      db.run("UPDATE orders SET state='review',checkout=NULL WHERE id=? AND state!='paid'",id)
      record(id,'review','controle')
    })
    startedHere.delete(id)
    return view(byId(id))
  }
  function validate(payment,expected){
    verifyPayment(payment,expected,provider.mode)
    if (mock && payment.checkout!=null && payment.checkout!==origin+'/mock/'+payment.id)
      throw Object.assign(new Error('Ongeldige proeflink.'),{code:'MISMATCH'})
  }
  function commit(row,payment,source){
    return db.transaction(()=>{
      const now=byId(row.id)
      const before=now.state
      const after=payment.status
      if(terminal.includes(before) && after===before && now.method && payment.method && now.method!==payment.method) {
        record(row.id,'conflict',source)
        return view(now)
      }
      // Laat een oude waarneming nooit een definitieve uitkomst terugdraaien.
      if (before==='review' || (terminal.includes(before) && after!==before) ||
        (stages.includes(after) && stages.indexOf(after)<stages.indexOf(before))) {
        if (terminal.includes(after) && before!==after) record(row.id,'conflict',source)
        return view(now)
      }
      const checkout=after==='open'?(payment.checkout || now.checkout):null
      db.run(`UPDATE orders SET state=?, method=coalesce(?,method), checkout=?,
        verified=CASE WHEN state=? AND verified IS NOT NULL THEN verified ELSE ? END,
        webhook=max(webhook,?) WHERE id=?`,after,payment.method??null,checkout,after,source,
        source==='webhook'?1:0,row.id)
      record(row.id,after,source)
      return view(byId(row.id))
    })
  }
  async function synchronize(id,source) {
    const row=byId(id)
    if(row.state==='review') return view(row)
    if(source!=='webhook' && terminal.includes(row.state))return view(row)
    const expected={orderId:id,attempt:row.attempt,total:JSON.parse(row.quote).total}
    try {
      if (!row.payment) {
        const age=clock()-row.created
        if ((!mock && !startedHere.has(id)) || age<0 || age>=45*60000) return review(id)
        const created=await provider.create(expected)
        validate(created,expected)
        if (db.get('SELECT id FROM orders WHERE payment=? AND id<>?',created.id,id))return review(id)
        // Duurzame koppeling vóór de eerste statuscontrole. Een POST is nooit betaalbewijs.
        db.run('UPDATE orders SET payment=?,checkout=? WHERE id=? AND payment IS NULL',
          created.id,created.checkout??null,id)
        startedHere.delete(id)
        row.payment=byId(id).payment
        if (row.payment!==created.id) return review(id)
      }
      expected.paymentId=row.payment
      const result=await provider.read(expected)
      validate(result,expected)
      return commit(row,result,source)
    } catch (error) {
      if (error?.code==='MISMATCH') {
        const state=review(id)
        if(source==='webhook')throw new Problem(409,'De proefbetaling wijkt af.')
        return state
      }
      if(source==='start')return view(byId(id))
      throw new Problem(503,'De betaalstatus is nog onzeker. Controleer dezelfde proef opnieuw.')
    }
  }
  async function action(name,body,session){
    check(uuid(session),'Open de proefwinkel opnieuw en sta cookies toe.',403)
    const owner=digest(session)
    if(name==='setup'){
      exact(body,[])
      return {mode:provider.mode,products,shipping,order:view(current(owner))}
    }
    if(name==='quote'||name==='methods'){
      exact(body,['items'])
      const q=quote(body.items)
      if(name==='quote')return q
      return {mode:provider.mode,methods:await provider.methods(q.total),total:q.total}
    }
    if(name==='start'){
      exact(body,['items','fingerprint','requestId'])
      const q=quote(body.items)
      check(uuid(body.requestId))
      check(q.fingerprint===body.fingerprint,'De bon is gewijzigd. Controleer de bedragen opnieuw.',409)
      const row=db.transaction(()=>{
        const saved=db.get('SELECT * FROM orders WHERE owner=? AND request=?',owner,body.requestId)
        if (saved) {
          check(saved.current && saved.quote===JSON.stringify(q),'Deze proef is al gestart. Vernieuw het overzicht.',409)
          return saved
        }
        check(!current(owner),'Er staat al een proef klaar. Vernieuw het overzicht.',409)
        const id=randomUUID()
        db.run(`INSERT INTO orders(id,attempt,owner,request,quote,created,state)
          VALUES(?,?,?,?,?,?,'creating')`,id,randomUUID(),owner,body.requestId,JSON.stringify(q),clock())
        record(id,'creating','start')
        startedHere.add(id)
        return byId(id)
      })
      return serial(row.id,()=>synchronize(row.id,'start'))
    }
    exact(body,['id'])
    const row=owned(owner,body.id)
    check(row.current,'Deze proef is afgesloten. Open je huidige box.',409)
    if(name==='new'){
      check(terminal.includes(row.state),'Wacht tot de lopende proef is afgerond.',409)
      db.run('UPDATE orders SET current=0 WHERE id=?',row.id)
      return {ok:true}
    }
    check(['status','return'].includes(name),'Onbekende route.',404)
    return serial(row.id,()=>synchronize(row.id,name==='return'?'return':'poll'))
  }
  async function webhook(attempt,paymentId){
    const order=db.get('SELECT id,payment FROM orders WHERE attempt=?',attempt)
    check(order,'Onbekende poging.',404)
    check(order.payment,'Probeer de melding later opnieuw.',503)
    check(order.payment===paymentId,'Onbekende betaling.',404)
    return serial(order.id,()=>synchronize(order.id,'webhook'))
  }
  async function reconcile(){
    const due=db.rows("SELECT id FROM orders WHERE state IN ('creating','open','pending','authorized')")
    for (const {id} of due) {
      if (queue.has(id))continue
      try { await serial(id,()=>synchronize(id,'poll')) } catch { /* Volgende controle herneemt dezelfde poging. */ }
    }
  }
  function mockOrder(session,id){
    check(mock && uuid(session),'Niet beschikbaar.',404)
    const row=db.get('SELECT * FROM orders WHERE payment=? AND owner=? AND current=1',id,digest(session))
    check(row,'Deze proef hoort niet bij deze sessie.',404)
    return row
  }
  return {action,webhook,reconcile,mockOrder}
}
