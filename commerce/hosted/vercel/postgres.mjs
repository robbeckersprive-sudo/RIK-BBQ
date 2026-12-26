import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'

const require = createRequire(import.meta.url)
const name = 'rookgoed_mollie_test'
const orders = 'rookgoed_mollie_test.orders'
const unavailable = () => new Error('Controleer de afzonderlijke testdatabase.')

// Vast project, eigen inlogrol en uitsluitend de TLS-sessiepool van het proefproject.
export const testRef = 'pqsuwwhgbdxvvyvkfryn'
export function testParameters(host, password) {
  if(typeof host!=='string' || !/^aws-[0-9]+-eu-central-1\.pooler\.supabase\.com$/.test(host)
    ||typeof password!=='string'||!/^[a-f0-9]{72}$/.test(password)) throw unavailable()
  return {host,password,port:5432,database:'postgres',user:name+'.'+testRef,
    ssl:{rejectUnauthorized:true,servername:host,ca:readFileSync(new URL('../../../lib/supabase-root.crt',import.meta.url),'utf8')},
    connectionTimeoutMillis:10000,idleTimeoutMillis:7000,max:2,allowExitOnIdle:true}
}

// Bouw de pg-config zelf. URL-opties mogen TLS of de doelhost nooit overschrijven.
function parameters(value) {
  if (value && typeof value==='object')return testParameters(value.host, value.password)
  try {
    if (typeof value !== 'string' || value.length > 2048) throw unavailable()
    const match = /^postgres(?:ql)?:\/\/rookgoed_mollie_test:((?:[A-Za-z0-9._~-]|%[0-9a-fA-F]{2})+)@([a-z0-9.-]+)(?::5432)?\/rookgoed_mollie_test$/.exec(value)
    if (!match) throw unavailable()
    const [, encoded, host] = match
    const password = decodeURIComponent(encoded)
    if (/[\u0000-\u001f\u007f]/.test(password) || host.length > 253 ||
      !/\.[a-z]{2,63}$/.test(host) || /\.(?:local|localhost|internal|localdomain)$/.test(host) ||
      host.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) throw unavailable()
    return {
      user:name, database:name, host, port:5432, password,
      ssl:{rejectUnauthorized:true, servername:host},
      max:2, idleTimeoutMillis:10000, connectionTimeoutMillis:4000, allowExitOnIdle:true
    }
  } catch { throw unavailable() }
}

export function validateDatabase(value) {
  parameters(value)
}

const marker = `
  SELECT 1 AS verified FROM rookgoed_mollie_test.identity_marker
  WHERE scope='rookgoed-mollie-preview-v1'
    AND current_user='rookgoed_mollie_test' AND session_user=current_user
    AND current_database()='rookgoed_mollie_test'
    AND NOT has_database_privilege(current_database(), 'CREATE')
    AND NOT has_schema_privilege('rookgoed_mollie_test', 'CREATE')
    AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolcanlogin
      AND NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
      AND oid NOT IN (SELECT member FROM pg_auth_members))`

const supabaseMarker=marker.replace("current_database()='rookgoed_mollie_test'", "current_database()='postgres'")
  .replace("rookgoed-mollie-preview-v1", "rookgoed-mollie-"+testRef+"-v1")
  + " AND NOT has_schema_privilege('public','CREATE') AND NOT has_table_privilege('rookgoed_mollie_test.orders','DELETE')"

function operations(query) {
  async function one(sql, ...params) {
    const {rows:[row]} = await query(sql, params)
    // pg levert int8 standaard aan als tekst. Milliseconden passen in een veilig geheel getal.
    return row && {...row, created:Number(row.created)}
  }
  const select = `SELECT * FROM ${orders} WHERE `
  return {
    byId:id => one(select+'id=$1',id),
    current:owner => one(select+'owner=$1 AND "current"=1',owner),
    byRequest:(owner,request) => one(select+'owner=$1 AND request=$2',owner,request),
    byAttempt:attempt => one(select+'attempt=$1',attempt),
    byPayment:payment => one(select+'payment=$1',payment),
    insert:row => one(`INSERT INTO ${orders} (id,attempt,owner,request,quote,created)
      VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      row.id,row.attempt,row.owner,row.request,row.quote,row.created),
    async update(row) {
      const saved = await one(`UPDATE ${orders}
        SET state=$2,payment=$3,method=$4,checkout=$5,verified=$6,webhook=$7,"current"=$8
        WHERE id=$1 AND (payment IS NULL OR payment=$3) AND webhook<=$7 AND "current">=$8
        RETURNING *`,row.id,row.state,row.payment,row.method,row.checkout,row.verified,
        Number(row.webhook),Number(row.current))
      if (!saved) throw unavailable()
      return saved
    },
    async record(id,state,source,recorded) {
      await query(`INSERT INTO rookgoed_mollie_test.transitions (order_id,state,source,recorded)
        VALUES ($1,$2,$3,$4) ON CONFLICT (order_id,state) DO NOTHING`,[id,state,source,recorded])
    }
  }
}

export function openDatabase(value, Pool) {
  const params = parameters(value)
  let pool
  try {
    Pool ??= require('pg').Pool
    pool = new Pool(params)
    // Een fout op een ongebruikte verbinding mag geen driverdetails loggen.
    pool.on('error', () => {})
  } catch { throw unavailable() }
  return {
    mode:'mollie-test',
    close:() => pool.end(),
    async transaction(work) {
      let client, discard = false
      try { client = await pool.connect() } catch { throw unavailable() }
      const query = async (sql,args) => {
        try { return await client.query(sql,args) } catch { throw unavailable() }
      }
      try {
        await query('BEGIN ISOLATION LEVEL READ COMMITTED')
        await query('SET LOCAL search_path = pg_catalog')
        await query("SET LOCAL lock_timeout = '3s'")
        await query("SET LOCAL statement_timeout = '5s'")
        await query("SET LOCAL idle_in_transaction_session_timeout = '8s'")
        if ((await query(params.database==='postgres'?supabaseMarker:marker)).rows[0]?.verified !== 1) throw unavailable()
        // De transacties zijn kort. Alle functie-instanties gebruiken hetzelfde slot.
        // Lees de rij ná het slot en doe alle Mollie-verzoeken buiten de transactie.
        await query('SELECT pg_advisory_xact_lock(1380402225)')
        const result = await work(operations(query))
        await query('COMMIT')
        return result
      } catch (error) {
        try { await query('ROLLBACK') } catch { discard = true }
        throw error
      } finally {
        client.release(discard)
      }
    }
  }
}
