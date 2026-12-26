// De box is gedeeld door de winkel, de online aanvraag en de e-mailroute.
;(() => {
  'use strict'
  const { products, money } = window.VP
  const commerce = window.rookCommerce
  const manualMode = window.rookCheckoutMode === 'manual'
  const payMode = window.rookCheckoutMode === 'pay'
  const requestMode = !!commerce || window.rookCheckoutMode === 'request' || payMode
  const recipient = 'robbeckers.prive@gmail.com'
  const basketKey = 'vuurpost:box:1' // Existing customers keep their basket.
  const product = id => products.find(p => p.id === id)
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c =>
    ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c])
  const drawer = document.createElement('dialog')
  drawer.className = 'vo'
  drawer.setAttribute('aria-labelledby', 'vo-title')
  document.body.append(drawer)
  let panel, confirmed
  const paths = {
    plus:'M12 5v14M5 12h14', minus:'M5 12h14', close:'M5 5l14 14M19 5L5 19',
    back:'M20 12H4M11 5l-7 7 7 7', arrow:'M4 12h16M13 5l7 7-7 7',
    trash:'M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15M10 10v7m4-7v7',
    copy:'M9 9h11v12H9zM15 5V3H4v12h1',
    mail:'M3 5h18v14H3z M3 6l9 7 9-7',
    box:'M3 7l9-4 9 4v10l-9 4-9-4zm0 0 9 4 9-4m-9 4v10m-5-16 9 4'
  }
  const icon = key => `<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`
  const button = (cmd, label, style = 'link', attrs = '') =>
    `<button type="button" class="vo-${style}" data-vo="${cmd}" ${attrs}>${label}</button>`
  const primary = (cmd, label) => button(cmd, label + icon('arrow'), 'primary')
  const row = (a,b,cls='') => `<div class="vo-row ${cls}"><span>${a}</span><span>${b}</span></div>`
  const signal = view => window.dispatchEvent(new CustomEvent('rookpanel', {detail:{view}}))

  function restore(value) {
    const next = {}
    try {
      const parsed = JSON.parse(value)
      for (const p of products) {
        const n = parsed?.[p.id]
        if (Number.isSafeInteger(n) && n > 0 && (commerce || p.stock > 0)) {
          next[p.id] = commerce ? n : Math.min(n, p.stock)
        }
      }
    } catch { /* Corrupt storage means an empty box. */ }
    return next
  }

  let quantities = {}, details = {}, view = '', removed, shownOffers
  try { quantities = restore(localStorage.getItem(basketKey)) } catch { /* Private browsing. */ }
  const cart = () => ({ ...quantities })
  const count = () => Object.values(quantities).reduce((sum, qty) => sum + qty, 0)
  const lines = () => Object.entries(quantities).map(([id,qty]) => ({ ...product(id), qty }))
  const total = () => lines().reduce((sum, p) => sum + p.qty * p.price, 0)
  const offers = () => products.map(p=>p.price+':'+p.stock).join(',')
  function change(save = true,sync = true) {
    if (save) {
      try { localStorage.setItem(basketKey, JSON.stringify(quantities)) } catch { /* Keep in memory. */ }
    }
    window.dispatchEvent(new Event('cartchange'))
    if (sync) commerce?.sync()
  }
  function set(id, qty) {
    const p = product(id)
    // Een gast moet ook een oude box met te veel porties kunnen verkleinen.
    if (!p || !Number.isSafeInteger(qty) || qty < 0 || (qty > p.stock && !(commerce && qty < quantities[id]))) return false
    if (qty === (quantities[id] || 0)) return false
    if (qty) quantities[id] = qty
    else delete quantities[id]
    change()
    return true
  }
  function add(id, qty = 1) {
    return Number.isSafeInteger(qty) && qty > 0 && set(id, (quantities[id] || 0) + qty)
  }
  // Eén wijziging voor een heel voorstel. Herstel alleen een nog ongewijzigde box.
  function replaceIf(expected, next) {
    const record = value => Object.prototype.toString.call(value) === '[object Object]'
    const current = Object.keys(quantities)
    const matches = box => Object.keys(box).length === current.length &&
      current.every(id => Object.hasOwn(box, id) && box[id] === quantities[id])
    if (!record(expected) || !record(next) || !matches(expected) || matches(next)) return false
    const replacement = {}
    for (const [id, qty] of Object.entries(next)) {
      const p = product(id)
      if (!p || !Number.isSafeInteger(qty) || qty < 1 || qty > p.stock) return false
      replacement[id] = qty
    }
    quantities = replacement
    change()
    return true
  }

  function ticketLines(dishes) {
    return `<ul>${dishes.map(p=>`<li>${p.bowl?`<img src="${escape(p.bowl)}" alt="">`:'<i></i>'}
        <span>${p.qty} × ${escape(p.name||'Gerecht')}${p.weight?`<small>${p.qty*p.weight} g</small>`:''}</span>
        <b>${money(p.qty*p.price)}</b></li>`).join('')}</ul>`
  }
  function mailProgress(view) {
    const stages=['cart','checkout','review']
    const index=stages.indexOf(view)
    if(index<0||requestMode)return ''
    return `<div class="rg-progress" aria-hidden="true">${stages.map((_,i)=>`<i class="${i<=index?'lit':''}"></i>`).join('')}</div>`
  }
  function frame(title, tag, content, bottom, back = '') {
    return `<div class="vo-top">
      <div data-drawer-brand></div>
      ${back ? button(back, icon('back') + 'Terug', 'back') : ''}
      ${button('close',icon('close'),'icon','aria-label="Sluiten"')}
    </div>
    ${checkout?.progress(view) || mailProgress(view)}
    <div class="vo-main">
      <p class="vo-tag">${tag}</p>
      <h2 tabindex="-1" id="vo-title">${title}<i class="ember-end" aria-hidden="true"></i></h2>
      <p id="vo-error" tabindex="-1" role="alert"></p>
      ${checkout?.status(view) || ''}
      ${content}
    </div>
    <div class="vo-bottom">${bottom}</div>`
  }
  function cartLine(p) {
    const adjust = (cmd,label,disabled=false) => button(cmd,icon(cmd),'icon',
      `data-id="${p.id}" aria-label="${label} ${escape(p.name)}" ${disabled?'disabled':''}`)
    return `<li class="vo-dish">
      <img src="${escape(p.image)}" alt="" width="90" height="90">
      <div>
        ${row(escape(p.name), money(p.qty * p.price), 'vo-bold')}
        <p>${p.weight} g per portie · ${money(p.price)}</p>
        ${commerce && p.qty > p.stock ? `<p class="rg-shortage">${p.stock ? 'Nog '+p.stock+' beschikbaar' : 'Uitverkocht'}</p>` : ''}
        <div class="vo-tools">
          <div class="vo-counter">${adjust('minus','Minder')}<span>${p.qty}</span>${adjust('plus','Meer',p.qty>=p.stock)}</div>
          ${adjust('trash','Verwijder')}
        </div>
      </div>
    </li>`
  }
  const summary = () => `<div class="vo-summary">
      ${row('Subtotaal',money(total()),'vo-bold')}
      <p>Exclusief bezorgkosten</p>
    </div>`

  function basketScreen() {
    if (commerce) shownOffers=offers()
    const undo=removed ? `<div class="rg-restore" role="status"><span>${escape(product(removed.id).name)} verwijderd</span>${button('undo','Herstel')}</div>` : ''
    if (!count()) return frame('Mijn box','Low &amp; slow BBQ',`<div class="vo-empty">${icon('box')}
      <h3>Je box is nog leeg.</h3><p>Kies je favoriete vlees of begin met een bijgerecht.</p></div>`,
      undo+primary('menu','Bekijk het menu'))
    return frame('Mijn box','01 / 03 &nbsp; · &nbsp; Je gerechten',
      `<div class="parcel" aria-hidden="true">
         <div>${lines().slice(0,4).map(p=>`<img alt="" src="${p.bowl}">`).join('')}</div>
         <i></i><i></i><img alt="" src="assets/rookgoed-ink.svg">
       </div>
       <ul class="vo-items">${lines().map(cartLine).join('')}</ul>
       ${button('menu', icon('plus') + 'Meer toevoegen','more')}
       <p class="vo-note">${manualMode ? 'Vraag je box hier aan. We stemmen de bezorging en betaling per e-mail met je af.' :
        requestMode ? 'Wij garen je BBQ en bezorgen alles gekoeld. Jij warmt op wanneer je wilt.' :
        'Vraag je box aan per e-mail. We stemmen de bezorging en betaling met je af.'}</p>`,
      undo+summary()+(manualMode&&!manual ?
        `<p role="alert" class="vo-note">Het aanvraagformulier is niet beschikbaar. <a href="mailto:${recipient}">Mail de keuken</a>.</p>` :
        requestMode&&!checkout ?
        '<p role="alert">Het bestelformulier is niet geladen. Vernieuw de pagina om het opnieuw te proberen.</p>' :
        primary('checkout',requestMode ? 'Verder naar bezorging' : 'Naar je aanvraag')))
  }

  function deliveryScreen() {
    return frame('Bezorging','Low &amp; slow BBQ aan huis',
      `<p class="vo-lead">Wij garen je BBQ langzaam in de smoker en bezorgen de gerechten gekoeld. Jij kiest wanneer je opwarmt.</p>
       <img class="vo-scene" src="assets/delivery.webp" alt="Gerechten in een BBQ-box">
       <h3>Wanneer bezorgen jullie bij mij?</h3>
       <p>${payMode?'Vul je postcode in bij Bezorging. Kies uit de beschikbare voorkeursdagen. Er is geen echte bezorging in deze testomgeving.':'Geef bij je aanvraag je postcode en woonplaats door. Je kunt ook een voorkeursdag noemen.'}</p>
       <h3>Wat kost de bezorging?</h3>
       <p>${payMode?'Je ziet het testtarief direct na de postcodecontrole en in het totaal voordat je betaalt.':requestMode ? 'Vul bij Bezorging je postcode in. Je ziet direct de bezorgkosten en kunt een voorkeursdag kiezen. We bevestigen de dag en de betaling na je aanvraag.' :
        'Je ontvangt per e-mail de mogelijkheden, het bezorgmoment en het totaalbedrag inclusief bezorgkosten. Daarna stem je de bestelling en betaling met ons af.'}</p>
       <p class="vo-note">Een vraag over je adres? Mail ons op <a href="mailto:${recipient}">${recipient}</a>.</p>`,
      count() ? primary('cart','Bekijk je box') : primary('menu','Stel je box samen'))
  }
  function heatingScreen() {
    const paid=payMode && commerce?.state().payment
    const fromOrder=paid?.status==='paid'
    const instructions = (fromOrder ? paid.items.map(p=>product(p.id)) : count() ? lines() : products).filter(p => p?.heat)
    return frame('Thuis opwarmen','Van de smoker naar tafel',
      `<p class="vo-lead">Je BBQ is al gegaard. De bereiding thuis verschilt per gerecht en verpakking.</p>
       <img class="vo-scene" src="assets/table.webp" alt="Brisket en bijgerechten op tafel">
       <h3>Samen op tafel</h3>
       <p>Lees per gerecht de opwarminstructies op de verpakking. Vergelijk de bereidingstijden en begin met het gerecht dat het langst nodig heeft.</p>
       ${instructions.map(p => `<h3>${escape(p.name)}</h3><p>${escape(p.heat)}</p>`).join('')}
       <p class="vo-note">Ontbreekt een instructie? Vraag de keuken om advies via <a href="mailto:${recipient}">${recipient}</a>.</p>`,
      fromOrder ? primary('payment','Terug naar je bestelling') : count() ? primary('cart','Bekijk je box') : primary('menu','Bekijk het menu'),
      fromOrder?'payment':'')
  }
  function field(key,label,autocomplete,max,placeholder='',optional=false) {
    return `<label class="vo-field"><span>${label}</span>
      <input type="${key==='email'?'email':'text'}" name="${key}" value="${escape(details[key])}" placeholder="${placeholder}"
       ${key==='email'?'autocapitalize="off" spellcheck="false"':''}
       autocomplete="${autocomplete}" maxlength="${max}" ${optional?'':'required'}>
       <small id="vo-${key}-error" aria-live="polite"></small>
    </label>`
  }
  function checkoutScreen() {
    return frame('Bezorggegevens','02 / 03 &nbsp; · &nbsp; Je aanvraag',
      `<p class="vo-lead">Met je postcode en woonplaats kijken we of en wanneer we bij je kunnen bezorgen.</p>
       <form id="vo-address" novalidate>
         ${field('guest','Naam','name',70)}
         ${manualMode?field('email','E-mailadres','email',254):''}
         ${manualMode?'<div class="rg-place">':''}
         ${field('postcode','Postcode','postal-code',8,'1234 AB')}
         ${field('town','Woonplaats','address-level2',manualMode?90:60)}
         ${manualMode?'</div>':''}
         ${field('preference','Voorkeursdag (optioneel)','off',manualMode?100:60,'Bijvoorbeeld komende zaterdag',true)}
       </form>
       <p class="vo-note">${manualMode?'Je volledige adres vragen we pas na bevestiging per e-mail.':'Controleer straks je aanvraag en verstuur die zelf per e-mail.'}</p>`,
      `<button type="submit" class="vo-primary" form="vo-address">Controleer je aanvraag${icon('arrow')}</button>`,'cart')
  }
  function draft() {
    return [
      'Hallo rookgoed.', '', 'Ik wil graag deze BBQ-box aanvragen.', '',
      ...lines().map(p => `${p.qty} x ${p.name} (${p.weight} g per stuk) - ${money(p.qty * p.price)}`),
      '', 'Subtotaal exclusief bezorgkosten ' + money(total()), '',
      'Bezorging in ' + details.postcode + ' ' + details.town,
      ...(details.preference ? ['Voorkeursdag ' + details.preference] : []),
      '', 'Kunnen jullie de beschikbaarheid, het bezorgmoment, de totaalprijs en de betaalwijze per e-mail bevestigen?',
      '', 'Groeten,', details.guest
    ].join('\r\n').replace(/\u00a0/g,' ')
  }
  function reviewScreen() {
    const ticket=`<div class="rg-ticket">
         <div class="rg-ticket-head"><h3>Je gerechten</h3>${button('cart','Wijzig','link','aria-label="Wijzig gerechten"')}</div>
         ${ticketLines(lines())}
         <div class="rg-costs">
           <p class="rg-total">Subtotaal <span>${money(total())}</span></p>
           <p>Exclusief gekoelde bezorging</p>
         </div>
         <div class="rg-ticket-head"><h3>Bezorging</h3>${button('checkout','Wijzig','link','aria-label="Wijzig bezorging"')}</div>
         <p>${escape(details.guest)}${manualMode?'<br>'+escape(details.email):''}<br>${escape(details.postcode)} ${escape(details.town)}</p>
         ${details.preference ? '<p class="rg-date">Voorkeur voor '+escape(details.preference)+'</p>' : ''}
       </div>`
    if(manualMode)return frame('Laatste check','03 / 03 &nbsp; · &nbsp; Je aanvraag',
      ticket+'<p class="vo-note">De keuken controleert de beschikbaarheid. Je ontvangt de bezorgdag, bezorgkosten en betaalinstructies per e-mail.</p>',
      `<p class="rg-hint">Deze aanvraag is vrijblijvend. Je betaalt nu niets.</p>
       ${primary('request','Vraag mijn box aan')}`,'checkout')
    const body = draft()
    const href = 'mailto:'+recipient+'?subject='+encodeURIComponent('Aanvraag BBQ-box | rookgoed.')+'&body='+encodeURIComponent(body.toWellFormed?.() ?? body)
    return frame('Laatste check','03 / 03 &nbsp; · &nbsp; Per e-mail',
      ticket+`<p class="vo-note">Verstuur de ingevulde aanvraag in je mailprogramma. We bevestigen de beschikbaarheid, het bezorgmoment en de prijs inclusief bezorging. Daarna spreken we af hoe je betaalt.</p>
       <div class="vo-copyblock"><p>Geen mailprogramma? Kopieer de aanvraag en mail die naar <strong>${recipient}</strong>.</p>
       ${button('copy',icon('copy')+'Kopieer aanvraag','more')}
       <p role="status" id="vo-status"></p>
       <textarea readonly aria-label="Aanvraag om te kopiëren" hidden></textarea></div>`,
      `<a class="vo-primary" href="${escape(href)}">Open je e-mail${icon('mail')}</a>`,'checkout')
  }

  function open(next='cart',focusSelector='',same=false,source) {
    panel ??= createPanel(drawer)
    const panels = {cart:basketScreen,delivery:deliveryScreen,heating:heatingScreen,
      ...(requestMode ? checkout?.screens : {checkout:checkoutScreen,review:reviewScreen}), ...manual?.screens}
    if (!Object.hasOwn(panels,next)) next='cart'
    if (!checkout && next==='review'&&(!details.guest||!details.postcode||!details.town||(manualMode&&!details.email))) next='checkout'
    if (manualMode&&!manual&&['checkout','review'].includes(next)) next='cart'
    if (['review','checkout'].includes(next)&&!count()) next='cart'
    if (checkout) next=checkout.route(next)
    if (manual) next=manual.route(next)
    if (next!=='cart'||!same) removed=null
    const pos = same ? drawer.querySelector('.vo-main')?.scrollTop || 0 : 0
    view=next
    panel.sheet.innerHTML=panels[view]()
    drawer.classList.toggle('packing',next==='cart'&&!same)
    panel.show(source,same)
    checkout?.mounted(view)
    manual?.mounted(view)
    drawer.querySelector('.vo-main').scrollTop=pos
    const focus=focusSelector && drawer.querySelector(focusSelector)
    ;(focus || drawer.querySelector('#vo-title')).focus({preventScroll:true})
    if (focus) focus.scrollIntoView({block:'nearest'})
    const receipt=view==='payment'&&commerce?.state().payment
    if(receipt?.status==='paid'&&confirmed!==receipt.id) {
      confirmed=receipt.id
      signal('ready')
    }else signal(view==='received'?'ready':view)
  }

  function remember() {
    const form=drawer.querySelector('#vo-address')
    if (form) {
      const values=Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,v.trim()]))
      if (checkout) checkout.remember(values)
      else details=values
    }
  }
  const validCode = value => /^[1-9][0-9]{3}[A-Z]{2}$/.test(value.toUpperCase().replace(/\s/g,''))
  const validEmail = el => !el.validity.typeMismatch && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(el.value.trim())
  drawer.addEventListener('input', ({target}) => {
    if (checkout) return
    if (!target.matches('#vo-address input[aria-invalid=true]')) return
    if (target.name==='email'&&!validEmail(target)) return
    if (target.name==='postcode' ? !validCode(target.value) : !target.value.trim()) return
    target.setAttribute('aria-invalid','false')
    drawer.querySelector('#vo-'+target.name+'-error').textContent=''
  })
  drawer.addEventListener('submit', event => {
    event.preventDefault()
    if (event.target.id!=='vo-address') return
    remember()
    if (checkout) return void checkout.review(event.target)
    const code=details.postcode.toUpperCase().replace(/\s/g,'')
    const invalid={
      guest: !details.guest && 'Vul je naam in.',
      ...(manualMode?{email: !validEmail(event.target.elements.email) && 'Vul een geldig e-mailadres in.'}:{}),
      postcode: !validCode(code) && 'Gebruik vier cijfers en twee letters, zoals 1234 AB.',
      town: !details.town && 'Vul je woonplaats in.'
    }
    let focus
    for (const [k,msg] of Object.entries(invalid)) {
      const input=event.target.elements[k],error=drawer.querySelector('#vo-'+k+'-error')
      error.textContent=msg || ''
      input.setAttribute('aria-invalid',String(!!msg))
      input.setAttribute('aria-describedby',error.id)
      if (msg) focus ||= input
    }
    if (focus) return focus.focus()
    details.postcode=code.slice(0,4)+' '+code.slice(4)
    open('review')
  })
  async function copyDraft() {
    const note=drawer.querySelector('#vo-status')
    const text=draft()
    try {
      await navigator.clipboard.writeText(text)
      if (!note.isConnected) return
      note.textContent='Gekopieerd. Plak de tekst in je e-mail en verstuur de aanvraag.'
      signal('ready')
    } catch {
      if (!note.isConnected) return
      note.textContent='Kopieer de geselecteerde tekst en plak hem in je e-mail.'
      const area=drawer.querySelector('textarea')
      area.hidden=false
      area.value=text
      area.focus()
      area.select()
      area.scrollIntoView({block:'nearest'})
    }
  }
  drawer.addEventListener('close', () => {
    if (drawer.open) return
    view=''
    removed=null
    details={}
    checkout?.reset()
    manual?.reset()
    panel.sheet.replaceChildren()
    signal('closed')
  })
  drawer.addEventListener('click', event => {
    const target=event.target.closest('[data-vo]')
    if (!target || target.disabled) return
    const {vo:cmd,id}=target.dataset
    if (cmd==='close') return panel.close()
    if (cmd==='faq') return panel.close(()=>window.dispatchEvent(new Event('rookfaq')))
    if (cmd==='menu') {
      // Bereid de menukaart achter de dimlaag voor, net als de mobiele navigatie.
      window.dispatchEvent(new Event('vpmenu'))
      return panel.close(()=>document.querySelector('#shop-title').focus({preventScroll:true}))
    }
    if (cmd==='copy') return void copyDraft()
    if (cmd==='undo' && removed) {
      const {id,before,after}=removed
      removed=null
      const restored=replaceIf(after,before)
      open('cart',restored ? `[data-vo=minus][data-id="${id}"]` : '',true)
      if (!restored) drawer.querySelector('#vo-error').textContent='Je box of de voorraad is gewijzigd. Je kunt dit gerecht niet meer herstellen.'
      return
    }
    if (checkout && checkout.handle(cmd)) return
    if (manual && manual.handle(cmd,details)) return
    if (['plus','minus','trash'].includes(cmd)) {
      const next=cmd==='trash' ? 0 : quantities[id]+(cmd==='plus'?1:-1)
      const ids=Object.keys(quantities), index=ids.indexOf(id)
      const neighbor=ids[index+1] || ids[index-1]
      const before=commerce&&!next ? cart() : null
      if (set(id,next)) {
        removed=before ? {id,before,after:cart()} : null
        const focus=next ? `[data-id="${id}"][data-vo="${next>=product(id).stock?'minus':cmd}"]` :
          neighbor ? `[data-id="${neighbor}"][data-vo="${cmd}"]` : '.vo-primary'
        open('cart',focus,true)
      }
      return
    }
    remember()
    open(cmd)
  })
  function updateOpenCart(message) {
    if (drawer.open && ['cart','checkout','review'].includes(view)) {
      if (drawer.classList.contains('closing') || checkout?.submitting() || manual?.pending()) return
      remember()
      open('cart')
      if (message) {
        const error=drawer.querySelector('#vo-error')
        error.textContent=message
        error.focus()
      }
    }
  }
  const matchesCart=next=>Object.keys(next).length===Object.keys(quantities).length &&
    Object.keys(next).every(id=>next[id]===quantities[id])
  window.addEventListener('storage', event => {
    if (event.key!==basketKey && event.key!==null) return
    const next=restore(event.newValue)
    if (commerce && matchesCart(next)) return
    quantities=next
    change(false,!payMode)
    if(payMode)commerce?.retry()
    updateOpenCart('Je box is in een ander venster gewijzigd. Controleer je gerechten.')
  })
  const checkout=commerce && window.createCheckout?.({commerce,drawer,open,frame,icon,button,escape,money,lines,total,ticketLines})
  const manual=manualMode ? window.createManualOrder?.({drawer,open,frame,button,primary,escape,money,lines,cart,replaceIf,product,ticketLines,recipient}) : null
  if (checkout) window.addEventListener('rookcommerce',()=>{
    if (view!=='cart'||!drawer.open||drawer.classList.contains('closing')||offers()===shownOffers) return
    const active=document.activeElement?.dataset
    const focus=active?.id ? `[data-vo="${active.vo}"][data-id="${active.id}"]:not(:disabled)` : ''
    open('cart',focus,true)
  })
  window.order = { add, set, replaceIf, cart, count, total, open:(next,source)=>open(next,'',false,source), reset:()=>panel?.reset(), postcode: () => '' }
  commerce?.connect({cart,replace(next){
    if (matchesCart(next)) return
    quantities={...next}
    change(true,false)
    updateOpenCart()
  }})
})()
