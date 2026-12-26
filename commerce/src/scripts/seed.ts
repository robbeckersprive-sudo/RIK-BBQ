import { writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  createInventoryLevelsWorkflow,
  createProductCategoriesWorkflow,
  createProductsWorkflow,
  createRegionsWorkflow,
  createSalesChannelsWorkflow,
  createShippingOptionsWorkflow,
  createShippingProfilesWorkflow,
  createStockLocationsWorkflow,
  createTaxRegionsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  updateStoresWorkflow,
} from "@medusajs/medusa/core-flows"

const groups = {
  meat: "Grote stukken", pulled: "Geplukt", ribs: "Spareribs", side: "Bijgerechten",
}

// Hoofdstuknummer uit public/story.js, inclusief bijgerechten in dezelfde scène.
const chapters: Record<string, number> = {
  brisket: 0, pork: 1, mac: 1, beef: 2, mash: 2,
  chicken: 3, corn: 3, ribs: 4, beans: 4, tomahawk: 5,
}

type Dish = {
  id: string; name: string; price: number; weight: number; description: string
  stock: number; pair?: string; group: keyof typeof groups; category: string
  image: string; portrait: string; bowl: string; allergens: string; heat: string
  minutes: number | null; utensils: string | null
}

type Setup = {
  channel: string; location: string; profile: string; key: string; imported: string[]
}

const sku = (dish: Dish) => "RG-" + dish.id.toUpperCase()
function euros(cents: number) {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error("Ongeldig bedrag in eurocenten.")
  return cents / 100
}

async function setup(container: ExecArgs["container"], shipping: number): Promise<Setup> {
  const link = container.resolve(ContainerRegistrationKeys.LINK)
  const fulfillment = container.resolve(Modules.FULFILLMENT)
  const name = "rookgoed."
  const [channel] = await container.resolve(Modules.SALES_CHANNEL).listSalesChannels({ name })
  const sales = channel || (await createSalesChannelsWorkflow(container).run({
    input: { salesChannelsData: [{ name }] },
  })).result[0]
  const [existingRegion] = await container.resolve(Modules.REGION).listRegions({ name: "Nederland" })
  const region = existingRegion || (await createRegionsWorkflow(container).run({
    input: { regions: [{
      name: "Nederland", currency_code: "eur", countries: ["nl"],
      payment_providers: process.env.ROOK_PAY_MODE ? ["pp_mollie_rookgoed"] : ["pp_system_default"],
    }] },
  })).result[0]

  // De lokale proef heeft geen belastingtarief. Voer vóór livegang de echte regels in.
  const [tax] = await container.resolve(Modules.TAX).listTaxRegions({ country_code: "nl" })
  if (!tax) await createTaxRegionsWorkflow(container).run({
    input: [{ country_code: "nl", provider_id: "tp_system" }],
  })
  const kitchen = "rookgoed. keuken"
  const [existingLocation] = await container.resolve(Modules.STOCK_LOCATION).listStockLocations({ name: kitchen })
  const location = existingLocation || (await createStockLocationsWorkflow(container).run({
    input: { locations: [{ name: kitchen, address: { country_code: "nl", address_1: "Testlocatie" } }] },
  })).result[0]
  const [existingProfile] = await fulfillment.listShippingProfiles({ type: "default" })
  const profile = existingProfile || (await createShippingProfilesWorkflow(container).run({
    input: { data: [{ name: "Gekoelde gerechten", type: "default" }] },
  })).result[0]
  const setName = "rookgoed. gekoeld"
  const [existingSet] = await fulfillment.listFulfillmentSets({ name: setName }, { relations: ["service_zones"] })
  const set = existingSet || await fulfillment.createFulfillmentSets({
    name: setName, type: "shipping",
    service_zones: [{ name: "Nederland", geo_zones: [{ type: "country", country_code: "nl" }] }],
  })
  for (const target of [{ fulfillment_provider_id: "manual_manual" }, { fulfillment_set_id: set.id }]) {
    const relation = {
      [Modules.STOCK_LOCATION]: { stock_location_id: location.id },
      [Modules.FULFILLMENT]: target,
    }
    if (!(await link.list(relation)).length) await link.create(relation)
  }
  const zoneId = set.service_zones[0].id
  const option = (await fulfillment.listShippingOptions({})).find(o=>o.service_zone_id===zoneId && o.name==="Gekoelde bezorging")
  if (!option) await createShippingOptionsWorkflow(container).run({
    input: [{
      name: "Gekoelde bezorging", price_type: "flat", provider_id: "manual_manual",
      shipping_profile_id: profile.id, service_zone_id: zoneId,
      type: { label: "Gekoeld", description: "Gekoelde BBQ-box", code: "rookgoed-koel" },
      prices: [{ currency_code: "eur", amount: shipping }],
      rules: [
        { attribute: "enabled_in_store", value: "true", operator: "eq" },
        { attribute: "is_return", value: "false", operator: "eq" },
      ],
    }],
  })
  await linkSalesChannelsToStockLocationWorkflow(container).run({
    input: { id: location.id, add: [sales.id] },
  })
  const [store] = await container.resolve(Modules.STORE).listStores()
  await updateStoresWorkflow(container).run({
    input: { selector: { id: store.id }, update: {
      name, supported_currencies: [{ currency_code: "eur", is_default: true, is_tax_inclusive: false }],
      default_sales_channel_id: sales.id, default_region_id: region.id, default_location_id: location.id,
    } },
  })

  const title = "rookgoed. winkeltest"
  const [oldKey] = await container.resolve(Modules.API_KEY).listApiKeys({ type: "publishable", title })
  const key = oldKey || (await createApiKeysWorkflow(container).run({
    input: { api_keys: [{ type: "publishable", title, created_by: "" }] },
  })).result[0]
  if (key.revoked_at) throw new Error("De publicatiesleutel van de testwinkel is ingetrokken.")
  await linkSalesChannelsToApiKeyWorkflow(container).run({
    input: { id: key.id, add: [sales.id] },
  })
  return { channel: sales.id, location: location.id, profile: profile.id, key: key.id, imported: [] }
}

export default async function seed({ container }: ExecArgs) {
  if (process.env.ROOK_TEST_MODE !== "true") {
    throw new Error("Deze import met proefvoorraad mag alleen in een aparte testdatabase draaien.")
  }
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const products = container.resolve(Modules.PRODUCT)
  const inventory = container.resolve(Modules.INVENTORY)
  const stores = container.resolve(Modules.STORE)
  const [store] = await stores.listStores()
  if (!store) throw new Error("Voer eerst de Medusa-migraties uit.")
  const catalog = resolve(process.env.ROOK_CATALOG_PATH || "../public/catalog.js")
  const dishes: Dish[] = require(catalog).products
  const host = new URL(process.env.STOREFRONT_URL || "http://127.0.0.1:4490")
  const image = (path: string) => new URL("/" + path, host).href
  const shipping = euros(Number(process.env.ROOK_SHIPPING_CENTS ?? "695"))
  const saved = store.metadata?.rookgoed_test_seed as Setup | undefined
  const state = saved || await setup(container, shipping)
  const key = await container.resolve(Modules.API_KEY).retrieveApiKey(state.key)
  if (key.type !== "publishable" || key.revoked_at || !key.token) {
    throw new Error("Geen geldige publicatiesleutel voor de testwinkel.")
  }
  await writeFile(resolve(".publishable.private"), key.token, { mode: 0o600 })

  // De importhistorie voorkomt opnieuw aanmaken na handmatig verwijderen,
  // hernoemen of uitverkopen. Ook een voorraad van nul blijft dus nul.
  const pending = dishes.filter(d => !state.imported.includes(d.id))
  if (!pending.length) return logger.info("Alle gerechten zijn al geïmporteerd. De winkel blijft ongewijzigd.")
  const existing = await products.listProductVariants({ sku: pending.map(sku) })
  const missing = pending.filter(d => !existing.some(v => v.sku === sku(d)))
  const categories = new Map<string, string>()
  for (const group of new Set(missing.map(d => d.group))) {
    const handle = "rookgoed-" + group
    const [existingCategory] = await products.listProductCategories({ handle })
    const category = existingCategory || (await createProductCategoriesWorkflow(container).run({
      input: { product_categories: [{ name: groups[group], handle, is_active: true }] },
    })).result[0]
    categories.set(group, category.id)
  }
  if (missing.length) await createProductsWorkflow(container).run({
    input: { products: missing.map(d => {
      const portion = d.weight + " g"
      return {
        title: d.name, handle: d.id, weight: d.weight, description: d.description,
        status: ProductStatus.PUBLISHED, category_ids: [categories.get(d.group)!],
        shipping_profile_id: state.profile, sales_channels: [{ id: state.channel }],
        thumbnail: image(d.image), images: [d.image, d.portrait, d.bowl].map(path => ({ url: image(path) })),
        metadata: {
          rookgoed_id: d.id, film_chapter: chapters[d.id], category: d.category,
          group: d.group, pair: d.pair ?? null, image: d.image, portrait: d.portrait,
          bowl: d.bowl, allergens: d.allergens, heat: d.heat, minutes: d.minutes,
          utensils: d.utensils, keukencontrole: "Controleer allergenen, houdbaarheid en opwarminstructies",
        },
        options: [{ title: "Portie", values: [portion] }],
        variants: [{
          title: portion, sku: sku(d), weight: d.weight, options: { Portie: portion },
          manage_inventory: true, allow_backorder: false, metadata: { rookgoed_id: d.id },
          prices: [{ amount: euros(d.price), currency_code: "eur" }],
        }],
      }
    }) },
  })
  // Een afgebroken eerste import kan al producten maar nog geen voorraadniveaus bevatten.
  const items = await inventory.listInventoryItems({ sku: pending.map(sku) })
  const levels = await inventory.listInventoryLevels({ location_id: state.location, inventory_item_id: items.map(i => i.id) })
  const additions = pending.flatMap(d => {
    const item = items.find(row => row.sku === sku(d))
    if (!item) throw new Error("Voorraadartikel ontbreekt voor " + sku(d))
    if (levels.some(level => level.inventory_item_id === item.id)) return []
    return [{ location_id: state.location, inventory_item_id: item.id, stocked_quantity: d.stock }]
  })
  if (additions.length) await createInventoryLevelsWorkflow(container).run({
    input: { inventory_levels: additions },
  })
  await stores.updateStores(store.id, {
    metadata: {
      ...store.metadata,
      rookgoed_test_seed: { ...state, imported: [...state.imported, ...pending.map(d => d.id)] },
    },
  })
  logger.info("Geïmporteerd voor rookgoed. " + missing.length + " nieuwe gerechten, " + additions.length + " proefvoorraden.")
}
