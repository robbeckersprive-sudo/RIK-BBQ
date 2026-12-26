import { cp, lstat, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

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
      const { execFileSync } = await import('node:child_process')
      execFileSync(process.execPath, ['scripts/migrate-orders.cjs'], {stdio:'inherit'})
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
console.log('rookgoed. gebouwd in dist/ vanuit public/.')
