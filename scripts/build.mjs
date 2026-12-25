import { cp, lstat } from 'node:fs/promises'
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
console.log('rookgoed. gebouwd in dist/ vanuit public/.')
