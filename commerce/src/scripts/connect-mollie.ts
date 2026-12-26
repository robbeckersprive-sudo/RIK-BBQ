import type { ExecArgs } from '@medusajs/framework/types'
import { Modules } from '@medusajs/framework/utils'
import { updateRegionsWorkflow } from '@medusajs/medusa/core-flows'

export default async function connect({container}:ExecArgs) {
  if(process.env.ROOK_TEST_MODE!=='true'||!['simulator','mollie-test'].includes(process.env.ROOK_PAY_MODE||'')
    ||!['127.0.0.1','localhost'].includes(new URL(process.env.DATABASE_URL!).hostname))
    throw new Error('Gebruik de lokale betaalproef.')
  const [region]=await container.resolve(Modules.REGION).listRegions({name:'Nederland'})
  await updateRegionsWorkflow(container).run({input:{selector:{id:region.id},update:{payment_providers:['pp_mollie_rookgoed']}}})
}
