"""Controleer gerechtminiaturen en de box in Chromium met Playwright voor Python."""
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

base = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4188').rstrip('/') + '/'
evidence = Path(sys.argv[2]) if len(sys.argv) > 2 else None
dishes = ['brisket', 'pork', 'mac', 'beef', 'mash', 'chicken', 'corn', 'ribs', 'beans', 'tomahawk']


def check(browser, width, height):
    touch = width < 960
    page = browser.new_page(viewport={'width': width, 'height': height}, has_touch=touch,
                            is_mobile=touch, reduced_motion='reduce' if touch else 'no-preference')
    page.set_default_timeout(12000)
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

    def capture(name):
        if evidence:
            page.screenshot(path=evidence / f'{width}-{name}.jpg', quality=88)

    def press(selector):
        button = page.locator(selector)
        button.tap() if touch else button.click()

    def check_box(pork, mac=0):
        cart = {key: n for key, n in [('pork', pork), ('mac', mac)] if n}
        assert page.evaluate('order.cart()') == cart, f'Verwacht in box: {cart}'
        assert page.evaluate('order.count()') == pork + mac
        assert page.evaluate('order.total()') == pork * 1195 + mac * 695
        expect(page.locator('.cartOpen #counter')).to_have_text(str(pork + mac))
        if page.url == base:
            for idx, qty in [(1, pork), (2, mac)]:
                if qty:
                    expect(page.locator(f'.stop[data-jump="{idx}"]')).to_have_attribute('data-count', str(qty))

    def jump(i):
        selector = f'.stops .stop[data-jump="{i}"]'
        button = page.locator(selector)
        button.scroll_into_view_if_needed()
        if not touch:
            button.hover()
        press(selector)
        expect(page.locator('.stage')).to_have_attribute('data-item', dishes[i])
        expect(button).to_have_attribute('aria-current', 'true')
        page.wait_for_function("""() => {
            const copy = document.querySelector('.stage .copy')
            return !copy.inert && Number(getComputedStyle(copy).opacity) > .95
        }""")

    page.goto(base, wait_until='domcontentloaded', timeout=35000)
    expect(page.locator('.stops .stop')).to_have_count(len(dishes))
    for i in range(len(dishes)):
        image = page.locator(f'.stops .stop[data-jump="{i}"] img')
        image.scroll_into_view_if_needed()
        expect(image).to_be_in_viewport()
        assert image.evaluate('async img => { await img.decode(); return img.naturalWidth > 0 }')
    if touch:
        for i in range(9, 0, -1):
            jump(i)
    else:
        jump(9)
        jump(1)
    check_box(0)
    press('.stage[data-item=pork] .mainCta')
    check_box(1)
    # Wacht tot de nieuwe portieknoppen op hun plek staan. Anders kan Playwright
    # bij het centreren van de plus de vastgezette film verder scrollen.
    page.locator('.heroPick').evaluate("""async el => {
        await Promise.allSettled(el.getAnimations().map(a=>a.finished))
    }""")
    press('.copy [data-adjust="1"]')
    check_box(2)
    capture('porties')
    press('.copy [data-adjust="-1"]')
    check_box(1)
    press('.toast.show [data-undo]')
    check_box(2)
    jump(2)
    press('.dishLabel')
    press('#product [data-add]')
    check_box(2, 1)
    press('.cartOpen')
    expect(page.locator('.vo-dish')).to_have_count(2)
    expect(page.locator('.vo-bottom .vo-summary')).to_contain_text('30,85')
    press('[data-vo=close]')
    page.goto(base + 'bestellen', wait_until='domcontentloaded', timeout=35000)
    check_box(2, 1)
    press('.dishCard [data-add="pork"]')
    check_box(3, 1)
    press('.dishCard [data-adjust="-1"][data-id="pork"]')
    check_box(2, 1)
    capture('menu')
    assert not errors, errors
    page.close()
    print(f'{width} × {height} OK', flush=True)


with sync_playwright() as pw:
    chromium = pw.chromium.launch()
    for viewport in [(390, 844), (1440, 900)]:
        check(chromium, *viewport)
    chromium.close()
