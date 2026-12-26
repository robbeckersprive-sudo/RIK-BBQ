import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../public/ember.js', import.meta.url), 'utf8');
const markSource = await readFile(new URL('../public/rookgoed.js', import.meta.url), 'utf8');
const key = 'rookgoed:ember:1';

function fixture({ reduced = false, storageFails = false, seed } = {}) {
  let now = 0, next = 0;
  const timers = new Map(), values = new Map(seed ? [[key, JSON.stringify(seed)]] : []);
  class Hub {
    listeners = new Map();
    addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(fn); }
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
    emit(type) { for (const fn of [...this.listeners.get(type) || []]) fn({ type }); }
    get listenerCount() { return [...this.listeners.values()].reduce((sum, items) => sum + items.size, 0); }
  }
  const document = Object.assign(new Hub(), { hidden: false, activeElement: null, dialog: false,
    querySelector() { return this.dialog ? {} : null; } });
  const media = Object.assign(new Hub(), { matches: reduced });
  const intersections = [], resizes = [];
  const global = Object.assign(new Hub(), {
    document,
    matchMedia: () => media,
    sessionStorage: {
      getItem: name => { if (storageFails) throw Error('private'); return values.get(name) || null; },
      setItem: (name, value) => { if (storageFails) throw Error('private'); values.set(name, value); }
    },
    setTimeout(fn, delay) { const id = ++next; timers.set(id, { fn, at: now + delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
    IntersectionObserver: class {
      constructor(fn) { this.fn = fn; intersections.push(this); }
      observe(host) { this.host = host; }
      disconnect() { this.closed = true; }
      visible(value = true) { this.fn([{ target: this.host, isIntersecting: value, intersectionRatio: value ? 1 : 0 }]); }
    },
    ResizeObserver: class {
      constructor(fn) { this.fn = fn; resizes.push(this); }
      observe() {}
      disconnect() { this.closed = true; }
    }
  });
  class Clock extends Date { static now() { return now; } }
  const math = Object.create(Math); math.random = () => .5;
  runInNewContext(source, { window: global, Date: Clock, Math: math });
  function tick(ms) {
    const end = now + ms;
    for (let count = 0; count < 100; count++) {
      const first = [...timers].filter(([, job]) => job.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!first) { now = end; return; }
      const [id, job] = first;
      timers.delete(id); now = job.at; job.fn();
    }
    throw Error('Timer loop');
  }
  const plays = [], stops = [];
  let geometry = { diameter: 28, flameSpace: true, smokeSpace: true }, blocked = false;
  function mount() {
    const host = { isConnected: true };
    const controller = global.createEmberMoment({ host, measure: () => geometry, isBlocked: () => blocked,
      play: mode => plays.push({ mode, at: now }), stop: () => stops.push(now) });
    intersections.at(-1).visible();
    return controller;
  }
  return { mount, tick, global, document, media, timers, plays, stops, intersections, resizes,
    saved: () => JSON.parse(values.get(key)),
    size(value) { geometry = { ...geometry, ...value }; resizes.at(-1)?.fn(); },
    block(value) { blocked = value; },
    preference(value) { media.matches = value; media.emit('change'); },
    visibility(value) { document.hidden = !value; document.emit('visibilitychange'); }
  };
}

test('Kooltje wacht 3 seconden, speelt 4,2 seconden en bewaart 45 seconden rust', () => {
  const f = fixture(), controller = f.mount();
  f.tick(2999); assert.equal(f.plays.length, 0);
  controller.refresh(); f.tick(1);
  assert.deepEqual(f.plays, [{ mode: 'full', at: 3000 }]);
  assert.equal(f.saved().count, 1);
  const stops = f.stops.length;
  f.tick(4199); assert.equal(f.stops.length, stops);
  f.tick(1); assert.equal(f.stops.length, stops + 1);
  f.tick(44999); assert.equal(f.plays.length, 1);
  f.tick(1); assert.equal(f.plays[1].at, 52200);
  controller.destroy();
});

test('Maximaal drie starts blijven behouden na remount en na laden van sessiegegevens', () => {
  const f = fixture();
  let controller = f.mount();
  f.tick(10000);
  const deadline = f.saved().nextAt;
  controller.destroy(); controller = f.mount();
  assert.equal(f.saved().nextAt, deadline);
  f.tick(91400);
  assert.equal(f.plays.length, 3);
  f.tick(1000000);
  assert.equal(f.plays.length, 3);
  assert.equal(f.timers.size, 0);
  controller.destroy();
  const reload = fixture({ seed: f.saved() });
  reload.mount(); reload.tick(1000000);
  assert.equal(reload.plays.length, 0);
  assert.equal(reload.timers.size, 0);
});

test('Reduced motion plant geen timers en verandert ook tijdens het bezoek', () => {
  const f = fixture({ reduced: true }), controller = f.mount();
  assert.equal(f.timers.size, 0);
  f.tick(10000); assert.equal(f.plays.length, 0);
  f.preference(false);
  f.tick(44999); assert.equal(f.plays.length, 0);
  f.tick(1); assert.equal(f.plays.length, 1);
  f.preference(true);
  assert.equal(f.timers.size, 0);
  assert.equal(f.saved().count, 1);
  f.tick(100000); assert.equal(f.plays.length, 1);
  controller.destroy();
});

test('Verborgen tab en buiten beeld stoppen direct en starten niet bij terugkeer', () => {
  const f = fixture(), controller = f.mount();
  f.tick(3300); f.visibility(false);
  assert.equal(f.timers.size, 0);
  f.tick(100000); f.visibility(true);
  f.tick(44999); assert.equal(f.plays.length, 1);
  f.tick(1); assert.equal(f.plays.length, 2);
  f.intersections.at(-1).visible(false);
  assert.equal(f.timers.size, 0);
  f.tick(100000); f.intersections.at(-1).visible(true);
  f.tick(44999); assert.equal(f.plays.length, 2);
  f.tick(1); assert.equal(f.plays.length, 3);
  controller.destroy();
});

test('Verborgen worden tijdens rust bewaart de deadline bij reload, echte terugkeer vernieuwt de rust', () => {
  const f = fixture();
  let controller = f.mount();
  f.tick(10000);
  const deadline = f.saved().nextAt;
  f.visibility(false);
  assert.equal(f.saved().nextAt, deadline, 'Unload mag een opgeslagen rustdeadline niet veranderen');
  assert.equal(f.timers.size, 0);
  controller.destroy();
  // Een nieuw document start zichtbaar zonder een visibilitychange in het oude document.
  f.document.hidden = false;
  controller = f.mount();
  assert.equal(f.saved().nextAt, deadline, 'De nieuwe instantie behoudt de absolute deadline');
  f.tick(3000);
  assert.equal(f.saved().nextAt, deadline);
  f.visibility(false);
  f.tick(10000);
  f.visibility(true);
  assert.notEqual(f.saved().nextAt, deadline, 'Terugkeren in hetzelfde document plant wel nieuwe rust');
  f.tick(44999); assert.equal(f.plays.length, 1);
  f.tick(1); assert.equal(f.plays.length, 2);
  controller.destroy();
});

test('Een geblokkeerde start vervalt en wacht opnieuw na het sluiten', () => {
  const f = fixture(), controller = f.mount();
  f.tick(2000); f.block(true); controller.refresh();
  f.tick(5000); assert.equal(f.plays.length, 0);
  f.block(false); controller.refresh();
  f.tick(44999); assert.equal(f.plays.length, 0);
  f.tick(1); assert.equal(f.plays.length, 1);
  f.document.activeElement = { matches: () => true };
  f.document.emit('focusin');
  assert.equal(f.timers.size, 0);
  controller.destroy();
});

test('Een kort geopende blokkade vóór de deadline bewaart alleen de stabiele wachttijd', () => {
  const f = fixture(), controller = f.mount();
  f.tick(1000); f.block(true); controller.refresh();
  f.tick(500); f.block(false); controller.refresh();
  f.tick(2999); assert.equal(f.plays.length, 0);
  f.tick(1); assert.equal(f.plays[0].at, 4500);
  controller.destroy();
});

test('De laatste toegestane sequentie mag haar volle 4,2 seconden afspelen', () => {
  for (const options of [{ storageFails: true }, { seed: { version: 1, count: 2, nextAt: 0 } }]) {
    const f = fixture(options), controller = f.mount();
    f.tick(3000);
    const stops = f.stops.length;
    f.tick(100); controller.refresh();
    assert.equal(f.stops.length, stops);
    assert.equal(f.timers.size, 1);
    f.tick(4100);
    assert.equal(f.stops.length, stops + 1);
    assert.equal(f.timers.size, 0);
    controller.destroy();
  }
});

test('Diameter en vrije ruimte kiezen statisch, gloed, vlam of volledig', () => {
  for (const [diameter, flameSpace, smokeSpace, expected] of [
    [5.99, true, true, null], [6, true, true, 'glow'], [6.99, true, true, 'glow'],
    [7, false, true, 'glow'], [7, true, false, 'flame'], [7, true, true, 'full'],
    [20, true, true, 'full']
  ]) {
    const f = fixture(), controller = f.mount();
    f.size({ diameter, flameSpace, smokeSpace }); f.tick(3000);
    assert.equal(f.plays[0]?.mode || null, expected);
    controller.destroy();
  }
});

test('Normale desktop- en mobiele kooltjes krijgen de volledige sequentie met dezelfde timing', () => {
  for (const diameter of [7.52, 9.16, 11.69, 14.10]) {
    const f = fixture(), controller = f.mount();
    f.size({ diameter });
    f.tick(2999); assert.equal(f.plays.length, 0, `Nog geen vroege start bij ${diameter}px`);
    f.tick(1);
    assert.deepEqual(f.plays, [{ mode: 'full', at: 3000 }], `Vlam en rook bij ${diameter}px`);
    const stops = f.stops.length;
    f.tick(4199); assert.equal(f.stops.length, stops, `Volledige duur bij ${diameter}px`);
    f.tick(1); assert.equal(f.stops.length, stops + 1);
    assert.equal(f.saved().count, 1);
    controller.destroy();

    const quiet = fixture({ reduced: true }), quietController = quiet.mount();
    quiet.size({ diameter }); quiet.tick(100000);
    assert.equal(quiet.plays.length, 0, `Reduced motion blijft statisch bij ${diameter}px`);
    assert.equal(quiet.timers.size, 0);
    quietController.destroy();
  }
});

test('Gedeelde effectgeometrie houdt kleine vlam en rook leesbaar zonder het grote logo te vergroten', () => {
  const global = {};
  runInNewContext(markSource, { window: global });
  const geometry = global.RookgoedMark.emberGeometry;
  for (const diameter of [7, 7.52, 9.16, 11.69, 14.10]) {
    const shape = geometry(diameter);
    assert.ok(shape.flameScale >= 1 && shape.flameScale <= 1.75);
    assert.ok(shape.smokeScale >= 1 && shape.smokeScale <= 1.6);
    assert.ok(shape.flameRise >= 5.5, `Leesbare vlam bij ${diameter}px`);
    assert.ok(shape.smokeRise >= 14, `Leesbare rook bij ${diameter}px`);
    assert.ok(shape.flameRise <= Math.max(7.5, diameter * .5), 'De gereserveerde vlamruimte blijft compact');
    assert.ok(shape.rightExtent > 0 && shape.rightExtent <= diameter * 1.35);
  }
  const large = geometry(28);
  assert.equal(large.flameScale, 1, 'Het bestaande grote effect houdt zijn maat');
  assert.equal(large.smokeScale, 1);
});

test('Verkleinen onderbreekt veilig en meet een nieuwe stabiele periode', () => {
  const f = fixture(), controller = f.mount();
  f.tick(3000); assert.equal(f.plays[0].mode, 'full');
  f.size({ diameter: 6.5 });
  f.tick(44999); assert.equal(f.plays.length, 1);
  f.tick(1); assert.equal(f.plays[1].mode, 'glow');
  controller.destroy();
});

test('Niet-beschikbare opslag beperkt de geladen pagina tot één start, ook na remount', () => {
  const f = fixture({ storageFails: true });
  f.mount(); f.tick(8000);
  const controller = f.mount();
  f.tick(1000000);
  assert.equal(f.plays.length, 1);
  assert.equal(f.timers.size, 0);
  controller.destroy();
});

test('Destroy en een nieuwe eigenaar laten geen dubbele timers of listeners achter', () => {
  const f = fixture(), first = f.mount();
  const second = f.mount();
  first.destroy();
  assert.ok(f.intersections[0].closed);
  assert.ok(f.resizes[0].closed);
  f.tick(3000); assert.equal(f.plays.length, 1);
  second.destroy(); second.destroy();
  assert.equal(f.timers.size, 0);
  assert.equal(f.document.listenerCount, 0);
  assert.equal(f.media.listenerCount, 0);
  assert.equal(f.global.listenerCount, 0);
});
