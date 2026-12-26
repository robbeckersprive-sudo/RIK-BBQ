import { handler } from '../lib/orders.mjs'
import { getStore } from '../lib/order-store.mjs'
export default handler('kitchen',getStore)
