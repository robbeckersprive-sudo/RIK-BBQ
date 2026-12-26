import { defineConfig, loadEnv } from '@medusajs/framework/utils'

loadEnv(process.env.NODE_ENV || 'development', process.cwd())
function setting(name: string) {
  const value = process.env[name]
  if (!value) throw new Error('Ontbrekende configuratie: ' + name)
  return value
}
const local = process.env.ROOK_TEST_MODE === 'true'
module.exports = defineConfig({
  projectConfig: {
    databaseUrl: setting('DATABASE_URL'),
    ...(local ? { databaseDriverOptions: { connection: { ssl: false } } } : {}),
    http: {
      storeCors: setting('STORE_CORS'),
      adminCors: setting('ADMIN_CORS'),
      authCors: setting('AUTH_CORS'),
      jwtSecret: setting('JWT_SECRET'),
      cookieSecret: setting('COOKIE_SECRET')
    },
    ...(local ? { cookieOptions: { secure: false, sameSite: 'lax' as const } } : {})
  },
  modules: local && ['simulator','mollie-test'].includes(process.env.ROOK_PAY_MODE || '') ? [
    { resolve: '@medusajs/medusa/payment', options: {
      providers: [{ resolve:'./src/modules/mollie', id:'rookgoed', options:{} }]
    } }
  ] : [],
  admin: { backendUrl: setting('MEDUSA_BACKEND_URL') }
})
