;(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const money = new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'})
  const time = new Intl.DateTimeFormat('nl-NL',{hour:'2-digit',minute:'2-digit',second:'2-digit'})
  const date = new Intl.DateTimeFormat('nl-NL',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
  const labels = new Map([['ideal','iDEAL'],['paypal','PayPal'],['creditcard','Creditcard']])
  const results = new Map([
    ['creating','Wordt gestart'],['open','Open'],['pending','In behandeling'],['authorized','Geautoriseerd'],
    ['paid','Testbetaling gelukt'],['failed','Mislukt'],['canceled','Geannuleerd'],['expired','Verlopen'],['review','Controle nodig']
  ])
  const sources = new Map([['webhook','Via webhook'],['return','Bij terugkeer'],['start','Bij aanvang'],['poll','Via statuscontrole']])
  const phases = ['idle','starting','ready','checking','connected','offline']
  const problem = 'Het lokale paneel reageert niet. Controleer of de server draait en ververs de status. Het wissen van een eventuele sleutel is nog niet bevestigd.'
  const store = 'http://127.0.0.1:4573/'
  let state, operation, controller, version = 0, refreshed, poll, until, previousMethods, previousOrders

  function text(id,message) {
    if ($(id).textContent !== message) $(id).textContent = message
  }
  function message(id,value='') {
    text(id,value)
    $(id).hidden = !value
  }
  function node(tag,value) {
    const element = document.createElement(tag)
    element.textContent = value
    return element
  }
  function clearKey() {
    $('key').value = ''
    $('key').removeAttribute('aria-invalid')
  }
  function removeStore() {
    $('store').removeAttribute('href')
    $('store').hidden = true
  }
  function methods(data) {
    const verified = data?.phase === 'connected'
    const found = new Set(verified ? data.methods : [])
    const signature = JSON.stringify([verified, ...found])
    if (signature === previousMethods) return
    previousMethods = signature
    $('methods').replaceChildren(...Array.from(new Set([...labels.keys(), ...found]), id => {
      const row = node('li','')
      row.toggleAttribute('data-found',found.has(id))
      row.append(node('strong',labels.get(id) || id),
        node('span',!verified ? 'Nog te controleren' : found.has(id) ? 'Gemeld door Mollie' : 'Niet gemeld'))
      return row
    }))
    text('method-note',verified ?
      'Dit geldt voor het testbedrag van deze proefbox. Controleer bij Mollie welke methoden je daadwerkelijk kunt kiezen.' :
      'Na het verbinden toont dit overzicht welke methoden Mollie voor dit testbedrag meldt. De keuze op de betaalpagina kan afwijken.')
  }
  function history(orders) {
    const signature = JSON.stringify(orders)
    if (signature === previousOrders) return
    previousOrders = signature
    $('empty').hidden = orders.length > 0
    $('orders').replaceChildren(...orders.map(order => {
      const entry = node('li','')
      const cell = (primary,secondary) => {
        const part = node('div','')
        part.append(node('strong',primary),node('small',secondary))
        entry.append(part)
        return part
      }
      cell(order.reference,date.format(order.created))
      cell(labels.get(order.method) || order.method || 'Nog geen methode',order.paymentId || 'Nog geen betaalnummer')
      cell(results.get(order.status) || 'Onbekende status',money.format(order.total/100)).toggleAttribute('data-paid',order.status === 'paid')
      cell(order.webhookSeen ? 'Webhook ontvangen' : 'Nog geen webhook',sources.get(order.verifiedBy) || 'Nog niet geverifieerd')
      return entry
    }))
  }
  function countdown() {
    clearTimeout(until)
    if (state?.phase !== 'connected') return
    const ms = state.expiresAt - Date.now()
    if (ms <= 0) {
      removeStore()
      text('expiry','De tijd is verstreken. Controleer de status voordat je verdergaat.')
      if (!operation) load('state')
      return
    }
    text('expiry','Actief tot ' + time.format(state.expiresAt) + '. Het tabblad sluiten wist de sleutel niet. Kies na afloop Verbreken & wissen.')
    until = setTimeout(countdown,ms + 50)
  }
  function render() {
    const phase = operation === 'tunnel' ? 'starting' : operation === 'connect' ? 'checking' : state?.phase
    const busy = Boolean(operation)
    const active = phase === 'connected' && state.expiresAt > Date.now()
    const access = ['ready','checking'].includes(phase)
    const connection = ['idle','starting','offline'].includes(phase)
    const step = active ? 3 : access ? 2 : 1
    for (let i=1;i<=3;i++) {
      const part = $('step-'+i)
      part.toggleAttribute('data-active',Boolean(phase) && i<=step)
      if (phase && i===step) part.setAttribute('aria-current','step')
      else part.removeAttribute('aria-current')
    }
    const headings = {
      idle:'Verbind de proefwinkel',starting:'Verbinding opzetten…',ready:'Voer je testsleutel in',
      checking:'Testsleutel controleren…',connected:'Je proefwinkel is klaar',offline:'Verbinding onderbroken'
    }
    const available = !!state?.available
    text('heading',operation==='disconnect' ? 'Verbinding verbreken…' :
      !phase ? 'Status onbekend' : connection && !available ? 'Cloudflare niet gevonden' : headings[phase])
    $('connection').hidden = !connection
    $('access').hidden = !access
    $('checkout').hidden = !active
    $('tunnel').disabled = busy || !available || phase==='starting'
    text('tunnel',phase==='starting' ? 'Verbinding controleren' : phase==='offline' ? 'Opnieuw verbinden' : 'Start webhookverbinding')
    $('key').disabled = busy || phase!=='ready'
    $('connect').disabled = $('key').disabled
    if (phase!=='ready') clearKey()
    $('probe').hidden = !['ready','connected'].includes(phase)
    $('probe').disabled = busy
    text('probe',operation==='probe' ? 'Bezig…' : 'Controleer')
    $('disconnect').hidden = phase==='idle'
    $('disconnect').disabled = operation==='disconnect'
    text('disconnect',connection || phase==='ready' ? 'Verbinding stoppen' : 'Verbreken & wissen')
    const verified = state?.verifiedAt
    text('probe-status',phase==='starting' ? 'Wordt gecontroleerd…' : phase==='offline' ? 'Onbereikbaar' :
      verified ? 'Bereikbaar om ' + time.format(verified) : 'Nog niet gecontroleerd')
    if (active && !busy) {
      $('store').href = store
      $('store').hidden = false
    } else removeStore()
    text('total',money.format((state?.total || 3085)/100))
    methods(active ? state : null)
    history(state?.orders || [])
    text('updated',refreshed ? 'Bijgewerkt om '+time.format(refreshed) : '')
    if (!busy) message('notice',state?.message || (connection && !available ?
      'De vereiste lokale tunnelsoftware is niet beschikbaar. De proefwinkel blijft uitgeschakeld.' : ''))
    countdown()
  }
  function schedule() {
    clearTimeout(poll)
    if (!document.hidden && !operation && state) poll = setTimeout(()=>load('state'),4000)
  }
  function safeMessage(value) {
    return typeof value==='string' && value.length < 380 && !/(?:test|live)_\w+/i.test(value) ? value : ''
  }
  async function load(action) {
    if (operation && action!=='disconnect')return
    const generation = ++version
    clearTimeout(poll)
    controller?.abort()
    const request = new AbortController()
    controller = request
    const timeout = setTimeout(()=>request.abort(),action==='tunnel' ? 75000 : action==='state' ? 12000 : 25000)
    try {
      // Geen formulier, browseropslag of leesroute. Leeg het veld direct na serialisatie.
      let body = action==='connect' ? JSON.stringify({key:$('key').value}) : '{}'
      if (action!=='state') {
        operation=action
        message('alert')
        message('notice')
        render()
      }
      const pending = fetch('/api/'+action,{
        method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
        signal:request.signal,headers:{'Content-Type':'application/json','X-Rook-Panel':'1'},body
      })
      body = ''
      const response = await pending
      const data = await response.json()
      if (generation!==version)return
      if (!response.ok) {
        if (action==='state' || action==='disconnect')throw new Error()
        clearKey()
        message('alert',safeMessage(data?.error) || 'Controle mislukt. Ververs de status en probeer opnieuw.')
        $('retry').hidden=false
        return
      }
      if (!phases.includes(data.phase) || !Array.isArray(data.methods) || !Array.isArray(data.orders) ||
          (data.phase==='connected' && (!Number.isFinite(data.expiresAt) || data.expiresAt<=Date.now()))) throw new Error()
      state = {...data,message:safeMessage(data.message)}
      refreshed = Date.now()
      if (action!=='state' || !$('retry').hidden) message('alert')
      $('retry').hidden=true
    } catch {
      if(generation!==version)return
      state = refreshed = null
      clearKey()
      removeStore()
      message('alert',problem)
      $('retry').hidden=false
    } finally {
      clearTimeout(timeout)
      if (generation===version) {
        operation = null
        render()
        if (action==='tunnel' && state?.phase==='ready') $('key').focus()
        else if (action!=='state' && action!=='probe') $('heading').focus()
        schedule()
      }
    }
  }
  function connect() {
    if ($('key').disabled || state?.phase!=='ready' || operation)return
    if (!/^test_[A-Za-z0-9]{20,128}$/.test($('key').value)) {
      clearKey()
      $('key').setAttribute('aria-invalid','true')
      message('alert','Vul alleen de volledige Mollie-testsleutel in. De invoer is gewist.')
      $('key').focus()
      return
    }
    load('connect')
  }
  $('key').addEventListener('keydown',event=>{
    if(event.key==='Enter' && !event.isComposing){event.preventDefault();connect()}
  })
  $('key').addEventListener('input',()=>{
    $('key').removeAttribute('aria-invalid')
    message('alert')
  })
  $('connect').addEventListener('click',connect)
  for(const name of ['tunnel','probe','disconnect'])$(name).addEventListener('click',()=>load(name))
  $('retry').addEventListener('click',()=>load('state'))
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden)clearTimeout(poll)
    else if (!operation)load('state')
  })
  window.addEventListener('pagehide',()=>{
    ++version
    controller?.abort()
    clearTimeout(poll)
    clearTimeout(until)
    operation=state=null
    clearKey()
    removeStore()
  })
  window.addEventListener('pageshow',event=>{if(event.persisted)load('state')})
  clearKey()
  load('state')
})()
