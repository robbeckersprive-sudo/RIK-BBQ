import type { MedusaContainer } from '@medusajs/framework/types'
import { ContainerRegistrationKeys } from '@medusajs/framework/utils'
import {
  createPaymentCollectionForCartWorkflow, createPaymentSessionsWorkflow, updateCartWorkflow,
  completeCartWorkflow, capturePaymentWorkflow
} from '@medusajs/medusa/core-flows'
import type { PoolClient } from 'pg'
import { cents, currentCart, Review } from './catalog'
import { amountInCents, readPayment } from './mollie'
import {
  type Attempt, active, ended, enabled, mode, simulator, pool, selection, attempt, latest, show,
  stage, serial, transaction, uuid
} from './ledger'
import { beginRefund, reconcileRefund } from './money-back'

const provider='pp_mollie_rookgoed'
const uncertain='De uitkomst is nog onzeker. De server controleert opnieuw.'
class Mismatch extends Error {}
function verify(ok:unknown,reason:string):asserts ok {if(!ok)throw new Mismatch(reason)}

async function attach(scope:MedusaContainer,db:PoolClient,a:Attempt) {
  // Herneem vanaf het laatste duurzame controlepunt. Vergelijk ook de ingebouwde Medusa-koppelingen
  // voor het geval het proces tussen een Medusa-workflow en ons controlepunt is weggevallen.
  const link=(await db.query('SELECT payment_collection_id FROM cart_payment_collection WHERE cart_id=$1 AND deleted_at IS NULL',[a.cart_id])).rows[0]
  let collection:string=link?.payment_collection_id
  if(!collection){
    verify(!a.collection_id,'De betaalcollectie ontbreekt.')
    await updateCartWorkflow(scope).run({input:{id:a.cart_id,metadata:{
      rookgoed_payment:a.id,voorkeursdag:a.day,omgeving:simulator?'Simulator':'Mollie-test'
    }}})
    const cart=await currentCart(scope,a.cart_id)
    verify(cart.total===a.total&&cart.shipping===a.shipping,'Controleer het eindbedrag van de winkelwagen.')
    const {result}=await createPaymentCollectionForCartWorkflow(scope).run({input:{cart_id:a.cart_id}})
    collection=result.id
  }
  verify(!a.collection_id||a.collection_id===collection,'De betaalcollectie wijkt af.')
  await db.query('UPDATE rg_attempt SET collection_id=$2 WHERE id=$1',[a.id,collection])
  const pc=(await db.query('SELECT amount,currency_code FROM payment_collection WHERE id=$1 AND deleted_at IS NULL',[collection])).rows[0]
  verify(pc?.currency_code==='eur'&&cents(pc.amount)===a.total,'De valuta of het te betalen bedrag wijkt af.')
  const {rows:sessions}=await db.query(`SELECT id,data,amount,provider_id,currency_code FROM payment_session
    WHERE payment_collection_id=$1 AND deleted_at IS NULL`,[collection])
  verify(sessions.length<=1,'Meerdere betaalsessies gevonden.')
  let session=sessions[0]
  if(!session) {
    // De provider onthoudt een idempotentiesleutel een uur. Laat ruim marge bij onzekere uitkomst.
    verify(Date.now()-a.created_at.getTime()<50*60000,'Onbekende uitkomst buiten de herhaaltermijn. Controleer bij de provider.')
    const {result}=await createPaymentSessionsWorkflow(scope).run({input:{
      payment_collection_id:collection,provider_id:provider,data:{attempt:a.id}
    }})
    session=result
  }
  verify(session.provider_id===provider&&session.currency_code==='eur'&&cents(session.amount)===a.total&&
    session.data?.attempt===a.id&&session.data?.paymentId&&session.data?.session_id===session.id,
    'De sessie of provider wijkt af.')
  await db.query(`UPDATE rg_attempt SET payment_session_id=$2,external_id=$3 WHERE id=$1`,
    [a.id,session.id,session.data.paymentId])
  return attempt(db,a.id)
}

async function finish(scope:MedusaContainer,db:PoolClient,a:Attempt) {
  let order=(await db.query('SELECT order_id FROM order_cart WHERE cart_id=$1 AND deleted_at IS NULL',[a.cart_id])).rows[0]?.order_id
  if(!order) {
    const current=await currentCart(scope,a.cart_id)
    verify(current.total===a.total&&current.shipping===a.shipping,'De betaalde bon wijkt af van de winkelwagen.')
    const {result}=await completeCartWorkflow(scope).run({input:{id:a.cart_id}})
    order=result.id
  }
  const {rows:[pay]}=await db.query(`SELECT p.id,p.captured_at,p.currency_code,p.amount,p.provider_id,p.data
    FROM payment p JOIN order_payment_collection l ON l.payment_collection_id=p.payment_collection_id
    WHERE l.order_id=$1 AND p.payment_session_id=$2 AND p.payment_collection_id=$3
    AND p.deleted_at IS NULL AND p.canceled_at IS NULL AND l.deleted_at IS NULL`,[order,a.payment_session_id,a.collection_id])
  verify(pay&&pay.provider_id===provider&&pay.currency_code==='eur'&&cents(pay.amount)===a.total&&
    pay.data?.paymentId===a.external_id,'De betaling is niet eenduidig gekoppeld aan de order.')
  const {data:[saved]}=await scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity:'order',filters:{id:order},fields:['id','display_id','total','currency_code','metadata','status']
  })
  verify(saved?.status!=='canceled'&&saved?.metadata?.rookgoed_payment===a.id&&saved.currency_code==='eur'&&
    cents(saved.total)===a.total,'Controleer orderstatus, referentie en eindbedrag.')
  // De provider heeft al geïnd. De capture-workflow controleert opnieuw en boekt alleen lokaal.
  if(!pay.captured_at)await capturePaymentWorkflow(scope).run({input:{payment_id:pay.id}})
  const {rows:[pc]}=await db.query('SELECT captured_amount,refunded_amount FROM payment_collection WHERE id=$1',[a.collection_id])
  verify(cents(pc.captured_amount)===a.total&&!Number(pc.refunded_amount),'De boeking is nog niet sluitend.')
  await transaction(db,async()=>{
    const ref='RG-'+saved.display_id
    await db.query('UPDATE rg_request SET order_id=$2,reference=$3 WHERE id=$1',[a.id,order,ref])
    await db.query(`UPDATE rg_attempt SET order_id=$2,payment_id=$3 WHERE id=$1`,[a.id,order,pay.id])
    // Alleen de versie die daadwerkelijk is betaald mag verdwijnen.
    await db.query(`UPDATE rg_guest SET rev=rev+1,snapshot='{}',cart_id=NULL,updated_at=now()
      WHERE session_id=$1 AND rev=$2 AND cart_id=$3`,[a.session_id,a.rev,a.cart_id])
    const price=new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'}).format(a.total/100)
    for(const [role,title,body] of [
      ['gast','Je box is besteld.','Je proefbetaling is bevestigd. Je hoort nog of je voorkeursdag lukt.'],
      ['keuken','Betaling gecontroleerd','Open de order in Medusa. Proeforder, niet bereiden of bezorgen.']
    ]) await db.query(`INSERT INTO rg_mail_preview(order_id,audience,subject,body) VALUES($1,$2,$3,$4)
      ON CONFLICT DO NOTHING`,[order,role,ref+' · '+title,body+' Voorkeursdag '+a.day_label+'. Totaal '+price+'.'])
    await stage(db,a,'paid')
  })
}

async function verifyRemote(scope:MedusaContainer,db:PoolClient,a:Attempt) {
  if(!a.external_id)a=await attach(scope,db,a)
  const {rows:[s]}=await db.query(`SELECT s.*,c.cart_id FROM payment_session s
    JOIN cart_payment_collection c ON c.payment_collection_id=s.payment_collection_id
    WHERE s.id=$1 AND s.deleted_at IS NULL AND c.deleted_at IS NULL`,[a.payment_session_id])
  verify(s?.cart_id===a.cart_id&&s.provider_id===provider&&s.payment_collection_id===a.collection_id&&
    s.currency_code==='eur'&&cents(s.amount)===a.total&&s.data?.attempt===a.id&&s.data?.paymentId===a.external_id,
    'Controleer de koppeling met de betaalsessie.')
  const remote=await readPayment(a.external_id!)
  verify(remote.mode==='test'&&remote.id===a.external_id&&remote.metadata.attempt===a.id&&
    amountInCents(remote.amount)===a.total,'De provider meldt een ander bedrag of een andere koppeling.')
  verify(!remote.amountChargedBack||!amountInCents(remote.amountChargedBack),'Terugboeking gemeld. Controleer de order.')
  if(ended.includes(a.status)&&remote.status!==a.status)
    throw new Mismatch('Late statuswijziging na beëindiging. Controleer op een dubbele betaling.')
  if(a.status==='review'&&a.issue?.startsWith('Late statuswijziging na beëindiging'))return
  if(remote.status==='paid'&&!a.order_id){
    // Vergelijk beide tijdstippen in PostgreSQL. JS Date zou de microseconden van deze poging verliezen.
    const newer=await db.query(`SELECT 1 FROM rg_attempt b JOIN rg_attempt original ON original.id=$1
      WHERE b.session_id=original.session_id AND b.id<>original.id AND b.created_at>original.created_at LIMIT 1`,[a.id])
    verify(!newer.rowCount,'Late statuswijziging na een nieuwe poging. Controleer bij de provider.')
  }
  if(remote.status!=='paid') {
    verify(!a.order_id,'De status van een bestaande order wijkt af.')
    await stage(db,a,remote.status)
    return
  }
  if(a.refund_pending){
    a=await reconcileRefund(scope,db,a)
    if(a.status==='review'||a.refund_pending)return
  }
  const refunded=(await db.query(`SELECT coalesce(sum(amount),0)::int AS total FROM rg_refund
    WHERE attempt=$1 AND status='refunded'`,[a.id])).rows[0].total
  const refreshed=refunded!==a.refunded?await readPayment(a.external_id!):remote
  verify((refreshed.amountRefunded?amountInCents(refreshed.amountRefunded):0)===refunded,
    'De provider meldt een afwijkende terugbetaling.')
  if(a.order_id){
    const order=(await db.query('SELECT status FROM "order" WHERE id=$1 AND deleted_at IS NULL',[a.order_id])).rows[0]
    verify(order&&order.status!=='canceled','Deze order is geannuleerd. Controleer de terugbetaling.')
    const {rows:[pc]}=await db.query('SELECT captured_amount,refunded_amount FROM payment_collection WHERE id=$1',[a.collection_id])
    verify(cents(pc.captured_amount)===a.total&&cents(pc.refunded_amount||0)===refunded,'Controleer de betaalboekingen.')
    await db.query('UPDATE rg_attempt SET refunded=$2 WHERE id=$1',[a.id,refunded])
    await stage(db,a,refunded===a.total?'refunded':refunded?'partial_refund':'paid',
      a.issue==='Terugbetaling niet uitgevoerd.'?a.issue:null)
    return
  }
  verify(!refunded,'Een terugbetaalde poging kan niet worden vrijgegeven.')
  await finish(scope,db,a)
}

async function reconcile(scope:MedusaContainer,db:PoolClient,a:Attempt){
  try {await verifyRemote(scope,db,a)}
  catch(e) {
    // Stuur geen providerbody, klantgegevens of sleutels naar de log of het winkelvenster.
    const msg=e instanceof Error?e.message:''
    const mismatch=e instanceof Mismatch||/Onverwacht antwoord|Onverwachte terugbetaling|valuta of/.test(msg)
    const issue=mismatch?msg:uncertain
    if(!mismatch)console.warn('Betaalcontrole uitgesteld',a.id,e instanceof Error?e.name:'Error')
    if(a.status==='review'&&!mismatch)return attempt(db,a.id)
    if(!mismatch&&ended.includes(a.status))return attempt(db,a.id)
    await stage(db,a,mismatch?'review':a.order_id&&!a.refund_pending?'review':'processing',issue)
  }
  return attempt(db,a.id)
}

export async function payCommand(scope:MedusaContainer,session:string,action:string,id:string|undefined,
  reserve:(db:PoolClient)=>Promise<unknown>){
  if(!uuid(id))throw new Review('Controleer je betaalpoging opnieuw.')
  return serial(session,async db=>{
    const row=(await db.query<Attempt>(selection+'WHERE a.id=$1 AND a.session_id=$2 AND a.mode=$3',[id,session,mode])).rows[0]
    if(action==='status'){
      if(!row)throw new Review('Deze betaalpoging is niet gevonden. Controleer je box opnieuw.')
      // De terugkeer van de browser is geen betaalbewijs. Webhook en worker doen de verwerking.
      return show(row)
    }
    if(row)return show(row)
    const previous=await latest(db,session)
    if(previous){
      if(previous.status==='review')return show(previous)
      if(active.includes(previous.status)||ended.includes(previous.status)){
        const checked=await reconcile(scope,db,previous)
        if(!ended.includes(checked.status))return show(checked)
      }
    }
    if(mode==='mollie-test' && process.env.ROOK_LOCAL_PANEL==='1' &&
      !(await (globalThis as any)[Symbol.for('rookgoed.idealReady')]?.())) {
      throw new Review('De iDEAL-test is nog niet verbonden. Controleer het lokale paneel en probeer opnieuw.')
    }
    await transaction(db,()=>reserve(db))
    return show(await reconcile(scope,db,await attempt(db,id)))
  })
}

export async function recheck(scope:MedusaContainer,id:string,refund?:{key:unknown,cents:unknown}){
  if(!enabled||!uuid(id))throw new Review('Ongeldige betaalpoging.')
  const {rows:[owner]}=await pool.query('SELECT session_id FROM rg_attempt WHERE id=$1 AND mode=$2',[id,mode])
  if(!owner)throw new Review('Onbekende betaalpoging.')
  return serial(owner.session_id,async db=>{
    let a=await attempt(db,id)
    if(refund){
      a=await reconcile(scope,db,a)
      await beginRefund(db,a,refund.key,refund.cents)
      a=await attempt(db,id)
    }
    return reconcile(scope,db,a)
  })
}

export async function webhook(scope:MedusaContainer,id:string) {
  if(!enabled||!/^tr_[a-zA-Z0-9_-]{1,96}$/.test(id))return
  const {rows:[row]}=await pool.query('SELECT id FROM rg_attempt WHERE external_id=$1 AND mode=$2',[id,mode])
  if(row)await recheck(scope,row.id)
}
export async function recover(scope:MedusaContainer) {
  if(!enabled)return
  const {rows}=await pool.query(`SELECT id FROM rg_attempt WHERE mode=$1 AND next_check<=now()
    AND (status IN ('processing','open','pending','authorized') OR
      (status IN ('paid','partial_refund') AND created_at>now()-interval '30 days'))
    ORDER BY next_check LIMIT 20`,[mode])
  for(const row of rows)await recheck(scope,row.id).catch(()=>console.warn('Herstel uitgesteld',row.id))
}
export async function adminList() {
  const {rows}=await pool.query<Attempt>(selection+`WHERE a.mode=$1 ORDER BY
    (a.status IN ('review','processing')) DESC,a.updated_at DESC LIMIT 100`,[mode])
  return {simulator,attempts:rows.map(a=>({id:a.id,status:a.status,externalId:a.external_id,orderId:a.order_id,
    reference:a.reference,total:a.total,refunded:a.refunded,day:a.day,issue:a.issue,updated:a.updated_at,
    refundPending:a.refund_pending}))}
}
