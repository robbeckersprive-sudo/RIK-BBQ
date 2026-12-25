import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { demoOrders } = require('../public/actions.js')
const { products } = require('../public/catalog.js')
const submit = demoOrders(products)
const limit = 8192
const fields = ['key', 'items', 'total', 'slot', 'postcode', 'scenario']

// Vercel may have parsed the body. The local HTTP server passes a raw stream.
async function readOrder(req) {
  if (Number(req.headers['content-length']) > limit) return null
  let bytes = req.body
  if (bytes === undefined) {
    const chunks = []
    let size = 0
    for await (const part of req) {
      size += part.length
      if (size > limit) return null
      chunks.push(part)
    }
    bytes = Buffer.concat(chunks)
  } else if (typeof bytes !== 'string' && !Buffer.isBuffer(bytes)) {
    bytes = JSON.stringify(bytes)
  }
  if (Buffer.byteLength(bytes) > limit) return null
  const data = JSON.parse(bytes.toString())
  // Never accept contact or card details in this simulator.
  if (!data || !Object.keys(data).every(k => fields.includes(k)) ||
      typeof data.postcode !== 'string' || typeof data.slot !== 'string' ||
      !['paid', 'cancel', 'failed'].includes(data.scenario) ||
      !Array.isArray(data.items) || !data.items.every(row =>
        row && Object.keys(row).every(k => ['id', 'qty', 'price'].includes(k)))) {
    throw new Error('Invalid demo order')
  }
  return data
}

export default async function demoOrder(req, res) {
  const send = (status, data) => {
    res.statusCode = status
    res.end(JSON.stringify(data))
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return send(405, { error: 'method' })
  }
  const { host, origin } = req.headers
  if (origin && origin !== 'https://' + host && origin !== 'http://' + host) {
    return send(403, { error: 'origin' })
  }
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return send(415, { error: 'media' })
  }
  try {
    const order = await readOrder(req)
    if (!order) return send(413, { error: 'size' })
    const outcome = submit(order)
    return send(outcome.error ? 409 : 200, outcome)
  } catch {
    return send(400, { error: 'invalid', message: 'Controleer je testbestelling en probeer opnieuw.' })
  }
}
