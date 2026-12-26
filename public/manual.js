// Online aanvragen. Alleen het aanvraag-ID en de aantallen overleven het herladen.
window.createManualOrder = function({drawer,open,frame,button,primary,escape,money,lines,cart,replaceIf,product,ticketLines,recipient}) {
  const key='rookgoed:online-aanvraag:1'
  const visible=()=>drawer.open&&!drawer.classList.contains('closing')
  const sameBox=box=>{
    const current=cart()
    return Object.keys(box).length===Object.keys(current).length&&Object.keys(box).every(k=>current[k]===box[k])
  }
  let pending, payload, receipt, resume, busy=false, session=false, missing=false
  function save(value) {
    pending=value
    try {
      if(value)sessionStorage.setItem(key,JSON.stringify(value))
      else sessionStorage.removeItem(key)
    } catch { /* Bij beperkte opslag blijft opnieuw proberen in dit venster mogelijk. */ }
  }
  async function post(data) {
    const response=await fetch('/api/orders',{
      method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
      headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(data.action==='status'?15000:35000)
    })
    if(response.status===404&&data.action==='status')throw Object.assign(new Error(),{missing:true})
    const body=await response.json()
    if(response.status!==200) {
      const review=[400,409,429].includes(response.status)&&body?.code==='REVIEW'
      throw Object.assign(new Error(review&&body.error||'We kunnen je aanvraag nu niet controleren.'),{review})
    }
    return body
  }
  function received() {
    const {reference,subtotal,dishes}=receipt
    return frame('Je aanvraag is ontvangen','Dank je wel &nbsp; · &nbsp; Jouw box',
      `<div class="rg-ticket rg-received">
        <img class="rg-stamp" src="assets/kooltje.svg" alt="">
        <span>Aanvraagnummer</span><strong class="rg-reference">${escape(reference)}</strong>
        ${ticketLines(dishes)}
        <div class="rg-costs">
          <p class="rg-total">Subtotaal <span>${money(subtotal)}</span></p>
          <p>Exclusief gekoelde bezorging</p>
        </div>
      </div>
      <h3>Wat gebeurt er nu?</h3>
      <p>De keuken controleert de beschikbaarheid. De bezorgdag, bezorgkosten en betaalinstructies volgen per e-mail.</p>
      <p class="vo-note">Bewaar dit nummer. Je hebt nog niets betaald.</p>`,
      primary('close','Terug naar rookgoed.'))
  }
  function waiting() {
    if(busy)return frame('Een ogenblik','Je aanvraag',
      '<p role="status">We controleren of je aanvraag is ontvangen. Je hoeft niets opnieuw in te vullen.</p>',
      button('retry','Even geduld','primary','disabled data-working'))
    const text=missing?'We vinden je aanvraag nog niet. Controleer de status opnieuw of vul je gegevens opnieuw in. Je box is bewaard.':
      'We kunnen nog niet bevestigen dat je aanvraag is ontvangen. Je box blijft bewaard. Probeer het opnieuw met dezelfde aanvraag.'
    return frame('Nog geen bevestiging','Je aanvraag',
      `<p role="alert">${text}</p>
       ${missing?button('resume','Gegevens opnieuw invullen','link'):''}
       <p class="vo-note">Blijft het misgaan? <a href="mailto:${recipient}?subject=Vraag%20over%20mijn%20BBQ-box">Mail de keuken</a> om te controleren of je aanvraag al binnen is.</p>`,
      primary('retry',payload?'Probeer opnieuw':'Controleer de status'))
  }
  function show() {
    if(visible()&&['review','pending'].includes(drawer.dataset.orderStep))open('pending')
  }
  async function send() {
    if(busy||!pending)return
    busy=true
    missing=false
    const {id,box}=pending
    const submission=payload
    show()
    try {
      // De HttpOnly-cookie moet al bekend zijn voordat een aanvraag kan worden opgeslagen.
      if(submission&&!session) {
        const ready=await post({action:'session'})
        if(ready?.ready!==true)throw new Error()
        session=true
      }
      let result
      try {
        result=await post(submission||{action:'status',id})
      } catch(error) {
        if(!submission||error.review)throw error
        // Het antwoord kan onderweg wegvallen nadat de keuken de aanvraag heeft opgeslagen.
        // Vraag alleen de ontvangst op met hetzelfde nummer. Verstuur geen tweede aanvraag.
        await new Promise(resolve=>setTimeout(resolve,750))
        result=await post({action:'status',id})
      }
      if(typeof result?.reference!=='string'||!/^RG-[A-Z0-9-]+$/i.test(result.reference)||
        !Number.isSafeInteger(result.subtotal)||result.subtotal<=0)
        throw new Error()
      const dishes=Object.entries(box).map(([id,qty])=>({...product(id),qty}))
      if(submission&&result.subtotal!==submission.items.reduce((sum,p)=>sum+p.price*p.qty,0))throw new Error()
      receipt={reference:result.reference,subtotal:result.subtotal,
        dishes:dishes.reduce((sum,p)=>sum+p.price*p.qty,0)===result.subtotal?dishes:[]}
      payload=null
      save(null)
      replaceIf(box,{})
    } catch(error) {
      missing=!!error.missing
      if(error.review&&submission) {
        payload=null
        save(null)
        if(visible()&&drawer.dataset.orderStep==='pending'){
          open(sameBox(box)?'checkout':'cart')
          const warning=drawer.querySelector('#vo-error')
          warning.textContent=error.message
          warning.focus()
        }
      }
    } finally {
      busy=false
      show()
    }
  }
  function handle(cmd,details) {
    if(cmd==='request'){
      if(busy||pending||receipt||drawer.dataset.orderStep!=='review')return true
      const id=resume&&sameBox(resume.box)?resume.id:crypto.randomUUID()
      resume=null
      const items=lines().map(({id,qty,price})=>({id,qty,price}))
      if(!items.length)return true
      payload={action:'submit',id,items,details:{...details}}
      save({id,box:cart()})
      send()
    }else if(cmd==='retry')send()
    else if(cmd==='resume'&&missing&&!busy){
      resume=pending
      save(null)
      open('checkout')
    }else return false
    return true
  }
  function route(next) {
    if(!['cart','checkout','review','received','pending'].includes(next))return next
    if(receipt)return 'received'
    if(pending)return 'pending'
    return ['pending','received'].includes(next)?'cart':next
  }
  // Houd de onderste knop bereikbaar boven het mobiele toetsenbord.
  const viewport=window.visualViewport
  function keyboard() {
    const active=drawer.dataset.orderStep==='checkout'&&viewport?.scale===1&&viewport.height<innerHeight-65
    drawer.classList.toggle('rg-keyboard',active)
    if(!active)return
    drawer.style.setProperty('--rg-offset',viewport.offsetTop+'px')
    drawer.style.setProperty('--rg-keyboard-height',viewport.height+'px')
  }
  drawer.classList.add('rg-online')
  viewport?.addEventListener('resize',keyboard)
  viewport?.addEventListener('scroll',keyboard)
  window.addEventListener('DOMContentLoaded',()=>{
    try {
      const saved=JSON.parse(sessionStorage.getItem(key))
      if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(saved?.id)||!saved.box)return
      const entries=Object.entries(saved.box)
      if(!entries.length||!entries.every(([id,n])=>product(id)&&Number.isSafeInteger(n)&&n>0))return
      pending=saved
    } catch {return}
    send()
    open('pending','',false,document.querySelector('.cartOpen'))
  },{once:true})
  return {
    handle,route,pending:()=>!!pending,
    mounted(view){drawer.dataset.orderStep=view;keyboard()},
    screens:{pending:waiting,received},
    reset(){
      if(drawer.dataset.orderStep==='received')receipt=null
      payload=null
      delete drawer.dataset.orderStep
      keyboard()
    }
  }
}
