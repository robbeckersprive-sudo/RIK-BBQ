import assert from 'node:assert/strict'
import type { ExecArgs } from '@medusajs/framework/types'
import { ContainerRegistrationKeys, Modules } from '@medusajs/framework/utils'
import {
  completeCartWorkflow, createPaymentCollectionForCartWorkflow,
  createPaymentSessionsWorkflow, updateCartWorkflow
} from '@medusajs/medusa/core-flows'
import { catalog, cents, priceCart, snapshot, validate } from '../lib/catalog'
import { address, delivery } from '../lib/delivery'

// Uitsluitend via medusa exec ./src/scripts/test-provider.ts in een aparte, ingezaaide proefdatabase.
const database = 'rookgoed_provider'
const provider = 'pp_system_default'

function requireFixture() {
  const { ROOK_TEST_MODE, ROOK_PROVIDER_FIXTURE, DATABASE_URL } = process.env
  assert(ROOK_TEST_MODE === 'true' && ROOK_PROVIDER_FIXTURE === 'true',
    'Zet ROOK_TEST_MODE en ROOK_PROVIDER_FIXTURE beide expliciet op true.')
  assert(DATABASE_URL && URL.canParse(DATABASE_URL), 'Ongeldige databaseconfiguratie.')
  const url = new URL(DATABASE_URL)
  assert(['postgres:', 'postgresql:'].includes(url.protocol) &&
    ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) &&
    url.pathname === '/' + database && !url.hash && ['', '?sslmode=disable'].includes(url.search),
    'Gebruik uitsluitend de lokale PostgreSQL-proefdatabase rookgoed_provider.')
}

export default async function testProvider({ container }: ExecArgs) {
  requireFixture()
  const db = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const payment = container.resolve(Modules.PAYMENT)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  // Deze transactie houdt alleen het slot vast. Medusa bewaart de proeforder zelf.
  await db.transaction(async trx => {
    const { rows: [connection] } = await trx.raw(`
      SELECT current_database() AS name,
             inet_server_addr() IN ('127.0.0.1'::inet, '::1'::inet) AS local
    `)
    assert(connection.name === database && connection.local === true,
      'De actieve Medusa-verbinding is niet de lokale proefdatabase.')
    await trx.raw('SELECT pg_advisory_xact_lock(82, 3871)')
    assert(!await trx('order').first('id') && !await trx('payment_session').first('id'),
      'Er is al een order of betaalsessie. Deze proef mag maar één keer worden uitgevoerd.')
    // De standaard orderworkflow publiceert een order-event. Geen e-mailkanaal toestaan.
    assert(!await trx('notification_provider').where('is_enabled', true)
      .whereRaw("'email' = ANY(channels)").first('id'), 'Schakel e-mailproviders uit voor deze proef.')
    const providers = await payment.listPaymentProviders({ is_enabled: true })
    assert(providers.some(p => p.id === provider), 'De lokale Medusa-testprovider is niet actief.')

    const box = { brisket: 1, mac: 1 }
    const products = await catalog(container)
    const { subtotal } = validate(box, products)
    const offer = delivery('1012 AB', {})
    const guest = address({
      guest: 'Proefgast Rookgoed', email: 'provider@example.invalid', postcode: '1012 AB',
      street: 'Proefstraat', houseNumber: '12', town: 'Amsterdam', day: offer.days[0].date
    })
    const id = await snapshot(container, box, products)
    assert(id, 'De proefbox is leeg.')
    await updateCartWorkflow(container).run({ input: {
      id, metadata: { rookgoed_provider_fixture: true, voorkeursdag: guest.day, keuken: 'Niet vrijgegeven' }
    } })
    const { total } = await priceCart(container, id, guest)
    assert(total > 0 && total === subtotal + offer.shipping, 'Onverwacht totaal voor de proefbox.')

    const { result: collection } = await createPaymentCollectionForCartWorkflow(container)
      .run({ input: { cart_id: id } })
    assert(collection.currency_code === 'eur' && cents(collection.amount) === total)
    const { result: session } = await createPaymentSessionsWorkflow(container)
      .run({ input: { payment_collection_id: collection.id, provider_id: provider } })
    assert(session.provider_id === provider && session.currency_code === 'eur' && cents(session.amount) === total)
    const { result: order } = await completeCartWorkflow(container).run({ input: { id } })

    // Lees de koppeling en autorisatie terug uit Medusa. Er volgt geen incasso of uitlevering.
    const { data: [saved] } = await query.graph({
      entity: 'order', filters: { id: order.id },
      fields: ['id', 'display_id', 'currency_code', 'total', 'payment_collections.id']
    })
    assert(saved?.id === order.id && saved.currency_code === 'eur' && cents(saved.total) === total)
    assert(saved.payment_collections?.length === 1 && saved.payment_collections[0]?.id === collection.id)
    const proof = await payment.retrievePaymentCollection(collection.id, {
      relations: ['payment_sessions', 'payments', 'payments.captures']
    })
    assert(proof.payment_sessions?.length === 1 && proof.payment_sessions[0].id === session.id &&
      proof.payment_sessions[0].status === 'authorized')
    assert(proof.status === 'authorized' && cents(proof.authorized_amount) === total)
    assert(proof.payments?.length === 1 && proof.payments[0].provider_id === provider &&
      !proof.payments[0].captured_at && proof.payments[0].captures?.length === 0 &&
      cents(proof.captured_amount ?? 0) === 0)
    container.resolve(ContainerRegistrationKeys.LOGGER).info(JSON.stringify({
      order_id: saved.id, display_id: saved.display_id, provider_id: provider,
      collection_id: collection.id, session_id: session.id, status: proof.status,
      authorized_cents: total, captured_cents: 0, currency: 'EUR'
    }))
  })
}
