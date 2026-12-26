import {readFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {setTimeout as wait} from 'node:timers/promises'
import {testParameters,testRef} from './postgres.mjs'
import {verifyStorage} from './verify.mjs'

const require=createRequire(import.meta.url)
export async function initialize(env){
  let stage='guard', client
  try {
    if(env.VERCEL_PROJECT_ID!=='prj_5os0issVF5uuEGOricPTUooYc9nU'||env.VERCEL_ENV!=='production'
      ||env.ROOK_MOLLIE_TEST!=='isolated-v1'||env.RGSETUP_SUPABASE_PROJECT_REF!==testRef)throw Error()
    stage='pool'
    const source=new URL(env.RGSETUP_POSTGRES_URL)
    if(source.username!=='postgres.'+testRef||source.pathname!=='/postgres'||!source.password) throw Error()
    const host=source.hostname
    const params=testParameters(host,env.ROOK_MOLLIE_TEST_DB_PASSWORD)
    console.log('RGTEST-HOST '+host)
    stage='connect'
    const {Client}=require('pg')
    client=new Client({...params,user:source.username,password:decodeURIComponent(source.password)})
    client.on('error',()=>{})
    await client.connect()
    stage='scope'
    const check=await client.query("SELECT current_user AS role,current_database() AS db,to_regnamespace('rookgoed_mollie_test') IS NOT NULL AS ready")
    const row=check.rows[0]
    if(row.role!=='postgres'||row.db!=='postgres')throw Error()
    if(!row.ready){
      await client.query('BEGIN')
      await client.query("SET LOCAL lock_timeout='3s'")
      await client.query("SET LOCAL statement_timeout='10s'")
      stage='role'
      await client.query("SELECT set_config('rookgoedproef.initial', $1, true)",[params.password])
      await client.query(`DO $role$
        BEGIN
          EXECUTE format('CREATE ROLE rookgoed_mollie_test LOGIN NOINHERIT NOCREATEDB NOCREATEROLE PASSWORD %L',
            current_setting('rookgoedproef.initial'));
        END
        $role$`)
      stage='tables'
      await client.query(await readFile(new URL('./supabase.sql',import.meta.url),'utf8'))
      stage='grants'
      const grants=await client.query(`SELECT has_schema_privilege('rookgoed_mollie_test','public','CREATE') AS broad,
        has_database_privilege('rookgoed_mollie_test','postgres','CREATE') AS create_db,
        has_schema_privilege('anon','rookgoed_mollie_test','USAGE') AS anon,
        has_schema_privilege('authenticated','rookgoed_mollie_test','USAGE') AS auth,
        has_schema_privilege('service_role','rookgoed_mollie_test','USAGE') AS service`)
      if(Object.values(grants.rows[0]).some(Boolean))throw Error()
      await client.query('COMMIT')
    }
    await client.end()
    client=null
    stage='verify'
    for(let i=0;i<3;i++){
      try {await verifyStorage(host,params.password);break}
      catch(e){if(i===2)throw e;await wait(2500)}
    }
    console.log('RGTEST-STATE VERIFIED')
  }catch(error){
    const code=/^[A-Z0-9_]{3,30}$/.test(error?.code||'')?error.code:'NO_CODE'
    console.log('RGTEST-STATE FAILED '+stage+' '+code)
  }finally{
    if(client)await client.end().catch(()=>{})
  }
}
