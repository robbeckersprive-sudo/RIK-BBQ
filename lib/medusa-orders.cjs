'use strict'

const { Pool } = require('pg')
const { getOrderService } = require('./medusa-loader.cjs')

const states = new Map([
  ['nieuw', 'In afwachting'], ['contact', 'Contact opgenomen'],
  ['afgerond', 'Afgerond'], ['geannuleerd', 'Geannuleerd']
])
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const digest = /^[0-9a-f]{64}$/i

function review() {
  const error = new Error('Controleer de status van je eerdere aanvraag en de inhoud van je box.')
  error.code = 'REVIEW'
  throw error
}

function receipt(displayId, subtotal) {
  if (!displayId || !Number.isSafeInteger(subtotal) || subtotal < 1) throw new Error('Onvolledige order.')
  return { reference: 'RG-' + displayId, subtotal }
}

// De server heeft bedragen, contactgegevens en aantallen gecontroleerd. Geef alleen
// de noodzakelijke velden aan de ordermodule door en bewaar geen tweede kopie van de aanvraag.
function orderData({ id, owner, signature, items, subtotal, details }) {
  const [first_name, ...rest] = details.guest.split(' ')
  return {
    status: 'pending', currency_code: 'eur', email: details.email, no_notification: true,
    shipping_address: {
      first_name, last_name: rest.join(' '), city: details.town, postal_code: details.postcode, country_code: 'nl'
    },
    items: items.map(({ id, name, qty, weight, price }, position) => ({
      title: name, product_title: name, product_handle: id, quantity: qty, unit_price: price / 100,
      variant_sku: 'RG-' + id.toUpperCase(), variant_title: weight + ' g', subtitle: weight + ' g',
      is_tax_inclusive: true, is_discountable: false, requires_shipping: true,
      metadata: { rookgoed_id: id, weight, position }
    })),
    metadata: {
      rookgoed_manual_id: id, rookgoed_manual_owner: owner, rookgoed_manual_signature: signature,
      rookgoed_subtotal: subtotal, rookgoed_manual_status: 'nieuw', voorkeur: details.preference || null,
      beoordeling: states.get('nieuw'), betaling: 'Per e-mail afstemmen · onbetaald',
      bezorging: 'Adres, dag en kosten nog af te stemmen', keuken: 'Niet vrijgegeven'
    }
  }
}

function summary(order) {
  const address = order.shipping_address
  const meta = order.metadata
  const items = [...order.items].sort((a, b) => (a.metadata?.position || 0) - (b.metadata?.position || 0))
  return {
    ...receipt(order.display_id, Number(meta.rookgoed_subtotal)),
    createdAt: new Date(order.created_at).toISOString(),
    details: {
      guest: [address.first_name, address.last_name].filter(Boolean).join(' '),
      email: order.email, town: address.city, postcode: address.postal_code, preference: meta.voorkeur || ''
    },
    items: items.map(line => ({
      id: line.metadata?.rookgoed_id || line.variant_sku.replace(/^RG-/, '').toLowerCase(),
      qty: Number(line.quantity), price: Math.round(Number(line.unit_price) * 100), name: line.title,
      weight: Number(line.metadata?.weight || parseInt(line.variant_title, 10)) || 0
    })),
    status: states.has(meta.rookgoed_manual_status) ? meta.rookgoed_manual_status : 'nieuw'
  }
}

function createStore() {
  const { clientUrl, ssl, enableChannelBinding } = require('./rook-database.cjs').connectionUrl()
  const db = new Pool({
    connectionString: clientUrl, ssl, enableChannelBinding,
    max: 2, connectionTimeoutMillis: 10000, idleTimeoutMillis: 5000, allowExitOnIdle: true
  })
  db.on('error', () => { /* pg verwijdert de verbroken inactieve verbinding automatisch. */ })

  // Het slot heeft een eigen verbinding. De ordermodule beheert haar eigen transactie.
  async function locked(key, run) {
    const client = await db.connect()
    let discard = false
    try {
      await client.query('BEGIN')
      await client.query("SET LOCAL lock_timeout = '10s'")
      await client.query('SELECT pg_advisory_xact_lock(83, hashtext($1))', [key])
      const result = await run(client)
      await client.query('COMMIT')
      return result
    } catch (error) {
      try { await client.query('ROLLBACK') } catch { discard = true }
      throw error
    } finally { client.release(discard) }
  }

  // Ook bij een verbroken slotverbinding mag maar één order per aanvraag ontstaan.
  let prepared
  function prepare() {
    return prepared ??= locked('rg_manual_request_once', async client => {
      const { rows } = await client.query("SELECT to_regclass('rg_manual_request_once') AS present")
      if (!rows[0].present) await client.query(
        'CREATE UNIQUE INDEX IF NOT EXISTS rg_manual_request_once ON "order" ((metadata->>\'rookgoed_manual_id\')) ' +
        'WHERE (metadata->>\'rookgoed_manual_id\') IS NOT NULL'
      )
    }).catch(error => {
      prepared = undefined
      throw error
    })
  }

  async function findOrCreate(input, create) {
    const { owner, signature } = input
    if (!uuid.test(input.id) || !digest.test(owner)) review()
    const id = input.id.toLowerCase()
    if (create && (!digest.test(signature) || !Number.isSafeInteger(input.subtotal) || input.subtotal <= 0 ||
      input.items.reduce((amount, item) => amount + item.qty * item.price, 0) !== input.subtotal)) review()
    await prepare()
    return locked(id, async client => {
      const { rows: [found] } = await client.query(
        'SELECT display_id, deleted_at, metadata->>\'rookgoed_manual_owner\' AS owner, ' +
        'metadata->>\'rookgoed_manual_signature\' AS signature, metadata->>\'rookgoed_subtotal\' AS subtotal ' +
        'FROM "order" WHERE metadata->>\'rookgoed_manual_id\' = $1', [id])
      if (found) {
        if (found.deleted_at || found.owner !== owner || (create && found.signature !== signature)) {
          if (create) review()
          return null
        }
        return receipt(found.display_id, Number(found.subtotal))
      }
      if (!create) return null
      const service = await getOrderService()
      const order = await service.createOrders(orderData({ ...input, id }))
      return receipt(order.display_id, input.subtotal)
    })
  }

  return {
    submit(input) { return findOrCreate(input, true) },
    status(input) { return findOrCreate(input, false) },
    async ready() {
      await prepare()
      const service = await getOrderService()
      await service.listOrders({}, { select: ['id'], take: 1 })
      return true
    },
    async list() {
      const { rows } = await db.query(
        'SELECT id FROM "order" WHERE deleted_at IS NULL AND (metadata->>\'rookgoed_manual_id\') IS NOT NULL ' +
        'ORDER BY created_at DESC, display_id DESC LIMIT 200'
      )
      if (!rows.length) return []
      const service = await getOrderService()
      const orders = await service.listOrders({ id: rows.map(row => row.id) }, {
        take: 200, relations: ['items', 'shipping_address']
      })
      const byId = new Map(orders.map(order => [order.id, order]))
      return rows.filter(row => byId.has(row.id)).map(row => summary(byId.get(row.id)))
    },
    async update(reference, status) {
      if (!/^RG-[1-9]\d{0,9}$/.test(reference) || Number(reference.slice(3)) > 2147483647 || !states.has(status)) return false
      return locked(reference, async client => {
        const { rows: [order] } = await client.query(
          'SELECT id, metadata FROM "order" WHERE display_id = $1 AND deleted_at IS NULL ' +
          'AND (metadata->>\'rookgoed_manual_id\') IS NOT NULL', [reference.slice(3)])
        if (!order) return false
        const service = await getOrderService()
        await service.updateOrders(order.id, {
          metadata: { ...order.metadata, rookgoed_manual_status: status, beoordeling: states.get(status) }
        })
        return true
      })
    }
  }
}

let store
exports.getStore = () => store ??= createStore()
