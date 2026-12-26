import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import commerce from '../api/commerce.mjs'

test('Zonder expliciete inschakeling laadt de winkel zonder Medusa',async()=>{
  const window={}
  for(const name of ['checkout-mode.js','commerce.js']) {
    vm.runInNewContext(await readFile(new URL('../public/'+name,import.meta.url),'utf8'),{window})
  }
  assert.equal(window.rookCheckoutMode,'mail')
  assert.equal(window.rookCommerce,undefined)
})

test('Afgeschermde winkelroute weigert productie, vreemde herkomst en andere acties',async t=>{
  const settings={ROOK_CHECKOUT:'request',VERCEL_ENV:'production',ROOK_BRIDGE_KEY:'test',
    MEDUSA_PUBLISHABLE_KEY:'test',MEDUSA_BACKEND_URL:'http://127.0.0.1:9081',STOREFRONT_URL:'http://127.0.0.1:4490'}
  const before={...process.env}
  Object.assign(process.env,settings)
  t.after(()=>{for(const k in settings)if(k in before)process.env[k]=before[k];else delete process.env[k]})
  let calls=0
  t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('Geen verkeer verwacht')})
  const request=async(method,origin=settings.STOREFRONT_URL,body={action:'setup'})=>{
    const headers={}
    const response={setHeader:(k,v)=>headers[k]=v,end:()=>{}}
    await commerce({method,headers:{origin,'content-type':'application/json'},body},response)
    assert.equal(headers['Cache-Control'],'private, no-store')
    assert.equal(headers['Set-Cookie'],undefined)
    return response.statusCode
  }
  assert.equal(await request('POST'),404)
  process.env.VERCEL_ENV='preview'
  assert.equal(await request('GET'),405)
  assert.equal(await request('POST','https://invalid.test'),403)
  assert.equal(await request('POST',undefined,{action:'unknown'}),400)
  assert.equal(await request('POST',undefined,{action:'pay'}),403)
  assert.equal(await request('POST',undefined,{action:'status'}),403)
  process.env.ROOK_CHECKOUT='pay'
  assert.equal(await request('POST',undefined,{action:'submit'}),403)
  process.env.VERCEL_ENV='production'
  assert.equal(await request('POST',undefined,{action:'pay'}),404)
  process.env.VERCEL_ENV='preview'
  assert.equal(await request('POST',undefined,{action:'sync',box:'x'.repeat(8192)}),400)
  process.env.ROOK_CHECKOUT='mail'
  assert.equal(await request('POST'),404)
  assert.equal(calls,0)
})
