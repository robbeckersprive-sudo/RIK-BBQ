// Bestellen via Medusa. Adresgegevens blijven alleen tijdens het invullen in dit venster.
window.createCheckout = function({commerce,drawer,open,frame,icon,button,escape,money,lines,total,ticketLines}) {
  const find=s=>drawer.querySelector(s)
  const steps=['cart','checkout','review']
  const payMode=window.rookCheckoutMode==='pay'
  const ideal=()=>payMode&&commerce.state().simulator===false
  const visible=()=>drawer.open&&!drawer.classList.contains('closing')
  const current=()=>drawer.dataset.orderStep
  const normalize=s=>s.toUpperCase().replace(/\s/g,'')
  const valid=s=>/^[1-9]\d{3}[A-Z]{2}$/.test(normalize(s))
  const dateFormat=new Intl.DateTimeFormat('nl-NL',{weekday:'short',day:'numeric',month:'short',timeZone:'Europe/Amsterdam'})
  let details={}, quote, result, rates, timer, loading, checking=false, sending=false

  function progress(view) {
    const index=steps.indexOf(view)
    if(index<0)return ''
    return `<div class="rg-progress">${steps.map((_,i)=>`<i class="${i<=index?'lit':''}"></i>`).join('')}<span>Testomgeving</span></div>`
  }
  function status(view) {
    if(!steps.includes(view))return ''
    return `<div class="rg-state" hidden><span role="status"></span>${button('retry','Probeer opnieuw','link')}</div>`
  }
  function report(message) {
    const error=find('#vo-error')
    error.textContent=message
    error.focus()
    error.scrollIntoView({block:'nearest'})
  }
  function update() {
    if(!visible())return
    const {ready,busy,error,notice,receipt,payment}=commerce.state()
    if(payMode){
      if(current()==='payment')return updatePayment()
      if(payment&&steps.includes(current()))return open('payment')
    }
    if(receipt&&!sending&&current()!=='received'&&steps.includes(current()))return open('received')
    const state=find('.rg-state')
    if(!state)return
    const blocked=busy||!ready||!!error||lines().some(p=>p.qty>p.stock)
    const pending=(!ready||busy)&&!error&&!notice
    const message=error||notice||(pending?'Je box wordt gecontroleerd…':'')
    const text=state.querySelector('span')
    if(text.textContent!==message)text.textContent=message
    state.hidden=!message||sending
    state.toggleAttribute('data-pending',pending)
    state.querySelector('button').hidden=!error
    state.querySelector('button').disabled=busy
    const action=find('.vo-primary')
    action.disabled=action.dataset.vo!=='menu' && (blocked||checking||sending)
    action.toggleAttribute('data-working',checking||sending||(pending&&action.disabled))
    if(current()==='review') {
      for(const edit of drawer.querySelectorAll('[data-vo=cart],[data-vo=checkout]'))edit.disabled=sending
    }
  }

  const grouped=['postcode','houseNumber','addition']
  const feedback=key=>`<small id="vo-${key}-error" aria-live="polite"></small>`
  function field(key,label,autocomplete,max,placeholder='',attributes='') {
    return `<label class="vo-field"><span>${label}</span>
      <input type="${key==='email'?'email':'text'}" name="${key}" value="${escape(details[key])}"
       placeholder="${placeholder}" autocomplete="${ideal()?'off':autocomplete}" maxlength="${max}" ${attributes}
       aria-describedby="vo-${key}-error" ${key==='addition'?'':'required'}>
       ${grouped.includes(key)?'':feedback(key)}</label>`
  }
  function address() {
    return frame('Bezorging','02 / 03 &nbsp; · &nbsp; Gekoeld aan huis',
      `<form id="vo-address" novalidate>
        ${ideal()?'<p class="rg-test-data"><strong>iDEAL in testmodus</strong> · Gebruik alleen fictieve gegevens.</p>':''}
        ${field('guest','Naam','name',70)}
        ${field('email','E-mailadres','email',254,'','autocapitalize="off" spellcheck="false"')}
        <div class="rg-numbers">
          ${field('postcode','Postcode','postal-code',8,'1234 AB','autocapitalize="characters" spellcheck="false"')}
          ${field('houseNumber','Huisnr.','off',6,'12','inputmode="numeric" aria-label="Huisnummer"')}
          ${field('addition','Toev.','off',10,'A','aria-label="Toevoeging (optioneel)"')}
          ${grouped.map(feedback).join('')}
        </div>
        <div class="rg-street">${field('street','Straat','address-line1',90)}${field('town','Plaats','address-level2',90)}</div>
        <fieldset class="rg-delivery">
          <legend>Voorkeursdag</legend>
          <div class="rg-days"></div>
          <p role="status" id="rg-availability"></p>
          <p id="vo-day-error" role="alert"></p>
        </fieldset>
      </form>`,
      `<div class="rg-shipping" aria-live="polite"></div>
       <button type="submit" class="vo-primary" form="vo-address">Controleer mijn box${icon('arrow')}</button>`,'cart')
  }
  function invalid(input,message) {
    input.setAttribute('aria-invalid',String(!!message))
    find('#vo-'+input.name+'-error').textContent=message||''
  }
  function dayOptions(options,selected) {
    return options.map(({date,label})=>{
      const pretty=dateFormat.format(new Date(date+'T12:00:00Z')).replaceAll('.','')
      const [weekday,...dateParts]=pretty.split(' ')
      return `<label class="rg-day">
        <input type="radio" name="day" required value="${escape(date)}" aria-label="${escape(label)}"
          aria-describedby="vo-day-error" ${date===selected?'checked':''}>
        <span><b>${escape(weekday)}</b>${escape(dateParts.join(' '))}</span></label>`
    }).join('')
  }
  async function loadDays(input,selected) {
    const code=normalize(input.value)
    const token=loading
    const active=()=>input.isConnected && normalize(input.value)===code && loading===token
    const status=find('#rg-availability')
    try {
      const offer=await commerce.delivery(code)
      if(!active())return
      if(!offer.days.length)throw new Error('Er zijn geen bezorgdagen beschikbaar voor deze postcode.')
      rates={code,...offer}
      find('.rg-days').innerHTML=dayOptions(rates.days,selected)
      status.textContent=payMode?'Je kiest een voorkeursdag. Dit is een test zonder bezorging.':'Na je aanvraag bevestigt de keuken de bezorgdag.'
      find('.rg-shipping').innerHTML=`Gekoelde bezorging · testtarief <strong>${money(rates.shipping)}</strong>`
    } catch(error) {
      if(!active())return
      invalid(input,error.message)
      status.textContent=''
      if(error.code==='RETRY')status.innerHTML=button('days','Opnieuw controleren','link')
      else find('.rg-delivery').hidden=true
    } finally {
      if(active())loading=null
    }
  }
  function checkArea(input,delay=0,selected) {
    clearTimeout(timer)
    rates=loading=null
    find('.rg-delivery').hidden=false
    find('.rg-days').replaceChildren()
    find('.rg-shipping').replaceChildren()
    find('#vo-day-error').textContent=''
    const ok=valid(input.value)
    find('#rg-availability').textContent=ok?'We controleren de bezorgdagen…':'Vul je postcode in om de beschikbare dagen en bezorgkosten te zien.'
    if(ok){
      loading=Symbol()
      timer=setTimeout(()=>loadDays(input,selected),delay)
    }
  }
  drawer.addEventListener('input',({target})=>{
    if(!target.closest('#vo-address'))return
    if(target.name==='day'){
      find('#vo-day-error').textContent=''
      return
    }
    invalid(target,'')
    if(target.name==='postcode')checkArea(target,190)
  })
  async function review(form) {
    if(checking||sending||find('.vo-primary').disabled)return
    const {guest,email,postcode,houseNumber,street,town,day}=details
    const bad={
      guest:!guest&&'Vul je naam in.',
      email:(!email||form.elements.email.validity.typeMismatch||!email.split('@').at(-1).includes('.'))&&'Vul een geldig e-mailadres in.',
      postcode:!valid(postcode)?'Gebruik vier cijfers en twee letters.':find('#vo-postcode-error').textContent,
      houseNumber:!(/^[1-9]\d{0,5}$/.test(houseNumber))&&'Vul een positief huisnummer in.',
      street:!street&&'Vul je straat in.',
      town:!town&&'Vul je plaats in.'
    }
    let focus
    for(const [key,message] of Object.entries(bad)) {
      const input=form.elements[key]
      invalid(input,message)
      if(message)focus ||= input
    }
    if(focus){
      focus.focus()
      return
    }
    if(!rates||rates.code!==normalize(postcode)){
      const input=form.elements.postcode
      if(!loading)checkArea(input)
      find('.rg-delivery').scrollIntoView({block:'nearest'})
      return
    }
    if(!rates.days.some(entry=>entry.date===day)){
      find('#vo-day-error').textContent='Kies een voorkeursdag.'
      find('[name=day]')?.focus()
      return
    }
    const code=normalize(postcode)
    details.postcode=code.slice(0,4)+' '+code.slice(4)
    checking=true
    form.inert=true
    update()
    try {
      const previousTotal=total()
      const request=await commerce.quote({...details})
      if(!form.isConnected||!visible())return
      quote=request
      checking=false
      open('review')
      if(request.shipping!==rates.shipping||request.subtotal!==previousTotal)report('Het bedrag is gewijzigd. Controleer het nieuwe totaal voordat je verdergaat.')
    } catch(error) {
      if(!form.isConnected||!visible())return
      if(error.code==='REVIEW')checkArea(form.elements.postcode)
      report(error.message)
    } finally {
      form.inert=false
      checking=false
      update()
    }
  }

  function contents(dishes,summary) {
    const subtotal=dishes.reduce((sum,p)=>sum+p.qty*p.price,0)
    const discount=subtotal+summary.shipping-summary.total
    return `${ticketLines(dishes)}
      <div class="rg-costs">
        <p>Subtotaal <span>${money(subtotal)}</span></p>
        <p>Gekoelde bezorging <span>${money(summary.shipping)}</span></p>
        ${discount>0?`<p>Korting <span>− ${money(discount)}</span></p>`:''}
        <p class="rg-total">Totaal <span>${money(summary.total)}</span></p>
      </div>`
  }
  function ticket() {
    return `<div class="rg-ticket">
      <div class="rg-ticket-head"><h3>Je gerechten</h3>${button('cart','Wijzig','link','aria-label="Wijzig gerechten"')}</div>
      ${contents(lines(),quote)}
      <div class="rg-ticket-head"><h3>Bezorging</h3>${button('checkout','Wijzig','link','aria-label="Wijzig bezorging"')}</div>
      <p>${escape(details.guest)}<br>${escape(details.street)} ${escape(details.houseNumber)} ${escape(details.addition)}<br>
        ${escape(details.postcode)} ${escape(details.town)}<br>${escape(details.email)}</p>
      <p class="rg-date">Voorkeur voor ${escape(quote.dayLabel)}</p>
    </div>`
  }
  function reviewScreen() {
    if(payMode){
      const method=ideal()?'Mollie in testmodus':'Lokale betaalsimulatie'
      const label=ideal()?'Betalen met iDEAL':'Bestellen en betalen'
      return frame('Laatste check','03 / 03 &nbsp; · &nbsp; Je bestelling',ticket(),
        `<p class="rg-hint">${method} · Geen afschrijving of bezorging.${ideal()?idealStatus:''}</p>
         ${button('pay',label+'<strong>· '+money(quote.total)+'</strong>','primary')}`,'checkout')
    }
    return frame('Laatste check','03 / 03 &nbsp; · &nbsp; Je aanvraag',ticket(),
      `<p class="rg-hint">Testaanvraag · Je betaalt nu niets.</p>
       ${button('request','Vraag mijn box aan<strong>'+money(quote.total)+'</strong>','primary')}`,'checkout')
  }
  function received() {
    const receipt=result||commerce.state().receipt
    return frame('Je aanvraag is ontvangen','Dank je wel &nbsp; · &nbsp; Testomgeving',
      `<div class="rg-ticket rg-received">
         <img class="rg-stamp" src="assets/kooltje.svg" alt="">
         <span>Aanvraagnummer</span><strong class="rg-reference">${escape(receipt.reference)}</strong>
         <div class="rg-costs">
           <p>Voorkeursdag <b>${escape(receipt.dayLabel)}</b></p>
           <p class="rg-total">Totaal <b>${money(receipt.total)}</b></p>
         </div>
       </div>
       <h3>Wat gebeurt er nu?</h3>
       <p>Bij een echte aanvraag controleert de keuken de beschikbaarheid. Daarna stemmen we de bezorgdag en betaling met je af.</p>
       <p class="vo-note">Bewaar je aanvraagnummer. Er is nog niets betaald.</p>`,
       button('close','Terug naar rookgoed.'+icon('arrow'),'primary'))
  }
  function waiting() {
    return frame('Een ogenblik','Je aanvraag',
      '<p role="status">We controleren je aanvraag. Je hoeft je box niet opnieuw aan te vragen.</p>',
      button('close','Sluiten'+icon('close'),'primary'))
  }
  async function request() {
    if(!quote||sending||current()!=='review'||find('.vo-primary').disabled)return
    const active=()=>visible()&&['review','waiting'].includes(current())
    sending=true
    update()
    try {
      result=await commerce.submit(quote.id)
      sending=false
      if(active())open('received')
    } catch(error) {
      sending=false
      if(!active())return
      if(error.code==='REVIEW'||current()==='waiting'){
        quote=null
        open('checkout')
      }
      report(error.message)
      update()
    }
  }

  const idealStatus='<span class="rg-ideal-state" role="status" aria-atomic="true"></span>'
  const states={
    open:['We controleren je betaling','Je kunt verder met dezelfde betaling. Heb je al betaald? Wacht dan op de bevestiging.'],
    pending:['We controleren je betaling','De betaalpagina heeft nog geen uitslag. Je hoeft niets meer te doen.'],
    authorized:['We controleren je betaling','Je betaling is goedgekeurd. We wachten op de definitieve bevestiging. Betaal niet opnieuw.'],
    processing:['We verwerken je bestelling','We maken je bestelling in orde. Je hoeft niet opnieuw te betalen.'],
    review:['We kijken je betaling na','De keuken controleert de status van je bestelling. Betaal niet opnieuw.'],
    paid:['Je box is besteld','Bewaar je bestelnummer voor vragen over je box.'],
    canceled:['Betaling geannuleerd','Je gerechten zijn bewaard. Controleer je bezorging en het bedrag voordat je opnieuw betaalt.'],
    failed:['Betaling niet gelukt','Je box is bewaard. Controleer je gegevens om het opnieuw te proberen.'],
    expired:['Betaling verlopen','De tijd om te betalen is verstreken. Controleer je box en kies opnieuw een voorkeursdag.'],
    refunded:['Bedrag terugbetaald','Het bedrag voor deze bestelling is terugbetaald. Op de bon zie je het oorspronkelijke totaal.'],
    partial_refund:['Deels terugbetaald','Een deel van deze bestelling is terugbetaald. Op de bon zie je het oorspronkelijke totaal.']
  }
  const retryable=status=>['canceled','failed','expired'].includes(status)
  const final=status=>retryable(status)||['paid','refunded','partial_refund'].includes(status)
  let poll, attempts=0, rendered
  function destination(p) {
    if(!p?.checkoutUrl||!(p.status==='open'||(p.simulator===true&&['pending','authorized'].includes(p.status))))return
    try {
      const url=new URL(p.checkoutUrl)
      if(url.username||url.password)return
      if(commerce.state().simulator){
        if(p.simulator===true&&url.protocol==='http:'&&url.host==='127.0.0.1:4493')return url.href
      }else if(p.simulator===false&&url.protocol==='https:'&&!url.port&&(url.hostname==='mollie.com'||url.hostname.endsWith('.mollie.com')))return url.href
    } catch { /* Een ongeldige link mag de browser nooit verlaten. */ }
  }
  function paymentKey({payment:p,paymentError,error,recovering}) {
    return [p?.id,p?.status,p?.reference,!!destination(p),paymentError,error,recovering].join('|')
  }
  function paymentScreen() {
    const state=commerce.state()
    rendered=paymentKey(state)
    const {payment:p,paymentError,error,recovering,simulator}=state
    const [title,message]=states[p?.status]||['We controleren je betaling','We vragen de status op. Je hoeft niet opnieuw te betalen.']
    const tag=simulator?'Lokale betaalsimulatie':'iDEAL in testmodus'
    const url=destination(p)
    const warning=error||paymentError||(p?.status==='open'&&!url?'We kunnen de betaallink niet controleren. Vraag de status opnieuw op.':'')
    const help=button('faq','Veelgestelde vragen','link')
    let bottom=button('check','Status controleren'+icon('arrow'),'primary')
    if(recovering)bottom=button('recover','Opnieuw verbinden'+icon('arrow'),'primary')
    else if(!p&&paymentError&&!error)bottom=button('restart','Bekijk je box'+icon('arrow'),'primary')
    else if(retryable(p?.status))bottom=button('restart','Opnieuw controleren'+icon('arrow'),'primary')
    else if(final(p?.status))bottom=button('close','Terug naar rookgoed.'+icon('arrow'),'primary')
    else if(url&&!warning)bottom=button('continue',(p.status==='open'?'Verder met betalen':'Kies de testuitkomst')+icon('arrow'),'primary')
    const dishes=p?.items.map(item=>({...window.VP.products.find(d=>d.id===item.id),...item}))
    const receipt=p?`<div class="rg-ticket rg-received">
        <img class="rg-stamp" src="assets/kooltje.svg" alt="">
        ${p.reference?`<span>Bestelnummer</span><strong class="rg-reference">${escape(p.reference)}</strong>`:''}
        <p class="rg-date">Voorkeur voor ${escape(p.dayLabel)}</p>
        ${contents(dishes,p)}
        ${p.refunded?'<p class="rg-date">Terugbetaald · '+money(p.refunded)+'</p>':''}
      </div>`:''
    const actions=p?.status==='paid'?button('heating','Thuis opwarmen','link'):url&&!warning?button('check','Status controleren','link'):''
    return frame(title,p?.status==='paid'?'Dank je wel &nbsp; · &nbsp; Betaling bevestigd':'Je BBQ-box &nbsp; · &nbsp; Betaalstatus',
      `<p class="rg-payment-intro" role="status">${escape(warning||message)}</p>
       ${receipt}
       <div class="rg-help">${actions}${help}</div>`,
      `<p class="rg-hint">${tag} · Geen afschrijving of bezorging.${recovering&&ideal()?idealStatus:''}</p>${bottom}`)
  }
  function updatePayment() {
    const state=commerce.state()
    if(rendered!==paymentKey(state))return open('payment')
    const busy=state.busy||sending
    for(const action of drawer.querySelectorAll('[data-vo=check],[data-vo=continue],[data-vo=recover],[data-vo=restart]')){
      action.disabled=busy
      action.toggleAttribute('data-working',busy&&action.classList.contains('vo-primary'))
    }
    clearTimeout(poll)
    if(busy||!state.payment||final(state.payment.status)||state.payment.status==='review'||attempts>=24)return
    poll=setTimeout(()=>{
      if(!visible()||current()!=='payment')return
      if(document.hidden)return updatePayment()
      attempts++
      commerce.checkPayment()
    },Math.min(15000,2300*Math.pow(1.2,attempts)))
  }
  async function pay(recover=false) {
    if(sending||find('.vo-primary')?.disabled||(!recover&&(!quote||current()!=='review')))return
    const id=quote?.id
    const status=find('.rg-ideal-state')
    const active=()=>visible()&&status?.isConnected
    sending=true
    attempts=0
    if(status){
      status.textContent='We controleren de testverbinding…'
      update()
    }else open('payment')
    try {
      const payment=await commerce.submit(id,active)
      details={}
      quote=null
      const url=destination(payment)
      if(url&&payment.status==='open'&&visible()&&current()==='payment'&&payment.id===id)location.assign(url)
    } catch(error) {
      if(error.code==='IDEAL_OFFLINE'&&active()){
        status.textContent=error.message
      }else if(error.code==='REVIEW'&&visible()&&(current()==='payment'||active())){
        sending=false
        finish()
        open('checkout')
        report(error.message)
      }else if(active()&&commerce.state().recovering)open('payment')
    } finally {
      sending=false
      update()
    }
  }
  function finish() {
    clearTimeout(poll)
    attempts=0
    commerce.finishPayment()
    const url=new URL(location.href)
    if(url.searchParams.get('betaling')==='terug'){
      url.searchParams.delete('betaling')
      history.replaceState(history.state,'',url)
    }
  }
  if(payMode){
    const returning=new URLSearchParams(location.search).get('betaling')==='terug'
    const showStatus=()=>open('payment','',false,document.querySelector('.cartOpen'))
    window.addEventListener('DOMContentLoaded',()=>{
      if(returning||commerce.state().resume)showStatus()
    },{once:true})
    window.addEventListener('pageshow',event=>{
      if(!event.persisted)return
      const {payment,resume}=commerce.state()
      if(!payment&&!resume)return
      attempts=0
      commerce.retry()
      showStatus()
    })
  }
  function handle(cmd) {
    if(payMode){
      if(cmd==='pay'||cmd==='recover'){pay(cmd==='recover');return true}
      if(cmd==='check'){attempts=0;commerce.checkPayment();return true}
      if(cmd==='continue'){
        const id=commerce.state().payment?.id
        commerce.checkPayment()?.then(()=>{
          const {payment,paymentError,error}=commerce.state()
          const url=destination(payment)
          if(!error&&!paymentError&&url&&payment.id===id&&visible()&&current()==='payment')location.assign(url)
        })
        return true
      }
      if(cmd==='restart'){
        const retry=retryable(commerce.state().payment?.status)
        finish()
        details={}
        quote=null
        open(retry?'checkout':'cart')
        return true
      }
    }
    if(cmd==='days'){
      const input=find('input[name=postcode]')
      invalid(input,'')
      checkArea(input)
    }else if(cmd==='retry')commerce.retry()
    else if(cmd==='request')request()
    else return false
    return true
  }
  function route(next) {
    if(payMode&&steps.includes(next)){
      const {payment,resume,recovering}=commerce.state()
      if(sending||payment||resume||recovering)return 'payment'
    }
    if(next==='received'&&!result&&!commerce.state().receipt || next==='waiting'&&!sending)next='cart'
    if(steps.includes(next)){
      if(sending)return 'waiting'
      if(result||commerce.state().receipt)return 'received'
    }
    if(next==='review'&&!quote)return 'checkout'
    return next
  }
  function mounted(view) {
    clearTimeout(poll)
    drawer.dataset.orderStep=view
    keyboard()
    if(view==='checkout')checkArea(find('input[name=postcode]'),0,details.day)
    update()
  }
  function reset() {
    clearTimeout(timer)
    clearTimeout(poll)
    if(payMode&&['payment','heating'].includes(current())){
      const {payment,paymentError,recovering}=commerce.state()
      if(final(payment?.status)||(!payment&&paymentError&&!recovering))finish()
    }
    details={}
    rates=quote=loading=null
    if(current()==='received'){
      result=null
      commerce.acknowledge()
    }
    delete drawer.dataset.orderStep
    keyboard()
  }
  // Houd de actie boven het schermtoetsenbord, zonder zoomen te belemmeren.
  const viewport=window.visualViewport
  function keyboard() {
    const active=current()==='checkout' && viewport?.scale===1 && viewport.height<innerHeight-65
    drawer.classList.toggle('rg-keyboard',active)
    if(!active)return
    drawer.style.setProperty('--rg-offset',viewport.offsetTop+'px')
    drawer.style.setProperty('--rg-keyboard-height',viewport.height+'px')
  }
  viewport?.addEventListener('resize',keyboard)
  viewport?.addEventListener('scroll',keyboard)
  window.addEventListener('rookcommerce',update)
  return {
    progress,status,handle,route,mounted,reset,review,
    remember(values){details=values},
    submitting:()=>sending,
    screens:{checkout:address,review:reviewScreen,...(payMode?{payment:paymentScreen}:{received,waiting})}
  }
};
