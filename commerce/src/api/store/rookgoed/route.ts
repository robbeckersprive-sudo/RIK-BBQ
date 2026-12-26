import type { MedusaRequest,MedusaResponse } from '@medusajs/framework/http'
import { createHash, timingSafeEqual } from 'node:crypto'
import { execute, type Command } from '../../../lib/checkout'
import { Review } from '../../../lib/catalog'

export async function POST(req:MedusaRequest<Command>,res:MedusaResponse) {
  res.setHeader('Cache-Control','private, no-store')
  const key=Buffer.from(process.env.ROOK_BRIDGE_KEY||'')
  const auth=Buffer.from(req.get('x-rook-bridge')||'')
  const guest=req.get('x-rook-guest')||''
  if(process.env.ROOK_TEST_MODE!=='true'||key.length<32||key.length!==auth.length||
    !timingSafeEqual(key,auth)||!/^[a-f0-9]{64}$/.test(guest))return res.status(403).json({})
  try {
    const session=createHash('sha256').update(guest).digest('hex')
    const result=await execute(req.scope,session,req.body)
    return res.json(result)
  } catch(error) {
    if(error instanceof Review)return res.status(409).json({rookgoed:true,code:'REVIEW',error:error.message})
    throw error
  }
}
