import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extname, isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'
import { check, exact, Problem, uuid } from './checkout.mjs'
import { bind, callbackServer, configuration, listener, raw, send, storeServer, testOrigin } from './server.mjs'
import { createSession } from './session.mjs'
import { available } from './tunnel.mjs'

export const panelOrigin='http://127.0.0.1:4574'
const assets=new Set(['rookgoed-room.svg','kooltje.svg','brisket.webp','dm-sans.woff2','barlow-condensed.woff2'].map(s=>'/assets/'+s))
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.woff2':'font/woff2','.webp':'image/webp','.svg':'image/svg+xml'}
const contentType=/^application\/json(?:\s*;\s*charset="?utf-8"?)?$/i
function operator(req){
  const values=(req.headers.cookie||'').split(';').map(c=>c.trim()).filter(c=>c.startsWith('rgPanel='))
  const value=values.length===1 && values[0].slice('rgPanel='.length)
  return uuid(value)?value:null
}

export function panelConfiguration(args,env){
  // Dezelfde isolatiecontrole als de proef zonder sleutel. Hier geen omgevingssleutels of URL's.
  const flags=Object.fromEntries(Object.keys(env).map(name=>[name,name==='NODE_ENV'?env.NODE_ENV:'defined']))
  configuration(['--isolated','--mock'],flags)
  if (args[0]!=='--isolated' || ![1,2].includes(args.length) || (args[1]&&!isAbsolute(args[1])) ||
      env.NODE_TLS_REJECT_UNAUTHORIZED==='0' || env.NODE_DEBUG || env.NODE_DEBUG_NATIVE ||
      env.NODE_INSPECT_RESUME_ON_START || process.execArgv.some(x=>x.startsWith('--inspect')))
    throw Error('Start het paneel in een schone, lokale testomgeving.')
  return args[1]
}

export function controlServer(session){
  let requests=[]
  return listener(async(req,res)=>{
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('X-Frame-Options','DENY')
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; font-src 'self'; img-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    check(req.socket.remoteAddress==='127.0.0.1' && req.headers.host===new URL(panelOrigin).host &&
      (!req.headers.origin || req.headers.origin===panelOrigin) &&
      !Object.keys(req.headers).some(k=>k==='forwarded'||k.startsWith('x-forwarded-')||k.startsWith('cf-')),
      'Open het paneel rechtstreeks op deze computer.',403)
    const visitor=operator(req)
    if(req.method==='GET'){
      const name=req.url==='/'?'/panel.html':req.url
      const asset=assets.has(name)
      check(asset || ['/panel.html','/panel.js','/panel.css'].includes(name),'Onbekende route.',404)
      if(!visitor && name==='/panel.html')res.setHeader('Set-Cookie','rgPanel='+randomUUID()+'; HttpOnly; SameSite=Lax; Path=/')
      const file=new URL((asset?'../../public/':'./')+name.slice(1),import.meta.url)
      return send(res,200,await readFile(file),types[extname(name)])
    }
    const route=/^\/api\/(state|tunnel|connect|disconnect|probe)$/.exec(req.url)
    check(req.method==='POST' && route,'Onbekende route.',404)
    check(visitor && req.headers.origin===panelOrigin && req.headers['x-rook-panel']==='1' &&
      (!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin'),
      'Herlaad het lokale paneel in dezelfde browser.',403)
    const name=route[1]
    if(!['state','disconnect'].includes(name)){
      requests=requests.filter(time=>Date.now()-time<60000)
      check(requests.length<16,'Wacht een minuut voor de volgende poging.',429)
      requests.push(Date.now())
    }
    const value=await raw(req,contentType,192)
    let data
    try {data=JSON.parse(value)} catch {throw new Problem(400,'Ongeldig verzoek.')}
    exact(data,name==='connect'?['key']:[])
    const result=await session[name](visitor,data.key)
    send(res,200,result)
  })
}

export function panelShop(session){
  return storeServer({
    action:(name,body,guest,req)=>session.action(operator(req),name,body,guest)
  },{mode:'mollie-test'},testOrigin,req=>session.allowed(operator(req)))
}

async function main(){
  const path=panelConfiguration(process.argv.slice(2),process.env)
  const ready=await available(path)
  let session
  // Reserveer eerst een eigen willekeurige loopbackpoort. Een tunnel kan zo nooit een
  // onbekende dienst op een vaste poort of het sleutelveld zelf naar buiten brengen.
  const gateway=callbackServer({webhook:(...args)=>session.webhook(...args)},()=>session?.address(),testOrigin)
  await bind(gateway,0)
  session=createSession({port:gateway.address().port,available:ready,path})
  const shop=panelShop(session)
  const panel=controlServer(session)
  const stop=()=>{
    session.stop()
    for(const server of [panel,shop,gateway]){
      server.close()
      server.closeAllConnections()
    }
  }
  try{
    await bind(shop,Number(new URL(testOrigin).port))
    await bind(panel,Number(new URL(panelOrigin).port))
  } catch(error) {
    stop()
    throw error
  }
  process.once('SIGINT',stop)
  process.once('SIGTERM',stop)
  process.once('exit',()=>session.stop())
  console.log('rookgoed. · lokaal Mollie-testpaneel · '+panelOrigin)
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(()=>{console.error('Paneel niet gestart. Controleer de testisolatie en de lokale poorten 4573 en 4574.');process.exitCode=1})
