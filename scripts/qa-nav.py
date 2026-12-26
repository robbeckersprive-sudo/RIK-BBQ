"""Controleer het mobiele menu, de overgangen en de bestemmingen zonder te bestellen."""
from pathlib import Path
import sys

from playwright.sync_api import expect, sync_playwright

base = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4188').rstrip('/') + '/'
evidence = Path(sys.argv[2]) if len(sys.argv) > 2 else None


def check(browser, width, height):
    mobile = width <= 960
    page = browser.new_page(viewport=dict(width=width, height=height),
                            has_touch=mobile, is_mobile=mobile and browser.browser_type.name != 'firefox',
                            reduced_motion='reduce' if width == 320 else 'no-preference')
    page.set_default_timeout(10000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('request', lambda r: errors.append(r.url) if r.method == 'POST' else None)
    toggle = page.locator('.menuToggle')
    nav = page.locator('#nav')

    def settled():
        # Wacht op eindige animaties. Een doorlopende decoratie mag de test niet ophouden.
        nav.evaluate("""async n=>{
            await new Promise(requestAnimationFrame)
            const active=n.getAnimations({subtree:true}).filter(a=>
                a.playState==='running' && Number.isFinite(a.effect?.getComputedTiming().endTime))
            await Promise.allSettled(active.map(a=>a.finished))
        }""")

    def opened():
        toggle.tap()
        expect(toggle).to_have_attribute('aria-expanded', 'true')
        expect(nav).to_be_visible()
        settled()

    def closed():
        page.locator('body.navOpen').wait_for(state='detached')
        expect(toggle).to_have_attribute('aria-expanded', 'false')
        assert not page.locator('main').evaluate('el=>el.inert')

    def choose(selector):
        if mobile:
            opened()
            nav.locator(selector).tap()
            closed()
        else:
            nav.locator(selector).click()

    def section(target):
        choose(f'a[href="{target}"]')
        page.wait_for_function("""selector => Math.abs(document.querySelector(selector)
            .getBoundingClientRect().top-document.querySelector('#topnav').offsetHeight)<4""", arg=target)

    page.goto(base, wait_until='domcontentloaded', timeout=35000)
    page.wait_for_selector('.stage[data-item]')
    page.evaluate('document.fonts.ready')
    if mobile:
        page.evaluate("scrollTo(0,document.querySelector('.stage').offsetHeight)")
        y = page.evaluate('scrollY')
        opened()
        assert page.locator('main').evaluate('el=>el.inert')
        assert nav.evaluate("""n=>{
            const r=n.getBoundingClientRect()
            return Math.abs(r.x)<2 && Math.abs(r.y)<2 &&
              Math.abs(r.width-innerWidth)<2 && Math.abs(r.height-innerHeight)<2
        }"""), 'De navigatie vult het scherm niet'
        for item in ['[data-menu]', '[href="#zo-werkt-het"]', '[data-panel=delivery]', '[href="#vragen"]']:
            assert nav.locator(item).evaluate("""el=>{
                const r=el.getBoundingClientRect()
                return r.left>=-1 && r.right<=innerWidth+1 && r.top>=-1 && r.bottom<=innerHeight+1 &&
                  el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
            }"""), f'Onbereikbare keuze op {width}px: {item}'
        if evidence:
            page.screenshot(path=evidence / f'nav-{width}x{height}.jpg', quality=92)
        page.keyboard.press('Escape')
        closed()
        expect(toggle).to_be_focused()
        assert page.evaluate('scrollY') == y
        toggle.tap()
        toggle.tap()
        closed()
        assert page.evaluate('scrollY') == y
        if width == 390:
            choose('.navDish')
            expect(page.locator('#product[open]')).to_be_visible()
            page.locator('#product [data-close]').tap()
            expect(toggle).to_be_focused()
            assert page.evaluate('scrollY') == y
    else:
        expect(toggle).to_be_hidden()
        expect(nav).to_be_visible()

    section('#zo-werkt-het')
    choose('[data-menu]')
    page.wait_for_url(base + 'bestellen')
    expect(page.locator('#shop-title')).to_be_in_viewport()
    section('#vragen')
    y = page.evaluate('scrollY')
    choose('button[data-panel=delivery]')
    expect(page.locator('.vo[open] #vo-title')).to_contain_text('Bezorging')
    page.locator('.vo-icon[data-vo=close]').click()
    page.locator('.vo[open]').wait_for(state='detached')
    if mobile:
        expect(toggle).to_be_focused()
    # Firefox werkt scrollY bij na het herstellen van de layout bij het sluiten van een dialoog.
    page.wait_for_function("""y => Math.abs(document.querySelector('#vragen').getBoundingClientRect().top
        - document.querySelector('#topnav').offsetHeight)<4 && Math.abs(scrollY-y)<4""", arg=y)
    if width == 390:
        opened()
        page.set_viewport_size(dict(width=1280, height=720))
        closed()
        expect(toggle).to_be_hidden()
        expect(nav).to_be_visible()
    assert not errors, errors
    page.close()
    print(f'{width} × {height} OK', flush=True)


with sync_playwright() as pw:
    browser = getattr(pw, sys.argv[3] if len(sys.argv) > 3 else 'chromium').launch()
    for dimensions in [(390, 844), (844, 390), (320, 568), (568, 280), (1280, 720)]:
        check(browser, *dimensions)
    browser.close()
