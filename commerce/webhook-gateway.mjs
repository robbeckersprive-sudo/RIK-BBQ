// Alleen dit proces mag de tijdelijke tunnel bedienen, nooit Medusa of de winkel zelf.
import http from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const webhook = 'http://127.0.0.1:9083/webhooks/mollie'
const terug = 'http://127.0.0.1:4495/bestellen?betaling=terug'
const form = 'application/x-www-form-urlencoded'
const maxBytes = 128

// Bouw een nieuw verzoek op. Stuur geen externe headers, cookies, URL of andere velden door.
// node:http volgt geen redirects. Bevestig pas na een volledig 200-antwoord.
function forward(id) {
  const body = 'id=' + id
  return new Promise(resolve => {
    const request = http.request(webhook, {
      method: 'POST', agent: false, signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': form, 'Content-Length': Buffer.byteLength(body) }
    }, response => {
      response.on('error', () => resolve(false))
      response.on('end', () => resolve(response.complete && response.statusCode === 200))
      response.resume()
    })
    request.on('error', () => resolve(false))
    request.end(body)
  })
}

// Alleen een ontvangsttijd voor het lokale paneel. Dit tijdstip is geen betaalbewijs.
function markReceived(timestamp) {
  writeFileSync(new URL('.last-webhook.private', import.meta.url), timestamp + '\n', { mode: 0o600 })
}

async function receive(req, mark) {
  if (req.headersDistinct['content-type']?.length !== 1 || req.headers['content-encoding'] !== undefined ||
      !/^application\/x-www-form-urlencoded(?:\s*;\s*charset=(?:utf-8|"utf-8"))?$/i.test(req.headers['content-type'])) return 415
  if (Number(req.headers['content-length']) > maxBytes) return 413
  const parts = []
  let bytes = 0
  for await (const part of req.iterator({ destroyOnReturn: false })) {
    bytes += part.length
    if (bytes > maxBytes) return 413
    parts.push(part)
  }
  const raw = Buffer.concat(parts).toString('utf8')
  if (!/^id=(?:[a-zA-Z0-9_-]|%[a-fA-F0-9]{2})+$/.test(raw)) return 400
  const id = new URLSearchParams(raw).get('id')
  if (!/^tr_[a-zA-Z0-9_-]{1,96}$/.test(id)) return 400
  if (!await forward(id)) return 503
  if (!id.startsWith('tr_ROOKProbe')) {
    try { mark(new Date().toISOString()) }
    catch { console.warn('Tijdstip van de lokale webhook kon niet worden opgeslagen.') }
  }
  return 200
}

export function createGateway(env = process.env, mark = markReceived) {
  const token = env.ROOK_WEBHOOK_TOKEN
  if (env.ROOK_LOCAL_PANEL !== '1' || env.ROOK_TEST_MODE !== 'true' || env.ROOK_PAY_MODE !== 'mollie-test' ||
      env.VERCEL_ENV === 'production' || !/^[a-fA-F0-9]{64}$/.test(token)) {
    throw new Error('De lokale webhookgateway is niet geconfigureerd voor de Mollie-proef.')
  }
  const expected = Buffer.from(token)
  const starts = []
  let active = 0
  const server = http.createServer({
    requestTimeout: 5000, headersTimeout: 4000, connectionsCheckingInterval: 1000
  }, async (req, res) => {
    res.setHeader('Connection', 'close')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Robots-Tag', 'noindex, nofollow')
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'")
    const reply = status => res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' }).end(status === 200 ? 'OK' : '')
    const path = req.url.match(/^\/(webhooks\/mollie|terug)\/([a-fA-F0-9]{64})$/)
    if (!path || !timingSafeEqual(Buffer.from(path[2]), expected)) return reply(404)
    if (path[1] === 'terug') {
      if (req.method !== 'GET' || req.headers['transfer-encoding'] || Number(req.headers['content-length']) > 0) return reply(404)
      res.setHeader('Location', terug)
      return reply(303)
    }
    if (req.method !== 'POST') return reply(404)

    // Eén limiet voor de hele tunnel. Vertrouw geen meegestuurde clientadressen.
    const now = performance.now()
    while (starts.length && starts[0] <= now - 60000) starts.shift()
    if (active >= 4 || starts.length >= 60) {
      res.setHeader('Retry-After', '60')
      return reply(429)
    }
    starts.push(now)
    active++
    try {
      reply(await receive(req, mark))
    } catch {
      reply(503)
    } finally {
      active--
    }
  })
  server.maxConnections = 32
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createGateway().listen(4496, '127.0.0.1', () => console.log('Lokale webhookgateway gereed op 127.0.0.1:4496.'))
}
