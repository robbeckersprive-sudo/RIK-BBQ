// Alleen als preload van de afgeschermde lokale Medusa-test. Geen opslag van API-sleutels.
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'

const tokenPattern = /^test_[A-Za-z0-9]{20,128}$/
const portal = '127.0.0.1:4497'
const location = 'http://' + portal
const store = 'http://127.0.0.1:4495'
const method = 'https://api.mollie.com/v2/methods/ideal?locale=nl_NL'
const request = {redirect:'error',cache:'no-store'}

export async function inspectKey(input, send = fetch) {
  if(typeof input !== 'string' || !tokenPattern.test(input))return 'invalid'
  try {
    const res = await send(method, {...request, signal:AbortSignal.timeout(7000),
      headers:{Accept:'application/json',Authorization:'Bearer '+input}})
    if([400,401].includes(res.status))return 'denied'
    if([403,404].includes(res.status))return 'unavailable'
    if(!res.ok)return 'offline'
    const result = await res.json()
    return result?.id === 'ideal' && !['disabled','pending','rejected'].includes(result.status) ? 'ok' : 'unavailable'
  } catch {return 'offline'}
}

export function createPanel(env, send = fetch, read = readFile) {
  const secret = env.ROOK_WEBHOOK_TOKEN
  if (env.ROOK_TEST_MODE !== 'true' || env.ROOK_PAY_MODE !== 'mollie-test' ||
      env.ROOK_LOCAL_PANEL !== '1' || env.VERCEL_ENV || env.MOLLIE_TEST_API_KEY || env.ROOK_SIM_TOKEN ||
      env.MEDUSA_BACKEND_URL !== 'http://127.0.0.1:9083' || env.STOREFRONT_URL !== store ||
      !/^[a-f0-9]{64}$/.test(secret) || new URL(env.DATABASE_URL).hostname !== '127.0.0.1' ||
      new URL(env.DATABASE_URL).pathname !== '/rookgoed_ideal')throw Error('Controleer de lokale testconfiguratie.')
  let key, routes, probe, checking = false, verified = 0, lastTry = 0, failure = ''
  const csrf = randomBytes(32).toString('hex')
  const config = ()=> key && routes ? {...routes,token:key} : undefined
  async function checkTunnel() {
    try {
      const host = (await read(new URL('.tunnel.private',import.meta.url),'utf8')).trim()
      if(!/^https:\/\/[a-z0-9-]{1,63}\.trycloudflare\.com$/.test(host))throw Error()
      const webhookUrl = host + '/webhooks/mollie/' + secret
      const redirectUrl = host + '/terug/' + secret
      const signal = AbortSignal.timeout(5200)
      const [hook,back] = await Promise.all([
        send(webhookUrl,{...request,signal,method:'POST',body:new URLSearchParams({id:'tr_ROOKProbe'+randomBytes(8).toString('hex')})}),
        send(redirectUrl,{...request,signal,redirect:'manual'})
      ])
      if(hook.status !== 200 || (await hook.text()) !== 'OK' || back.status !== 303 ||
         back.headers.get('location') !== store + '/bestellen?betaling=terug')throw Error()
      routes = {webhookUrl,redirectUrl}
      verified = Date.now()
    } catch { verified = 0 }
    finally { lastTry = Date.now(); probe = null }
  }
  async function refresh() {
    if (Date.now() - lastTry > (verified ? 45000 : 4500)) {
      probe ??= checkTunnel()
      await probe
    }
    return Boolean(verified && key)
  }
  async function info() {
    const ready = await refresh()
    let last = ''
    try {
      const v = (await read(new URL('.last-webhook.private',import.meta.url),'utf8')).trim()
      if(Number.isFinite(Date.parse(v)))last = new Date(v).toISOString()
    } catch {}
    return {ready, connected:!!key, tunnel:!!verified, failure, last}
  }
  const server = createServer({requestTimeout:10000,headersTimeout:5000,maxHeaderSize:4096},async(req,res)=>{
    const nonce = randomBytes(20).toString('hex')
    res.setHeader('Cache-Control','no-store, max-age=0')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('X-Frame-Options','DENY')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
    const answer=(status,data={})=>{res.writeHead(status,{'Content-Type':'application/json'}); res.end(JSON.stringify(data))}
    try {
      if(req.headers.host!==portal || (req.headers.origin && req.headers.origin!==location))return answer(403)
      if(req.method==='GET'){
        if(req.url==='/ready')return answer(200,{ready:await refresh()})
        if(req.url==='/state' && req.headers['x-rook-panel']===csrf)return answer(200,await info())
        if(req.url==='/'){
          const page = await readFile(new URL('test-connect.html',import.meta.url),'utf8')
          res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
          return res.end(page.replaceAll('NONCE_VALUE',nonce).replace('PANEL_TOKEN',csrf))
        }
        const file = new Map([['/dm-sans.woff2','font/woff2'],['/brand.svg','image/svg+xml'],['/brisket.webp','image/webp']]).get(req.url)
        if(file){
          const bytes=await readFile(new URL('../public/assets'+req.url,import.meta.url))
          res.writeHead(200,{'Content-Type':file})
          return res.end(bytes)
        }
        return answer(404)
      }
      if(req.method!=='POST' || !['/connect','/forget'].includes(req.url) ||
         req.headers.origin!==location || req.headers['x-rook-panel']!==csrf ||
         req.headers['content-type']!=='application/json')return answer(403)
      if(checking || (key && req.url==='/connect'))return answer(409)
      if(req.url==='/forget'){key=undefined;failure='';return answer(200,await info())}
      if(!Number.isInteger(Number(req.headers['content-length'])) || Number(req.headers['content-length'])>220)return answer(413)
      checking=true
      try {
        let data=''
        for await(const part of req){data+=part;if(data.length>220)return answer(413)}
        const value = JSON.parse(data).key
        const result = await inspectKey(value,send)
        failure = result==='ok'?'':result
        if(!failure)key=value
        return answer(200,await info())
      } finally {checking=false}
    } catch {if(!res.headersSent)answer(400);else res.end()}
  })
  server.on('close',()=>{key=undefined})
  return {server,config,refresh}
}
