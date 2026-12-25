// Een tik blijft een tik. Pas na een bewuste beweging pakken we de portie op.
window.createServe = function(add) {
  const dishes = document.querySelector('#dishes');
  const targets = '.feastScene,.boxPreview,.mobileBox,.cartOpen';
  let dragging = false, cancelGesture;

  // Een browser kan ook na het neerzetten nog een klik op de plus afvuren.
  document.addEventListener('pointerdown', () => {
    cancelGesture?.();
    dragging = false;
  }, true);
  document.addEventListener('click', event => {
    if (!dragging || !event.detail) return;
    dragging = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  dishes.addEventListener('dragstart', event => {
    if (event.target.closest('.dishPhoto')) event.preventDefault();
  });
  dishes.addEventListener('pointerdown', start => {
    if (!start.isPrimary || start.button !== 0) return;
    const source = start.target.closest('.dishCard .plusBtn[data-add],.dishCard .dishPhoto[data-detail]');
    if (!source || source.disabled || (start.pointerType === 'touch' && !source.dataset.add)) return;
    const item = VP.products.find(p => p.id === (source.dataset.add || source.dataset.detail));
    if (!item || order.cart()[item.id] >= item.stock) return;

    const session = new AbortController();
    const options = {capture:true, signal:session.signal};
    const finger = start.pointerType !== 'mouse';
    const id = start.pointerId;
    const zones = document.querySelectorAll(targets);
    let ghost, hint, width, height, over;
    function lift() {
      source.setPointerCapture(id);
      dishes.dispatchEvent(new Event('servestart'));
      dragging = true;
      ghost = document.createElement('div');
      ghost.className = 'serveFloat';
      ghost.setAttribute('aria-hidden','true');
      const photo = new Image();
      photo.src = item.bowl;
      photo.alt = '';
      hint = document.createElement('span');
      hint.textContent = 'Sleep naar je box';
      ghost.append(photo, hint);
      document.body.append(ghost);
      document.body.classList.add('serving');
      zones.forEach(zone => zone.classList.add('dropReady'));
      width = ghost.offsetWidth;
      height = ghost.offsetHeight;
    }
    function move(e) {
      if (e.pointerId !== id) return;
      if (!source.isConnected || source.disabled) return cancel();
      const {clientX:x, clientY:y} = e;
      if (!ghost) {
        if (Math.hypot(x-start.clientX,y-start.clientY) < (finger ? 11 : 6)) return;
        lift();
      }
      const hit = document.elementFromPoint(x,y)?.closest(targets);
      if (hit !== over) {
        over = hit;
        zones.forEach(zone => zone.classList.toggle('dropOver', !!hit &&
          (zone.contains(hit) || hit.contains(zone))));
        ghost.classList.toggle('landing', !!hit);
        hint.textContent = hit ? 'Laat los' : 'Sleep naar je box';
      }
      const left = Math.max(6, Math.min(innerWidth-width-6, x-width/2));
      const desired = y < height ? y+22 : y-height+(finger ? -38 : 28);
      const top = Math.max(6, Math.min(innerHeight-height-6, desired));
      ghost.style.transform = 'translate3d('+left+'px,'+top+'px,0)';
    }
    function cancel() {
      session.abort();
      cancelGesture = null;
      if (!ghost) return;
      if (source.hasPointerCapture(id)) source.releasePointerCapture(id);
      ghost.remove();
      zones.forEach(zone => zone.classList.remove('dropReady','dropOver'));
      document.body.classList.remove('serving');
    }
    cancelGesture = cancel;
    window.addEventListener('pointermove', move, options);
    window.addEventListener('pointerup', e => {
      if (e.pointerId !== id) return;
      const landed = ghost && document.elementFromPoint(e.clientX,e.clientY)?.closest(targets);
      cancel();
      // De portie is al bij de box. Geen tweede vlucht vanuit de menukaart.
      if (landed && source.isConnected && !source.disabled) add(item.id, 1, null);
    }, options);
    window.addEventListener('pointercancel', cancel, options);
    source.addEventListener('lostpointercapture', e => {
      if (e.target === source && e.pointerId === id) cancel();
    }, options);
    window.addEventListener('blur', cancel, {signal:session.signal});
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        dragging = true;
        cancel();
      }
    }, options);
  });
};
