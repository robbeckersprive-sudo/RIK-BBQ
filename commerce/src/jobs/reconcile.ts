import type { MedusaContainer } from '@medusajs/framework/types'
import { recover } from '../lib/pay'
export default async function reconcile(container: MedusaContainer){
  await recover(container)
}
export const config={name:'rookgoed-reconcile',schedule:'* * * * *'}
