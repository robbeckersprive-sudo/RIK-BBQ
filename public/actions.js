// Shared demo rules. Production needs source-of-truth data from the delivery and payment providers.
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory()
  else root.VPOrders = factory()
})(globalThis, () => {
  'use strict'

  const deliveryRules = {
    fee: 495, minimum: 0, first: 1000, last: 9899,
    // Lead days, display hours and simulated availability.
    windows: [[2, '12.00 – 16.00', true], [2, '17.00 – 21.00', false],
              [3, '12.00 – 16.00', true], [3, '17.00 – 21.00', true]]
  }
  const calendar = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit'
  })
  const label = new Intl.DateTimeFormat('nl-NL', {
    timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric'
  })
  const issue = (error, message) => ({ error, message })

  function delivery(input, now = new Date()) {
    const raw = String(input || '').toUpperCase().replace(/\s/g, '')
    if (!/^[1-9][0-9]{3}[A-Z]{2}$/.test(raw)) {
      return issue('postcode', 'Vul vier cijfers en twee letters in, bijvoorbeeld 1234 AB.')
    }
    const zone = Number(raw.slice(0, 4))
    const { fee, minimum, first, last, windows } = deliveryRules
    if (zone < first || zone > last) {
      return issue('zone', 'Deze postcode valt buiten het testgebied. Probeer 1234 AB. Je box blijft bewaard.')
    }
    const today = Date.parse(calendar.format(now) + 'T12:00:00Z')
    return {
      postcode: raw.slice(0, 4) + ' ' + raw.slice(4), fee, minimum,
      windows: windows.map(([offset, time, available], index) => {
        const date = new Date(today + offset * 86400000)
        const day = label.format(date)
        return { id: date.toISOString().slice(0, 10) + '-' + index, day, time, available }
      })
    }
  }

  // The client sends a quote for comparison. Prices and availability are recomputed here.
  function quote(request, products) {
    if (!request || !Array.isArray(request.items) || !request.items.length ||
        request.items.length > products.length) return issue('cart', 'Controleer je box en probeer opnieuw.')
    const shipping = delivery(request.postcode)
    if (shipping.error) return shipping
    const slot = shipping.windows.find(w => w.id === request.slot && w.available)
    if (!slot) return issue('slot', 'Dit tijdvak is niet meer beschikbaar. Kies een ander moment.')
    const seen = new Set()
    const items = []
    let subtotal = 0
    for (const row of request.items) {
      const product = products.find(p => p.id === row?.id)
      if (!product || seen.has(row.id) || !Number.isSafeInteger(row.qty) || row.qty < 1) {
        return issue('cart', 'Controleer de producten en aantallen in je box.')
      }
      if (row.qty > product.stock) {
        return issue('stock', 'De voorraad is gewijzigd. Controleer het aantal in je box.')
      }
      if (row.price !== product.price) return issue('price', 'De prijs is gewijzigd. Vernieuw de pagina en controleer je box.')
      seen.add(row.id)
      items.push({ id: row.id, qty: row.qty, price: product.price })
      subtotal += row.qty * product.price
    }
    if (subtotal < shipping.minimum) return issue('minimum', 'Het minimale bestelbedrag is nog niet bereikt.')
    const total = subtotal + shipping.fee
    if (request.total !== total) return issue('price', 'Het totaal is gewijzigd. Vernieuw de pagina en controleer je box.')
    return { items, subtotal, fee: shipping.fee, total, slot }
  }

  // No real charges, reservations, emails or fulfilment. Keep a bounded, volatile replay cache.
  function demoOrders(products) {
    const completed = new Map()
    return request => {
      const key = request?.key
      if (typeof key !== 'string' || !/^[a-f0-9]{32}$/.test(key)) return issue('token', 'Open de testbetaling opnieuw.')
      const prior = completed.get(key)
      if (prior) {
        const sameOrder = request.total === prior.total && request.slot === prior.slot.id &&
          Array.isArray(request.items) && request.items.length === prior.items.length &&
          prior.items.every(({id, qty, price}, index) => {
            const row = request.items[index]
            return row?.id === id && row.qty === qty && row.price === price
          })
        return sameOrder ? prior : issue('token', 'Deze testbetaling hoort bij een andere bestelling. Controleer je box.')
      }
      const checked = quote(request, products)
      if (checked.error) return checked
      if (request.scenario === 'cancel') return issue('cancel', 'Testbetaling afgebroken. Je box is bewaard.')
      if (request.scenario !== 'paid') return issue('failed', 'Testbetaling mislukt. Je kunt het met dezelfde box opnieuw proberen.')
      const receipt = { ...checked, reference: 'TEST-' + key.slice(-8).toUpperCase(), status: 'demo-paid' }
      if (completed.size >= 256) completed.delete(completed.keys().next().value)
      completed.set(key, receipt)
      return receipt
    }
  }
  return { delivery, deliveryRules, quote, demoOrders }
})
