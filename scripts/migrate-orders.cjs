'use strict'

const { Client } = require('pg')
const { connectionUrl } = require('../lib/rook-database.cjs')

// Deze database is exclusief voor de Order Module. Sluit de Data API al vóór de eerste
// migratie uit en controleer ook de grants van bestaande Medusa-tabellen na elke update.
async function isolate(db, hosted) {
  if (hosted) {
    for (const kind of ['TABLES', 'SEQUENCES']) {
      await db.query('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON ' + kind +
        ' FROM PUBLIC, anon, authenticated, service_role')
    }
  }
}

async function protectTables(db, hosted) {
  const { rows } = await db.query(`
    SELECT relname, relkind, quote_ident(relname) AS name FROM pg_class
    WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r','S')
    AND relname ~ '^(order|return|mikro_orm_migrations)(_|$)'
  `)
  if (!rows.some(row => row.relname === 'order')) throw new Error('schema')
  await db.query('BEGIN')
  for (const { name, relkind } of rows) {
    const table = relkind === 'r'
    const roles = hosted ? 'PUBLIC, anon, authenticated, service_role' : 'PUBLIC'
    const target = 'public.' + name
    await db.query('REVOKE ALL ON ' + (table ? 'TABLE ' : 'SEQUENCE ') + target + ' FROM ' + roles)
    if (table) await db.query('ALTER TABLE ' + target + ' ENABLE ROW LEVEL SECURITY')
  }
  await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS rg_manual_request_once ON public."order" ((metadata->>'rookgoed_manual_id'))
    WHERE (metadata->>'rookgoed_manual_id') IS NOT NULL`)
  if (hosted) {
    const { rowCount } = await db.query(`
      SELECT 1 FROM pg_class c CROSS JOIN pg_roles r
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
      AND c.relname ~ '^(order|return|mikro_orm_migrations)(_|$)'
      AND r.rolname IN ('anon','authenticated','service_role')
      AND (NOT c.relrowsecurity OR has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE')) LIMIT 1
    `)
    if (rowCount) throw new Error('grants')
  }
  await db.query('COMMIT')
}

async function migrateOrders() {
  const { clientUrl, ssl, enableChannelBinding } = connectionUrl()
  const db = new Client({ connectionString: clientUrl, ssl, enableChannelBinding, connectionTimeoutMillis: 12000 })
  const hosted = process.env.VERCEL_ENV === 'production'
  let stage = 'databaseverbinding'
  try {
    await db.connect()
    await db.query("SET lock_timeout = '15s'")
    await db.query('SELECT pg_advisory_lock(83, 31415)')
    stage = 'afscherming van nieuwe tabellen'
    await isolate(db, hosted)
    stage = 'schema'
    const count = await runMigrations(clientUrl, ssl, enableChannelBinding)
    stage = 'afscherming van het orderschema'
    await protectTables(db, hosted)
    stage = 'leescontrole'
    await require('../lib/medusa-orders.cjs').getStore().ready()
    return count
  } catch (error) {
    const code = String(error.code || '')
    console.error('Controle mislukt bij ' + stage + (/^[A-Z0-9_]{3,30}$/.test(code) ? ' (' + code + ')' : ''))
    throw new Error('Controle van de bestelservice mislukt.')
  } finally {
    await db.end()
  }
}

async function runMigrations(clientUrl, ssl, enableChannelBinding) {
  const { MedusaModule } = require('@medusajs/framework/modules-sdk')
  const { ContainerRegistrationKeys, Modules, createMedusaContainer } = require('@medusajs/framework/utils')
  const { asValue } = require('@medusajs/framework/awilix')
  const container = createMedusaContainer()
  // De standaardlogger kan bij een verbindingsfout ook delen van de verbinding afdrukken.
  container.register(ContainerRegistrationKeys.LOGGER, asValue({
    info() {}, warn() {}, error() {}, debug() {}
  }))
  const migrations = await MedusaModule.migrateUp({
    container, moduleKey: Modules.ORDER,
    modulePath: require.resolve('@medusajs/order'),
    moduleExports: require('@medusajs/order').default,
    options: { database: {
      clientUrl,
      schema: 'public',
      driverOptions: { connection: {
        ssl, enableChannelBinding,
        connectionTimeoutMillis: 10000
      } },
      pool: { min: 0, max: 2, idleTimeoutMillis: 1000, acquireTimeoutMillis: 15000 }
    } }
  })
  return migrations.length
}

if (require.main === module) {
  migrateOrders().then(count => {
    console.log('Medusa Order Module gereed. Uitgevoerde migraties: ' + count + '.')
  }).catch(() => {
    console.error('Migratie van de Medusa Order Module mislukt. Controleer de databaseverbinding en rechten.')
    process.exitCode = 1
  })
}

module.exports = { migrateOrders }
