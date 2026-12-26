"""Controleer productdetails en Mijn box met muis, toetsenbord en aanraking, zonder te bestellen."""
from pathlib import Path
import sys

from playwright.sync_api import expect, sync_playwright

base = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4188').rstrip('/') + '/'
evidence = Path(sys.argv[2]) if len(sys.argv) > 2 else None


def check(browser, width, height, reduce=False):
    mobile = width <= 960
    label = f'{width}x{height}' + ('-reduce' if reduce else '')
    page = browser.new_page(viewport=dict(width=width, height=height), has_touch=mobile,
                            is_mobile=mobile and browser.browser_type.name != 'firefox',
                            reduced_motion='reduce' if reduce else 'no-preference')
    page.set_default_timeout(10000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    def permitted(route):
        req=route.request
        if req.method=='POST':
            allowed=base=='http://127.0.0.1:4490/' and req.url==base+'api/commerce' and req.post_data_json.get('action') in ('setup','sync','delivery')
            if not allowed:
                errors.append('Onverwacht POST-verzoek')
                return route.abort()
        return route.continue_()
    page.route('**/*',permitted)
    page.goto(base + 'bestellen', wait_until='domcontentloaded', timeout=35000)
    product = page.locator('#product')
    box = page.locator('dialog.vo')
    dish = page.locator('.dishPhoto[data-detail=brisket]')
    cart = page.locator('.cartOpen')
    dish.wait_for()
    page.evaluate('document.fonts.ready')
    dish.evaluate('el=>el.scrollIntoView({block:"center"})')
    y = page.evaluate('scrollY')
    assert y > 0

    def hit(selector):
        node = page.locator(selector)
        node.tap() if mobile else node.click()

    def settled(panel):
        expect(panel).to_be_visible()
        panel.evaluate("""async n=>{
            await new Promise(requestAnimationFrame)
            const active=n.getAnimations({subtree:true}).filter(a=>
                a.playState==='running' && Number.isFinite(a.effect?.getComputedTiming().endTime))
            await Promise.allSettled(active.map(a=>a.finished))
        }""")
        expect(page.locator('dialog[open]')).to_have_count(1)

    def closed(trigger):
        page.locator('dialog[open]').wait_for(state='detached')
        expect(trigger).to_be_focused()
        page.wait_for_function('y => Math.abs(scrollY-y)<4', arg=y)

    def transition(trigger, panel, opening):
        # Meet in hetzelfde frame als de klik, ook bij trage testmachines.
        state = trigger.evaluate("""(button,n)=>{
            button.click()
            const sweep=n.getAnimations().find(a=>a.playState==='running' &&
                a.effect.getKeyframes().some(k=>k.clipPath))
            return [n.open,sweep ? Math.sign(sweep.playbackRate) : 0]
        }""", panel.element_handle())
        direction = 0 if reduce else (1 if opening else -1)
        assert state == [opening or not reduce, direction], (label, opening, state)

    for trigger, panel, close in [(dish, product, '[data-close]'), (cart, box, '[data-vo=close]')]:
        trigger.focus()
        transition(trigger, panel, True)
        page.keyboard.press('Escape')
        closed(trigger)
        trigger.press('Enter')
        settled(panel)
        assert panel.evaluate('n=>n.contains(document.activeElement)')
        transition(panel.locator(close), panel, False)
        closed(trigger)
        trigger.press('Enter')
        settled(panel)
        if panel.bounding_box()['x'] > 4:
            page.touchscreen.tap(2, height // 2) if mobile else page.mouse.click(2, height // 2)
        else:
            hit(close)
        closed(trigger)

    hit('.dishPhoto[data-detail=brisket]')
    settled(product)
    if evidence:
        page.screenshot(path=evidence / f'product-{label}.jpg', quality=92)
    hit('#product [data-detail=mac]')
    expect(page.locator('#dishName')).to_contain_text('Mac & Cheese')
    settled(product)
    hit('#product [data-portion="1"]')
    expect(page.locator('.portionNumber')).to_have_text('2')
    # Een snelle tweede klik tijdens het dichtvouwen mag geen extra porties boeken.
    page.locator('#product [data-add]').evaluate("""n=>{
        n.click()
        if(n.closest('dialog[open]')) n.click()
    }""")
    page.locator('#product[open]').wait_for(state='detached')
    assert page.evaluate('order.cart()') == {'mac': 2}
    # De gevulde box boven de gerechten kan hoger zijn dan de lege box.
    expect(page.locator('.toast.show .receipt')).to_be_visible()
    y = page.evaluate('scrollY')
    hit('.toast.show .receipt')
    settled(box)
    if evidence:
        page.screenshot(path=evidence / f'box-{label}.jpg', quality=92)
    hit('.vo-counter [data-vo=plus]')
    expect(page.locator('.vo-counter span')).to_have_text('3')
    hit('.vo-primary[data-vo=checkout]')
    expect(page.locator('#vo-address')).to_be_visible()
    hit('.vo-back[data-vo=cart]')
    expect(page.locator('.vo-counter span')).to_have_text('3')
    hit('.vo [data-vo=close]')
    closed(cart)
    assert page.evaluate('order.cart()') == {'mac': 3}

    # Bij de voorraadgrens leidt de productknop rechtstreeks naar Mijn box.
    if width in (390, 1440):
        page.evaluate("order.set('brisket', VP.products.find(p=>p.id==='brisket').stock)")
        hit('.dishPhoto[data-detail=brisket]')
        settled(product)
        hit('#product [data-panel=cart]')
        product.wait_for(state='hidden')
        settled(box)
        expect(page.locator('.vo-dish')).to_have_count(2)
        hit('.vo [data-vo=menu]')
        box.wait_for(state='hidden')
        expect(page.locator('#shop-title')).to_be_in_viewport()

    assert not errors, errors
    page.close()
    print(label, 'OK', flush=True)


with sync_playwright() as pw:
    browser = getattr(pw, sys.argv[3] if len(sys.argv) > 3 else 'chromium').launch()
    for size in [(390, 844), (1440, 900), (844, 390), (320, 568, True), (1280, 720, True)]:
        check(browser, *size)
    browser.close()
