import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { extname } from 'node:path'
import { createCheckout, Problem, check, uuid } from './checkout.mjs'
import { openStorage } from './storage.mjs'
import { createMock } from './mock.mjs'
import { createMollie } from './provider.mjs'
import catalog from '../../public/catalog.js'

export const shopOrigin='http://127.0.0.1:4571'
export const testOrigin='http://127.0.0.1:4573'
const gatewayPort=4572
const ownFiles=new Set(['/shop.css','/shop.js','/mock.css'])
const assets=new Set(['dm-sans.woff2','barlow-condensed.woff2','rookgoed-room.svg','kooltje.svg',
  ...catalog.products.flatMap(p=>[p.id+'.webp','bowl-'+p.id+'.webp'])].map(s=>'/assets/'+s))
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.woff2':'font/woff2','.webp':'image/webp','.svg':'image/svg+xml'}
const paymentPath=/^\/mock\/(tr_[a-zA-Z0-9_-]{1,96})$/
const unavailable='De proef is niet beschikbaar. Controleer de lokale testinstellingen.'
const form=/^application\/x-www-form-urlencoded(?:\s*;\s*charset="?utf-8"?)?$/i
const json=/^application\/json(?:\s*;\s*charset="?utf-8"?)?$/i

// Geen .env-loader, database-URL of gedeelde serverconfiguratie. Er is geen impliciete modus.
export function configuration(args,env) {
  const mock=args.includes('--mock')
  const bad=Object.keys(env).some(k=>env[k] && (/^(VERCEL|ROOK_.*(?:DATABASE|POSTGRES|CHECKOUT|BRIDGE|PAY_MODE|SIM_TOKEN|TEST_MODE|WEBHOOK)|UPSTASH_|RIK_|DATABASE_URL|POSTGRES_|SUPABASE_|REDIS_URL|MEDUSA_BACKEND_URL)/i.test(k) ||
    (/MOLLIE/i.test(k)&&k!=='MOLLIE_TEST_API_KEY')))
  const denied=()=>{throw new Error('Gebruik uitsluitend --isolated en één proefmodus in een schone lokale omgeving.')}
  if (bad || (env.NODE_ENV && !['development','test'].includes(env.NODE_ENV)) ||
      args.length!==2 || !args.includes('--isolated') || (!mock && !args.includes('--mollie-test')))denied()
  if (mock) {
    if(env.MOLLIE_TEST_API_KEY || env.ROOK_HOSTED_CALLBACK_ORIGIN)denied()
    return {mode:'mock'}
  }
  const callbackOrigin=env.ROOK_HOSTED_CALLBACK_ORIGIN
  const provider=createMollie({testKey:env.MOLLIE_TEST_API_KEY,callbackOrigin})
  return {mode:'mollie-test',callbackOrigin,provider}
}

export function send(res,status,value,type='application/json; charset=utf-8') {
  res.writeHead(status,{'Content-Type':type})
  res.end(type.startsWith('application/json')?JSON.stringify(value):value)
}
function redirect(res,url) {
  res.writeHead(303,{'Location':url})
  res.end()
}
export function listener(fn){
  return createServer({requestTimeout:12000,headersTimeout:6000,connectionsCheckingInterval:3000},async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Robots-Tag','noindex, nofollow')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'self'")
    try {
      check(req.url.length<=256 && req.url.startsWith('/') && !req.url.startsWith('//') && !req.url.includes('\\'))
      await fn(req,res)
    } catch (error) {
      if(res.headersSent)return res.end()
      const safe=error instanceof Problem
      send(res,safe?error.status:503,{error:safe?error.message:unavailable})
    }
  })
}
export async function raw(req,type,limit) {
  check(req.headersDistinct['content-type']?.length===1 && type.test(req.headers['content-type']) &&
    !req.headers['content-encoding'],'Ongeldig verzoektype.',415)
  check(Number(req.headers['content-length']||0)<=limit,'Te groot verzoek.',413)
  let length=0
  const chunks=[]
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    length+=chunk.length
    check(length<=limit,'Te groot verzoek.',413)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}
function returnId(path) {
  const found=/^\/return\?order=([a-f0-9-]+)$/.exec(path)
  return found && uuid(found[1]) ? found[1] : null
}
function session(req,name){
  const values=(req.headers.cookie||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(name+'='))
  const id=values.length===1 && values[0].slice(name.length+1)
  return uuid(id)?id:null
}
function limit(max){
  let requests=[]
  return ()=>{
    requests=requests.filter(time=>Date.now()-time<60000)
    check(requests.length<max,'Wacht even voor de volgende controle.',429)
    requests.push(Date.now())
  }
}

// Alleen de afzonderlijke callbackpoort is later geschikt voor een tijdelijke HTTPS-tunnel.
export function callbackServer(service,publicOrigin,localOrigin=shopOrigin){
  const host=()=> {
    const origin=typeof publicOrigin==='function'?publicOrigin():publicOrigin
    return origin ? new URL(origin).host : null
  }
  const throttle=limit(120)
  let active=0
  return listener(async(req,res)=>{
    check(req.headers.host && req.headers.host===host(),'Onbekende bestemming.',403)
    throttle()
    const id=returnId(req.url)
    if (req.method==='GET' && id)return redirect(res,localOrigin+'/return?order='+id)
    const match=/^\/webhook\/([0-9a-f-]+)$/.exec(req.url)
    check(req.method==='POST' && uuid(match?.[1]),'Onbekende route.',404)
    check(active<6,'Probeer later opnieuw.',503)
    active++
    try {
      const body=await raw(req,form,160)
      check(/^id=(?:[a-zA-Z0-9_-]|%[a-fA-F0-9]{2})+$/.test(body))
      const paymentId=new URLSearchParams(body).get('id')
      check(/^tr_[a-zA-Z0-9_-]{1,96}$/.test(paymentId))
      await service.webhook(match[1],paymentId)
      send(res,200,'OK','text/plain')
    } finally {active--}
  })
}

export function storeServer(service,provider,origin=shopOrigin,allow=()=>true) {
  const mock=provider.mode==='mock'
  const throttle=limit(180)
  return listener(async(req,res)=>{
    check(allow(req),'Verbind eerst het lokale testpaneel in dezelfde browser.',403)
    const path=req.url
    check(req.headers.host===new URL(origin).host && !req.headers.forwarded && !req.headers['x-forwarded-host'] &&
      !req.headers['cf-connecting-ip'],'Open de proef lokaal.',403)
    const name=mock?'rgHosted':'rgHostedTest'
    const visitor=session(req,name)
    if (req.method==='GET') {
      if (path==='/' || returnId(path)) {
        if (!visitor)res.setHeader('Set-Cookie',name+'='+randomUUID()+'; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400')
        return send(res,200,await readFile(new URL('shop.html',import.meta.url)),types['.html'])
      }
      if (ownFiles.has(path)||assets.has(path)) {
        const file=new URL((assets.has(path)?'../../public/':'./')+path.slice(1),import.meta.url)
        return send(res,200,await readFile(file),types[extname(path)])
      }
    }
    const match=mock && paymentPath.exec(path)
    if (mock && req.method==='GET' && (match || path.startsWith('/simulate/'))) {
      let paymentId=match?.[1]
      if(!paymentId) {
        const id=path.slice('/simulate/'.length)
        const {order}=await service.action('setup',{},visitor)
        check(order?.id===id && ['pending','authorized'].includes(order.status),'Onbekende proef.',404)
        paymentId=provider.paymentFor(id)
      }
      const row=service.mockOrder(visitor,paymentId)
      if(!['open','pending','authorized'].includes(row.state))return redirect(res,'/return?order='+row.id)
      // Een gewone formulier-POST met no-referrer krijgt Origin: null in Chromium.
      res.setHeader('Referrer-Policy','same-origin')
      return send(res,200,provider.page(paymentId),types['.html'])
    }
    check(req.method==='POST','Onbekende route.',404)
    check(req.headers.origin===origin && (!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin'),
      'Gebruik de lokale proefwinkel.',403)
    throttle()
    if (match) {
      const row=service.mockOrder(visitor,match[1])
      const fields=new URLSearchParams(await raw(req,form,256))
      const entry=key=>fields.get(key)
      check(fields.size===3 && ['before','after','none'].includes(entry('delivery')))
      const payment=provider.decide(row.payment,entry('method'),entry('status'))
      const notify=()=>service.webhook(row.attempt,payment.id)
      if(entry('delivery')==='before')await notify()
      if(entry('delivery')==='after')setTimeout(()=>notify().catch(()=>{}),3000).unref()
      return redirect(res,'/return?order='+row.id)
    }
    const api=/^\/api\/(setup|quote|methods|start|status|return|new)$/.exec(path)
    check(api,'Onbekende route.',404)
    const content=await raw(req,json,4096)
    let body
    try { body=JSON.parse(content) }catch { throw new Problem(400,'Ongeldig verzoek.') }
    const result=await service.action(api[1],body,visitor,req)
    send(res,200,result)
  })
}

export function bind(server,port){
  return new Promise((resolve,reject)=>{
    server.once('error',reject)
    server.listen(port,'127.0.0.1',resolve)
  })
}
async function main(){
  const cfg=configuration(process.argv.slice(2),process.env)
  const db=openStorage(cfg.mode)
  const provider=cfg.provider || createMock(db,shopOrigin)
  const origin=cfg.mode==='mock'?shopOrigin:testOrigin
  const service=createCheckout(db,provider,origin)
  const store=storeServer(service,provider,origin)
  const gateway=cfg.callbackOrigin && callbackServer(service,cfg.callbackOrigin,origin)
  try {
    await bind(store,Number(new URL(origin).port))
    if(gateway)await bind(gateway,gatewayPort)
  } catch(error) {
    store.close()
    db.close()
    throw error
  }
  console.log((gateway?'Mollie-test':'Lokale mock')+' · '+origin+' · uitsluitend fictieve gegevens')
  const run=()=>service.reconcile().catch(()=>console.warn('Controle uitgesteld.'))
  const timer=setInterval(run,45000)
  run()
  function stop(){
    clearInterval(timer)
    store.close()
    gateway?.close()
  }
  process.once('SIGINT',stop)
  process.once('SIGTERM',stop)
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(()=>{console.error('Proef niet gestart. Controleer testisolatie, opslag, poorten en instellingen.');process.exitCode=1})
