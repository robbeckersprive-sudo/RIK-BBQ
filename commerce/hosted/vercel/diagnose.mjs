import {hostedMollie} from '../provider.mjs'
import {quote} from '../checkout.mjs'

// Alleen vaste uitkomsten. Geen profiel-id, credentials, responsebody of URL loggen.
// Twee leesacties op de test-API. Nooit een betaling of melding aanmaken.
export async function inspectProvider(testKey,fetchImpl) {
  if(!testKey)return 'KEY_REQUIRED'
  let provider
  try { provider=hostedMollie({testKey,fetchImpl}) } catch(e) {return e?.code==='KEY_TYPE'?'KEY_TYPE':'KEY_FORMAT'}
  let stage='PROFILE'
  try {
    await provider.profile()
    stage='METHODS'
    const {total}=quote([{id:'brisket',qty:1},{id:'mac',qty:1}])
    const ids=await provider.methods(total)
    return 'ACCEPTED '+['ideal','paypal','creditcard'].map(id=>ids.includes(id)?'YES':'NO').join(' ')
  }catch(e) {
    return e?.code==='DENIED'?'DENIED':stage+'_UNAVAILABLE'
  }
}
