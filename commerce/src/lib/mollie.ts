// Alleen voor de lokale simulator of een Mollie-testsleutel. De bestemming is nooit invoer van de klant.
export type MollieAmount = { currency: 'EUR', value: string }
export type MolliePayment = {
  id: string
  mode: 'test'
  method?: 'ideal' // De lokale simulator noemt geen betaalmethode.
  status: 'open' | 'pending' | 'authorized' | 'paid' | 'failed' | 'canceled' | 'expired'
  metadata: { attempt: string }
  amount: MollieAmount
  amountRefunded?: MollieAmount
  amountChargedBack?: MollieAmount
  _links?: { checkout?: { href: string } }
}
export type MollieRefund = {
  id: string
  paymentId: string
  amount: MollieAmount
  status: 'queued' | 'pending' | 'processing' | 'refunded' | 'failed' | 'canceled'
  metadata?: { refund?: string }
}

const simulator = 'http://127.0.0.1:4493'
const local = ['127.0.0.1', 'localhost', '[::1]']
const paymentIdPattern = /^tr_[a-zA-Z0-9_-]{1,96}$/
const refundIdPattern = /^re_[a-zA-Z0-9_-]{1,96}$/
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
type PanelSettings = { token: string, webhookUrl: string, redirectUrl: string }
function check(ok: unknown, message = 'Onverwacht antwoord van Mollie.'): asserts ok {
  if (!ok) throw new Error(message)
}

function configuration() {
  const { DATABASE_URL, ROOK_PAY_MODE, ROOK_TEST_MODE, VERCEL_ENV, ROOK_SIM_TOKEN, ROOK_LOCAL_PANEL } = process.env
  const denied = 'Betalen is alleen beschikbaar in de lokale testomgeving.'
  // Medusa start ook lokaal met NODE_ENV=production. Controleer de eigen testinstellingen en database.
  check(ROOK_TEST_MODE === 'true' && VERCEL_ENV !== 'production' && DATABASE_URL && URL.canParse(DATABASE_URL), denied)
  const db = new URL(DATABASE_URL)
  check(['postgresql:', 'postgres:'].includes(db.protocol) && local.includes(db.hostname) &&
    !db.hash && ['', '?sslmode=disable'].includes(db.search), denied)
  if (ROOK_PAY_MODE === 'simulator') {
    check(ROOK_SIM_TOKEN && !/^(?:test_|live_)/i.test(ROOK_SIM_TOKEN) && !/\s/.test(ROOK_SIM_TOKEN), denied)
    return { base: simulator + '/v2', token: ROOK_SIM_TOKEN, simulated: true }
  }
  check(ROOK_PAY_MODE === 'mollie-test', denied)
  let panel: PanelSettings | undefined
  if (ROOK_LOCAL_PANEL === '1') {
    // Lees sleutel en adressen één keer per verzoek. Gebruik nooit omgevingswaarden als het paneel gesloten is.
    const settings: PanelSettings | undefined = (globalThis as any)[Symbol.for('rookgoed.mollieTest')]?.()
    check(settings, 'Activeer eerst de iDEAL-test in het lokale paneel.')
    panel = { ...settings }
    check(/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.trycloudflare\.com\/webhooks\/mollie\/[a-f0-9]{64}$/i.test(panel.webhookUrl) &&
      /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.trycloudflare\.com\/terug\/[a-f0-9]{64}$/i.test(panel.redirectUrl),
      'Controleer de tijdelijke HTTPS-adressen van het testpaneel.')
  }
  const token = panel ? panel.token : process.env.MOLLIE_TEST_API_KEY
  check(typeof token === 'string' && /^test_[A-Za-z0-9]{20,128}$/.test(token), denied)
  return { base: 'https://api.mollie.com/v2', token, simulated: false, panel }
}

function callback(value: string | undefined, simulated: boolean, webhook = false) {
  const error = 'Controleer de terugkeer- en webhookadressen voor de testbetaling.'
  check(value && URL.canParse(value), error)
  const url = new URL(value)
  check(!url.username && !url.password && !url.search && !url.hash && (webhook || url.pathname === '/'), error)
  if (simulated) check(url.protocol === 'http:' && local.includes(url.hostname), error)
  else check(url.protocol === 'https:' && !local.includes(url.hostname), error)
  return webhook ? url.href : url.origin
}

async function request(path: string, post?: { key: string, body: Record<string, unknown> }, config = configuration()) {
  const { base, token } = config
  const headers: Record<string, string> = { Authorization: 'Bearer ' + token, Accept: 'application/json' }
  if (post) {
    check(uuid.test(post.key), 'Ongeldige sleutel voor de betaalpoging.')
    headers['Idempotency-Key'] = post.key
    headers['Content-Type'] = 'application/json'
  }
  try {
    const response = await fetch(base + path, {
      method: post ? 'POST' : 'GET', headers, body: post && JSON.stringify(post.body),
      signal: AbortSignal.timeout(7000), redirect: 'error', cache: 'no-store'
    })
    if (response.ok) return await response.json()
  } catch { /* Geef geen API-fout, persoonsgegevens of sleutel door aan de winkel. */ }
  throw new Error('De uitkomst bij Mollie is nog niet bevestigd.')
}

function euros(cents: number): MollieAmount {
  check(Number.isSafeInteger(cents) && cents > 0, 'Ongeldig betaalbedrag.')
  return { currency: 'EUR', value: Math.floor(cents / 100) + '.' + String(cents % 100).padStart(2, '0') }
}
export function amountInCents(amount: MollieAmount) {
  check(amount?.currency === 'EUR' && typeof amount.value === 'string' && /^(0|[1-9]\d*)\.\d{2}$/.test(amount.value))
  const value = Number(amount.value.replace('.', ''))
  check(Number.isSafeInteger(value))
  return value
}

function validatePayment(payment: MolliePayment, simulated: boolean, id?: string) {
  check(payment && payment.mode === 'test' && paymentIdPattern.test(payment.id) && (!id || id === payment.id) &&
    uuid.test(payment.metadata?.attempt) && amountInCents(payment.amount) > 0 &&
    ['open','pending','authorized','paid','failed','canceled','expired'].includes(payment.status))
  check(payment.method === 'ideal' || (simulated && payment.method === undefined), 'Mollie heeft iDEAL niet bevestigd.')
  if (payment.amountRefunded != null) amountInCents(payment.amountRefunded)
  if (payment.amountChargedBack != null) amountInCents(payment.amountChargedBack)
  return payment
}

export async function createPayment(attempt: string, cents: number): Promise<MolliePayment> {
  const config = configuration()
  const { simulated, panel } = config
  const redirectUrl = panel?.redirectUrl ?? callback(process.env.STOREFRONT_URL, simulated) + '/bestellen?betaling=terug'
  const webhookUrl = panel?.webhookUrl ?? (simulated ? callback(process.env.MEDUSA_BACKEND_URL, true) + '/webhooks/mollie' :
    callback(process.env.MOLLIE_WEBHOOK_URL, false, true))
  const body = {
    amount: euros(cents), description: 'rookgoed. BBQ-box', metadata: { attempt },
    redirectUrl, webhookUrl, locale: 'nl_NL', ...(simulated ? {} : { method: 'ideal' })
  }
  const payment = validatePayment(await request('/payments', { key: attempt, body }, config), simulated)
  check(payment.metadata.attempt === attempt && amountInCents(payment.amount) === cents)
  const href = payment._links?.checkout?.href
  check(href && URL.canParse(href), 'Mollie heeft geen geldige betaallink teruggegeven.')
  const url = new URL(href)
  check(!url.username && !url.password)
  if (simulated) check(url.origin === simulator && url.pathname === '/checkout/' + payment.id)
  else check(url.protocol === 'https:' && !url.port && (url.hostname === 'mollie.com' || url.hostname.endsWith('.mollie.com')))
  return payment
}

export async function readPayment(id: string): Promise<MolliePayment> {
  check(paymentIdPattern.test(id))
  const config = configuration()
  return validatePayment(await request('/payments/' + id, undefined, config), config.simulated, id)
}

function validateRefund(refund: MollieRefund, paymentId: string) {
  check(refund && refundIdPattern.test(refund.id) && refund.paymentId === paymentId &&
    amountInCents(refund.amount) > 0 && ['queued','pending','processing','refunded','failed','canceled'].includes(refund.status))
  return refund
}
export async function readRefund(paymentId: string, refundId: string): Promise<MollieRefund> {
  check(paymentIdPattern.test(paymentId) && refundIdPattern.test(refundId))
  const refund = validateRefund(await request('/payments/' + paymentId + '/refunds/' + refundId), paymentId)
  check(refund.id === refundId)
  return refund
}
export async function refundPayment(paymentId: string, cents: number, idempotencyUUID: string): Promise<MollieRefund> {
  check(paymentIdPattern.test(paymentId))
  const body = { amount: euros(cents), metadata: { refund: idempotencyUUID } }
  const refund = validateRefund(await request('/payments/' + paymentId + '/refunds', { key: idempotencyUUID, body }), paymentId)
  check(refund.metadata?.refund === idempotencyUUID && amountInCents(refund.amount) === cents)
  return refund
}
