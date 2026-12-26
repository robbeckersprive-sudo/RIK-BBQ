import type { MedusaRequest,MedusaResponse } from '@medusajs/framework/http'
import { webhook } from '../../../lib/pay'
import { enabled } from '../../../lib/ledger'

export const AUTHENTICATE = false
export async function POST(req:MedusaRequest<{id?:string}>,res:MedusaResponse){
  res.setHeader('Cache-Control','no-store')
  if(!enabled)return res.sendStatus(404)
  if(!req.is('application/x-www-form-urlencoded') || typeof req.body?.id!=='string')return res.sendStatus(400)
  // Een klassieke Mollie-webhook is een signaal. Vertrouw alleen de opnieuw opgehaalde betaling.
  await webhook(req.scope,req.body.id)
  return res.status(200).send('OK')
}
