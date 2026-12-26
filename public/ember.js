/* Eén rustig kooltje per tabsessie. De logocomponent verzorgt alleen de tekening. */
(function (global) {
  'use strict';
  if (global.createEmberMoment?.version === 1) return;
  const document = global.document;
  const key = 'rookgoed:ember:1';
  const duration = 4200, settle = 3000;
  const rank = { static: 0, glow: 1, flame: 2, full: 3 };
  let storage = null, owner = null;
  let session = { version: 1, count: 0, nextAt: 0 };
  try {
    storage = global.sessionStorage;
    const saved = JSON.parse(storage.getItem(key) || 'null');
    if (saved?.version === 1 && Number.isInteger(saved.count) && saved.count >= 0 && saved.count <= 3 &&
        Number.isFinite(saved.nextAt) && saved.nextAt >= 0) {
      session = { version: 1, count: saved.count, nextAt: saved.nextAt };
    }
    storage.setItem(key, JSON.stringify(session));
  } catch (_) { storage = null; }
  function persist() {
    try { storage?.setItem(key, JSON.stringify(session)); }
    catch (_) { storage = null; }
  }
  function cooldown() {
    session.nextAt = Date.now() + 35000 + Math.random() * 20000;
    persist();
  }

  function createEmberMoment({ host, measure, isBlocked = () => false, play, stop }) {
    owner?.destroy();
    const media = global.matchMedia('(prefers-reduced-motion: reduce)');
    let destroyed = false, active = false, startTimer = null, endTimer = null;
    let scheduledAt = null, blockedDeadline = null, stableAt = null, previous = null;
    let inView = typeof global.IntersectionObserver !== 'function';
    let returning = !!document.hidden;
    const listeners = [];
    const listen = (target, type, fn, options) => {
      target.addEventListener(type, fn, options);
      listeners.push(() => target.removeEventListener(type, fn, options));
    };
    function clearStart() {
      if (startTimer !== null) global.clearTimeout(startTimer);
      startTimer = null;
      scheduledAt = null;
    }
    function cancel() {
      if (endTimer !== null) global.clearTimeout(endTimer);
      endTimer = null;
      if (active) stop();
      active = false;
    }
    function inspect() {
      let geometry, blocked;
      try {
        geometry = measure() || {};
        blocked = !!isBlocked();
      } catch (_) { geometry = {}; blocked = true; }
      const diameter = Number(geometry.diameter) || 0;
      const mode = diameter < 12 ? 'static' : diameter < 20 || !geometry.flameSpace ? 'glow' :
        geometry.smokeSpace ? 'full' : 'flame';
      const focused = document.activeElement;
      blocked = blocked || !!focused?.matches?.('input:not([type="hidden"]), textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]') ||
        !!document.querySelector('dialog[open]');
      const visible = !document.hidden && inView && host.isConnected !== false;
      const reduced = media.matches;
      return { diameter, mode, blocked, visible, reduced,
        eligible: visible && !reduced && !blocked && mode !== 'static' && (active || session.count < (storage ? 3 : 1)) };
    }
    function start(mode) {
      clearStart();
      session.count++;
      // Reserveer de rust ook vóór een mogelijke reload midden in de sequentie.
      session.nextAt = Date.now() + duration + 35000 + Math.random() * 20000;
      persist();
      active = true;
      try { play(mode); }
      catch (_) { cancel(); cooldown(); refresh(); return; }
      endTimer = global.setTimeout(() => {
        endTimer = null;
        active = false;
        stop();
        stableAt = Date.now() + settle;
        refresh();
      }, duration);
    }
    function refresh() {
      if (destroyed) return;
      const now = Date.now(), state = inspect(), prior = previous;
      const resized = prior && (Math.abs(state.diameter - prior.diameter) > .1 || state.mode !== prior.mode);
      const lostView = prior?.visible && !state.visible;
      const motionChanged = prior && state.reduced !== prior.reduced;
      previous = state;
      if (lostView) {
        returning = true;
      }
      if (motionChanged) cooldown();
      if (state.blocked && scheduledAt !== null && blockedDeadline === null) blockedDeadline = scheduledAt;
      if (blockedDeadline !== null && now >= blockedDeadline) {
        cooldown();
        blockedDeadline = null;
      }
      if (!state.blocked) blockedDeadline = null;
      if (active && (!state.eligible || resized && rank[state.mode] < rank[prior.mode])) {
        cancel();
        cooldown();
      }
      if (!state.eligible) {
        clearStart();
        stableAt = null;
        return;
      }
      if (active) return;
      if (returning) {
        cooldown();
        returning = false;
      }
      if (stableAt === null || !prior?.eligible || resized) stableAt = now + settle;
      const due = Math.max(stableAt, session.nextAt);
      if (now >= due) { start(state.mode); return; }
      if (scheduledAt === due) return;
      clearStart();
      scheduledAt = due;
      startTimer = global.setTimeout(() => {
        startTimer = null;
        // Laat refresh een inmiddels geblokkeerde start als vervallen herkennen.
        refresh();
      }, Math.min(2147483647, Math.max(0, due - now)));
    }
    const intersection = typeof global.IntersectionObserver === 'function' ? new global.IntersectionObserver(entries => {
      const entry = entries.find(item => item.target === host);
      if (!entry) return;
      inView = entry.isIntersecting && entry.intersectionRatio >= .9;
      refresh();
    }, { threshold: [0, .9, 1] }) : null;
    const resize = typeof global.ResizeObserver === 'function' ? new global.ResizeObserver(refresh) : null;
    intersection?.observe(host);
    resize?.observe(host);
    listen(document, 'visibilitychange', refresh);
    listen(document, 'focusin', refresh);
    listen(document, 'focusout', refresh);
    listen(document, 'close', refresh, true);
    listen(document, 'toggle', refresh, true);
    listen(global, 'rookpanel', refresh);
    listen(global, 'resize', refresh);
    listen(media, 'change', refresh);
    const api = {
      refresh,
      destroy() {
        if (destroyed) return;
        destroyed = true;
        clearStart();
        const interrupted = active;
        cancel();
        if (interrupted) cooldown();
        intersection?.disconnect();
        resize?.disconnect();
        listeners.forEach(remove => remove());
        if (owner === api) owner = null;
      }
    };
    owner = api;
    stop();
    refresh();
    return api;
  }
  createEmberMoment.version = 1;
  global.createEmberMoment = createEmberMoment;
})(window);
