;(() => {
  'use strict'

  const $ = id => document.getElementById(id)
  const hosted = ['/proef','/proef/','/proef/index.html'].includes(location.pathname)
  const home = hosted ? '/proef' : '/'
  const format = new Intl.NumberFormat('nl-NL', {style:'currency', currency:'EUR'})
  const money = cents => format.format(cents / 100)
  const methods = new Map([['ideal','iDEAL'], ['paypal','PayPal'], ['creditcard','Kaart']])
  const methodLabel = id => methods.get(id) || (id === 'bancontact' ? 'Bancontact' : id)
  const names = new Map([
    ['creating',['We starten de betaling','De uitkomst is nog onzeker. Controleer de status van deze poging voordat je verdergaat.']],
    ['open',['Je betaling staat open','Ga verder met dezelfde betaling. Heb je al betaald? Controleer dan eerst de status.']],
    ['pending',['Nog even geduld','Er is nog geen definitieve uitslag. Betaal niet opnieuw.']],
    ['authorized',['Toestemming gegeven','De betaling is geautoriseerd. We wachten op de definitieve betaalstatus. Betaal niet opnieuw.']],
    ['paid',['Proefbetaling gelukt','Je testbetaling is bevestigd. Je testorder blijft apart bewaard. Er gaat geen bestelling naar de keuken.']],
    ['canceled',['Betaling geannuleerd','Je hebt de proefbetaling afgebroken. Je kunt je box aanpassen en de test opnieuw doen.']],
    ['expired',['Betaling verlopen','De tijd om af te rekenen is voorbij. Je kunt met dezelfde box een nieuwe proef starten.']],
    ['failed',['Betaling mislukt','De proefbetaling is niet gelukt. Controleer de bon en probeer opnieuw.']],
    ['review',['Controle nodig','De gegevens van deze poging vragen om controle. Start geen nieuwe betaling.']]
  ])
  const terminal = ['paid','failed','expired','canceled']
  const latest = {start:'Controle bij start',webhook:'Webhook + statuscontrole',return:'Terugkeer + statuscontrole',poll:'Statuscontrole'}
  const counts = new Map()
  let mode, products, quote, order, busy = false, recovering = false
  let requestId, revision = 0, polls = 0, timer

  function node(tag, value = '', className = '') {
    const el = document.createElement(tag)
    if (className) el.className = className
    el.textContent = value
    return el
  }
  function image(file) {
    const img = node('img')
    img.src = '/assets/' + file + '.webp'
    img.alt = ''
    return img
  }
  async function post(action, data = {}) {
    const response = await fetch((hosted ? '/api/proef?actie=' : '/api/') + action, {
      method:'POST', credentials:'same-origin', cache:'no-store', redirect:'error',
      headers:{'Content-Type':'application/json'}, body:JSON.stringify(data),
      signal:AbortSignal.timeout(22000)
    })
    if (!response.ok) {
      const body = await response.json().catch(() => null)
      throw Object.assign(new Error(),{status:response.status,code:body?.code})
    }
    return response.json()
  }
  function showIssue(error, startup = false) {
    const login = hosted && error?.status === 401
    const needsKey = hosted && error?.status === 503 && error.code === 'KEY_REQUIRED'
    const problem = hosted && error?.status === 503 && ({
      KEY_TYPE:['Andere sleutel nodig','Vercel herkent geen sleutel die met test_ begint. Gebruik de Test API key van je Mollie-profiel. Sla de wijziging op en kies Redeploy.'],
      KEY_FORMAT:['Controleer de testsleutel','Controleer of je de volledige Test API key hebt geplakt, zonder maskering of extra tekst. Sla de wijziging op in Vercel en kies Redeploy.'],
      DENIED:['Mollie weigert toegang','Controleer of de Test API key in Vercel nog geldig is voor dit Mollie-profiel.'],
      DATABASE:['Geen databaseverbinding','De testdatabase kon niet worden geopend. Probeer het later opnieuw.'],
      CONFIG:['Proef nog niet ingericht','Controleer in Vercel de instellingen voor de Mollie-testomgeving en de aparte testdatabase. Je kunt de keuken gewoon blijven gebruiken.']
    })[error.code]
    if (!login && !problem && !needsKey && !startup) return false
    clearTimeout(timer)
    ++revision
    $('receipt').hidden = $('result').hidden = $('shop').hidden = true
    $('startup').hidden = false
    $('open-kitchen').hidden = !hosted
    $('reset-shop').hidden = hosted
    $('stage').textContent = login ? 'Testcheckout · Alleen voor het team' : 'Testcheckout'
    $('page-title').textContent = login ? 'Log in via de keuken' : needsKey ? 'Testdatabase verbonden' : problem ? problem[0] : 'Even geen verbinding'
    $('lead').textContent = login ?
      'Open de keuken in een nieuw tabblad en log in met je studiocode. Kom daarna hier terug en laad deze pagina opnieuw.' :
      needsKey ? 'Voeg in Vercel bij rik-bbq onder Production de Secret MOLLIE_TEST_API_KEY toe. Gebruik uitsluitend de testsleutel. Kies daarna Redeploy en laad deze pagina opnieuw.' :
      problem ? problem[1] :
      'We kunnen je proef nog niet ophalen. Laad de pagina straks opnieuw in dezelfde browser. Een terugkeer naar deze pagina is geen betaalbewijs.'
    document.title = $('page-title').textContent + ' · rookgoed. test'
    document.querySelector('.skip').hidden = true
    $('page-title').focus()
    return true
  }
  function warn(text = '') {
    $('alert').hidden = !text
    $('alert').textContent = text
  }
  function items() {
    return products.filter(p => counts.get(p.id)).map(p => ({id:p.id,qty:counts.get(p.id)}))
  }
  function productCard(p) {
    const card = node('article','','food')
    const choice = node('div','','choice')
    const portion = node('p',p.weight + ' g','portion')
    portion.append(node('span',' · ' + money(p.price),'compact-price'))
    const controls = node('div','','controls')
    const minus = node('button','−'), plus = node('button','+')
    minus.type = plus.type = 'button'
    minus.dataset.decrease = plus.dataset.increase = p.id
    minus.setAttribute('aria-label','Minder ' + p.name)
    plus.setAttribute('aria-label','Meer ' + p.name)
    const count = node('span')
    count.setAttribute('aria-live','polite')
    function adjust(step) {
      if (step && (busy || recovering || order)) return
      const qty = Math.max(0, Math.min(5,(counts.get(p.id) || 0) + step))
      counts.set(p.id,qty)
      count.textContent = qty
      minus.disabled = qty === 0
      plus.disabled = qty === 5
      if (!step) return
      if (minus.disabled && document.activeElement === minus) plus.focus()
      if (plus.disabled && document.activeElement === plus) minus.focus()
      refreshQuote()
    }
    minus.addEventListener('click',() => adjust(-1))
    plus.addEventListener('click',() => adjust(1))
    adjust(0)
    controls.append(minus,count,plus)
    choice.append(node('strong',money(p.price)),controls)
    card.append(image(p.id),node('h3',p.name),portion,choice)
    return card
  }
  function receipt(q) {
    $('quote').hidden = !q
    $('empty').hidden = !!q
    if (!q) return
    $('dishes').replaceChildren(...q.items.map(p => {
      const row = node('li','','dish')
      const title = node('span',p.qty + ' × ' + p.name)
      title.append(node('small',p.weight + ' g per portie'))
      row.append(image('bowl-' + p.id),title,node('strong',money(p.qty * p.price)))
      return row
    }))
    $('subtotal').textContent = money(q.subtotal)
    $('shipping').textContent = money(q.shipping)
    $('amount').textContent = money(q.total)
    $('amount-status').textContent = 'Testbedrag ' + money(q.total)
  }
  async function refreshQuote() {
    const now = ++revision
    quote = null
    warn()
    $('start').disabled = $('methods').disabled = true
    $('recover').hidden = $('method-report').hidden = true
    $('methods').setAttribute('aria-expanded','false')
    $('methods').textContent = 'Testmethoden controleren'
    const selection = items()
    if (!selection.length) {
      $('quote').removeAttribute('aria-busy')
      receipt(null)
      $('amount-status').textContent = 'De box is leeg.'
      return
    }
    $('quote').setAttribute('aria-busy','true')
    $('amount-status').textContent = 'Testbedrag berekenen…'
    try {
      const q = await post('quote',{items:selection})
      if (now !== revision) return
      receipt(q)
      quote = q
      $('start').disabled = $('methods').disabled = false
    } catch (error) {
      if (now !== revision || showIssue(error)) return
      $('empty').hidden = $('quote').hidden = true
      $('amount-status').textContent = ''
      warn('De testbon kon niet worden berekend. Controleer de bon opnieuw.')
      $('recover').hidden = false
    } finally {
      if (now === revision) $('quote').removeAttribute('aria-busy')
    }
  }
  async function checkMethods() {
    if (!quote || busy || order || recovering) return
    const now = revision
    $('methods').disabled = true
    $('methods').textContent = 'Testmethoden ophalen…'
    try {
      const result = await post('methods',{items:items()})
      if (now !== revision || order || busy || recovering) return
      if (result.mode !== mode || result.total !== quote.total || !Array.isArray(result.methods)) throw new Error()
      const ids = new Set(result.methods)
      const mock = mode === 'mock'
      $('method-title').textContent = (mock ? 'Fictieve uitkomst' : 'Mollie-testprofiel') + ' · ' + money(result.total)
      $('method-list').replaceChildren(...[...new Set([...methods.keys(), ...ids])].map(id => {
        const row = node('li')
        row.append(node('strong',methodLabel(id)),node('span',ids.has(id) ? (mock ? 'Gesimuleerd' : 'Gemeld door Mollie') : 'Niet gemeld'))
        return row
      }))
      $('method-note').textContent = mock ?
        'Alleen voorbeeldgegevens. De beschikbaarheid bij Mollie is niet gecontroleerd.' :
        'Dit zijn testresultaten voor dit bedrag. Pas op de betaalpagina zie je welke methoden je kunt kiezen. Dit zegt niets over de live winkel.'
      $('methods').setAttribute('aria-expanded','true')
      $('method-report').hidden = false
      warn()
    } catch (error) {
      if (now !== revision || order || busy || recovering || showIssue(error)) return
      $('method-report').hidden = true
      $('methods').setAttribute('aria-expanded','false')
      warn('De testmethoden konden niet worden gecontroleerd. De beschikbaarheid is onbekend.')
    } finally {
      if (now === revision) {
        $('methods').disabled = false
        $('methods').textContent = 'Testmethoden opnieuw controleren'
      }
    }
  }
  function edit(selection) {
    clearTimeout(timer)
    order = requestId = null
    recovering = false
    polls = 0
    counts.clear()
    for (const p of selection) counts.set(p.id,p.qty)
    const main = products.filter(p => counts.get(p.id))
    $('featured').replaceChildren(...main.map(productCard))
    $('other').replaceChildren(...products.filter(p => !main.includes(p)).map(productCard))
    $('extras').open = false
    $('extras').hidden = main.length === products.length
    $('page-title').textContent = 'Je proefbox'
    $('stage').textContent = '01 / 02 · Testcheckout'
    $('lead').textContent = 'Pas je box aan en test vooraf betalen. Geen afschrijving, e-mail of bezorging.'
    $('start').textContent = mode === 'mock' ? 'Naar de simulatie' : 'Naar Mollie in testmodus'
    $('guide').textContent = mode === 'mock' ?
      'Je kiest straks een fictieve betaalmethode en uitslag. Er is geen verbinding met Mollie.' :
      'Kies je methode bij Mollie. Gebruik alleen testgegevens. Stop als je geen testmodus ziet.'
    $('result').hidden = $('new').hidden = $('continue').hidden = $('status-check').hidden = $('simulate').hidden = true
    $('shop').hidden = $('start').hidden = $('methods-wrap').hidden = $('receipt').hidden = false
    $('shop').inert = false
    refreshQuote()
  }
  function checkoutLink() {
    if (order?.status !== 'open' || !order.checkout || !URL.canParse(order.checkout)) return null
    const url = new URL(order.checkout)
    if (url.username || url.password) return null
    if (mode === 'mock' && url.origin === location.origin && /^\/mock\/tr_[a-zA-Z0-9_-]{1,96}$/.test(url.pathname)
      && !url.search && !url.hash) return url.href
    if (mode === 'mollie-test' && url.protocol === 'https:' && !url.port && !url.hash && url.pathname !== '/' &&
      ['www.mollie.com','mollie.com','checkout.mollie.com'].includes(url.hostname)) return url.href
    return null
  }
  function proceed() {
    const url = checkoutLink()
    if (!url) return warn('Er is nog geen geldige betaallink. Controleer de status opnieuw.')
    $('continue').disabled = true
    location.assign(url)
  }
  function showOrder(data) {
    if (!names.has(data.status) || !data.quote || (order && order.id !== data.id)) throw new Error()
    clearTimeout(timer)
    ++revision
    order = data
    recovering = false
    warn()
    const [title,lead] = names.get(order.status)
    const mock = mode === 'mock'
    $('page-title').textContent = title
    $('stage').textContent = '02 / 02 · Testbetaling'
    $('lead').textContent = lead
    $('shop').hidden = $('start').hidden = $('methods-wrap').hidden = $('recover').hidden = true
    $('result').hidden = $('receipt').hidden = false
    $('reference').textContent = order.reference
    $('payment-row').hidden = mock || !order.paymentId
    $('payment-id').textContent = mock ? '' : order.paymentId || ''
    $('verification').textContent = latest[order.verifiedBy] || 'Nog niet geverifieerd'
    $('webhook').textContent = order.webhookSeen ? (mock ? 'Gesimuleerd' : 'Ontvangen') : 'Nog niet ontvangen'
    $('used-method').textContent = methodLabel(order.method) || 'Nog onbekend'
    $('source').textContent = mock ?
      'Deze uitslag komt van de lokale simulator. Dit is geen Mollie-integratietest.' :
      'De server controleert de status bij Mollie. Alleen terugkeren naar deze pagina of een webhook ontvangen bewijst geen betaling.'
    receipt(order.quote)
    $('new').hidden = !terminal.includes(order.status)
    $('new').textContent = order.status === 'paid' ? 'Nieuwe proefbox' : 'Opnieuw proberen'
    $('continue').hidden = !checkoutLink()
    const simulated = mock && ['pending','authorized'].includes(order.status)
    $('simulate').hidden = !simulated
    if (simulated) $('simulate').href = '/simulate/' + encodeURIComponent(order.id)
    else $('simulate').removeAttribute('href')
    $('status-check').hidden = false
    $('guide').textContent = 'Alle bedragen zijn testbedragen. Er wordt niets afgeschreven, gemaild of bezorgd.'
    document.title = title + ' · rookgoed. test'
    const delayed = !order.webhookSeen && terminal.includes(order.status) && polls < (mock ? 1 : 4)
    if (delayed || (['creating','open','pending','authorized'].includes(order.status) && polls < 5)) {
      timer = setTimeout(() => {
        if (!document.hidden && !busy) {
          ++polls
          update('status',true)
        }
      }, 5000)
    }
  }
  async function update(action, silent = false) {
    if (busy || (action === 'start' ? (!quote || order) : !order)) return
    busy = true
    clearTimeout(timer)
    warn()
    $('shop').inert = true
    const buttons = ['new','start','status-check','recover','continue']
    for (const id of buttons) $(id).disabled = true
    try {
      if (action === 'new') {
        const result = await post('new',{id:order.id})
        if (result.ok !== true) throw new Error()
        history.replaceState(null,'',home)
        document.title = 'Proefbox · rookgoed.'
        edit(order.quote.items)
      } else {
        let data
        if (action === 'start') {
          requestId ||= crypto.randomUUID()
          $('guide').textContent = 'Je testbetaling wordt klaargezet…'
          data = await post('start',{items:items(),fingerprint:quote.fingerprint,requestId})
        } else {
          data = await post('status',{id:order.id})
        }
        showOrder(data)
        if (action === 'start' && order.status === 'open') return proceed()
      }
      if (!silent) $('page-title').focus()
    } catch (error) {
      if (showIssue(error)) return
      if (action === 'start') {
        recovering = true
        $('start').hidden = $('methods-wrap').hidden = true
        $('recover').hidden = false
        $('guide').textContent = 'Je kunt dezelfde poging opnieuw controleren of de pagina opnieuw laden.'
        warn('Er is nog geen bevestiging van je testbetaling. Start geen tweede betaling.')
      } else {
        warn('De status kon niet worden bijgewerkt. Ververs de pagina om de opgeslagen stand op te halen.')
      }
    } finally {
      busy = false
      for (const id of buttons) $(id).disabled = id === 'start' && !quote
    }
  }
  async function setup() {
    try {
      const result = await post('setup')
      if (result.mode !== 'mollie-test' && (hosted || result.mode !== 'mock')) throw new Error()
      mode = result.mode
      products = result.products
      $('mode').textContent = mode === 'mock' ? 'Lokale simulatie' : 'Mollie · Testmodus'
      const ids = new URLSearchParams(location.search).getAll('order')
      if (hosted ? ids.length > 0 : location.pathname === '/return') {
        if (ids.length !== 1 || !ids[0]) throw new Error()
        const data = await post('return',{id:ids[0]})
        if (data.id !== ids[0]) throw new Error()
        showOrder(data)
        history.replaceState(null,'',home)
      } else if (result.order) showOrder(result.order)
      else edit([{id:'brisket',qty:1},{id:'mac',qty:1}])
    } catch (error) {
      showIssue(error,true)
    }
  }
  $('methods').addEventListener('click',checkMethods)
  $('start').addEventListener('click',() => update('start'))
  $('status-check').addEventListener('click',() => update('status'))
  $('recover').addEventListener('click',() => recovering ? update('start') : refreshQuote())
  $('new').addEventListener('click',() => update('new'))
  $('continue').addEventListener('click',proceed)
  $('reload').addEventListener('click',() => location.reload())
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload() })
  setup()
})()
