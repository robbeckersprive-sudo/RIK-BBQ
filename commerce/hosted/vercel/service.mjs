import {createHash,randomUUID} from 'node:crypto'
import {check,exact,Problem,products,quote,shipping,stages,terminal,uuid,view} from '../checkout.mjs'
import {verifyPayment} from '../provider.mjs'

// Elke aanroep kan op een andere instantie draaien. Reserveer de poging vóór de
// provider-POST. Wacht nooit onder een databaseslot op het antwoord van Mollie.
export function service(db,provider,clock=Date.now) {
  if (db.mode!=='mollie-test'||provider.mode!==db.mode) throw Error('Onjuiste proefmodus.')
  const transaction=fn=>db.transaction(fn)
  const expected=row=>({orderId:row.id,attempt:row.attempt,total:JSON.parse(row.quote).total,paymentId:row.payment})
  const save=async(tx,row,source)=>{
    const saved=await tx.update(row)
    await tx.record(row.id,row.state,source,clock())
    return view(saved)
  }
  async function review(row) {
    return transaction(async tx=>{
      const now=await tx.byId(row.id)
      if (terminal.includes(now.state)||now.payment!==row.payment) return view(now)
      return save(tx,{...now,state:'review',checkout:null},'controle')
    })
  }
  async function confirm(row,source,paymentId=row.payment){
    if (!paymentId) {
      // Nooit een onzekere POST vanaf een tweede instantie herhalen.
      return clock()-row.created<900000 ? view(row) : review(row)
    }
    if (row.state==='review') {
      check(source!=='webhook','Controle nodig.',409)
      return view(row)
    }
    if (terminal.includes(row.state) && source!=='webhook') return view(row)
    const match={...expected(row),paymentId}
    let payment
    try {
      payment=verifyPayment(await provider.read(match),match,provider.mode)
    } catch (error) {
      if(error.code!=='MISMATCH') throw new Problem(503,'Controleer dezelfde proef opnieuw.')
      // Een onbekende melding mag nooit een nog niet gekoppelde poging blokkeren.
      if(row.payment) {
        const saved=await review(row)
        if(source!=='webhook') return saved
      }
      throw new Problem(409,'Afwijkende proefbetaling.')
    }
    return transaction(async tx=>{
      const now=await tx.byId(row.id)
      const before=now.state, after=payment.status
      check(!now.payment||now.payment===payment.id,'Onbekende betaling.',409)
      if(!now.payment) check(!await tx.byPayment(payment.id),'Onbekende betaling.',409)
      if (before==='review'||(terminal.includes(before) && (before!==after ||
        (now.method && payment.method && now.method!==payment.method))) ||
        (stages.includes(after)&&stages.indexOf(after)<stages.indexOf(before))) {
        if (terminal.includes(after)) await tx.record(row.id,'conflict',source,clock())
        return view(now)
      }
      return save(tx,{...now,state:after,payment:payment.id,
        method:payment.method??now.method,checkout:after==='open'?(payment.checkout||now.checkout):null,
        verified:before===after&&now.verified?now.verified:source,
        webhook:source==='webhook'?1:now.webhook},source)
    })
  }
  async function start(owner,body) {
    exact(body,['items','fingerprint','requestId'])
    const q=quote(body.items)
    check(uuid(body.requestId))
    check(q.fingerprint===body.fingerprint,'Controleer de gewijzigde bon opnieuw.',409)
    const {row,first}=await transaction(async tx=>{
      const saved=await tx.byRequest(owner,body.requestId)
      if(saved){
        check(saved.current&&saved.quote===JSON.stringify(q),'Vernieuw het overzicht.',409)
        return {row:saved,first:false}
      }
      check(!await tx.current(owner),'Er staat al een proef klaar.',409)
      const row=await tx.insert({id:randomUUID(),attempt:randomUUID(),owner,
        request:body.requestId,quote:JSON.stringify(q),created:clock()})
      await tx.record(row.id,'creating','start',row.created)
      return {row,first:true}
    })
    if (!first) return confirm(row,'poll')
    let created
    try {
      const match=expected(row)
      created=verifyPayment(await provider.create(match),match,provider.mode)
    } catch (error) {
      return error.code==='MISMATCH'?review(row):view(row)
    }
    const linked=await transaction(async tx=>{
      const now=await tx.byId(row.id)
      if (now.payment) {
        check(now.payment===created.id,'Controle nodig.',409)
        return now
      }
      check(!await tx.byPayment(created.id),'Controle nodig.',409)
      return tx.update({...now,payment:created.id,checkout:created.checkout})
    })
    return confirm(linked,'start')
  }
  async function action(name,body,guest){
    check(uuid(guest),'Sta cookies toe en herlaad de proef.',403)
    const owner=createHash('sha256').update(guest).digest('hex')
    if(name==='setup'){
      exact(body,[])
      return {mode:provider.mode,products,shipping,order:view(await transaction(tx=>tx.current(owner)))}
    }
    if(name==='quote'||name==='methods'){
      exact(body,['items'])
      const q=quote(body.items)
      if(name==='quote')return q
      return {mode:provider.mode,methods:await provider.methods(q.total),total:q.total}
    }
    if(name==='start')return start(owner,body)
    check(['new','status','return'].includes(name),'Onbekende actie.',404)
    exact(body,['id'])
    check(uuid(body.id))
    const row=await transaction(async tx=>{
      const current=await tx.current(owner)
      check(current&&current.id===body.id,'Gebruik dezelfde browser en de huidige proef.',404)
      if(name==='new'){
        check(terminal.includes(current.state),'Deze poging loopt nog.',409)
        await tx.update({...current,current:0})
      }
      return current
    })
    if(name==='new')return {ok:true}
    return confirm(row,name==='return'?'return':'poll')
  }
  async function webhook(attempt,id) {
    check(uuid(attempt)&&/^tr_[a-zA-Z0-9_-]{1,96}$/.test(id))
    const row=await transaction(tx=>tx.byAttempt(attempt))
    check(row&&(!row.payment||row.payment===id),'Onbekende betaling.',404)
    // Een vroege webhook kan de koppeling herstellen na een afgebroken POST.
    // Zelfs dan moeten ID, testmodus, metadata, valuta en bedrag alle overeenkomen.
    await confirm(row,'webhook',id)
  }
  return {action,webhook}
}
