import { readFile } from 'node:fs/promises'
import { loadEnvFile } from 'node:process'
loadEnvFile(new URL('.env',import.meta.url))
if (process.env.ROOK_TEST_MODE !== 'true') throw new Error('Gebruik alleen met de geïsoleerde testdatabase.')
const base = new URL(process.env.STOREFRONT_URL)
if (base.hostname !== '127.0.0.1' || !base.port) throw new Error('De preview vereist een lokale URL met poort.')
process.env.PORT=base.port
process.env.MEDUSA_PUBLISHABLE_KEY=(await readFile(new URL('.publishable.private',import.meta.url),'utf8')).trim()
process.env.ROOK_CHECKOUT=['simulator','mollie-test'].includes(process.env.ROOK_PAY_MODE)?'pay':'request'
await import('../scripts/local.mjs')
