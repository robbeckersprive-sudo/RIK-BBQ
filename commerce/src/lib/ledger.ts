import { Pool, type PoolClient } from 'pg'
import { Review } from './catalog'

export const pool = new Pool({connectionString:process.env.DATABASE_URL,max:8,idleTimeoutMillis:10000})
export const mode = process.env.ROOK_PAY_MODE || ''
export const enabled = process.env.ROOK_TEST_MODE==='true' && process.env.VERCEL_ENV!=='production'
  && ['simulator','mollie-test'].includes(mode)
export const simulator=mode==='simulator'
export const ended=['canceled','failed','expired']
export const active=['processing','open','pending','authorized','review']
export const uuid=(v:unknown):v is string=>typeof v==='string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v)
export type Attempt={
  id:string,session_id:string,cart_id:string,mode:string,status:string,issue:string|null,
  external_id:string|null,collection_id:string|null,payment_session_id:string|null,
  order_id:string|null,payment_id:string|null,refunded:number,lines:{id:string,qty:number,price:number}[],
  created_at:Date,updated_at:Date,reference:string|null,total:number,shipping:number,
  rev:number,day:string,day_label:string,checkout:string|null,refund_pending:boolean
}
export const selection=`SELECT a.*,q.reference,q.total,q.shipping,q.rev,q.day,q.day_label,
  s.data->>'checkoutUrl' checkout,EXISTS(SELECT 1 FROM rg_refund r WHERE r.attempt=a.id AND
    r.status NOT IN ('failed','canceled','refunded')) refund_pending
  FROM rg_attempt a JOIN rg_request q ON q.id=a.id
  LEFT JOIN payment_session s ON s.id=a.payment_session_id AND s.deleted_at IS NULL `
export async function attempt(db:PoolClient,id:string){
  const row=uuid(id)&&(await db.query<Attempt>(selection+'WHERE a.id=$1 AND a.mode=$2',[id,mode])).rows[0]
  if(!row)throw new Review('Deze betaalpoging is niet gevonden. Controleer je box opnieuw.')
  return row
}
export function show(a:Attempt){
  return {id:a.id,status:a.status,total:a.total,shipping:a.shipping,dayLabel:a.day_label,items:a.lines,
    reference:a.reference||undefined,simulator,refunded:a.refunded,
    checkoutUrl:(a.status==='open'||(simulator&&['pending','authorized'].includes(a.status)))&&a.checkout?a.checkout:undefined}
}
export async function latest(db:PoolClient,session:string) {
  const {rows:[a]}=await db.query<Attempt>(selection+
    'WHERE a.session_id=$1 AND a.mode=$2 ORDER BY a.created_at DESC LIMIT 1',[session,mode])
  return a
}
export async function paymentState(db:PoolClient,session:string){
  if(!enabled)return {}
  const a=await latest(db,session)
  return {simulator,payment:a&&active.includes(a.status)?show(a):undefined,lastPayment:a?show(a):undefined}
}
export async function stage(db:PoolClient,a:Attempt,status:string,reason:string|null=null) {
  await db.query(`UPDATE rg_attempt SET status=$2,issue=$3,updated_at=now(),
    next_check=now()+CASE WHEN $2='processing' THEN interval '12 seconds'
      WHEN $2 IN ('pending','open','authorized') THEN interval '25 seconds'
      WHEN $2='review' THEN interval '15 minutes' ELSE interval '6 hours' END WHERE id=$1`,
    [a.id,status,reason])
}
export async function transaction<T>(db:PoolClient,fn:()=>Promise<T>) {
  await db.query('BEGIN')
  try {const result=await fn();await db.query('COMMIT');return result}
  catch(e){await db.query('ROLLBACK');throw e}
}
// Same lock for the webhook, admin, scheduled recovery and changes to this guest's box.
// Postgres commits each checkpoint even if a subsequent provider request times out.
export async function serial<T>(session:string,fn:(db:PoolClient)=>Promise<T>){
  const db=await pool.connect()
  let release=false
  try {
    await db.query('SELECT pg_advisory_lock(84,hashtext($1))',[session])
    const value=await fn(db)
    return value
  } finally {
    try {await db.query('SELECT pg_advisory_unlock(84,hashtext($1))',[session]);release=true}
    finally {db.release(!release)}
  }
}
