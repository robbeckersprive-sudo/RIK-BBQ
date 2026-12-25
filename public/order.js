// The only persisted data is a list of product IDs and quantities.
// Delivery details live in this dialog only and are discarded when it closes.
;(() => {
  'use strict'
  const { products, money } = window.VP
  const { delivery, deliveryRules, demoOrders } = window.VPOrders
  const api = document.querySelector('meta[name="vuurpost-api"]')?.content
  const offlinePayment = demoOrders(products)
  const basketKey = 'vuurpost:box:1'
  const product = id => products.find(p => p.id === id)
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c =>
    ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c])
  const drawer = document.createElement('dialog')
  drawer.className = 'vo'
  drawer.setAttribute('aria-labelledby', 'vo-title')
  document.body.append(drawer)

  const paths = {
    plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', close: 'M5 5l14 14M19 5L5 19',
    back: 'M20 12H4M11 5l-7 7 7 7', arrow: 'M4 12h16M13 5l7 7-7 7',
    check: 'M4 12l5 5L20 6',
    trash: 'M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15M10 10v7m4-7v7',
    pin: 'M12 22S4 14 4 9a8 8 0 1 1 16 0c0 5-8 13-8 13Zm0-10a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
    box: 'M3 7l9-4 9 4v10l-9 4-9-4zm0 0 9 4 9-4m-9 4v10m-5-16 9 4',
    fire: 'M7 10c4-3 5-6 5-8 4 3 8 8 8 13a8 8 0 0 1-16 0c0-2 1-5 2-6l1 1Zm5 12c-3-1-4-5 0-9 4 4 3 8 0 9Z'
  }
  const icon = key => `<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`
  const button = (cmd, label, style = 'link', attrs = '') =>
    `<button class="vo-${style}" type="button" data-vo="${cmd}" ${attrs}>${label}</button>`
  const primary = (cmd, label) => button(cmd, label + icon('arrow'), 'primary')
  const submit = (form, label) => `<button type="submit" class="vo-primary" form="vo-${form}">${label}${icon('arrow')}</button>`
  const entry = (key, label) => `<button type="button" class="vo-icon" data-vo="${key}" aria-label="${label}">${icon(key)}</button>`
  const promise = '<p class="vo-promise">Gegaard · Gekoeld bezorgd · Thuis opwarmen</p>'
  const row = (a, b, cls = '') => `<div class="vo-row ${cls}"><span>${a}</span><span>${b}</span></div>`
  const feedback = '<p id="vo-feedback" tabindex="-1" role="alert"></p>'

  function restore(value) {
    const next = {}
    try {
      const parsed = JSON.parse(value)
      for (const p of products) {
        const n = parsed?.[p.id]
        if (Number.isSafeInteger(n) && n > 0 && p.stock > 0) next[p.id] = Math.min(n, p.stock)
      }
    } catch { /* Treat corrupt storage like a fresh visit. */ }
    return next
  }

  let quantities = {}
  try { quantities = restore(localStorage.getItem(basketKey)) } catch { /* Private browsing. */ }
  let zipcode = '', slotId = '', formData = {}, receipt = null
  let view = '', returnTo = '', currentKey = '', busy = false, goToPayment = false
  let lastFocus = null
  const cart = () => ({ ...quantities })
  const count = () => Object.values(quantities).reduce((sum, qty) => sum + qty, 0)
  const lines = () => Object.entries(quantities).map(([id,qty]) => ({ id, qty, price: product(id).price }))
  const total = () => lines().reduce((sum, line) => sum + line.qty * line.price, 0)
  const currentSlot = () => delivery(zipcode).windows?.find(w => w.id === slotId && w.available)
  const signal = () => window.dispatchEvent(new Event('cartchange'))
  function change(save = true) {
    if (save) {
      try { localStorage.setItem(basketKey, JSON.stringify(quantities)) } catch { /* Keep in memory. */ }
    }
    currentKey = ''
    signal()
  }
  function set(id, qty) {
    const p = product(id)
    if (busy || !p || !Number.isSafeInteger(qty) || qty < 0 || qty > p.stock) return false
    if (qty === (quantities[id] || 0)) return false
    if (qty) quantities[id] = qty
    else delete quantities[id]
    change()
    return true
  }
  function add(id, qty = 1) {
    if (!Number.isSafeInteger(qty) || qty <= 0) return false
    return set(id, (quantities[id] || 0) + qty)
  }
  function freshKey() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
  }

  function cartLine({ id, qty, price }) {
    const p = product(id)
    const adjust = (cmd, label, disabled = false) => button(cmd, icon(cmd), 'icon',
      `data-id="${id}" aria-label="${label} ${escape(p.name)}" ${disabled ? 'disabled' : ''}`)
    return `<li class="vo-dish">
      <img src="${escape(p.image)}" alt="" width="90" height="90">
      <div>
        ${row(escape(p.name), money(qty * price), 'vo-bold')}
        <p>${p.weight} g per portie · ${money(price)}</p>
        <div class="vo-tools">
          <div class="vo-counter">${adjust('minus', 'Minder')}<span>${qty}</span>${adjust('plus', 'Meer', qty >= p.stock)}</div>
          ${qty >= p.stock ? '<small>Maximum</small>' : ''}
          ${adjust('trash', 'Verwijder')}
        </div>
      </div>
    </li>`
  }
  function summary(cost, fee) {
    const known = typeof fee === 'number'
    return `<div class="vo-summary">
      ${row('Subtotaal', money(cost))}
      ${row('Bezorging', known ? money(fee) : 'Na postcodecheck')}
      ${row(known ? 'Totaal' : 'Excl. bezorging', money(cost + (fee || 0)), 'vo-bold vo-total')}
    </div>`
  }
  function compact(items) {
    return `<ul class="vo-compact">${items.map(item => {
      const p = product(item.id)
      return `<li>${row(escape(item.qty) + ' × ' + escape(p.name), money(item.price * item.qty))}</li>`
    }).join('')}</ul>`
  }

  function frame(title, content, footer, back = '') {
    return `
      <header class="vo-top">
        ${back ? button(back, icon('back') + ' Terug', 'back') : ''}
        <span class="vo-tag">VUURPOST &nbsp; / &nbsp; DEMO</span>
        ${entry('close','Sluiten')}
      </header>
      <section class="vo-main">
        <h2 tabindex="-1" id="vo-title">${title}</h2>
        ${content}
        ${feedback}
      </section>
      ${footer ? `<footer class="vo-bottom">${footer}</footer>` : ''}
    `
  }
  function basketScreen() {
    if (!count()) return frame('Je BBQ-box', `<div class="vo-empty">${icon('box')}
      <h3>Je box is nog leeg.</h3><p>Kies je favoriete vlees of begin met een bijgerecht.</p></div>`,
      primary('menu','Bekijk het menu'))
    const check = zipcode ? delivery(zipcode) : null
    const location = check
      ? `<div class="vo-location">${icon('pin')}<span>Bezorgen op <strong>${check.postcode}</strong></span>${button('edit','Wijzig')}</div>`
      : button('edit', icon('pin') + ' Check je postcode', 'location')
    return frame('Je BBQ-box', `${promise}
      <ul class="vo-items">${lines().map(cartLine).join('')}</ul>
      ${button('menu', icon('plus') + ' Meer toevoegen', 'more')}
      ${location}
      ${summary(total(), check?.fee)}
      <p class="vo-note">Alle prijzen zijn voorbeelden. Je kunt de bestelroute zonder betaling uitproberen.</p>`,
      primary(check ? 'checkout' : 'start', 'Naar afrekenen'))
  }

  function deliveryScreen() {
    const result = delivery(zipcode)
    const first = result.windows?.find(w => w.available)
    const ready = first
      ? `<section class="vo-result" role="status">
          <h3>${icon('check')}We bezorgen op ${result.postcode}</h3>
          <p>Eerste testmoment</p>
          <strong>${first.day} · ${first.time}</strong>
          ${row('Gekoelde bezorging',money(result.fee))}
          ${row('Minimum bestelbedrag',result.minimum ? money(result.minimum) : 'Geen')}
        </section>`
      : ''
    return frame('Check je postcode', `
      <p class="vo-lead">Ontdek wanneer je BBQ-box kan komen en wat de bezorging kost.</p>
      <form class="vo-field" id="vo-delivery" autocomplete="off">
        <label for="vo-zip">Postcode</label>
        <div class="vo-zipline"><input id="vo-zip" name="postcode" type="text" placeholder="1234 AB" value="${escape(zipcode)}"
             maxlength="9" autocapitalize="characters" autocorrect="off" spellcheck="false" aria-describedby="vo-feedback">
          <button type="submit" class="vo-dark">Check</button>
        </div>
      </form>
      ${ready}
      <p class="vo-note">Fictief bezorggebied en voorbeeldprijzen. Test met <strong>1234 AB</strong> of met <strong>9999 ZZ</strong> voor een adres buiten het gebied.</p>`,
      first ? primary(count() ? (returnTo === 'cart' && !goToPayment ? 'cart' : 'checkout') : 'menu',
                        count() ? (returnTo === 'cart' && !goToPayment ? 'Terug naar je box' : 'Verder naar afrekenen') : 'Bekijk het menu') : '',
      returnTo)
  }
  function field(key, label, placeholder, type = 'text') {
    return `<label class="vo-field"><span>${label}</span>
      <input type="${type}" name="${key}" value="${escape(formData[key])}" placeholder="${placeholder}"
       required maxlength="100" ${type === 'text' ? 'pattern=".*[^ ].*"' : ''}>
    </label>`
  }
  function checkoutScreen() {
    const slots = delivery(zipcode).windows
    const selected = currentSlot() || slots.find(w => w.available)
    slotId = selected?.id || ''
    const opts = slots.map(w => `<label class="vo-window">
      <input type="radio" name="slot" value="${w.id}" required ${w.id === slotId ? 'checked' : ''} ${w.available ? '' : 'disabled'}>
      <span>${w.day}<span>${w.time}</span></span>${w.available ? '' : '<small>Vol</small>'}
    </label>`).join('')
    return frame('Afrekenen', `
      <p class="vo-lead">Bestel als gast met fictieve gegevens. Ze blijven in dit venster.</p>
      <form id="vo-address" autocomplete="off">
        <div class="vo-headline"><h3>Je gegevens</h3>${button('fill','Vul testgegevens in')}</div>
        ${field('guest','Naam','Alex de Kok')}
        ${field('email','E-mailadres','alex@example.com','email')}
        <div class="vo-street">${field('street','Straat','Rookstraat')}${field('number','Huisnr.','7 A')}</div>
        <div class="vo-town"><div>Postcode <strong>${zipcode}</strong>${button('edit','Wijzig')}</div>${field('town','Woonplaats','Proefstad')}</div>
        <fieldset><legend>Bezorgmoment</legend><div class="vo-options">${opts}</div></fieldset>
      </form>`, submit('address','Bekijk je bestelling'), 'cart')
  }
  function reviewScreen() {
    const slot = currentSlot()
    return frame('Laatste check', `${promise}
      <div class="vo-headline"><h3>Je bestelling</h3>${button('cart','Wijzig')}</div>
      ${compact(lines())}
      ${summary(total(), delivery(zipcode).fee)}
      <div class="vo-headline"><h3>Bezorging</h3>${button('checkout','Wijzig')}</div>
      <div class="vo-address">
        <p>${escape(formData.guest)}<br>${escape(formData.street)} ${escape(formData.number)}<br>${zipcode} ${escape(formData.town)}</p>
        <p>${slot.day} · ${slot.time}</p>
      </div>
      <p class="vo-note">Dit is een testbetaling. Er wordt geen geld afgeschreven, geen e-mail verstuurd en niets bezorgd.</p>
      <details class="vo-test"><summary>Andere betaaluitkomsten testen</summary>
        ${button('failed','Betaling laten mislukken')} ${button('cancel','Betaling afbreken')}
      </details>`,
      primary('paid', 'Testbetaling · ' + money(total() + delivery(zipcode).fee)), 'checkout')
  }

  function receiptScreen() {
    return frame('Test geslaagd', `
      <div class="vo-receipt">
        <p class="vo-stamp">VUURPOST</p>
        <span class="vo-ref">${escape(receipt.reference)}</span>
        <h3>Je BBQ-box</h3>
        ${compact(receipt.items)}
        ${summary(receipt.subtotal, receipt.fee)}
        <p>${escape(receipt.slot.day)} · ${escape(receipt.slot.time)}</p>
      </div>
      <p class="vo-note">De test is afgerond. Er volgt geen echte betaling, bevestigingsmail of bezorging.</p>
      ${button('menu', 'Terug naar het menu', 'more')}`,
      primary('done','Alles tegelijk op tafel'))
  }

  function heatItems() {
    if (view === 'done' && receipt) return receipt.items
    if (count()) return lines()
    return products.map(p => ({id:p.id, qty:1}))
  }
  function canSchedule(rows) {
    return rows.length && rows.every(({id, qty}) => {
      const p = product(id)
      return p.heat && p.utensils && p.parallelReady && qty === 1 &&
        Number.isSafeInteger(p.minutes) && p.minutes > 0 && p.minutes < 1440
    })
  }
  function heatingScreen() {
    const rows = heatItems()
    const planner = canSchedule(rows) ? `
      <label class="vo-field">Gewenste etenstijd
        <input id="vo-time" type="time">
      </label>
      <div id="vo-plan" aria-live="polite"></div>` : ''
    return frame(view === 'done' ? 'Alles tegelijk op tafel' : 'Thuis opwarmen', `
      <p class="vo-lead">De gerechten zijn al gegaard. Je ontvangt ze gekoeld en warmt ze thuis op volgens de instructies op de verpakking.</p>
      ${planner}
      <ul class="vo-heat">${rows.map(({id,qty}) => {
        const p = product(id)
        return `<li><img width="66" height="66" alt="" src="${escape(p.image)}">
          <div><h3>${qty > 1 ? qty+' × ' : ''}${escape(p.name)}</h3>
          ${p.heat && p.utensils ? `<p><b>${escape(p.utensils)}</b></p>` : ''}
          <p>${escape(p.heat || 'Opwarminstructies volgen na bevestiging door de keuken.')}</p></div></li>`
      }).join('')}</ul>`, view === 'done' ? primary('menu','Terug naar het menu') : '',
      view === 'done' ? 'receipt' : '')
  }
  function updatePlan(time) {
    const rows = heatItems()
    if (!canSchedule(rows)) return
    const plan = drawer.querySelector('#vo-plan')
    const [hours, mins] = time.split(':').map(Number)
    const target = 60 * hours + mins
    if (!Number.isFinite(target)) { plan.textContent = ''; return }
    plan.innerHTML = rows.map(r => product(r.id)).sort((a,b) => b.minutes - a.minutes).map(p => {
      const date = new Date((target - p.minutes + 1440)*60000)
      return row(escape(p.name), (target < p.minutes ? 'Gisteren ' : '') + date.toISOString().slice(11,16))
    }).join('')
  }

  function open(next = 'cart', focusSelector = '', same = false) {
    if (busy) return
    if (!drawer.open) {
      lastFocus = document.activeElement
      returnTo = ''
      goToPayment = false
    }
    const panels = {
      cart: basketScreen, delivery: deliveryScreen, checkout: checkoutScreen,
      review: reviewScreen, receipt: receiptScreen, done: heatingScreen, heating: heatingScreen
    }
    if (!Object.hasOwn(panels, next) || (['receipt','done'].includes(next) && !receipt)) next = 'cart'
    if (next === 'review' && (!formData.guest || !currentSlot())) next = 'checkout'
    if (next === 'checkout' && !zipcode) next = 'delivery'
    if (['checkout', 'review'].includes(next) && !count()) next = 'cart'
    const pos = same ? drawer.querySelector('.vo-main')?.scrollTop || 0 : 0
    view = next
    drawer.innerHTML = panels[view]()
    if (!drawer.open) drawer.showModal()
    const main = drawer.querySelector('.vo-main')
    main.scrollTop = pos
    const focus = focusSelector && drawer.querySelector(focusSelector)
    ;(focus || drawer.querySelector('#vo-title')).focus({preventScroll: true})
  }
  function showError(text, focus = false) {
    const error = drawer.querySelector('#vo-feedback')
    error.textContent = text
    if (focus) error.focus()
  }
  function remember() {
    const form = drawer.querySelector('#vo-address')
    if (form) {
      formData = Object.fromEntries(new FormData(form))
      if (slotId !== formData.slot) currentKey = ''
      slotId = formData.slot
    }
  }
  function close() {
    if (!busy && drawer.open) drawer.close()
  }
  drawer.addEventListener('cancel', event => { if (busy) event.preventDefault() })
  drawer.addEventListener('close', () => {
    if (drawer.open) return
    view = ''
    formData = {}
    drawer.replaceChildren()
    if (lastFocus?.isConnected && document.activeElement === document.body) lastFocus.focus({preventScroll:true})
    lastFocus = null
  })
  let startedOutside = false
  drawer.addEventListener('pointerdown', e => { startedOutside = e.target === drawer && e.clientX < drawer.getBoundingClientRect().left })
  drawer.addEventListener('input', event => {
    if (event.target.id === 'vo-time') updatePlan(event.target.value)
    if (event.target.id === 'vo-zip') {
      drawer.querySelector('.vo-result')?.remove()
      drawer.querySelector('.vo-bottom')?.remove()
      showError('')
      event.target.removeAttribute('aria-invalid')
    }
  })
  drawer.addEventListener('submit', event => {
    event.preventDefault()
    if (event.target.id === 'vo-address') {
      remember()
      if (!currentSlot()) {
        open('checkout')
        return showError('Het tijdvak is niet meer beschikbaar. Kies opnieuw.', true)
      }
      open('review')
    }
    if (event.target.id === 'vo-delivery') {
      const field = event.target.elements.postcode
      const result = delivery(field.value)
      if (result.error) {
        field.setAttribute('aria-invalid','true')
        showError(result.message)
        field.focus()
        return
      }
      if (zipcode !== result.postcode) {
        zipcode = result.postcode
        slotId = ''
        change(false)
      }
      open('delivery', '.vo-primary')
    }
  })

  async function pay(scenario) {
    if (busy || view !== 'review') return
    const request = {
      key: currentKey ||= freshKey(), items: lines(), total: total() + deliveryRules.fee,
      slot: slotId, postcode: zipcode, scenario
    }
    busy = true
    drawer.setAttribute('aria-busy','true')
    drawer.querySelectorAll('button').forEach(button => button.disabled = true)
    drawer.querySelector('.vo-primary').textContent = 'Testbetaling controleren…'
    let result
    try {
      if (api) {
        const response = await fetch(api, {
          method:'POST', headers:{ 'Content-Type':'application/json' },
          body:JSON.stringify(request), signal: AbortSignal.timeout(10000)
        })
        result = await response.json()
        if (!response.ok && !result.error) throw new Error('testorder')
      } else result = offlinePayment(request)
    } catch {
      result = {error:'network',message:'We konden de testbetaling niet controleren. Probeer het opnieuw.'}
    } finally {
      busy = false
      drawer.removeAttribute('aria-busy')
    }
    if (result.status !== 'demo-paid' || !result.reference || result.total !== request.total) {
      if (result.error === 'token') currentKey = ''
      open(result.error === 'slot' ? 'checkout' : ['stock','cart','price','token'].includes(result.error) ? 'cart' : 'review')
      return showError(result.message || 'Testbetaling mislukt. Probeer het opnieuw.', true)
    }
    receipt = result
    formData = {}
    slotId = ''
    quantities = {}
    change()
    open('receipt')
  }

  drawer.addEventListener('click', event => {
    if (busy) return
    if (event.target === drawer && startedOutside) return close()
    const target = event.target.closest('[data-vo]')
    if (!target || target.disabled) return
    const { vo: cmd, id } = target.dataset
    if (cmd === 'close') return close()
    if (cmd === 'menu') {
      close()
      window.dispatchEvent(new Event('vpmenu'))
      return
    }
    if (cmd === 'fill') {
      const fields = drawer.querySelector('#vo-address').elements
      const demo = {guest:'Alex de Kok',email:'alex@example.com',street:'Rookstraat',number:'7 A',town:'Proefstad'}
      for (const [k,v] of Object.entries(demo)) fields[k].value = v
      return
    }
    if (['plus','minus','trash'].includes(cmd)) {
      const n = quantities[id] || 0
      const next = cmd === 'trash' ? 0 : n + (cmd === 'plus' ? 1 : -1)
      if (set(id, next)) {
        const focus = next ? `[data-id="${id}"][data-vo="${next >= product(id).stock ? 'minus' : cmd}"]` : '.vo-more'
        open('cart', focus, true)
      }
      return
    }
    if (['paid','failed','cancel'].includes(cmd)) return void pay(cmd)
    remember()
    if (cmd === 'start' || cmd === 'edit') {
      returnTo = view
      goToPayment = cmd === 'start'
      open('delivery')
      return
    }
    open(cmd)
  })
  window.addEventListener('storage', event => {
    if (busy || (event.key !== basketKey && event.key !== null)) return
    quantities = restore(event.newValue)
    change(false)
    if (drawer.open && ['cart','checkout','review'].includes(view)) {
      remember()
      open('cart')
      showError('Je box is in een ander venster gewijzigd. Controleer je bestelling.', true)
    }
  })
  window.order = { add, set, cart, count, total, open, postcode: () => zipcode }
})()

