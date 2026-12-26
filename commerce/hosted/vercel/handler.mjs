import {randomUUID} from 'node:crypto'
import {kitchenAccess} from '../../../lib/orders.mjs'
import {check,Problem,uuid} from '../checkout.mjs'
import {hostedMollie,hostedOrigin} from '../provider.mjs'
import {openDatabase} from './postgres.mjs'
import {service} from './service.mjs'
import {testConnection} from './setup.mjs'

const project='prj_5os0issVF5uuEGOricPTUooYc9nU'
const originHost=new URL(hostedOrigin).host
const json='application/json'
const form='application/x-www-form-urlencoded'

async function payload(req,isWebhook){
  const limit=isWebhook?240:4096
  const type=(req.headers['content-type']||'').split(';')[0].trim().toLowerCase()
  check(type===(isWebhook?form:json),'Onjuist berichttype.',415)
  check(Number(req.headers['content-length']||0)<=limit,'Verzoek te groot.',413)
  let data
  try {
    // De Node-runtime van Vercel kan zowel JSON als urlencoded vooraf ontleden.
    data=req.body
    if(data===undefined){
      let raw=''
      for await(const part of req){ raw+=part; check(raw.length<=limit,'Verzoek te groot.',413) }
      data=raw
    }
    if(Buffer.isBuffer(data)) data=data.toString('utf8')
    if(typeof data==='string'){
      if(isWebhook){
        const params=new URLSearchParams(data)
        check([...params.keys()].length===1)
        data=Object.fromEntries(params)
      } else data=JSON.parse(data)
    }
    check(data&&typeof data==='object'&&!Array.isArray(data)&&JSON.stringify(data).length<=limit)
    if(isWebhook) check(Object.keys(data).length===1 && typeof data.id==='string' && /^tr_[a-zA-Z0-9_-]{1,96}$/.test(data.id))
    return data
  } catch(error) {
    if(error instanceof Problem)throw error
    throw new Problem(400,'Ongeldig verzoek.')
  }
}

export function endpoint({env=process.env,authenticate=kitchenAccess,connect=openDatabase,fetchImpl}={}){
  let instance, database
  return async function proef(req,res){
    res.setHeader('Cache-Control','private, no-store, max-age=0')
    res.setHeader('X-Robots-Tag','noindex, nofollow')
    res.setHeader('Content-Type','application/json; charset=utf-8')
    const send=(status,obj)=>{res.statusCode=status;res.end(JSON.stringify(obj))}
    try {
      check(env.VERCEL_ENV==='production' && env.VERCEL_PROJECT_ID===project &&
        req.headers.host===originHost && env.ROOK_CHECKOUT==='manual','Onbekende route.',404)
      check(req.method==='POST','Alleen POST.',405)
      const route=new URL(req.url,hostedOrigin)
      const params=route.searchParams
      const webhook=params.has('poging'), attempt=params.get('poging'), name=params.get('actie')
      check(route.origin===hostedOrigin && route.pathname==='/api/proef' && [...params.keys()].length===1 &&
        (webhook?uuid(attempt):['setup','quote','methods','start','return','status','new'].includes(name)),
        'Onbekende route.',404)
      if(!webhook){
        check(req.headers.origin===hostedOrigin &&
          (!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin'),'Gebruik de proefwinkel.',403)
        check(await authenticate(req),'Meld je aan bij de keuken.',401)
      }
      const body=await payload(req,webhook)
      if(!instance){
        let reason='CONFIG'
        try {
          const config=testConnection(env)
          if (!env.MOLLIE_TEST_API_KEY && name==='setup' && !webhook){
            database??=connect(config)
            await database.transaction(async()=>true)
            return send(503,{code:'KEY_REQUIRED',error:'De aparte testdatabase is bereikbaar. Voeg de Mollie-testsleutel toe.'})
          }
          reason='KEY_FORMAT'
          const api=hostedMollie({testKey:env.MOLLIE_TEST_API_KEY,fetchImpl})
          reason='DATABASE'
          database??=connect(config)
          instance=service(database,api)
        } catch(e) {
          if(reason==='KEY_FORMAT' && e?.code==='KEY_TYPE')reason='KEY_TYPE'
          console.warn('RGTEST-INIT '+reason)
          return send(503,webhook?{}:{code:reason,error:'De proef kon niet starten.'})
        }
      }
      if(webhook){
        await instance.webhook(attempt,body.id)
        return send(200,{ok:true})
      }
      let guest=(req.headers.cookie||'').match(/(?:^|;\s*)__Host-rgproef=([^;]+)/)?.[1]
      if(name==='setup'&&!uuid(guest)){
        guest=randomUUID()
        res.setHeader('Set-Cookie','__Host-rgproef='+guest+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800')
      }
      return send(200,await instance.action(name,body,guest))
    } catch(error) {
      if(error instanceof Problem) return send(error.status,{error:error.message})
      if(error?.code==='DENIED')return send(503,{code:'DENIED',error:'Geen toegang tot het Mollie-testprofiel.'})
      return send(503,{error:'De proef is tijdelijk niet bereikbaar. Controleer dezelfde poging opnieuw.'})
    }
  }
}
