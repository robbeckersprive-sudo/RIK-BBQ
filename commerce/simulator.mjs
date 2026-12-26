// Lokale, afgebakende subset van de Mollie Payments API. Geen bank of externe API.
// node --env-file=.env simulator.mjs
import { createServer, STATUS_CODES } from 'node:http'
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'

const { ROOK_TEST_MODE, ROOK_PAY_MODE, ROOK_SIM_TOKEN } = process.env
if (ROOK_TEST_MODE !== 'true' || ROOK_PAY_MODE !== 'simulator' || !(ROOK_SIM_TOKEN?.length >= 32)) {
  throw new Error('Gebruik uitsluitend de lokale testmodus met een aparte ROOK_SIM_TOKEN van minimaal 32 tekens.')
}

const host = '127.0.0.1'
const port = 4493
const base = `http://${host}:${port}`
const redirectUrl = 'http://127.0.0.1:4492/bestellen?betaling=terug'
const webhookUrl = 'http://127.0.0.1:9082/webhooks/mollie'
const ledger = new URL('.simulator.private', import.meta.url)
const bearer = Buffer.from('Bearer ' + ROOK_SIM_TOKEN)
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const outcomes = {
  paid: 'Betaald', canceled: 'Geannuleerd', failed: 'Mislukt', expired: 'Verlopen',
  pending: 'In behandeling', authorized: 'Geautoriseerd'
}
const refundStates = ['pending', 'refunded', 'failed']
const euro = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' })
const assets = new Map([
  ['brisket.webp', 'image/webp'], ['rookgoed-room.svg', 'image/svg+xml'], ['kooltje.svg', 'image/svg+xml'],
  ['dm-sans.woff2', 'font/woff2'], ['barlow-condensed.woff2', 'font/woff2']
])

function check(test, status, message) {
  if (!test) throw Object.assign(new Error(message), { status })
}

// Lees pas na de hele request. Tussen lezen, aanpassen en vervangen zit geen await.
// Bewaar uitsluitend lokale identifiers, bedragen, statussen en een aanvraagfingerprint.
function records() {
  try {
    return JSON.parse(readFileSync(ledger, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}

function save(payments) {
  const tmp = new URL('.simulator-' + randomUUID() + '.private', ledger)
  writeFileSync(tmp, JSON.stringify(payments), { flag: 'wx', mode: 0o600, flush: true })
  // Windows kan het doelbestand na een snelle schrijfserie nog kort vergrendelen.
  for (let delay = 8; ; delay *= 2) {
    try {
      return renameSync(tmp, ledger)
    } catch (error) {
      if (delay > 64 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) {
        unlinkSync(tmp)
        throw error
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delay)
    }
  }
}

function cents(amount) {
  check(amount?.currency === 'EUR' && typeof amount.value === 'string' &&
    /^(?:0|[1-9]\d{0,7})\.\d{2}$/.test(amount.value) && amount.value !== '0.00',
    422, 'Gebruik een positief EUR-bedrag met twee decimalen.')
  return Number(amount.value.replace('.', ''))
}

function amount(value) {
  return { currency: 'EUR', value: (value / 100).toFixed(2) }
}

function refundTotal(payment, includePending = false) {
  return payment.refunds.reduce((sum, refund) => sum + (
    refund.status === 'refunded' || (includePending && refund.status === 'pending') ? refund.cents : 0
  ), 0)
}

function paymentObject(p) {
  const href = base + '/v2/payments/' + p.id
  return {
    resource: 'payment', id: p.id, mode: 'test', createdAt: p.createdAt, status: p.status,
    isCancelable: p.status === 'open', metadata: { attempt: p.attempt }, redirectUrl, webhookUrl,
    amount: amount(p.cents), amountRefunded: amount(refundTotal(p)), amountChargedBack: amount(0),
    amountRemaining: amount(p.cents - refundTotal(p, true)),
    _links: {
      self: { href }, checkout: { href: base + '/checkout/' + p.id, type: 'text/html' },
      refunds: { href: href + '/refunds' }
    }
  }
}

function refundObject(p, r) {
  const href = base + '/v2/payments/' + p.id
  return {
    resource: 'refund', id: r.id, paymentId: p.id, mode: 'test', createdAt: r.createdAt,
    amount: amount(r.cents), status: r.status, metadata: { refund: r.refund },
    _links: { self: { href: href + '/refunds/' + r.id }, payment: { href } }
  }
}

function findPayment(payments, id) {
  const payment = payments.find(p => p.id === id)
  check(payment, 404, 'Onbekende testbetaling.')
  return payment
}

function findRefund(payment, id) {
  const refund = payment.refunds.find(r => r.id === id)
  check(refund, 404, 'Onbekende terugbetaling.')
  return refund
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(data))
}

async function body(req, form = false) {
  const type = form ? 'application/x-www-form-urlencoded' : 'application/json'
  check(req.headers['content-type']?.split(';')[0].trim() === type, 415, 'Onjuist berichttype.')
  let length = 0
  const chunks = []
  for await (const chunk of req) {
    length += chunk.length
    check(length <= 16384, 413, 'Te veel gegevens.')
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  if (form) return new URLSearchParams(raw)
  let data
  try { data = JSON.parse(raw) } catch { check(false, 400, 'Ongeldige JSON.') }
  check(data && typeof data === 'object' && !Array.isArray(data), 400, 'Verwacht een JSON-object.')
  return data
}

async function webhook(id) {
  try {
    const response = await fetch(webhookUrl, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ id })
    })
    await response.body?.cancel()
    if (response.ok) return
  } catch { /* De opgeslagen status blijft via GET beschikbaar voor herstel. */ }
  console.warn('Lokale webhook onbevestigd. Controleer de backend en herhaal de melding via /sim/status.')
}

function create(req, res, data, paymentId) {
  const key = req.headers['idempotency-key']
  check(uuid.test(key), 400, 'Verwacht een UUID als Idempotency-Key.')
  const payments = records()
  // Mollie bewaart het oorspronkelijke POST-antwoord één uur. Vraag de actuele status via GET.
  const previous = payments.flatMap(p => [p, ...p.refunds]).find(item =>
    item.key === key && Date.now() - Date.parse(item.createdAt) < 3600000
  )
  const reference = paymentId ? data.metadata?.refund : data.metadata?.attempt
  const value = cents(data.amount)
  check(typeof reference === 'string' && uuid.test(reference), 422, 'Verwacht een UUID in metadata.')
  check(data.testmode !== false, 422, 'Alleen testmodus is beschikbaar.')
  if (!paymentId) {
    check(typeof data.description === 'string' && data.description.trim() &&
      data.redirectUrl === redirectUrl && data.webhookUrl === webhookUrl, 422,
    'Controleer omschrijving, lokale terugkeer-URL en webhook.')
  }
  const canonical = JSON.stringify([paymentId, data], (_, field) =>
    field && typeof field === 'object' && !Array.isArray(field)
      ? Object.fromEntries(Object.keys(field).sort().map(k => [k, field[k]]))
      : field
  )
  const signature = createHash('sha256').update(canonical).digest('hex')
  if (previous) {
    check(previous.signature === signature, 400, 'Deze sleutel hoort bij een andere aanvraag.')
    res.setHeader('Idempotent-Replayed', 'true')
    const original = paymentId
      ? refundObject(findPayment(payments, paymentId), { ...previous, status: previous.initialStatus })
      : paymentObject({ ...previous, status: 'open', refunds: [] })
    return json(res, 201, original)
  }
  const common = { key, signature, cents: value, createdAt: new Date().toISOString() }
  const suffix = randomBytes(12).toString('hex')
  if (!paymentId) {
    const p = { ...common, id: 'tr_' + suffix, attempt: reference, status: 'open', refunds: [] }
    payments.push(p)
    save(payments)
    return json(res, 201, paymentObject(p))
  }
  const p = findPayment(payments, paymentId)
  const status = req.headers['x-sim-refund-status'] ?? 'refunded'
  check(refundStates.includes(status), 422, 'Onbekende teststatus voor de terugbetaling.')
  check(p.status === 'paid' && refundTotal(p, true) + value <= p.cents, 422, 'Dit bedrag is niet terug te betalen.')
  const r = { ...common, id: 're_' + suffix, refund: reference, status, initialStatus: status }
  p.refunds.push(r)
  save(payments)
  json(res, 201, refundObject(p, r))
  // Eerst het API-antwoord. De webhook kan dezelfde vergrendelde Medusa-order nodig hebben.
  void webhook(p.id)
}

// Alleen voor integratietests. Hiermee zijn ook late en dubbele meldingen reproduceerbaar.
async function simulate(res, { id, status, webhook: send = true }) {
  check(typeof id === 'string' && typeof status === 'string' && typeof send === 'boolean', 422, 'Ongeldige testmelding.')
  const payments = records()
  const isRefund = id.startsWith('re_')
  const p = isRefund ? payments.find(item => item.refunds.some(r => r.id === id)) : findPayment(payments, id)
  check(p, 404, 'Onbekende testbetaling.')
  const item = isRefund ? findRefund(p, id) : p
  check(isRefund ? refundStates.includes(status) : status === 'open' || Object.hasOwn(outcomes, status),
    422, 'Onbekende status.')
  item.status = status
  check(refundTotal(p, true) <= p.cents, 422, 'Het terug te betalen bedrag is te hoog.')
  save(payments)
  if (send) await webhook(p.id)
  json(res, 200, isRefund ? refundObject(p, item) : paymentObject(p))
}

function checkout(p) {
  const closed = ['paid', 'canceled', 'failed', 'expired'].includes(p.status)
  const buttons = Object.entries(outcomes).map(([status, name]) =>
    `<button type="submit" name="status" value="${status}" data-status="${status}">${name}` +
    (status === 'paid' ? '<span aria-hidden="true">→</span>' : '') + '</button>'
  ).join('')
  return `<!doctype html>
<html lang="nl"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#151310">
<title>Lokale betaalsimulatie · rookgoed.</title>
<link rel="icon" href="/assets/kooltje.svg">
<style>
@font-face{font-family:DM;src:url(/assets/dm-sans.woff2);font-weight:100 1000;font-display:swap}
@font-face{font-family:Barlow;src:url(/assets/barlow-condensed.woff2);font-weight:700;font-display:swap}
*{box-sizing:border-box}
:root{--ink:#151310;--orange:#ff542e;--cream:#fff1db}
body{margin:0;padding:clamp(12px,4vw,48px);background:var(--ink);color:var(--ink);font:500 16px/1.45 DM,Arial,sans-serif;min-height:100svh;display:grid;place-items:center}
main{width:min(100%,938px);display:grid;grid-template-columns:45fr 55fr;border-radius:22px;overflow:hidden;background:var(--cream)}
header,section{padding:clamp(24px,4vw,48px);min-width:0}
header{background:linear-gradient(180deg,#100d0ae8,transparent 42%,#100d0ac9 72%,#100d0afc),url(/assets/brisket.webp) center/cover;color:var(--cream);display:flex;flex-direction:column;justify-content:space-between;gap:40px}
header img{width:min(70%,196px)}
small,.kicker{display:flex;align-items:center;gap:10px;font:700 16px/1.15 Barlow,Arial,sans-serif;text-transform:uppercase;letter-spacing:.1em}
small{color:#ff8964}
.kicker:before{content:'';background:var(--orange);width:28px;height:2px}
strong{display:block;font-size:clamp(36px,5.3vw,64px);font-weight:850;letter-spacing:-.065em;line-height:1.16;overflow-wrap:anywhere}
section{display:flex;flex-direction:column;justify-content:center}
h1{font-size:clamp(32px,3.8vw,48px);line-height:1.03;font-weight:840;letter-spacing:-.055em;margin:20px 0 12px;text-wrap:balance}
h1:after{content:'';display:inline-block;width:.18em;height:.18em;margin-left:.06em;background:url(/assets/kooltje.svg) center/contain}
p{margin:0 0 24px;letter-spacing:-.015em;color:#493b2c}
form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
button,a{font:730 16px/1.2 DM,Arial,sans-serif;letter-spacing:-.02em;color:inherit;min-height:48px;display:flex;align-items:center;justify-content:center;cursor:pointer}
button{background:none;border:1px solid #827463;border-radius:12px;padding:10px 6px}
button:hover{background:#ecdcc4;border-color:var(--ink)}
button[data-status=paid],button[data-status=canceled]{grid-column:1/-1}
button[data-status=paid]{justify-content:space-between;padding:12px 20px;font-size:19px;border:0;background:var(--orange);min-height:60px}
button[data-status=paid]:hover{background:#ff754e}
button span{font-size:26px;font-weight:500;line-height:1}
a{align-self:center;text-underline-offset:4px;margin-top:12px}
:focus-visible{outline:3px solid var(--ink);outline-offset:2px}
@media(prefers-reduced-motion:no-preference){button{transition:background .15s,transform .15s}button:active{transform:scale(.97)}}
@media(max-width:750px){
  main{grid-template-columns:100%;max-width:510px;border-radius:16px}
  header{padding:20px 24px;gap:30px;background:linear-gradient(90deg,#100d0ae8,#100d0a8f 58%,transparent),linear-gradient(0deg,#100d0aea,transparent 58%),url(/assets/brisket.webp) center/cover}
  header img{width:142px}
  section{padding:24px 20px 12px}
  h1{margin-top:14px}p{margin-bottom:18px}button,a{font-size:15px}
}
@media(max-width:370px){section,header{padding:18px 14px}button,a{font-size:14px}form{gap:7px}}
</style>
</head><body>
<main>
  <header>
    <img src="/assets/rookgoed-room.svg" alt="rookgoed.">
    <div><small>Je box inclusief bezorging</small><strong>${euro.format(p.cents / 100)}</strong></div>
  </header>
  <section>
    <div class="kicker">Lokale betaalsimulatie</div>
    ${closed
      ? `<h1>${outcomes[p.status]}</h1><p>Deze test is afgerond. Er is geen geld afgeschreven.</p>`
      : `<h1>Kies de uitkomst</h1>
    <p>Je test de betaling van je BBQ-box. Er wordt geen geld afgeschreven.</p>
    <form method="post" aria-label="Uitkomst van de testbetaling">${buttons}</form>`}
    <a href="${redirectUrl}" data-status="return">${closed ? 'Terug naar rookgoed.' : 'Terug zonder wijziging'}</a>
  </section>
</main>
</body></html>`
}

async function handle(req, res) {
  const { method, headers } = req
  check(headers.host === host + ':' + port && req.url.startsWith('/'), 400, 'Alleen lokaal beschikbaar.')
  const path = req.url.split('?')[0]
  if (method === 'GET' && path === '/health') return json(res, 200, { mode: 'simulator' })
  const asset = path.startsWith('/assets/') && path.slice(8)
  if (method === 'GET' && assets.has(asset)) {
    const bytes = readFileSync(new URL('../public/assets/' + asset, import.meta.url))
    res.writeHead(200, { 'Content-Type': assets.get(asset) })
    return res.end(bytes)
  }
  const page = path.match(/^\/checkout\/(tr_[a-z0-9]+)$/i)
  if (page && method === 'GET') {
    const html = checkout(findPayment(records(), page[1]))
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(html)
  }
  if (page && method === 'POST') {
    check(headers.origin === base, 403, 'Gebruik de lokale betaalpagina.')
    const status = (await body(req, true)).get('status')
    check(Object.hasOwn(outcomes, status), 422, 'Kies een uitkomst.')
    const payments = records()
    const p = findPayment(payments, page[1])
    if (['open', 'pending', 'authorized'].includes(p.status)) {
      p.status = status
      save(payments)
      await webhook(p.id)
    }
    res.writeHead(303, { Location: redirectUrl })
    return res.end()
  }
  const auth = Buffer.from(headers.authorization ?? '')
  check(auth.length === bearer.length && timingSafeEqual(auth, bearer), 401, 'Geen toegang.')
  if (method === 'POST' && path === '/sim/status') return simulate(res, await body(req))
  if (method === 'POST' && path === '/v2/payments') return create(req, res, await body(req))
  const route = path.match(/^\/v2\/payments\/(tr_[a-z0-9]+)(\/refunds(?:\/(re_[a-z0-9]+))?)?$/i)
  check(route, 404, 'Onbekende route.')
  const [, id, refunds, refundId] = route
  if (method === 'POST' && refunds && !refundId) return create(req, res, await body(req), id)
  const payments = records()
  const p = findPayment(payments, id)
  if (method === 'DELETE' && !refunds) {
    check(p.status === 'open', 422, 'Deze betaling is niet meer te annuleren.')
    p.status = 'canceled'
    save(payments)
    json(res, 200, paymentObject(p))
    return void webhook(id)
  }
  check(method === 'GET', 405, 'Onbekende methode.')
  if (!refunds) return json(res, 200, paymentObject(p))
  if (refundId) return json(res, 200, refundObject(p, findRefund(p, refundId)))
  const list = p.refunds.map(r => refundObject(p, r)).reverse()
  json(res, 200, { count: list.length, _embedded: { refunds: list }, _links: { next: null, previous: null } })
}

createServer({ requestTimeout: 15000, headersTimeout: 10000 }, (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'same-origin')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader('Content-Security-Policy', "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; style-src 'unsafe-inline'; img-src 'self'; font-src 'self'; form-action 'self' http://127.0.0.1:4492")
  handle(req, res).catch(error => {
    const status = error.status || 500
    json(res, status, { status, title: STATUS_CODES[status], detail: error.status ? error.message : 'Lokale betaaltest niet beschikbaar.' })
  })
}).listen(port, host, () => console.log('Lokale betaalsimulatie op ' + base))
