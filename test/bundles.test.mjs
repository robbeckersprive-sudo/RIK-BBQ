import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import VP from '../public/catalog.js'

const source = name => readFile(new URL('../public/' + name + '.js', import.meta.url), 'utf8')
const window = { VP }
runInNewContext(await source('bundles'), { window })
const { pitMenus } = window
const orderSource = await source('order')

function basket() {
  const writes = [], changes = [], handlers = {}
  const win = {
    VP,
    addEventListener(type, fn) { handlers[type] = fn },
    dispatchEvent(event) {
      if (event.type === 'cartchange') changes.push({ ...win.order.cart() })
    }
  }
  runInNewContext(orderSource, {
    window:win, Event,
    localStorage:{ getItem() {}, setItem(_, value) { writes.push(JSON.parse(value)) } },
    document:{
      createElement:() => ({ setAttribute() {}, addEventListener() {} }),
      body:{ append() {} }
    }
  })
  return { order:win.order, writes, changes, handlers }
}

test('Alle drie de voorstellen passen bij 1 tot 30 eters en bij de voorraad', () => {
  assert.equal(pitMenus.length, 3)
  assert.deepEqual({ ...pitMenus[0].forGuests(2) }, { brisket:1, pork:1, mac:1, corn:1 })
  for (const menu of pitMenus) {
    for (const bad of [0, -1, 1.5, '2', 31, NaN]) assert.throws(() => menu.forGuests(bad), /1 tot 30/)
    for (let n = 1; n <= 30; n++) {
      const box = menu.forGuests(n)
      const meat = [], sides = []
      for (const [id, qty] of Object.entries(box)) {
        const p = VP.products.find(product => product.id === id)
        assert.ok(p && Number.isInteger(qty) && qty > 0 && qty <= p.stock)
        if (p.category === 'meat') meat.push(qty * p.weight)
        else sides.push(qty)
      }
      assert.equal(meat.length, n === 1 ? 1 : 2)
      assert.equal(sides.length, meat.length)
      assert.equal(sides.reduce((a,b) => a+b), n)
      const grams = meat.reduce((a,b) => a+b)
      assert.ok(grams >= 250*n && grams <= 250*(n+1))
    }
  }
})

test('Een voorstel toevoegen en herstellen schrijft telkens één volledige box', () => {
  const { order, writes, changes } = basket()
  const box = pitMenus[0].forGuests(2)
  assert.equal(order.replaceIf({}, box), true)
  assert.equal(order.total(), 4035)
  assert.equal(order.replaceIf({}, box), false)
  assert.equal(order.replaceIf(box, box), false)
  assert.equal(order.replaceIf({ ...box }, {}), true)
  assert.equal(order.count(), 0)
  assert.deepEqual(writes, [{ ...box }, {}])
  assert.deepEqual(changes, writes)
})

test('Een ongeldig voorstel en achterhaalde herstelactie laten de box ongemoeid', () => {
  const { order, writes, changes, handlers } = basket()
  for (const next of [null, [], { ribs:1, pork:26 }, { ribs:1, beef:0 }, { pork:1.5 }, { unknown:1 }])
    assert.equal(order.replaceIf({}, next), false)
  assert.equal(changes.length, 0)
  const box = pitMenus[1].forGuests(3)
  order.replaceIf({}, box)
  order.add('beef')
  assert.equal(order.replaceIf(box, {}), false)
  handlers.storage({ key:'vuurpost:box:1', newValue:'{"corn":4}' })
  assert.equal(order.replaceIf(box, {}), false)
  assert.deepEqual({ ...order.cart() }, { corn:4 })
  assert.equal(writes.length, 2)
  assert.equal(changes.length, 3)
})
