'use strict'

// Alleen de exclusieve rookgoed-database. Geen terugval op een andere projectdatabase.
function connectionUrl() {
  const hosted = !!process.env.VERCEL_ENV
  const source = hosted ? process.env.ROOK_POSTGRES_URL : process.env.ROOK_DATABASE_URL
  const url = URL.canParse(source) ? new URL(source) : null
  if (!url || !['postgresql:', 'postgres:'].includes(url.protocol) || !url.hostname || !url.username || url.pathname.length < 2)
    throw new Error('Controleer de verbinding van de orderdatabase.')
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (hosted) {
    if (process.env.VERCEL_ENV !== 'production' || !url.hostname.endsWith('.pooler.supabase.com') || !url.password)
      throw new Error('Controleer de productieverbinding van rookgoed-orders.')
    // De IPv4-sessiepool ondersteunt de transacties en migraties van MikroORM.
    url.port = '5432'
  }
  url.port ||= '5432'
  const enableChannelBinding = url.searchParams.get('channel_binding') === 'require'
  url.search = ''
  const ssl = local ? false : { rejectUnauthorized: true }
  if (hosted) {
    // Publiek certificaat van Supabase Root 2021 CA. Houd hostnaam- en ketencontrole aan.
    ssl.ca = require('node:fs').readFileSync(require('node:path').join(__dirname, 'supabase-root.crt'), 'utf8')
  }
  return { clientUrl: url.href, ssl, enableChannelBinding }
}
module.exports = { connectionUrl }
