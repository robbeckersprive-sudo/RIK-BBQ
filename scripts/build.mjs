import {createHash} from 'node:crypto'
import { cp, lstat, mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

// Voorkom dat een tijdelijke beheerverbinding ooit een runtime bereikt.
if (Object.keys(process.env).some(k=>k.startsWith('RGSETUP_'))) {
  throw new Error('Verwijder eerst de tijdelijke testdatabase-beheerverbinding.')
}

const source = fileURLToPath(new URL('../public/', import.meta.url))
const output = fileURLToPath(new URL('../dist/', import.meta.url))
await cp(source, output, {
  recursive: true,
  filter: async (from, to) => {
    const existing = await lstat(to).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if ((await lstat(from)).isSymbolicLink() || existing?.isSymbolicLink()) {
      throw new Error('De build accepteert geen symbolische koppelingen.')
    }
    return true
  }
})
if (['request','pay'].includes(process.env.ROOK_CHECKOUT) && process.env.VERCEL_ENV !== 'production') {
  await writeFile(new URL('../dist/checkout-mode.js', import.meta.url), "window.rookCheckoutMode = '"+process.env.ROOK_CHECKOUT+"'\n")
} else {
  // De winkel kan een onbetaalde aanvraag indienen. Online betalen blijft hier uit.
  if (process.env.ROOK_CHECKOUT === 'manual' && (process.env.ROOK_DATABASE_URL || process.env.ROOK_POSTGRES_URL)) {
    if (process.env.VERCEL_ENV === 'production') {
      const { configured } = await import('../lib/config.mjs')
      if (!configured()) throw new Error('Controleer de keuken- en sessieconfiguratie.')
      // De al uitgerolde Medusa-versie (68d7949) heeft dit schema al. Geen DDL
      // bij publicatie van de proef. Wijzigt een migratie-invoer, behoud dan de
      // bestaande automatische migratiestap. Nieuwe databases altijd initialiseren.
      const schema=createHash('sha256')
      for (const file of ['scripts/migrate-orders.cjs','lib/medusa-orders.cjs','lib/rook-database.cjs','package-lock.json','package.json']) {
        schema.update((await readFile(new URL('../'+file,import.meta.url),'utf8')).replaceAll('\r\n','\n'))
      }
      const unchanged=schema.digest('hex')==='fb34bc9be037beba3504594c61fbf0b65b2597ecc47fc9e72fb533acb77ad2c6'
      if (!unchanged || (process.env.VERCEL_PROJECT_ID && process.env.VERCEL_PROJECT_ID!=='prj_5os0issVF5uuEGOricPTUooYc9nU')) {
        const { execFileSync } = await import('node:child_process')
        execFileSync(process.execPath, ['scripts/migrate-orders.cjs'], {stdio:'inherit'})
      }
    }
    await writeFile(new URL('../dist/checkout-mode.js', import.meta.url), "window.rookCheckoutMode = 'manual'\n")
  }
  // Laat de testclients ook bij een hergebruikte buildmap nooit in de publieke versie staan.
  const page = new URL('../dist/index.html', import.meta.url)
  const html = await readFile(page, 'utf8')
  await writeFile(page, html.replace(/^[ \t]*<script defer src="(?:checkout|commerce)\.js"><\/script>\r?\n/gm, ''))
  for (const script of ['commerce.js','checkout.js']) {
    await writeFile(new URL('../dist/'+script, import.meta.url), '// Aanvragen per e-mail.\n')
  }
}
// Alleen de drie winkelbestanden publiceren. Het sleutelpaneel, de simulator,
// lokale sessies en de testdatabase vallen altijd buiten de documentroot.
if (process.env.ROOK_CHECKOUT==='manual' && process.env.VERCEL_ENV==='production') {
  const dir=new URL('../dist/proef/',import.meta.url)
  await mkdir(dir,{recursive:true})
  for (const file of ['shop.html','shop.js','shop.css']) {
    const sourceFile=new URL('../commerce/hosted/'+file,import.meta.url)
    const data=await readFile(sourceFile,'utf8')
    if(file==='shop.html') await writeFile(new URL('index.html',dir),data.replaceAll('"/shop.', '"/proef/shop.'))
    else await writeFile(new URL(file,dir),data)
  }
}
console.log('rookgoed. gebouwd in dist/ vanuit public/.')

// Controleer alleen de afzonderlijke rol en testmarkering via een leesactie.
// Een storing in de testdatabase mag de normale winkel nooit blokkeren.
if (process.env.VERCEL_ENV==='production' && process.env.ROOK_MOLLIE_TEST==='isolated-v1'){
  let db
  try {
    const {testConnection}=await import('../commerce/hosted/vercel/setup.mjs')
    const {openDatabase}=await import('../commerce/hosted/vercel/postgres.mjs')
    db=openDatabase(testConnection(process.env))
    await db.transaction(async()=>true)
    console.log('RGTEST-STATE CONNECTED')
    // De aangegeven volgorde is iDEAL, PayPal en creditcard. Beschikbaarheid
    // op de betaalpagina en de webhook worden apart getest in de proefwinkel.
    try {
      const {inspectProvider}=await import('../commerce/hosted/vercel/diagnose.mjs')
      console.log('RGTEST-PROVIDER '+await inspectProvider(process.env.MOLLIE_TEST_API_KEY))
    } catch { console.warn('RGTEST-PROVIDER UNAVAILABLE') }
  }catch{
    console.warn('RGTEST-STATE UNAVAILABLE')
  }finally{if(db)await db.close().catch(()=>{})}
}
