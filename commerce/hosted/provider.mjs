// Alleen de geïsoleerde proef levert de configuratie aan. Dit bestand leest geen omgevingsvariabelen.
const api = 'https://api.mollie.com/v2'
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const paymentId = /^tr_[a-zA-Z0-9_-]{1,96}$/
const methodId = /^[a-zA-Z0-9_-]{1,96}$/
const statuses = new Set(['open', 'pending', 'authorized', 'paid', 'failed', 'canceled', 'expired'])
const checkoutHosts = new Set(['www.mollie.com', 'mollie.com', 'checkout.mollie.com'])
const matches = (pattern, value) => typeof value === 'string' && pattern.test(value)

function check(condition) {
  if (!condition) throw Object.assign(new Error('De proefbetaling komt niet overeen met de testorder.'), {code:'MISMATCH'})
}

function amount(total) {
  check(Number.isSafeInteger(total) && total > 0)
  return {currency:'EUR', value: Math.floor(total / 100) + '.' + String(total % 100).padStart(2, '0')}
}

function validCheckout(href) {
  if (typeof href !== 'string' || !URL.canParse(href) || /[\s\\]/.test(href)) return false
  const url = new URL(href)
  return url.protocol === 'https:' && checkoutHosts.has(url.hostname) &&
    !url.port && !url.username && !url.password && !url.hash && url.pathname !== '/'
}

function validateOrder(expected) {
  check(matches(uuid, expected?.orderId) && matches(uuid, expected.attempt))
  return amount(expected.total)
}

// Ook na een retour of webhook moet dit de precieze, eerder opgeslagen poging zijn.
export function verifyPayment(payment, expected, mode) {
  const euros = validateOrder(expected)
  check((mode === 'mock' || mode === 'mollie-test') && payment?.mode === 'test' &&
    matches(paymentId, payment.id) && (expected.paymentId == null || payment.id === expected.paymentId) &&
    payment.metadata?.orderId === expected.orderId && payment.metadata?.attempt === expected.attempt &&
    payment.amount?.currency === euros.currency && payment.amount.value === euros.value &&
    statuses.has(payment.status) && (payment.method === null || matches(methodId, payment.method)))
  if (mode === 'mollie-test' && payment.checkout !== null) check(validCheckout(payment.checkout))
  return payment
}

function normalize(raw, expected) {
  // Eventuele latere correcties vallen buiten de betaalproef. Nooit stilzwijgend als betaald boeken.
  for (const value of [raw?.amountRefunded, raw?.amountChargedBack]) {
    if (value != null) check(value.currency === 'EUR' && value.value === '0.00')
  }
  const payment = verifyPayment({
    id: raw?.id, mode: raw?.mode, status: raw?.status, method: raw?.method ?? null,
    checkout: raw?._links?.checkout?.href ?? null,
    metadata: {orderId: raw?.metadata?.orderId, attempt: raw?.metadata?.attempt},
    amount: {currency: raw?.amount?.currency, value: raw?.amount?.value}
  }, expected, 'mollie-test')
  if (payment.status !== 'open') payment.checkout = null
  return payment
}

export const hostedOrigin = 'https://www.rookgoed.nl'
export function createMollie(options) { return client(options, false) }
export function hostedMollie({testKey,fetchImpl} = {}) {
  // Accepteer één geplakte waarde of de overeenkomstige regel uit een .env.
  // Geen vrije tekst doorzoeken, sleutels samenvoegen of een prefix toevoegen.
  const key=typeof testKey==='string' ? testKey.trim()
    .replace(/^(?:MOLLIE_TEST_API_KEY[ \t]*=[ \t]*|Bearer[ \t]+)/,'')
    .replace(/^(['"])([^\r\n'"]*)\1$/,'$2').trim() : ''
  if(!key.startsWith('test_')){
    throw Object.assign(new Error('Gebruik de Test API key van je betaalprofiel.'),{code:'KEY_TYPE'})
  }
  return client({testKey:key,fetchImpl,callbackOrigin:hostedOrigin}, true)
}

function client({testKey, callbackOrigin, fetchImpl = globalThis.fetch, signal} = {}, hosted) {
  const pattern=hosted ? /^test_[A-Za-z0-9_-]{20,256}$/ : /^test_[A-Za-z0-9]{20,128}$/
  if (!matches(pattern, testKey) ||
      (hosted ? callbackOrigin !== hostedOrigin : !matches(/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.trycloudflare\.com$/, callbackOrigin)) ||
      typeof fetchImpl !== 'function') {
    throw new Error('Controleer de testsleutel en het tijdelijke HTTPS-adres van de proef.')
  }

  async function request(path, post) {
    if (signal?.aborted) throw new Error('Testsessie beëindigd.')
    const headers = {Authorization: 'Bearer ' + testKey, Accept: 'application/json'}
    if (post) {
      headers['Content-Type'] = 'application/json'
      headers['Idempotency-Key'] = post.attempt
    }
    try {
      const response = await fetchImpl(api + path, {
        method: post ? 'POST' : 'GET', headers, body: post && JSON.stringify(post.body),
        signal: signal ? AbortSignal.any([signal,AbortSignal.timeout(7000)]) : AbortSignal.timeout(7000),
        redirect:'error', cache:'no-store', credentials:'omit'
      })
      if (response.ok && !response.redirected) return await response.json()
      if (response.status===401 || response.status===403) {
        throw Object.assign(new Error('Geen toegang tot het testprofiel.'),{code:'DENIED'})
      }
    } catch (error) {
      if(error?.code==='DENIED')throw Object.assign(new Error('Geen toegang tot het testprofiel.'),{code:'DENIED'})
      // Geen verzoekdetails, providerantwoord of sleutel doorgeven.
    }
    throw new Error('Nog geen bevestigd antwoord van Mollie.')
  }

  return Object.freeze({
    mode: 'mollie-test',
    async profile() {
      const current=await request('/profiles/me')
      check(matches(/^pfl_[a-zA-Z0-9_-]{1,96}$/,current?.id))
      return current.id
    },
    async methods(total) {
      const euros = amount(total)
      const query = new URLSearchParams({
        'amount[value]': euros.value, 'amount[currency]': euros.currency, locale: 'nl_NL'
      })
      const response = await request('/methods?' + query)
      const list = response?._embedded?.methods
      if (!Array.isArray(list) || !list.every(m => matches(methodId, m?.id))) {
        throw new Error('De testmethoden konden niet worden vastgesteld.')
      }
      return [...new Set(list.map(m => m.id))]
    },
    async create(expected) {
      const euros = validateOrder(expected)
      check(expected.paymentId == null)
      const {orderId, attempt} = expected
      // Geen method of restrictPaymentMethods. De testsleutel bepaalt de modus.
      const raw = await request('/payments', {attempt, body: {
        amount: euros, description:'rookgoed. · Proefbox', metadata: {orderId, attempt},
        redirectUrl: callbackOrigin + (hosted ? '/proef?order=' : '/return?order=') + orderId,
        webhookUrl: callbackOrigin + (hosted ? '/api/proef?poging=' : '/webhook/') + attempt, locale:'nl_NL'
      }})
      const payment = normalize(raw, expected)
      check(payment.status !== 'open' || payment.checkout)
      return payment
    },
    async read(expected) {
      validateOrder(expected)
      check(matches(paymentId, expected.paymentId))
      return normalize(await request('/payments/' + expected.paymentId), expected)
    }
  })
}
