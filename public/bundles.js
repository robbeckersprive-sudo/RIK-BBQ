// Voorstellen blijven los van de bestelling totdat de gast er één kiest.
;(() => {
  'use strict'
  function menu(name, first, second, side, extra) {
    return {
      name,
      forGuests(n) {
        if (!Number.isInteger(n) || n < 1 || n > 30) throw new RangeError('Kies 1 tot 30 personen.')
        if (n === 1) return { [first]: 1, [side]: 1 }
        // Een ribstuk van 500 g telt voor twee. Gebruik alleen hele porties.
        const shared = first === 'ribs'
        const secondCount = shared ? Math.ceil(n / 3) : Math.floor(n / 2)
        const firstCount = shared ? Math.ceil((n - secondCount) / 2) : n - secondCount
        return {
          [first]: firstCount, [second]: secondCount,
          [side]: Math.ceil(n / 2), [extra]: Math.floor(n / 2)
        }
      }
    }
  }
  window.pitMenus = [
    menu('De klassiekers', 'brisket', 'pork', 'mac', 'corn'),
    menu('De pluktafel', 'beef', 'chicken', 'mash', 'corn'),
    menu('Ribs & rook', 'ribs', 'pork', 'beans', 'corn')
  ]
})()
