"""Rookgoed. Browsercontroles met Playwright voor Python, zonder e-mail te versturen."""
import sys
from pathlib import Path
from urllib.parse import urlparse, parse_qs

from playwright.sync_api import sync_playwright

base = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4188').rstrip('/') + '/'
evidence = Path(sys.argv[2]) if len(sys.argv) > 2 else None


def capture(page, label):
    if evidence:
        page.screenshot(path=evidence / (label + '.jpg'), quality=85)


def check_size(browser, w, h):
    touch = w <= 960
    page = browser.new_page(viewport={'width': w, 'height': h}, has_touch=touch, is_mobile=touch)
    page.set_default_timeout(12000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('request', lambda r: errors.append(r.method) if r.method == 'POST' else None)
    label = str(w) + '-' + str(h)

    def press(selector):
        node = page.locator(selector).first
        node.tap() if touch else node.click()

    def visible(selector):
        return page.locator(selector).first.evaluate("""node => {
            const r=node.getBoundingClientRect();
            const top=document.elementFromPoint(r.left+r.width/2, r.top+3);
            const bottom=document.elementFromPoint(r.left+r.width/2,r.bottom-3);
            return r.width>0 && r.height>0 && node.contains(top) && node.contains(bottom)
        }""")

    full = w in (390, 1440)
    if not full:
        page.emulate_media(reduced_motion='reduce')
    page.goto(base, wait_until='domcontentloaded', timeout=35000)
    page.wait_for_selector('.stage[data-item]')
    if full:
        page.wait_for_selector('.stage.playingFilm')
        if touch:
            press('[data-step="1"]')
            page.wait_for_timeout(120)
            page.set_viewport_size({'width': h, 'height': w})
            page.wait_for_timeout(660)
            assert page.evaluate('Math.abs(scrollY/document.querySelector(".stage").offsetHeight-1)<.01'), 'Draaien tijdens sprong'
            page.set_viewport_size({'width': w, 'height': h})
            page.wait_for_timeout(500)
            assert page.locator('.stage').get_attribute('data-item') == 'pork'
        for pos, box in [(7.48, True), (7.36, False), (7.48, True)]:
            page.evaluate("n=>scrollTo(0,n*document.querySelector('.stage').offsetHeight)", pos)
            page.wait_for_timeout(820)
            assert page.evaluate("""box=>{
                const active=node=>!node.inert&&getComputedStyle(node).visibility==='visible'&&+getComputedStyle(node).opacity>.9;
                return active(document.querySelector('.finale'))===box &&
                       active(document.querySelector('.copy'))!==box
            }""", box), 'Dubbele actie bij overgang naar BBQ-box'
            assert visible('.finale .btn' if box else '.mainCta')
            assert page.locator('.brand').get_attribute('data-mark') == ('full' if box else 'small')
        capture(page, label+'-finale')
        button = page.locator('.finale .btn').bounding_box()
        x, y = button['x'] + button['width']/2, button['y'] + button['height'] - 7
        page.touchscreen.tap(x, y) if touch else page.mouse.click(x, y)
        page.wait_for_url(base+'bestellen')
        assert page.evaluate('order.count()') == 0
    else:
        if touch:
            press('.menuToggle')
            assert page.evaluate("document.activeElement.matches('#nav a')")
            assert visible('#nav [href="#vragen"]')
            page.keyboard.press('Escape')
            assert page.evaluate("document.activeElement.matches('.menuToggle')")
        press('.mainCta')
    press('[data-filter=side]')
    assert page.locator('.dishCard').count() == 4
    press('button[data-detail=mash].dishPhoto')
    page.wait_for_selector('#product[open]')
    page.locator('#product.sweeping').wait_for(state='detached')
    capture(page, label+'-product')
    assert visible('#product [data-add]'), 'Toevoegen buiten beeld'
    press('#product summary')
    assert visible('#product [data-add]'), 'Actie verdwijnt na uitklappen'
    press('#product [data-add]')
    page.wait_for_selector('.toast.show')
    press('.cartOpen')
    page.locator('.vo.sweeping').wait_for(state='detached')
    capture(page, label+'-box')
    assert visible('.vo-counter [data-vo=plus]'), 'Aantal valt weg'
    press('[data-vo=close]')
    page.locator('.vo[open]').wait_for(state='detached')
    if full:
        press('[data-filter=all]')
        for node in page.locator('.dishCard .plusBtn:not([data-add=mash])').all():
            node.evaluate('n=>n.scrollIntoView({block:"center"})')
            node.tap() if touch else node.click()
        assert page.evaluate('order.total()') == 15060
        press('.cartOpen')
        press('[data-vo=trash]')
        assert page.evaluate("document.activeElement.matches('.vo-dish [data-vo=trash]')")
        assert visible('.vo-dish [data-vo=trash]')
        press('.vo-primary')
        press('.vo-primary')
        assert page.locator('[aria-invalid=true]').count() == 3
        for key, value in [('guest','Controle & Co'),('postcode','1234 ab'),('town','Amsterdam')]:
            page.locator('[name='+key+']').fill(value)
        assert page.locator('[aria-invalid=true]').count() == 0
        press('.vo-primary')
        assert page.locator('.rg-ticket li img').count() == 9
        assert '145,65' in page.locator('.rg-ticket .rg-total').inner_text()
        assert page.locator('.rg-progress .lit').count() == 3
        assert page.locator('[data-vo=pay],[data-vo=request]').count() == 0
        draft = urlparse(page.locator('.vo-primary').get_attribute('href'))
        assert draft.scheme == 'mailto' and draft.path == 'robbeckers.prive@gmail.com'
        body = parse_qs(draft.query)['body'][0]
        assert 'Controle & Co' in body and '1234 AB' in body and '145,65' in body, body
        page.go_back()
        page.wait_for_url(base)
        assert page.locator('dialog[open]').count() == 0
        assert page.evaluate('order.count()') == 9
    assert not errors, errors
    page.close()
    print(label, 'OK', flush=True)


with sync_playwright() as pw:
    browser = pw.chromium.launch()
    for size in [(390,844), (1440,900), (320,568), (568,280), (667,320), (844,390), (1280,720), (1366,568)]:
        check_size(browser, *size)
    browser.close()
