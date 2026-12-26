import type { AuthenticatedMedusaRequest,MedusaResponse } from '@medusajs/framework/http'
import { enabled } from '../../../lib/ledger'
import { Review } from '../../../lib/catalog'
import { adminList, recheck } from '../../../lib/pay'

export async function GET(req:AuthenticatedMedusaRequest,res:MedusaResponse){
  res.setHeader('Cache-Control','private, no-store')
  if(!enabled||!req.auth_context?.actor_id)return res.sendStatus(403)
  return res.json(await adminList())
}
export async function POST(req:AuthenticatedMedusaRequest<{id:string,action:string,key?:string,cents?:number}>,res:MedusaResponse){
  res.setHeader('Cache-Control','private, no-store')
  if(!enabled||!req.auth_context?.actor_id||req.get('origin')!==process.env.MEDUSA_BACKEND_URL||!req.is('application/json'))return res.sendStatus(403)
  const {id,action,key,cents}=req.body
  if(!['retry','refund'].includes(action))return res.sendStatus(400)
  try {
    await recheck(req.scope,id,action==='refund'?{key,cents}:undefined)
    return res.json(await adminList())
  }catch(e){
    if(e instanceof Review)return res.status(409).json({error:e.message})
    return res.status(503).json({error:'Controleer de betaalstatus opnieuw.'})
  }
}
