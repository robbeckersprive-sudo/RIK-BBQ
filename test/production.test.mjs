import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('Productie herstelt de mailroute ook na een betaalpreview in dezelfde map', async t => {
  const root = await mkdtemp(join(tmpdir(), 'rookgoed-build-'))
  t.after(() => rm(root, {recursive:true,force:true}))
  for (const dir of ['scripts','public']) await mkdir(join(root,dir))
  for (const file of ['scripts/build.mjs','public/index.html','public/checkout-mode.js','public/commerce.js','public/checkout.js']) {
    await copyFile(new URL('../'+file,import.meta.url),join(root,file))
  }
  const build = env => execFileSync(process.execPath,['scripts/build.mjs'],{
    cwd:root, env:{...process.env,VERCEL_ENV:env,ROOK_CHECKOUT:'pay'}
  })
  const output = name => readFile(join(root,'dist',name),'utf8')
  build('preview')
  assert.match(await output('checkout-mode.js'),/'pay'/)
  assert.match(await output('index.html'),/src="checkout\.js"/)
  build('production')
  assert.match(await output('checkout-mode.js'),/'mail'/)
  assert.doesNotMatch(await output('index.html'),/src="(commerce|checkout)\.js"/)
  assert.match(await output('index.html'),/src="order\.js"/)
  for(const name of ['commerce.js','checkout.js']){
    assert.doesNotMatch(await output(name),/fetch\(|rookCommerce|createCheckout/)
  }
})
