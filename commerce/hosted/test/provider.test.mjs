import test from 'node:test'
import assert from 'node:assert/strict'
import { createMollie, verifyPayment } from '../provider.mjs'

// Uitsluitend transportfixtures. Elk verzoek wordt in dit bestand opgevangen.
const callbackOrigin = 'https://fixture-checkout.trycloudflare.com'
const placeholder = 'test_' + 'fixture'.repeat(4)
const orderId = '10000000-0000-4000-8000-000000000001'
const attempt = '20000000-0000-4000-8000-000000000002'
const expected = {orderId, attempt, total:3085}
const known = {...expected, paymentId:'tr_demo0123'}
const checkout = 'https://www.mollie.com/checkout/select-method/demo0123'
const open = {
  id: known.paymentId, mode:'test', method:null, status:'open', amount:{currency:'EUR', value:'30.85'},
  metadata:{orderId, attempt}, _links:{checkout:{href:checkout}}
}
const paid = {...open, status:'paid', method:'creditcard', _links:{}}
const mismatch = {code:'MISMATCH'}

function fixture(reply = open) {
  const calls = []
  const provider = createMollie({
    testKey:placeholder, callbackOrigin, fetchImpl:async (url, options) => {
      calls.push({url, options})
      return typeof reply === 'function' ? reply(url, options) : Response.json(reply)
    }
  })
  return {calls, provider}
}

test('Geen actieve verbinding met ontbrekende, afwijkende of live gegevens', () => {
  const config = {callbackOrigin, testKey:placeholder, fetchImpl:assert.fail}
  for (const testKey of [undefined, '', {}, 'live_' + 'fixture'.repeat(4), 'test_abc', placeholder + '\n']) {
    assert.throws(() => createMollie({...config, testKey}), /testsleutel/)
  }
  for (const value of ['https://www.rookgoed.nl', 'http://127.0.0.1', callbackOrigin + '/x',
    callbackOrigin + '.invalid', callbackOrigin + '?x', 'https://user@fixture.trycloudflare.com']) {
    assert.throws(() => createMollie({...config, callbackOrigin:value}), /HTTPS/)
  }
})

test('Dezelfde poging levert exact hetzelfde verzoek op, zonder methodefilter of klantgegevens', async () => {
  const {provider, calls} = fixture()
  assert.equal(provider.mode, 'mollie-test')
  const result = await provider.create({...expected, method:'ideal', guest:'Fictief'})
  await provider.create(expected)
  assert.equal(result.checkout, checkout)
  assert.equal(result.method, null)
  const [{url, options}, retry] = calls
  assert.equal(url, 'https://api.mollie.com/v2/payments')
  assert.equal(options.method, 'POST')
  assert.equal(options.headers.Authorization, 'Bearer ' + placeholder)
  assert.equal(options.headers['Idempotency-Key'], attempt)
  assert.equal(options.redirect, 'error')
  assert.equal(options.cache, 'no-store')
  assert.ok(options.signal instanceof AbortSignal)
  assert.equal(retry.options.body, options.body)
  assert.equal(retry.options.headers['Idempotency-Key'], attempt)
  assert.deepEqual(JSON.parse(options.body), {
    amount:open.amount, description:'rookgoed. · Proefbox', metadata:{orderId,attempt}, locale:'nl_NL',
    redirectUrl:callbackOrigin + '/return?order=' + orderId, webhookUrl:callbackOrigin + '/webhook/' + attempt
  })
})

test('Methodecontrole per bedrag toont alle gerapporteerde methoden en maakt geen betaling', async () => {
  const ids = ['ideal', 'paypal', 'creditcard', 'bancontact', 'other_new']
  const {provider, calls} = fixture({_embedded:{methods:ids.map(id => ({id}))}})
  assert.deepEqual(await provider.methods(3085), ids)
  assert.equal(calls.length, 1)
  const url = new URL(calls[0].url)
  assert.equal(url.origin + url.pathname, 'https://api.mollie.com/v2/methods')
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    'amount[value]':'30.85', 'amount[currency]':'EUR', locale:'nl_NL'
  })
  assert.equal(calls[0].options.method, 'GET')
  assert.equal(calls[0].options.body, undefined)
  assert.deepEqual(await fixture({_embedded:{methods:[]}}).provider.methods(1), [])
  await assert.rejects(fixture({}).provider.methods(1), /niet worden vastgesteld/)
  await assert.rejects(fixture({_embedded:{methods:[{}]}}).provider.methods(1), /niet worden vastgesteld/)
})

test('Ook andere methoden en nog niet gekozen methoden blijven geldig', async () => {
  for (const method of ['ideal', 'paypal', 'creditcard', 'bancontact', 'other_new']) {
    const {provider, calls} = fixture({...paid, method, details:{sensitive:'niet teruggeven'}})
    const value = await provider.read(known)
    assert.equal(value.method, method)
    assert.equal(value.checkout, null)
    assert.ok(!('details' in value))
    assert.equal(calls[0].options.method, 'GET')
    assert.equal(calls[0].url, 'https://api.mollie.com/v2/payments/' + known.paymentId)
  }
  for (const status of ['open', 'pending', 'authorized', 'failed', 'canceled', 'expired']) {
    const {provider} = fixture({...open, status})
    assert.equal((await provider.read(known)).status, status)
  }
})

test('Mismatch op ID, poging, order, mode, bedrag, valuta of latere correctie geeft geen betaalbewijs', async () => {
  for (const patch of [
    {id:'tr_other'}, {id:[]}, {mode:'live'}, {metadata:null}, {metadata:{orderId,attempt:orderId}},
    {metadata:{orderId:attempt,attempt}}, {amount:{currency:'USD',value:'30.85'}},
    {amount:{currency:'EUR',value:'30.84'}}, {amount:{currency:'EUR',value:30.85}},
    {amountChargedBack:open.amount}, {amountRefunded:open.amount}, {status:'success'}, {method:{}}
  ]) await assert.rejects(fixture({...paid,...patch}).provider.read(known), mismatch)
  const result = {...open,checkout:'http://127.0.0.1:4500/'}
  assert.equal(verifyPayment(result, known, 'mock'), result)
  assert.throws(() => verifyPayment(result, known, 'mollie-test'), mismatch)
  assert.throws(() => verifyPayment({...result,mode:'live'}, known, 'mock'), mismatch)
  assert.throws(() => verifyPayment(result, known, 'unknown'), mismatch)
})

test('Controleert bedrag en referenties vooraf en weigert onveilige checkoutadressen', async () => {
  const {provider, calls} = fixture()
  for (const total of [-1, 0, 0.1, '100', NaN, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(provider.create({...expected,total}), mismatch)
  }
  await assert.rejects(provider.create(known), mismatch)
  await assert.rejects(provider.create({...expected,attempt:'onbekend'}), mismatch)
  await assert.rejects(provider.read({...known,paymentId:'tr_../x'}), mismatch)
  assert.equal(calls.length, 0)
  for (const href of [undefined, 'http://www.mollie.com/checkout', 'https://www.mollie.com.invalid/x',
    'https://test@www.mollie.com/x', 'https://evil.mollie.com/x', 'https://mollie.com:8080/x',
    'javascript:alert(1)', '//www.mollie.com/checkout']) {
    await assert.rejects(fixture({...open,_links:{checkout:{href}}}).provider.create(expected), mismatch)
  }
})

test('Netwerkfouten, redirects en ongeldige JSON lekken geen details en blijven herstelbaar', async () => {
  for (const response of [
    () => { throw new Error(placeholder) },
    () => new Response(placeholder, {status:429}),
    () => new Response(placeholder, {status:503}),
    () => new Response(placeholder),
    () => ({ok:true, redirected:true, json:async () => paid})
  ]) {
    await assert.rejects(fixture(response).provider.read(known), error =>
      error.message === 'Nog geen bevestigd antwoord van Mollie.' && !error.code && !error.cause)
  }
})
