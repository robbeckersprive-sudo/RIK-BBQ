import {createHash, createHmac, randomBytes, timingSafeEqual} from 'node:crypto'
import {redis} from './config.mjs'
import catalog from '../public/catalog.js'

export const manual = () => process.env.ROOK_CHECKOUT === 'manual' &&
  (process.env.RIK_ADMIN_SECRET || '').length >= 32 && (process.env.RIK_OAUTH_KEY || '').length >= 32
export const statuses = ['nieuw','contact','afgerond','geannuleerd']
export const adminCookie = '__Host-rgkeuken'
const guestCookie = '__Host-rgbestellen'
const hostnames = ['www.rookgoed.nl','rookgoed.nl','rik-bbq.vercel.app']
const local = () => !process.env.VERCEL_ENV && process.env.ROOK_LOCAL_QA === 'true'
const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const products = new Map(catalog.products.map(p => [p.id,p]))
const digest = value => createHash('sha256').update(value).digest()
export const sign = (purpose,value) => createHmac('sha256',process.env.RIK_OAUTH_KEY)
  .update('rookgoed/order/v1/'+purpose+'\0').update(value).digest('hex')
export const cookie = (req,name) => {
  const match=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))
  const id=match?.slice(name.length+1)
  return /^[a-f0-9]{64}$/.test(id) ? id : null
}
export function setCookie(res,name,id,age) {
  res.setHeader('Set-Cookie',name+'='+id+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+age)
}
class Problem extends Error {
  constructor(status,message){ super(message); this.status=status }
}
export function check(ok, message='Controleer je gegevens en probeer opnieuw.', status=400) {
  if(!ok)throw new Problem(status,message)
}
const limited = "local n=redis.call('INCR',KEYS[1]) if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end return n"
async function rate(db,req,action) {
  const ip=(req.headers['x-vercel-forwarded-for'] || req.headers['x-real-ip'] || req.socket?.remoteAddress || 'local').split(',')[0].trim()
  const limit=action==='login'?8:action==='submit'?20:90
  const prefix='rookgoed:orders:rate:'+action+':'
  const n=await db('EVAL',limited,1,prefix+sign('rate',ip),action==='login'?900:60)
  check(n<=limit,'Probeer het over een paar minuten opnieuw.',429)
}
function dataOnly(obj,fields) {
  check(obj && typeof obj==='object' && !Array.isArray(obj) && Object.keys(obj).every(k=>fields.includes(k)))
}
function clean(s,n,optional=false){
  check(typeof s==='string' && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]/u.test(s) && s.length<=n)
  const value=s.trim().normalize('NFC').replace(/\s+/gu,' ')
  check(optional||value)
  return value
}
export function validate(data,owner) {
  dataOnly(data,['action','id','items','details'])
  const {id,items,details}=data
  check(idPattern.test(id)&&typeof id==='string')
  dataOnly(details,['guest','email','postcode','town','preference'])
  const email=clean(details.email,254)
  check(/^[^\s@,;]+@[^\s@,;.]+(?:\.[^\s@,;.]+)+$/.test(email)&&!email.includes('..')&&!/[?&#%]/.test(email),'Controleer je e-mailadres.')
  const postcode=clean(details.postcode,8).toUpperCase().replace(/ /g,'')
  check(/^[1-9]\d{3}[A-Z]{2}$/.test(postcode),'Controleer je postcode.')
  const customer={guest:clean(details.guest,70),email,postcode:postcode.slice(0,4)+' '+postcode.slice(4),
    town:clean(details.town,90),preference:clean(details.preference??'',100,true)}
  check(Array.isArray(items)&&items.length>0&&items.length<=products.size)
  const seen=new Set()
  let subtotal=0
  const dishes=items.map(line=>{
    dataOnly(line,['id','qty','price'])
    const dish=products.get(line.id)
    check(dish && !seen.has(line.id) && Number.isSafeInteger(line.qty) && line.qty>=1 && line.qty<=dish.stock,
      'Controleer de gerechten en aantallen in je box.')
    check(line.price===dish.price,'Een prijs is veranderd. Vernieuw de pagina en controleer je box.',409)
    seen.add(dish.id)
    subtotal+=line.qty*dish.price
    return {id:dish.id,qty:line.qty,price:dish.price,name:dish.name,weight:dish.weight}
  })
  const signature=sign('request',JSON.stringify([id,owner,customer,dishes]))
  return {id,owner,signature,details:customer,items:dishes,subtotal}
}
async function orders(req,res,body,store,db) {
  const session=cookie(req,guestCookie)
  if(body.action==='session'){
    dataOnly(body,['action'])
    await rate(db,req,'session')
    await store.ready()
    setCookie(res,guestCookie,session||randomBytes(32).toString('hex'),86400*7)
    return {ready:true}
  }
  check(session,'Open de bestelpagina opnieuw en sta cookies toe.',400)
  const owner=sign('guest',session)
  check(typeof body.id==='string' && idPattern.test(body.id))
  let result
  if(body.action==='status'){
    dataOnly(body,['action','id'])
    await rate(db,req,'status')
    result=await store.status({id:body.id,owner})
    check(result,'Onbekende aanvraag.',404)
  }else{
    check(body.action==='submit')
    const payload=validate(body,owner)
    await rate(db,req,'submit')
    result=await store.submit(payload)
  }
  if(!result || !/^RG-[A-Z0-9-]+$/.test(result.reference)||!Number.isSafeInteger(result.subtotal)||result.subtotal<1)throw Error()
  return {reference:result.reference,subtotal:result.subtotal}
}
const kitchenKey=id=>'rookgoed:orders:admin:'+sign('admin',process.env.RIK_ADMIN_SECRET+'|'+id)
export async function kitchenAccess(req,db=redis) {
  const id=cookie(req,adminCookie)
  return !!id && manual() && await db('GET',kitchenKey(id))==='1'
}
async function kitchen(req,res,body,store,db){
  const key=kitchenKey
  const id=cookie(req,adminCookie)
  if(body.action==='login'){
    dataOnly(body,['action','password'])
    await rate(db,req,'login')
    check(typeof body.password==='string'&&body.password.length<=1024&&
      timingSafeEqual(digest(body.password),digest(process.env.RIK_ADMIN_SECRET)),'De toegangscode klopt niet.',401)
    const next=randomBytes(32).toString('hex')
    if(!await db('SET',key(next),'1','EX',14400))throw Error()
    setCookie(res,adminCookie,next,14400)
    return {ok:true}
  }
  check(await kitchenAccess(req,db),'Meld je aan bij de keuken.',401)
  if(body.action==='logout'){
    await db('DEL',key(id))
    setCookie(res,adminCookie,'',0)
    return {ok:true}
  }
  if(body.action==='list'){
    dataOnly(body,['action'])
    return {orders:await store.list()}
  }
  dataOnly(body,['action','reference','status'])
  check(body.action==='update'&&typeof body.reference==='string'&&/^RG-[A-Z0-9-]{1,48}$/.test(body.reference)&&statuses.includes(body.status))
  check(await store.update(body.reference,body.status),'Aanvraag niet gevonden.',404)
  return {ok:true}
}
export function handler(area,getStore,db=redis) {
  return async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store, max-age=0')
    res.setHeader('Content-Type','application/json; charset=utf-8')
    res.setHeader('X-Content-Type-Options','nosniff')
    const send=(status,body)=>{res.statusCode=status;res.end(JSON.stringify(body))}
    try {
      if(!manual())return send(404,{})
      const host=req.headers.host
      const isLocal=local()&&host==='127.0.0.1:4510'
      check(req.method==='POST','Alleen POST.',405)
      check((hostnames.includes(host)||isLocal)&&req.headers.origin===(isLocal?'http://':'https://')+host&&
        (!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin')&&
        /^application\/json(?:;|$)/i.test(req.headers['content-type']||''),'Gebruik de website van rookgoed.',403)
      check(Number(req.headers['content-length']||0)<=8192,'Verzoek te groot.',413)
      let body=req.body
      if(body===undefined){
        let raw=''
        for await(const part of req){raw+=part;check(raw.length<=8192,'Verzoek te groot.',413)}
        body=raw
      }
      if(typeof body==='string'||Buffer.isBuffer(body)){
        try{body=JSON.parse(body.toString())}catch{throw new Problem(400,'Ongeldige aanvraag.')}
      }
      check(body && typeof body==='object'&&!Array.isArray(body)&&JSON.stringify(body).length<=8192)
      const result=await (area==='kitchen'?kitchen:orders)(req,res,body,getStore(),db)
      return send(200,result)
    } catch(error) {
      if(error instanceof Problem)return send(error.status,{error:error.message,code:'REVIEW'})
      if(error?.code==='REVIEW')return send(409,{error:'Deze aanvraag is gewijzigd. Controleer je box.',code:'REVIEW'})
      // Geen contactgegevens of interne foutmeldingen naar de browser of logs.
      return send(503,{code:'RETRY',error:'We kunnen de ontvangst nog niet bevestigen. Controleer de status opnieuw.'})
    }
  }
}
