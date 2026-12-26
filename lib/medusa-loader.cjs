'use strict'

// Eén Order Module en één kleine pool per warme functie. Het schema moet al gemigreerd zijn.
let loading

async function load() {
  const { clientUrl, ssl, enableChannelBinding } = require('./rook-database.cjs').connectionUrl()
  const database = {
    clientUrl,
    schema: 'public',
    driverOptions: { connection: { ssl, enableChannelBinding, connectionTimeoutMillis: 10000, keepAlive: true } },
    pool: { min: 0, max: 2, idleTimeoutMillis: 5000, acquireTimeoutMillis: 10000 }
  }

  const { MedusaModule } = require('@medusajs/framework/modules-sdk')
  const { Modules } = require('@medusajs/framework/utils')
  // Statische imports helpen de bundler. Medusa ontdekt services en modellen naast dist/index.js.
  const { order } = await MedusaModule.bootstrap({
    moduleKey: Modules.ORDER,
    defaultPath: require.resolve('@medusajs/order'),
    moduleExports: require('@medusajs/order').default,
    workerMode: 'server',
    declaration: { options: { database } },
    injectedDependencies: {
      logger: {
        info() {}, debug() {},
        warn() { console.warn('Waarschuwing tijdens het laden van de bestelservice.') },
        error() { console.error('De bestelservice kon niet worden geladen.') }
      }
    }
  })
  return order
}

function getOrderService() {
  loading ??= load().catch(error => {
    loading = undefined
    throw error
  })
  return loading
}

module.exports = { getOrderService }
