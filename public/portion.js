// Deze keuze gaat pas naar de box als de bezoeker op Toevoegen drukt.
window.createPortions = function(dialog, icon) {
  let product, selected = 1, remaining, controls;
  const portions = n => n + (n === 1 ? ' portie' : ' porties');

  function update() {
    const already = order.cart()[product.id] || 0;
    remaining = Math.max(0, product.stock - already);
    selected = Math.min(remaining, Math.max(1, selected));
    const {less, more, number, weight, current, action, price, limit, notice, spokenPrice} = controls;
    const grams = selected * product.weight;
    const total = VP.money(selected * product.price);
    const unit = dialog.querySelector('.detailContent > p > b');
    if(unit)unit.textContent=product.weight+' g · '+VP.money(product.price);
    notice.textContent = '';
    current.textContent = already ? already + ' in je box' : '';
    weight.textContent = remaining ? portions(selected) + ' · ' + grams + ' g' :
      already ? 'Maximaal ' + portions(product.stock) : 'Uitverkocht';
    number.textContent = selected;
    price.textContent = total;
    spokenPrice.textContent = remaining ? ' voor ' + total + '. ' : '';
    action.setAttribute('aria-label', 'Toevoegen aan je box, ' + portions(selected) + ' ' + product.name + ' voor ' + total);
    const focus = document.activeElement;
    less.disabled = selected <= 1;
    more.disabled = selected >= remaining;
    action.hidden = !remaining;
    controls.stepper.hidden = !remaining;
    limit.hidden = !!remaining;
    if (focus === more || focus === less || focus === action || focus === limit) {
      if (!remaining) limit.focus({preventScroll:true});
      else if (focus.disabled || focus.hidden) {
        const next = !more.disabled ? more : !less.disabled ? less : action;
        next.focus({preventScroll:true});
      }
    }
  }

  function open(p) {
    product = p;
    selected = 1;
    const area = dialog.querySelector('.detailActions');
    area.innerHTML = `
      <div class="stockNotice" role="status"></div>
      <div class="portionSummary" role="status" aria-atomic="true">
        <strong class="portionWeight"></strong><span class="portionAudio"></span><span class="portionInBox"></span>
      </div>
      <div class="portionRow">
        <div class="portionStepper" role="group" aria-label="Aantal porties om toe te voegen">
          <button type="button" data-portion="-1" aria-label="Eén portie minder">${icon('minus')}</button>
          <b class="portionNumber" aria-hidden="true"></b>
          <button type="button" data-portion="1" aria-label="Eén portie meer">${icon('plus')}</button>
        </div>
        <button type="button" class="btn portionAdd" data-add="${p.id}">
          ${icon('shopping-bag-plus')}<span>Toevoegen</span><strong class="portionPrice"></strong>
        </button>
        <button type="button" class="btn" data-panel="cart" hidden>Bekijk je box${icon('arrow-right')}</button>
      </div>`;
    const get = selector => area.querySelector(selector);
    controls = {
      stepper:get('.portionStepper'), less:get('[data-portion="-1"]'), more:get('[data-portion="1"]'),
      number:get('.portionNumber'), weight:get('.portionWeight'), current:get('.portionInBox'),
      action:get('.portionAdd'), price:get('.portionPrice'), limit:get('[data-panel]'), notice:get('.stockNotice'),
      spokenPrice:get('.portionAudio')
    };
    update();
  }

  dialog.addEventListener('click', event => {
    const button = event.target.closest('[data-portion]');
    if (!button || button.disabled) return;
    selected += Number(button.dataset.portion);
    update();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const direction = Number(button.dataset.portion);
      controls.number.animate([
        {transform:'translateY('+direction*4+'px)', opacity:.45},
        {transform:'translateY(0)', opacity:1}
      ], {duration:170, easing:'ease-out'});
    }
  });
  // Een tweede tabblad kan de beschikbare hoeveelheid intussen veranderen.
  window.addEventListener('cartchange', () => {
    if (dialog.open) queueMicrotask(() => { if (dialog.open && !dialog.classList.contains('closing')) update(); });
  });
  return {open, quantity:() => selected};
};
