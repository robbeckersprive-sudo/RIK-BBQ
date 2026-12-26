import type { MedusaContainer } from '@medusajs/framework/types'
import { refundPaymentWorkflow } from '@medusajs/medusa/core-flows'
import type { PoolClient } from 'pg'
import { attempt, type Attempt, stage, uuid } from './ledger'
import { Review } from './catalog'
import { amountInCents, readRefund, refundPayment } from './mollie'

export async function beginRefund(db:PoolClient,a:Attempt,key:unknown,cents:unknown){
  if(!uuid(key)||typeof cents!=='number'||!Number.isSafeInteger(cents)||cents<=0)
    throw new Review('Controleer het bedrag en de restitutiesleutel.')
  const earlier=(await db.query('SELECT attempt,amount FROM rg_refund WHERE id=$1',[key])).rows[0]
  if(earlier) {
    if(earlier.attempt!==a.id||earlier.amount!==cents)throw new Review('Deze restitutiesleutel is al gebruikt.')
    return
  }
  if(!a.payment_id||!a.order_id||a.refund_pending||!['paid','partial_refund'].includes(a.status)||cents>a.total-a.refunded)
    throw new Review('Controleer het betaalde bedrag en eventuele lopende terugbetalingen.')
  await db.query('INSERT INTO rg_refund(id,attempt,amount) VALUES($1,$2,$3)',[key,a.id,cents])
  await stage(db,a,'processing','Terugbetaling wordt gecontroleerd.')
}

// Houd de PSP-opdracht gescheiden van de definitieve boeking in Medusa.
export async function reconcileRefund(scope:MedusaContainer,db:PoolClient,a:Attempt) {
  const {rows:[r]}=await db.query(`SELECT * FROM rg_refund WHERE attempt=$1
    AND status NOT IN ('failed','canceled','refunded')`,[a.id])
  if(!r)return a
  if(!a.external_id||!a.payment_id)throw new Error('Ontbrekende betaalkoppeling')
  if(!r.external_id && Date.now()-r.created_at.getTime()>50*60000){
    await stage(db,a,'review','Uitkomst restitutie onbekend. Controleer bij de provider zonder een tweede opdracht.')
    return attempt(db,a.id)
  }
  const remote=r.external_id ? await readRefund(a.external_id,r.external_id) :
    await refundPayment(a.external_id,r.amount,r.id)
  if(remote.metadata?.refund!==r.id||remote.paymentId!==a.external_id||amountInCents(remote.amount)!==r.amount)
    throw new Error('Onverwachte terugbetaling')
  await db.query('UPDATE rg_refund SET external_id=$2 WHERE id=$1',[r.id,remote.id])
  if(remote.status==='refunded'){
    const token='rookgoed:'+r.id+':'+remote.id
    const saved=(await db.query(`SELECT status FROM refund WHERE payment_id=$1 AND idempotency_key=$2 AND deleted_at IS NULL`,[a.payment_id,token])).rows[0]
    if(saved?.status!=='succeeded'){
      await refundPaymentWorkflow(scope).run({input:{
        payment_id:a.payment_id,amount:r.amount/100,idempotency_key:token,note:'rookgoed. · testterugbetaling'
      }})
    }
  }
  await db.query('UPDATE rg_refund SET status=$2 WHERE id=$1',[r.id,remote.status])
  if(['failed','canceled'].includes(remote.status))await stage(db,a,a.refunded?'partial_refund':'paid','Terugbetaling niet uitgevoerd.')
  return attempt(db,a.id)
}
