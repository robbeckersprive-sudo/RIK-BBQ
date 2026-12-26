// Uitvoeren met node -r ts-node/register/transpile-only checks/mollie.cjs
const { test, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const { BigNumber } = require('@medusajs/framework/utils')
const Provider = require('../src/modules/mollie/service').default
const { readPayment, refundPayment, readRefund } = require('../src/lib/mollie')

const originalEnv = process.env
const originalFetch = global.fetch
const panel = Symbol.for('rookgoed.mollieTest')
const originalPanel = global[panel]
const tunnel = 'https://plek-voor-proeven.trycloudflare.com'
const settings = {
  token: 'test_' + 'P'.repeat(30),
  webhookUrl: tunnel + '/webhooks/mollie/' + 'a'.repeat(64),
  redirectUrl: tunnel + '/terug/' + 'b'.repeat(64)
}
const provider = new Provider({}, {})
const attempt = 'dadc3486-5f5f-45cd-94e0-e9c3148d5be4'
const refundKey = '1cfd120e-e611-430e-b6aa-547fbd577ed8'
const simulator = 'http://127.0.0.1:4493'
const paymentId = 'tr_Proef123'
const refundId = 're_Proef456'
const amount = { value: '47.30', currency: 'EUR' }
const input = {
  amount: new BigNumber('47.30'), currency_code: 'eur', data: { attempt, session_id: 'payses_intern' },
  context: { idempotency_key: 'payses_intern', customer: { email: 'test@example.invalid' } }
}
const refundInput = { amount: { value: '12.30', precision: 20 }, context: {
  idempotency_key: 'rookgoed:' + refundKey + ':' + refundId
} }

let calls, payment, refund
beforeEach(() => {
  process.env = {
    ...originalEnv, VERCEL_ENV: 'development', ROOK_TEST_MODE: 'true', ROOK_PAY_MODE: 'simulator',
    DATABASE_URL: 'postgresql://127.0.0.1:5432/rookgoed_test', MEDUSA_BACKEND_URL: 'http://127.0.0.1:9082',
    STOREFRONT_URL: 'http://127.0.0.1:4492', MOLLIE_TEST_API_KEY: '', MOLLIE_WEBHOOK_URL: '',
    ROOK_SIM_TOKEN: 'simulatie', ROOK_LOCAL_PANEL: '0'
  }
  calls = []
  payment = {
    id: paymentId, mode: 'test', amount, metadata: { attempt }, status: 'open',
    _links: { checkout: { href: simulator + '/checkout/' + paymentId } }
  }
  refund = { id: refundId, paymentId, amount: { value: '12.30', currency: 'EUR' },
    metadata: { refund: refundKey }, status: 'refunded' }
  // Geen enkel verzoek uit deze tests mag het netwerk bereiken.
  global.fetch = async (url, init) => {
    calls.push({ url, ...init, body: init.body && JSON.parse(init.body) })
    return Response.json(url.includes('/refunds') ? refund : payment)
  }
})
afterEach(() => {
  process.env = originalEnv
  global.fetch = originalFetch
  if (originalPanel === undefined) delete global[panel]
  else global[panel] = originalPanel
})

test('Hosted Checkout gebruikt de onveranderde poging, eurocenten en alleen interne metadata', async () => {
  assert.equal(Provider.identifier, 'mollie')
  const session = await provider.initiatePayment(input)
  const retry = await provider.initiatePayment({ ...input, data: { attempt, session_id: 'payses_2' } })
  assert.equal(session.id, paymentId)
  assert.equal(session.data.paymentId, retry.data.paymentId)
  assert.equal(session.data.amountCents, 4730)
  assert.equal(session.data.checkoutUrl, payment._links.checkout.href)
  assert.equal(calls.length, 2)
  for (const call of calls) {
    assert.equal(call.method, 'POST')
    assert.equal(call.url, simulator + '/v2/payments')
    assert.equal(call.headers.Authorization, 'Bearer simulatie')
    assert.equal(call.headers['Idempotency-Key'], attempt)
    assert.equal(call.redirect, 'error')
    assert.deepEqual(call.body, {
      amount, description: 'rookgoed. BBQ-box', metadata: { attempt }, locale: 'nl_NL',
      redirectUrl: 'http://127.0.0.1:4492/bestellen?betaling=terug',
      webhookUrl: 'http://127.0.0.1:9082/webhooks/mollie'
    })
  }
})

test('alleen een betaalde, opnieuw gelezen transactie mag Medusa boeken', async () => {
  const { data } = await provider.initiatePayment(input)
  const session = { data, context: { session_id: data.session_id } }
  for (const [status, expected] of Object.entries({
    open: 'pending', pending: 'pending', authorized: 'pending', failed: 'error', expired: 'canceled', canceled: 'canceled'
  })) {
    payment.status = status
    assert.equal((await provider.authorizePayment(session)).status, expected)
    await assert.rejects(provider.capturePayment(session))
  }
  await provider.cancelPayment(session)
  payment.status = 'paid'
  assert.equal((await provider.authorizePayment(session)).status, 'authorized')
  await provider.capturePayment(session)
  await assert.rejects(provider.deletePayment(session))
  await assert.rejects(provider.updatePayment({ ...session, amount: '47.31', currency_code: 'eur' }))
  assert.ok(calls.slice(1).every(call => call.method === 'GET' && call.url === simulator + '/v2/payments/' + paymentId))
  assert.deepEqual(await provider.getWebhookActionAndData({ status: 'paid' }), { action: 'not_supported' })
})

test('verkeerde omgeving, koppeling, prijs, terugboeking of andere sessie blokkeert de boeking', async () => {
  const { data } = await provider.initiatePayment(input)
  const paid = { ...payment, status: 'paid' }
  for (const mutation of [
    { mode: 'live' }, { id: 'tr_andereBetaling' }, { metadata: { attempt: refundKey } },
    { amount: { ...amount, currency: 'USD' } }, { amount: { ...amount, value: '47.31' } },
    { status: 'onbekend' }, { amountRefunded: amount }, { amountChargedBack: amount }
  ]) {
    payment = { ...paid, ...mutation }
    await assert.rejects(provider.capturePayment({ data }))
  }
  payment = paid
  await assert.rejects(provider.authorizePayment({ data, context: { session_id: 'payses_anders' } }))
})

test('restitutie met eigen sleutel, Medusa verifieert alleen en boekt pas na afronding', async () => {
  const { data } = await provider.initiatePayment(input)
  payment.status = 'paid'
  refund.status = 'processing'
  const created = await refundPayment(paymentId, 1230, refundKey)
  assert.equal(created.id, refundId)
  assert.equal(calls[1].headers['Idempotency-Key'], refundKey)
  assert.deepEqual(calls[1].body, { amount: refund.amount, metadata: { refund: refundKey } })
  await assert.rejects(provider.refundPayment({ data, ...refundInput }))
  refund.status = 'refunded'
  payment.amountRefunded = refund.amount
  assert.deepEqual(await readRefund(paymentId, refundId), refund)
  for (let i = 0; i < 2; i++) {
    const saved = await provider.refundPayment({ data, ...refundInput })
    assert.equal(saved.data.lastRefundId, refundId)
  }
  await assert.rejects(provider.refundPayment({ data, ...refundInput, amount: '12.31' }))
  await assert.rejects(provider.refundPayment({ data, amount: 12.30 }))
  refund.metadata.refund = attempt
  await assert.rejects(provider.refundPayment({ data, ...refundInput }))
  refund.paymentId = 'tr_anders'
  await assert.rejects(readRefund(paymentId, refundId))
  assert.equal(calls.filter(c => c.method === 'POST' && c.url.endsWith('/refunds')).length, 1)
})

test('ongeldige bedragen, onveilige omgevingen en vreemde paden stoppen voor fetch', async () => {
  for (const amount of ['0', -1, '12.345', NaN, Number.MAX_SAFE_INTEGER]) {
    await assert.rejects(provider.initiatePayment({ ...input, amount }))
  }
  await assert.rejects(provider.initiatePayment({ ...input, currency_code: 'usd' }))
  await assert.rejects(provider.initiatePayment({ ...input, data: {} }))
  await assert.rejects(readPayment('tr_x/../../profielen'))
  await assert.rejects(refundPayment(paymentId, 0, refundKey))
  await assert.rejects(refundPayment(paymentId, 50, 'geen-uuid'))
  for (const patch of [
    { ROOK_TEST_MODE: 'false' }, { VERCEL_ENV: 'production' }, { ROOK_PAY_MODE: 'live' },
    { ROOK_SIM_TOKEN: 'live_ongeldig' }, { DATABASE_URL: 'postgresql://extern.invalid/test' },
    { DATABASE_URL: 'postgresql://localhost/test?host=extern.invalid' },
    { MEDUSA_BACKEND_URL: 'http://extern.invalid' }, { STOREFRONT_URL: 'https://extern.invalid' }
  ]) {
    const before = process.env
    process.env = { ...before, ...patch }
    await assert.rejects(provider.initiatePayment(input))
    process.env = before
  }
  assert.equal(calls.length, 0)
})

test('Mollie-test vereist testsleutel, expliciete HTTPS-webhook en betaallink bij Mollie', async () => {
  payment.method = 'ideal'
  process.env.ROOK_PAY_MODE = 'mollie-test'
  process.env.STOREFRONT_URL = 'https://preview.example.invalid'
  process.env.MOLLIE_TEST_API_KEY = 'live_' + 'X'.repeat(30)
  await assert.rejects(readPayment(paymentId))
  process.env.MOLLIE_TEST_API_KEY = 'test_' + 'X'.repeat(30)
  await assert.rejects(provider.initiatePayment(input))
  process.env.MOLLIE_WEBHOOK_URL = 'http://medusa.example.invalid/webhooks/mollie'
  await assert.rejects(provider.initiatePayment(input))
  assert.equal(calls.length, 0)
  process.env.MOLLIE_WEBHOOK_URL = 'https://medusa.example.invalid/webhooks/mollie'
  payment._links.checkout.href = 'https://mollie.com.example.invalid/betalen'
  await assert.rejects(provider.initiatePayment(input))
  payment._links.checkout.href = 'https://www.mollie.com/checkout/select-method/' + paymentId
  await provider.initiatePayment(input)
  assert.equal(calls[1].url, 'https://api.mollie.com/v2/payments')
  assert.equal(calls[1].headers.Authorization, 'Bearer ' + process.env.MOLLIE_TEST_API_KEY)
  assert.equal(calls[1].body.webhookUrl, process.env.MOLLIE_WEBHOOK_URL)
  assert.equal(calls[1].body.method, 'ideal')
  assert.equal(calls[1].body.issuer, undefined)
  assert.equal(calls[1].body.testmode, undefined)
})

function usePanel() {
  process.env.ROOK_PAY_MODE = 'mollie-test'
  process.env.ROOK_LOCAL_PANEL = '1'
  // Geldige maar afwijkende omgevingswaarden mogen nooit een ontbrekend paneel maskeren.
  process.env.MOLLIE_TEST_API_KEY = 'test_' + 'Z'.repeat(30)
  process.env.MOLLIE_WEBHOOK_URL = 'https://omgeving.example.invalid/webhooks/mollie'
  process.env.STOREFRONT_URL = 'https://omgeving.example.invalid'
  payment.method = 'ideal'
  payment._links.checkout.href = 'https://www.mollie.com/checkout/test/' + paymentId
  global[panel] = () => settings
}

test('het lokale paneel geeft per iDEAL-verzoek precies één set tijdelijke gegevens door', async () => {
  usePanel()
  let reads = 0
  global[panel] = () => { reads++; return settings }
  const { data } = await provider.initiatePayment({ ...input, data: { ...input.data, method: 'paypal', issuer: 'onbekend' } })
  assert.equal(reads, 1)
  assert.equal(calls[0].headers.Authorization, 'Bearer ' + settings.token)
  assert.equal(calls[0].headers['Idempotency-Key'], attempt)
  assert.deepEqual(calls[0].body, {
    amount, description: 'rookgoed. BBQ-box', metadata: { attempt }, locale: 'nl_NL', method: 'ideal',
    redirectUrl: settings.redirectUrl, webhookUrl: settings.webhookUrl
  })
  for (const value of Object.values(settings)) assert.ok(!JSON.stringify(data).includes(value))
  payment.status = 'paid'
  assert.equal((await provider.authorizePayment({data})).status, 'authorized')
  assert.equal(reads, 2)
  global[panel] = () => undefined
  await assert.rejects(provider.capturePayment({data}))
  assert.equal(calls.length, 2)
})

test('een ontbrekend, gesloten of ongeldig paneel blokkeert ook lezen en terugbetalen', async () => {
  usePanel()
  delete global[panel]
  await assert.rejects(provider.initiatePayment(input))
  for (const invalid of [
    undefined, { token: undefined }, { token: 'live_' + 'P'.repeat(30) }, { token: '' },
    { webhookUrl: settings.webhookUrl.replace('https:', 'http:') },
    { webhookUrl: settings.webhookUrl + '?verboden' },
    { webhookUrl: settings.webhookUrl.replace('trycloudflare.com', 'trycloudflare.com.example.invalid') },
    { redirectUrl: settings.redirectUrl.slice(0, -1) },
    { redirectUrl: settings.webhookUrl },
    { redirectUrl: settings.redirectUrl.replace('https://', 'https://gast@') }
  ]) {
    global[panel] = () => invalid === undefined ? undefined : { ...settings, ...invalid }
    await assert.rejects(provider.initiatePayment(input))
    await assert.rejects(readPayment(paymentId))
    await assert.rejects(refundPayment(paymentId, 1230, refundKey))
  }
  assert.equal(calls.length, 0)
})

test('de echte testmodus weigert een andere of ontbrekende methode bij aanmaken en teruglezen', async () => {
  usePanel()
  const { data } = await provider.initiatePayment(input)
  for (const method of [null, undefined, 'creditcard', 'paypal', 'IDEAL']) {
    payment.method = method
    payment.status = 'paid'
    await assert.rejects(provider.initiatePayment(input), /iDEAL/)
    await assert.rejects(readPayment(paymentId), /iDEAL/)
    await assert.rejects(provider.authorizePayment({data}), /iDEAL/)
    await assert.rejects(provider.capturePayment({data}), /iDEAL/)
  }
})

test('een onzekere uitkomst blijft onbekend en toont geen ruwe fout of sleutel', async () => {
  global.fetch = async () => Response.json({ detail: 'afgeschermd' }, { status: 503 })
  await assert.rejects(readPayment(paymentId), /^Error: De uitkomst bij Mollie is nog niet bevestigd\.$/)
  global.fetch = async () => { throw new Error('afgeschermd') }
  await assert.rejects(provider.initiatePayment(input), /^Error: De uitkomst bij Mollie is nog niet bevestigd\.$/)
})
