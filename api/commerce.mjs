import { randomBytes } from 'node:crypto'

const actions = new Set(['setup','sync','delivery','quote','submit','pay','status'])
const maxBody = 8192
export default async function commerce(req, res) {
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  const send = (status, data) => {
    res.statusCode = status
    return res.end(JSON.stringify(data))
  }
  const { ROOK_CHECKOUT, ROOK_BRIDGE_KEY, MEDUSA_PUBLISHABLE_KEY, MEDUSA_BACKEND_URL, STOREFRONT_URL } = process.env
  if (!['request','pay'].includes(ROOK_CHECKOUT) || process.env.VERCEL_ENV === 'production') return send(404, {})
  if (!ROOK_BRIDGE_KEY || !MEDUSA_PUBLISHABLE_KEY || !MEDUSA_BACKEND_URL || !STOREFRONT_URL) return send(503, {})
  if (req.method !== 'POST') return send(405,{})
  if (req.headers.origin !== STOREFRONT_URL || !/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(403,{})
  let body = req.body
  try {
    if (!body) {
      let raw = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        raw += chunk
        if(raw.length > maxBody) return send(413,{})
      }
      body=JSON.parse(raw)
    }
    if (ROOK_CHECKOUT === 'pay' ? body?.action==='submit' : ['pay','status'].includes(body?.action)) return send(403,{})
    if (!actions.has(body?.action) || JSON.stringify(body).length > maxBody) return send(400,{})
  } catch { return send(400,{}) }
  const cookie = (req.headers.cookie || '').match(/(?:^|;\s*)rg_guest=([a-f0-9]{64})(?:;|$)/)?.[1]
  const guest = cookie || randomBytes(32).toString('hex')
  if (!cookie) res.setHeader('Set-Cookie','rg_guest='+guest+'; Path=/api/commerce; HttpOnly; SameSite=Lax; Max-Age=2592000'+(STOREFRONT_URL.startsWith('https:')?'; Secure':''))
  try {
    const response=await fetch(new URL('/store/rookgoed',MEDUSA_BACKEND_URL),{
      method:'POST', redirect:'error', signal:AbortSignal.timeout(25000),
      headers:{'content-type':'application/json','x-publishable-api-key':MEDUSA_PUBLISHABLE_KEY,
        'x-rook-bridge':ROOK_BRIDGE_KEY,'x-rook-guest':guest},
      body:JSON.stringify(body)
    })
    const data=await response.json()
    if(response.ok || (response.status < 500 && data.rookgoed===true)) return send(response.status,data)
    console.error('Medusa-status',response.status)
  } catch (e) { console.error('Medusa-verbinding',e.name) }
  return send(503,{code:'RETRY',error:'We kunnen de keuken nu niet bereiken. Probeer het nog eens.'})
}
