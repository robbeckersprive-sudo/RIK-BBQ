import type { MedusaContainer } from '@medusajs/framework/types'
import { ContainerRegistrationKeys, Modules, QueryContext } from '@medusajs/framework/utils'
import { createCartWorkflow, updateCartWorkflow, addShippingMethodToCartWorkflow } from '@medusajs/medusa/core-flows'
import type { Address } from './delivery'

export type Box = Record<string,number>
export class Review extends Error {}
export function cents(value:unknown) {
  const match=String(value).match(/^(\d+)(?:\.(\d{1,2})0*)?$/)
  if(!match) throw new Error('Controleer de valuta en precisie van de prijs.')
  const sum=Number(match[1])*100+Number((match[2]||'').padEnd(2,'0'))
  if(!Number.isSafeInteger(sum))throw new Error('Ongeldige prijs.')
  return sum
}

export async function catalog(scope:MedusaContainer) {
  const [store]=await scope.resolve(Modules.STORE).listStores()
  const region_id=store.default_region_id!, sales_channel_id=store.default_sales_channel_id!
  const location_id=store.default_location_id!
  if(!region_id || !sales_channel_id || !location_id)throw new Error('Voer de winkelimport uit.')
  const query=scope.resolve(ContainerRegistrationKeys.QUERY)
  const {data:products}=await query.graph({
    entity:'product',
    fields:['id','metadata','sales_channels.id','variants.id','variants.sku','variants.calculated_price.*'],
    filters:{status:'published'},
    context:{variants:{calculated_price:QueryContext({currency_code:'eur',region_id})}}
  })
  const inventory=scope.resolve(Modules.INVENTORY)
  const ledger=store.metadata?.rookgoed_test_seed as {imported:string[]}
  const keys=ledger.imported
  const items=await inventory.listInventoryItems({sku:keys.map(id=>'RG-'+id.toUpperCase())})
  const levels=await inventory.listInventoryLevels({location_id,inventory_item_id:items.map(item=>item.id)})
  const menu:Record<string,{variant:string,price:number,stock:number}>=Object.create(null)
  for(const product of products){
    const key=String(product.metadata?.rookgoed_id)
    if(!keys.includes(key)||!product.sales_channels?.some(s=>s?.id===sales_channel_id))continue
    const sku='RG-'+key.toUpperCase()
    const v=product.variants?.find(item=>item?.sku===sku) as {id:string,calculated_price?:{calculated_amount:unknown,currency_code:string}} | undefined
    const amount=v?.calculated_price?.calculated_amount
    if(!v||amount==null||v.calculated_price?.currency_code!=='eur')continue
    const inventoryId=items.find(item=>item.sku===sku)?.id
    const level=levels.find(row=>row.inventory_item_id===inventoryId)
    const stock=level?Math.max(0,Number(level.stocked_quantity)-Number(level.reserved_quantity)):0
    menu[key]={variant:v.id,price:cents(amount),stock}
  }
  return {menu,region_id,sales_channel_id}
}
export type Catalog=Awaited<ReturnType<typeof catalog>>
export function validate(box:Box, products:Catalog){
  if(!box||typeof box!=='object'||Array.isArray(box))throw new Review('Controleer je box.')
  let subtotal=0
  const items=Object.entries(box).sort(([a],[b])=>a.localeCompare(b)).map(([id,quantity])=>{
    const row=products.menu[id]
    if(!row)throw new Review('Een gerecht is niet meer beschikbaar. Controleer je box.')
    if(!Number.isSafeInteger(quantity)||quantity<1||quantity>row.stock)
      throw new Review('Voor dit aantal is er te weinig voorraad. Pas je porties aan.')
    subtotal+=row.price*quantity
    return {variant_id:row.variant,quantity}
  })
  return {subtotal,items}
}

export async function snapshot(scope:MedusaContainer,box:Box,products:Catalog) {
  const {items}=validate(box,products)
  if(!items.length)return null
  const {region_id,sales_channel_id}=products
  const {result}=await createCartWorkflow(scope).run({input:{region_id,sales_channel_id,currency_code:'eur',items}})
  return result.id
}

export async function priceCart(scope:MedusaContainer,id:string,guest:Address) {
  const shipping_address={
    first_name:guest.guest.split(' ')[0],last_name:guest.guest.split(' ').slice(1).join(' '),
    address_1:[guest.street,guest.houseNumber,guest.addition].filter(Boolean).join(' '),
    city:guest.town,postal_code:guest.postcode,country_code:'nl'
  }
  await updateCartWorkflow(scope).run({input:{
    id,email:guest.email,shipping_address,billing_address:{...shipping_address}
  }})
  const [method]=await scope.resolve(Modules.FULFILLMENT).listShippingOptions({name:'Gekoelde bezorging'})
  if(!method)throw new Review('Gekoelde bezorging is tijdelijk niet beschikbaar.')
  await addShippingMethodToCartWorkflow(scope).run({input:{cart_id:id,options:[{id:method.id}]}})
  return currentCart(scope,id)
}

export async function currentCart(scope:MedusaContainer,id:string) {
  const {data:[cart]}=await scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity:'cart',filters:{id},fields:['id','currency_code','email','total','item_total','shipping_total','tax_total',
      'discount_total','shipping_address.*','items.*','shipping_methods.*']
  })
  if(!cart||!cart.email||cart.currency_code!=='eur'||!cart.shipping_address||cart.shipping_methods?.length!==1)
    throw new Review('Controleer je bezorging opnieuw.')
  if(cents(cart.tax_total)||cents(cart.discount_total))
    throw new Review('De proefomgeving ondersteunt alleen de afgesproken testprijzen. Controleer je box.')
  return {cart,subtotal:cents(cart.item_total),shipping:cents(cart.shipping_total),total:cents(cart.total)}
}
