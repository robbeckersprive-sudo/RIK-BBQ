import {testParameters} from './postgres.mjs'

// De host is het gedeelde Frankfurt-adres van de sessiepool. Het project en
// de rol staan vast in testParameters. Nooit terugvallen op de klantendatabase.
export function testConnection(env) {
  if(env.VERCEL_ENV!=='production' || env.VERCEL_PROJECT_ID!=='prj_5os0issVF5uuEGOricPTUooYc9nU'
    ||env.ROOK_MOLLIE_TEST!=='isolated-v1' || Object.keys(env).some(k=>k.startsWith('RGSETUP_')))
    throw new Error('Controleer de afscherming van de proef.')
  const host='aws-0-eu-central-1.pooler.supabase.com'
  const password=env.ROOK_MOLLIE_TEST_DB_PASSWORD
  testParameters(host,password)
  return {host,password}
}
