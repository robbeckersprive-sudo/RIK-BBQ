import type { MedusaContainer } from '@medusajs/framework/types'
import { Modules } from '@medusajs/framework/utils'
import { addShippingMethodToCartWorkflow, createOrderWorkflow } from '@medusajs/medusa/core-flows'
import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import { enabled, mode, paymentState, pool } from './ledger'
import { payCommand } from './pay'
import { address, delivery } from './delivery'
import { Box, catalog, cents, currentCart, priceCart, Review, snapshot, validate } from './catalog'


export type Command={action:string, id?:string, postcode?:string, box?:Box, details?:unknown, revision?:number}
type Guest={session_id:string,rev:number,cart_id:string|null,snapshot:Box}
const same=(a:Box,b:Box)=>Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>a[k]===b[k])
function check<T>(fn:()=>T) {
  try {return fn()} catch(e){throw new Review((e as Error).message)}
}
async function schedule(db:PoolClient,postcode:string){
  const {rows}=await db.query(`SELECT q.day,count(*)::int AS used FROM rg_request q LEFT JOIN rg_attempt a ON a.id=q.id
    WHERE (q.order_id IS NOT NULL OR a.status IN ('processing','open','pending','authorized','review')) AND q.day >= current_date::text GROUP BY q.day`)
  return check(()=>delivery(postcode,Object.fromEntries(rows.map(row=>[row.day,row.used]))))
}
const pricesChanged='De prijs of beschikbaarheid is veranderd. Controleer je box opnieuw.'
const boxChanged='Je box is intussen gewijzigd. Controleer de nieuwe inhoud.'
const dayChanged='Deze voorkeursdag is niet meer beschikbaar. Kies een andere dag.'

async function confirm(scope:MedusaContainer,db:PoolClient,guest:Guest,id:string) {
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id))throw new Review('Controleer je aanvraag opnieuw.')
  const {rows:[q]}=await db.query('SELECT * FROM rg_request WHERE id=$1 AND session_id=$2 FOR UPDATE',[id,guest.session_id])
  if(!q)throw new Review('Deze aanvraag is niet meer beschikbaar.')
  const receipt={reference:q.reference,total:q.total,dayLabel:q.day_label}
  if(q.order_id)return receipt
  // Herstel na een verbroken verbinding tussen de Medusa-workflow en het bewaren van de bon.
  const {rows:[existing]}=await db.query(`SELECT id, display_id FROM "order"
    WHERE metadata->>'rookgoed_request'=$1 AND deleted_at IS NULL LIMIT 1`,[id])
  let order=existing
  if(!order){
    if(q.superseded||q.cart_id!==guest.cart_id||q.rev!==guest.rev)throw new Review(boxChanged)
    if(Date.now()-q.created_at.getTime()>15*60000)throw new Review('Je controle is verlopen. Controleer de bezorging opnieuw.')
    await db.query('SELECT pg_advisory_xact_lock(82,hashtext($1))',[q.day])
    const products=await catalog(scope)
    const {subtotal,items}=validate(guest.snapshot,products)
    const [option]=await scope.resolve(Modules.FULFILLMENT).listShippingOptions({name:'Gekoelde bezorging'})
    if(!option)throw new Review('Gekoelde bezorging is tijdelijk niet beschikbaar.')
    await addShippingMethodToCartWorkflow(scope).run({input:{cart_id:q.cart_id,options:[{id:option.id}]}})
    const current=await currentCart(scope,q.cart_id)
    const {cart}=current
    const a=cart.shipping_address!
    const offer=await schedule(db,a.postal_code!)
    if(!offer.days.some(d=>d.date===q.day))throw new Review(dayChanged)
    if(subtotal!==q.subtotal||current.subtotal!==subtotal||current.shipping!==q.shipping||
      offer.shipping!==q.shipping||current.total!==q.total||cart.items?.length!==items.length)throw new Review(pricesChanged)
    const lines=items.map(item=>{
      const line=cart.items!.find(row=>row?.variant_id===item.variant_id)
      const product=Object.values(products.menu).find(p=>p.variant===item.variant_id)
      if(!product||!line||Number(line.quantity)!==item.quantity||cents(line.unit_price)!==product.price)throw new Review(pricesChanged)
      return {...item,title:line.title,unit_price:line.unit_price}
    })
    if(enabled) {
      // De offerte is een bevroren, serverzijdig gecontroleerde winkelwagen. Leg de poging
      // en dagcapaciteit vast vóór het eerste netwerkverzoek naar een betaalprovider.
      const display=Object.entries(guest.snapshot).map(([id,qty])=>({id,qty,price:products.menu[id].price}))
      await db.query(`INSERT INTO rg_attempt(id,session_id,cart_id,mode,lines)
        VALUES($1,$2,$3,$4,$5)`,[id,guest.session_id,q.cart_id,mode,JSON.stringify(display)])
      return
    }
    const shipping_address={first_name:a.first_name,last_name:a.last_name,address_1:a.address_1,
      postal_code:a.postal_code,city:a.city,country_code:'nl'}
    // De aanvraag is een gewone open order. Geen betaling, reservering of vrijgave voor bereiding.
    const {result}=await createOrderWorkflow(scope).run({input:{
      status:'pending',currency_code:'eur',region_id:products.region_id,sales_channel_id:products.sales_channel_id,
      email:cart.email!,shipping_address,billing_address:{...shipping_address},items:lines,no_notification:true,
      shipping_methods:[{name:option.name,shipping_option_id:option.id,amount:q.shipping/100}],
      metadata:{rookgoed_request:id,voorkeursdag:q.day,beoordeling:'In afwachting',betaling:'Onbetaald',keuken:'Niet vrijgegeven',omgeving:'Proef'}
    }})
    order=result
  }
  const reference='RG-'+order.display_id
  await db.query('UPDATE rg_request SET order_id=$2,reference=$3 WHERE id=$1',[id,order.id,reference])
  if(guest.cart_id===q.cart_id){
    await db.query("UPDATE rg_guest SET rev=rev+1,snapshot='{}',cart_id=NULL,updated_at=now() WHERE session_id=$1",[guest.session_id])
  }
  const amount=new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'}).format(q.total/100)
  for(const [audience,subject,body] of [
    ['gast','Je aanvraag is ontvangen','We hebben je aanvraag ontvangen. We stemmen de bezorging en betaling nog met je af.'],
    ['keuken','Nieuwe aanvraag voor beoordeling','Controleer de inhoud en de voorraad in Medusa. Nog niet betaald of vrijgegeven voor bereiding.']
  ]){
    await db.query('INSERT INTO rg_mail_preview(order_id,audience,subject,body) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
      [order.id,audience,reference+' · '+subject,body+' Voorkeursdag '+q.day_label+'. Totaal '+amount+'.'])
  }
  return {...receipt,reference}
}

async function run(scope:MedusaContainer,db:PoolClient,guest:Guest,cmd:Command){
  if(cmd.action==='delivery')return schedule(db,cmd.postcode||'')
  if(cmd.action==='submit'&&enabled)throw new Review('Gebruik de betaalroute van deze proef.')
  if(cmd.action==='submit')return confirm(scope,db,guest,cmd.id||'')
  const products=await catalog(scope)
  const menu=Object.fromEntries(Object.entries(products.menu).map(([k,p])=>[k,{price:p.price,stock:p.stock}]))
  if(cmd.action==='setup')return {menu,revision:guest.rev,box:guest.snapshot,...await paymentState(db,guest.session_id)}
  if(cmd.action==='sync'&&cmd.box){
    const box=cmd.box
    validate(box,products)
    if(same(box,guest.snapshot))return {menu,revision:guest.rev,box}
    if(cmd.revision!==guest.rev)return {menu,revision:guest.rev,box:guest.snapshot,conflict:true}
    // Absolute hoeveelheden en één wissel van de actieve cart. Zo verschijnt een voorstel altijd in zijn geheel.
    const newId=await snapshot(scope,box,products)
    await db.query('UPDATE rg_guest SET snapshot=$1,cart_id=$2,rev=rev+1,updated_at=now() WHERE session_id=$3',
      [JSON.stringify(box),newId,guest.session_id])
    return {menu,revision:guest.rev+1,box}
  }
  if(cmd.action!=='quote'||!guest.cart_id||cmd.revision!==guest.rev||!cmd.box||!same(cmd.box,guest.snapshot))throw new Review(boxChanged)
  const dest=check(()=>address(cmd.details))
  const offer=await schedule(db,dest.postcode)
  const day=offer.days.find(d=>d.date===dest.day)
  if(!day)throw new Review(dayChanged)
  const {subtotal}=validate(guest.snapshot,products)
  // Een nieuwe controle mag nooit het adres of de prijs van een eerder getoonde bon muteren.
  const cartId=await snapshot(scope,guest.snapshot,products)
  if(!cartId)throw new Review(boxChanged)
  const calculated=await priceCart(scope,cartId,dest)
  if(subtotal!==calculated.subtotal||calculated.shipping!==offer.shipping||calculated.total!==subtotal+offer.shipping)
    throw new Review(pricesChanged)
  const id=randomUUID()
  await db.query('UPDATE rg_guest SET cart_id=$1,updated_at=now() WHERE session_id=$2',[cartId,guest.session_id])
  await db.query('UPDATE rg_request SET superseded=true WHERE session_id=$1 AND order_id IS NULL',[guest.session_id])
  await db.query(`INSERT INTO rg_request(id,session_id,cart_id,rev,day,day_label,subtotal,shipping,total)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[id,guest.session_id,cartId,guest.rev,day.date,day.label,subtotal,calculated.shipping,calculated.total])
  return {id,subtotal,shipping:calculated.shipping,total:calculated.total,date:day.date,dayLabel:day.label,menu}
}
export async function execute(scope:MedusaContainer,session:string,cmd:Command) {
  if(cmd.action==='pay'||cmd.action==='status'){
    if(!enabled)throw new Review('Deze betaalroute staat uit.')
    return payCommand(scope,session,cmd.action,cmd.id,async db=>{
      const {rows:[guest]}=await db.query('SELECT * FROM rg_guest WHERE session_id=$1 FOR UPDATE',[session])
      if(!guest)throw new Review('Controleer je box opnieuw.')
      await confirm(scope,db,guest,cmd.id!)
    })
  }
  const db=await pool.connect()
  try {
    await db.query('BEGIN')
    if(enabled)await db.query('SELECT pg_advisory_xact_lock(84,hashtext($1))',[session])
    await db.query('INSERT INTO rg_guest(session_id) VALUES($1) ON CONFLICT DO NOTHING',[session])
    const {rows:[guest]}=await db.query('SELECT * FROM rg_guest WHERE session_id=$1 FOR UPDATE',[session])
    const result=await run(scope,db,guest,cmd)
    await db.query('COMMIT')
    return result
  } catch(e) {
    await db.query('ROLLBACK')
    throw e
  } finally {db.release()}
}
