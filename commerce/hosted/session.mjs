import { createHash, randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { createCheckout, quote, Problem, check } from './checkout.mjs'
import { createMollie } from './provider.mjs'
import { openStorage } from './storage.mjs'
import { startTunnel, tunnelOrigin } from './tunnel.mjs'
import { testOrigin } from './server.mjs'

const total=quote([{id:'brisket',qty:1},{id:'mac',qty:1}]).total
const hash=value=>createHash('sha256').update(value).digest('hex')
const storage=profile=>openStorage('mollie-test',fileURLToPath(new URL('./.local/profiel-'+hash(profile),import.meta.url)))
const outage='De tijdelijke verbinding is weggevallen. De sleutel is uit het paneel verwijderd. Start een nieuwe verbinding.'
const retry='De webhook of terugkeer is nog niet bereikbaar. Controleer je verbinding en probeer opnieuw.'
const denied='Controleer de testsleutel in het juiste Mollie-profiel.'
const expired='De testsessie is verlopen. De verbinding is gestopt en de sleutel is verwijderd.'

// Eén lokale bediener per sessie. Een nieuwe verbinding begint steeds zonder API-sleutel.
export function createSession({port,available,launch=startTunnel,fetchImpl=fetch,open=storage,clock=Date.now,
  delay=wait, path, attempts=5}){
  let active=null,notice='',idle='idle'
  const alive=s=>!!s && active===s && !s.stop.signal.aborted
  function close(s,message='',phase='idle') {
    if(!alive(s))return
    active=null
    notice=message
    idle=phase
    clearTimeout(s.timer)
    clearInterval(s.worker)
    s.stop.abort()
    s.service=null
    s.probe=null
    s.address=null
    s.db?.close()
    s.db=null
  }
  function expires(s,duration) {
    clearTimeout(s.timer)
    s.expiresAt=clock()+duration
    s.timer=setTimeout(()=>close(s,expired),duration)
    s.timer.unref()
  }
  function now(){
    if(active && clock()>=active.expiresAt)close(active,expired)
    return active
  }
  function own(visitor){
    const s=now()
    check(!s||s.owner===visitor,'Er is al een testsessie in een ander browserprofiel.',409)
    return s
  }
  function state(visitor){
    const s=own(visitor)
    const orders=s?.db?.rows(`SELECT id, payment, state, method, verified, webhook, created, quote
      FROM orders ORDER BY created DESC LIMIT 20`).map(row=>({
        reference:'TEST-'+row.id.slice(0,8).toUpperCase(), paymentId:row.payment, method:row.method,
        status:row.state, total:JSON.parse(row.quote).total, verifiedBy:row.verified,
        webhookSeen:!!row.webhook,created:row.created
      })) || []
    return {phase:s?.phase||idle,available,total,methods:s?.methods||[],orders,
      verifiedAt:s?.verifiedAt||null, expiresAt:s?.expiresAt||null,message:s?.message||notice}
  }
  // Een bereikbaarheidsproef moet echt bij deze lokale handler zijn aangekomen.
  // Een proef-ID kan geen providerbetaling opzoeken of een webhookvinkje opleveren.
  async function checkRoute(s){
    if(!alive(s)||!s.address)return false
    const probe={attempt:randomUUID(),id:'tr_Probe'+randomUUID().replaceAll('-',''),hit:false}
    s.probe=probe
    const back='/return?order='+randomUUID()
    const options={cache:'no-store',credentials:'omit',redirect:'manual',
      signal:AbortSignal.any([s.stop.signal,AbortSignal.timeout(4800)])}
    try {
      const [hook,reply]=await Promise.all([
        fetchImpl(s.address+'/webhook/'+probe.attempt,{...options,method:'POST',body:new URLSearchParams({id:probe.id})}),
        fetchImpl(s.address+back,options)
      ])
      return alive(s) && probe.hit && hook.status===200 && await hook.text()==='OK' &&
        reply.status===303 && reply.headers.get('location')===testOrigin+back
    } catch {return false}
    finally {if(s.probe===probe)s.probe=null}
  }
  async function verify(s,count=2) {
    if(s.probing)return s.probing
    s.probing=(async()=>{
      for(let i=0;i<count && alive(s);i++) {
        if(i)await delay(1450,undefined,{signal:s.stop.signal}).catch(()=>{})
        if(await checkRoute(s)){
          s.verifiedAt=clock()
          return true
        }
      }
      return false
    })()
    try{return await s.probing}finally{s.probing=null}
  }
  async function start(s){
    try {
      const address=await launch({port,path,signal:s.stop.signal,onLost:()=>close(s,outage,'offline')})
      if(!alive(s))return
      if(!tunnelOrigin(address))throw Error()
      s.address=address
      if(!await verify(s,attempts))return close(s,retry,'offline')
      if(!alive(s))return
      s.phase='ready'
      expires(s,10*60000)
    } catch {close(s,'De tijdelijke tunnel kon niet starten. Controleer of Cloudflare bereikbaar is.','offline')}
  }
  function tunnel(visitor){
    check(available,'De gecontroleerde lokale tunnelsoftware is niet beschikbaar.',503)
    check(!own(visitor),'Verbreek de huidige sessie eerst.',409)
    notice=''
    const s={owner:visitor,stop:new AbortController(),phase:'starting',methods:[]}
    active=s
    expires(s,75000)
    void start(s)
    return state(visitor)
  }
  async function probe(visitor){
    const s=own(visitor)
    check(['ready','connected'].includes(s?.phase),'Start eerst de verbinding.',409)
    if(!await verify(s))close(s,retry,'offline')
    return state(visitor)
  }
  async function connect(visitor,key){
    const s=own(visitor)
    check(s?.phase==='ready','Start eerst de tijdelijke verbinding.',409)
    check(typeof key==='string' && /^test_[A-Za-z0-9]{20,128}$/.test(key),'Gebruik uitsluitend een Mollie-testsleutel.')
    s.phase='checking'
    try {
      if(clock()-s.verifiedAt>45000 && !await verify(s)){
        close(s,retry,'offline')
        return state(visitor)
      }
      if(!alive(s))return state(visitor)
      const provider=createMollie({testKey:key,callbackOrigin:s.address,fetchImpl,signal:s.stop.signal})
      const profile=await provider.profile()
      if(!alive(s))return state(visitor)
      const methods=await provider.methods(total)
      if(!alive(s))return state(visitor)
      if(!methods.length)throw new Problem(422,'Mollie meldt geen testmethoden voor deze proefbox.')
      const db=open(profile)
      s.db=db
      s.service=createCheckout(db,provider,testOrigin,clock)
      s.methods=methods
      s.phase='connected'
      expires(s,60*60000)
      const reconcile=()=>s.service?.reconcile().catch(()=>{})
      s.worker=setInterval(reconcile,45000)
      s.worker.unref()
      reconcile()
      return state(visitor)
    } catch(error) {
      if(!alive(s))return state(visitor)
      if(s.db) {
        close(s,'De aparte testopslag kon niet worden geopend.')
        throw new Problem(503,notice)
      }
      s.phase='ready'
      if(error instanceof Problem)throw error
      if(error?.code==='DENIED')throw new Problem(403,denied)
      throw new Problem(503,'De testsleutel of de methoden konden niet worden gecontroleerd. Er is geen betaling gestart.')
    }
  }
  function disconnect(visitor){
    close(own(visitor))
    notice=''
    idle='idle'
    return state(visitor)
  }
  async function webhook(attempt,id) {
    const s=now()
    if(s?.probe && s.probe.id===id && s.probe.attempt===attempt){
      s.probe.hit=true
      return
    }
    check(s?.service,'Geen actieve testsessie.',503)
    await s.service.webhook(attempt,id)
    check(alive(s),'De testverbinding is verlopen.',503)
  }
  async function action(visitor,name,body,guest){
    const s=own(visitor)
    check(s?.service,'Verbind de testsleutel opnieuw.',403)
    // Maak geen nieuwe betaling aan met een verdwenen retour- of webhookroute.
    if(name==='start' && clock()-s.verifiedAt>45000 && !await verify(s)){
      close(s,retry,'offline')
      throw new Problem(503,retry)
    }
    check(alive(s),'De testverbinding is verlopen.',403)
    const data=await s.service.action(name,body,guest)
    check(alive(s),'De testverbinding is verlopen.',403)
    return data
  }
  return {state,tunnel,connect,disconnect,probe,webhook,action,
    address:()=>now()?.address,allowed:visitor=>now()?.phase==='connected' && active.owner===visitor,
    stop:()=>close(active)}
}
