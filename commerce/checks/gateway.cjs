// node checks/gateway.cjs — uitsluitend twee lokale servers op vrije poorten.
const { test, before } = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const { randomBytes } = require('node:crypto')
const { once } = require('node:events')
const request = http.request.bind(http)
const token = randomBytes(32).toString('hex')
const env = { ROOK_WEBHOOK_TOKEN: token, ROOK_TEST_MODE: 'true', ROOK_PAY_MODE: 'mollie-test', ROOK_LOCAL_PANEL: '1' }
const hook = '/webhooks/mollie/' + token
const back = '/terug/' + token
const form = 'application/x-www-form-urlencoded'
let createGateway
before(async () => { ({ createGateway } = await import('../webhook-gateway.mjs')) })

async function local(t, server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  return 'http://127.0.0.1:' + server.address().port
}

async function setup(t, respond = (_req, res) => res.end('OK')) {
  const calls = []
  const backend = await local(t, http.createServer(async (req, res) => {
    let body = ''
    for await (const part of req) body += part
    calls.push({ method: req.method, path: req.url, body, headers: req.headers })
    respond(req, res)
  }))
  // Controleer het vaste doel vóór een verbinding. Gebruik hier nooit de echte Medusa-poort.
  t.mock.method(http, 'request', (url, options, callback) => {
    assert.equal(url, 'http://127.0.0.1:9083/webhooks/mollie')
    return request(backend + new URL(url).pathname, options, callback)
  })
  const marks = []
  const base = await local(t, createGateway(env, stamp => marks.push(stamp)))
  const send = (path = hook, body = 'id=tr_ROOKProbe123', headers = {}, method = 'POST') =>
    new Promise((resolve, reject) => {
      const req = request(base + path, { method, headers: { 'Content-Type': form, ...headers }, agent: false }, res => {
        let body = ''
        res.on('data', data => { body += data })
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
        res.on('error', reject)
      })
      req.on('error', reject)
      if (Array.isArray(body)) {
        for (const part of body) req.write(part)
        req.end()
      } else req.end(body)
    })
  return { calls, send, marks }
}

test('alle testvoorwaarden zijn verplicht bij het opstarten', () => {
  for (const change of [
    { ROOK_LOCAL_PANEL: '0' }, { ROOK_PAY_MODE: 'simulator' }, { ROOK_TEST_MODE: 'false' },
    { ROOK_WEBHOOK_TOKEN: '' }, { ROOK_WEBHOOK_TOKEN: token.slice(1) },
    { ROOK_WEBHOOK_TOKEN: 'z'.repeat(64) }, { VERCEL_ENV: 'production' }
  ]) assert.throws(() => createGateway({ ...env, ...change }), /lokale webhookgateway/)
})

test('alleen de vaste terugkeerroute geeft een 303 zonder verwijzer', async t => {
  const { calls, send } = await setup(t)
  const response = await send(back, '', { 'X-Forwarded-Host': 'voorbeeld.invalid' }, 'GET')
  assert.equal(response.status, 303)
  assert.equal(response.headers.location, 'http://127.0.0.1:4495/bestellen?betaling=terug')
  assert.equal(response.headers['referrer-policy'], 'no-referrer')
  assert.equal(response.headers['cache-control'], 'no-store')
  assert.equal(response.body, '')
  for (const [path, method] of [
    ['/', 'GET'], ['/health', 'GET'], [back, 'POST'], [back, 'HEAD'], [back + '?naar=elders', 'GET'],
    [hook, 'GET'], [hook, 'OPTIONS'], [hook + '/', 'POST'], [hook + '?id=tr_x', 'POST'],
    ['/webhooks/mollie/' + randomBytes(32).toString('hex'), 'POST'], ['/webhooks/mollie', 'POST']
  ]) {
    const r = await send(path, '', {}, method)
    assert.equal(r.status, 404)
    assert.equal(r.headers.location, undefined)
    assert.equal(r.body, '')
  }
  assert.equal(calls.length, 0)
})

test('probe en herhaling sturen uitsluitend het gedecodeerde betaalnummer door', async t => {
  const { calls, send, marks } = await setup(t, (_req, res) => {
    res.setHeader('Set-Cookie', 'intern=privé')
    res.end('Interne status')
  })
  const headers = {
    'Content-Type': form + '; charset=UTF-8', Authorization: 'Bearer lokaal', Cookie: 'winkel=proef',
    'X-Forwarded-For': '192.0.2.1', Referer: 'https://voorbeeld.invalid' + back
  }
  for (let n = 0; n < 2; n++) {
    const result = await send(hook, 'id=tr_ROOKProbe%2D1_2', headers)
    assert.equal(result.status, 200)
    assert.equal(result.body, 'OK')
    assert.equal(result.headers['set-cookie'], undefined)
  }
  assert.equal(calls.length, 2)
  assert.deepEqual(marks, [])
  for (const c of calls) {
    assert.equal(c.path, '/webhooks/mollie')
    assert.equal(c.method, 'POST')
    assert.equal(c.headers['content-type'], form)
    assert.equal(c.headers['content-length'], String(c.body.length))
    assert.equal(c.body, 'id=tr_ROOKProbe-1_2')
    for (const h of ['authorization', 'cookie', 'x-forwarded-for', 'referer']) assert.equal(c.headers[h], undefined)
    assert.equal(JSON.stringify(c).includes(token), false)
  }
  const exact = 'id=tr_' + 'a'.repeat(83) + '%42'.repeat(13)
  assert.equal(Buffer.byteLength(exact), 128)
  assert.equal((await send(hook, [exact.slice(0, 20), exact.slice(20)])).status, 200)
  assert.equal(marks.length, 1)
  assert.equal(new Date(marks[0]).toISOString(), marks[0])
})

test('alleen één geldig id in een klein, ongecomprimeerd formulier bereikt Medusa', async t => {
  const { calls, send } = await setup(t)
  for (const body of [
    '', 'id=tr_', 'id=re_123', 'id=tr_x&id=tr_y', 'id=tr_x&extra=1', 'id=tr_x&',
    'id=tr_x%00', 'id=tr_x%2F', 'id=tr_x%', 'id=tr_x+', 'id=tr_x\n', 'id=tr_' + 'a'.repeat(97)
  ]) assert.equal((await send(hook, body)).status, 400)
  for (const headers of [{ 'Content-Type': 'application/json' }, { 'Content-Encoding': 'gzip' }]) {
    assert.equal((await send(hook, 'id=tr_X', headers)).status, 415)
  }
  const oversize = 'id=tr_' + 'a'.repeat(81) + '%42'.repeat(14)
  assert.equal(Buffer.byteLength(oversize), 129)
  assert.equal((await send(hook, oversize)).status, 413)
  assert.equal((await send(hook, [oversize.slice(0, 128), oversize.slice(128)])).status, 413)
  assert.equal(calls.length, 0)
})

test('afgebroken verbinding, redirect en elk ander antwoord dan 200 geven 503', async t => {
  const outcomes = [204, 302, 401, 500, 0]
  const { calls, send, marks } = await setup(t, (_req, res) => {
    const status = outcomes.shift()
    if (!status) return res.destroy()
    res.writeHead(status, { Location: '/elders', 'X-Intern': 'voorbeeld' }).end('Medusa')
  })
  for (let n = 0; n < 5; n++) {
    const result = await send(hook, 'id=tr_Check123')
    assert.equal(result.status, 503)
    assert.equal(result.headers.location, undefined)
    assert.equal(result.headers['x-intern'], undefined)
    assert.equal(result.body, '')
  }
  assert.equal(calls.length, 5)
  assert.deepEqual(marks, [])
})

test('maximaal vier actieve en zestig nieuwe webhookverzoeken per minuut', { timeout: 10000 }, async t => {
  const waiting = []
  const gate = Promise.withResolvers()
  const { send } = await setup(t, (_req, res) => {
    waiting.push(res)
    if (waiting.length === 4) gate.resolve()
  })
  const active = Promise.all(Array.from({ length: 4 }, () => send()))
  await gate.promise
  try {
    assert.equal((await send()).status, 429)
  } finally {
    for (const response of waiting) response.end()
  }
  assert.deepEqual((await active).map(r => r.status), [200, 200, 200, 200])
  for (let n = 0; n < 56; n++) assert.equal((await send(hook, '')).status, 400)
  const limited = await send()
  assert.equal(limited.status, 429)
  assert.equal(limited.headers['retry-after'], '60')
  assert.equal((await send(back, '', {}, 'GET')).status, 303)
})
