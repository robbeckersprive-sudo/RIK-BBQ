import { randomUUID } from 'node:crypto'
import { check } from './checkout.mjs'

const methods = {ideal:'iDEAL',paypal:'PayPal',creditcard:'Kaart',bancontact:'Bancontact'}
const outcomes = {paid:'Geslaagd',failed:'Mislukt',canceled:'Geannuleerd',expired:'Verlopen',
  pending:'In behandeling',authorized:'Geautoriseerd',open:'Terug zonder keuze'}

export function createMock(db,origin) {
  if (db.mode!=='mock')throw new Error('Gebruik aparte proefopslag.')
  function get(id) {
    const row=db.get('SELECT document FROM mock_provider WHERE id=?',id)
    check(row,'Onbekende mockbetaling.',404)
    return JSON.parse(row.document)
  }
  return {
    mode:'mock',
    async methods(){return Object.keys(methods)},
    paymentFor(id){
      return db.get('SELECT payment FROM orders WHERE id=?',id)?.payment
    },
    async create({orderId,attempt,total}) {
      const existing=db.get('SELECT id FROM mock_provider WHERE attempt=?',attempt)
      if(existing)return get(existing.id)
      const id='tr_'+randomUUID().replaceAll('-','')
      const result={id,mode:'test',status:'open',method:null,metadata:{orderId,attempt},
        amount:{currency:'EUR',value:(total/100).toFixed(2)},checkout:origin+'/mock/'+id}
      db.run('INSERT INTO mock_provider VALUES(?,?,?)',id,attempt,JSON.stringify(result))
      return result
    },
    async read({paymentId}){return get(paymentId)},
    decide(id,method,status){
      const p=get(id)
      check(Object.hasOwn(methods,method)&&Object.hasOwn(outcomes,status))
      check(['open','pending','authorized'].includes(p.status),'Deze proef is al afgerond.',409)
      check(p.status==='open'||(method===p.method && status!=='open' &&
        !(p.status==='authorized'&&status==='pending')),'Kies dezelfde proefmethode en een volgende status.',409)
      p.status=status
      p.method=status==='open'?null:method
      if(status!=='open') p.checkout=null
      db.run('UPDATE mock_provider SET document=? WHERE id=?',JSON.stringify(p),id)
      return p
    },
    page(id) {
      const payment=get(id)
      const options=(set,selected)=>Object.entries(set).filter(([key])=>!selected||key===selected)
        .map(([key,label])=>'<option value="'+key+'">'+label+'</option>').join('')
      return `<!doctype html><html lang="nl"><meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <title>Lokale simulatie · rookgoed.</title><link rel="stylesheet" href="/mock.css">
        <main><img src="/assets/rookgoed-room.svg" alt="rookgoed.">
        <p class="label">LOKALE MOCK · GEEN MOLLIE</p>
        <h1>Test je terugkeer.</h1><p>Geen geld of betaalgegevens. Kies zelf wat de fictieve betaalpagina moet teruggeven.</p>
        <form method="post" action="/mock/${id}">
        <div>Testtotaal <strong>€ ${payment.amount.value.replace('.',',')}</strong></div>
        <label>Gesimuleerde methode<select name="method">${options(methods,payment.method)}</select></label>
        <label>Uitkomst<select name="status">${options(Object.fromEntries(Object.entries(outcomes).filter(([key])=>
          payment.status==='open'||!['open','pending','authorized'].includes(key))))}</select></label>
        <label>Volgorde<select name="delivery"><option value="before">Eerst melding, dan terug</option>
        <option value="after">Eerst terug, melding na 3 seconden</option>
        <option value="none">Zonder melding</option></select></label>
        <button type="submit">Simuleer en ga terug →</button></form>
        <p>Deze methoden zijn voorbeelden. Hun beschikbaarheid bij Mollie is nog niet gecontroleerd.</p></main></html>`
    }
  }
}
