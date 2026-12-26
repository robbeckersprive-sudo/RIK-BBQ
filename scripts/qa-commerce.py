"""Test de lokale Medusa-preview. Slaat één onbetaalde aanvraag op met fictieve gegevens.

Gebruik: python scripts/qa-commerce.py http://127.0.0.1:4490 [map-voor-beelden]
Gebruik een geïsoleerde testdatabase met de standaard bezorgregels en lokale mailopvang.
"""
import json
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

base = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4490').rstrip('/')
if base not in ('http://127.0.0.1:4490', 'http://localhost:4490'):
    raise SystemExit('Deze controle mag uitsluitend op de lokale Medusa-preview draaien.')
shots = Path(sys.argv[2]) if len(sys.argv) > 2 else None
classic = dict(brisket=1, pork=1, mac=1, corn=1)
guest = dict(guest='Proefgast Rookgoed', email='proefgast@example.invalid', houseNumber='12',
             addition='A', street='Teststraat', town='Amsterdam')


def check(browser, w, h):
    mobile = w <= 960
    submit = w == 390
    legacy = w == 1440
    storage = dict(cookies=[], origins=[dict(origin=base, localStorage=[
        dict(name='vuurpost:box:1', value=json.dumps(classic))
    ])]) if legacy else None
    ctx = browser.new_context(viewport=dict(width=w, height=h), has_touch=mobile, is_mobile=mobile,
                              reduced_motion='reduce' if w == 320 else 'no-preference',
                              storage_state=storage, service_workers='block')
    ctx.set_default_timeout(20000)
    errors, requests = [], []

    def local_only(route):
        req = route.request
        if not req.url.startswith(base + '/'):
            errors.append('Onverwacht domein ' + urlsplit(req.url).netloc)
            return route.abort()
        if req.method not in ('GET', 'HEAD'):
            if req.method != 'POST' or urlsplit(req.url).path != '/api/commerce':
                errors.append('Andere schrijfactie dan Medusa')
                return route.abort()
            action = req.post_data_json.get('action')
            requests.append(action)
            if action == 'submit' and (not submit or requests.count('submit') > 1):
                errors.append('Onverwachte tweede of niet-toegestane aanvraag')
                return route.abort()
        return route.continue_()

    ctx.route('**/*', local_only)
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    loc = page.locator

    def hit(selector):
        node = loc(selector).first
        node.tap() if mobile else node.click()

    def ready(tab):
        tab.wait_for_function("""() => window.rookCommerce?.state().ready && !rookCommerce.state().busy""")
        assert not tab.evaluate('rookCommerce.state().error')

    def private():
        saved = page.evaluate('JSON.stringify([localStorage, sessionStorage, location.href])')
        assert all(guest[key] not in saved for key in ['email', 'guest', 'street'])

    def capture(step):
        loc('.vo.sweeping').wait_for(state='detached')
        loc('.vo-main').evaluate("""async el => {
            const active = el.getAnimations({subtree:true}).filter(a =>
                a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime))
            await Promise.allSettled(active.map(a => a.finished))
        }""")
        action = loc('.vo-primary')
        expect(action).to_be_in_viewport(ratio=.97)
        assert loc('.vo-main').evaluate('el => el.scrollWidth <= el.clientWidth + 1'), step
        if shots:
            page.screenshot(path=shots / f'{w}-{step}.jpg', quality=90)

    page.goto(base + '/bestellen', wait_until='domcontentloaded')
    ready(page)
    if not legacy:
        hit('.goCart')
        ready(page)
    assert page.evaluate('order.cart()') == classic
    assert page.evaluate('order.total()') == 4035

    if legacy:
        second = ctx.new_page()
        second.goto(page.url, wait_until='domcontentloaded')
        ready(second)
        page.reload(wait_until='domcontentloaded')
        ready(page)
        assert page.evaluate('order.cart()') == second.evaluate('order.cart()') == classic
        second.close()

    hit('.cartOpen')
    expect(loc('.vo-dish')).to_have_count(4)
    expect(loc('.vo-summary')).to_contain_text('40,35')
    capture('box')
    hit('.vo-primary[data-vo=checkout]')
    for key, value in guest.items():
        loc(f'#vo-address [name={key}]').fill(value)
    postcode = loc('#vo-address [name=postcode]')
    if submit:
        postcode.fill('9999 ZZ')
        postcode.blur()
        expect(loc('#vo-postcode-error')).to_have_text(re.compile(r'\S'), timeout=15000)
        expect(loc('.rg-day')).to_have_count(0)
        assert 'quote' not in requests and 'submit' not in requests
    postcode.fill('1012 ab')
    postcode.blur()
    hit('label.rg-day')
    capture('bezorging')
    hit('.vo-primary')
    expect(loc('.rg-ticket .rg-total')).to_contain_text('47,30', timeout=20000)
    expect(loc('.rg-ticket')).to_contain_text('6,95')
    expect(loc('.rg-ticket')).to_contain_text('1012 AB Amsterdam')
    expect(loc('.rg-ticket li')).to_have_count(4)
    expect(loc('.vo-primary[data-vo=request]')).to_contain_text('Vraag mijn box aan')
    assert 'quote' in requests and 'submit' not in requests
    private()
    capture('controle')
    if submit:
        # Twee klikken in één frame mogen maar één verzoek versturen.
        loc('[data-vo=request]').evaluate('button => { button.click(); button.click() }')
        expect(loc('#vo-title')).to_contain_text('Je aanvraag is ontvangen', timeout=30000)
        expect(loc('.rg-reference')).to_have_text(re.compile(r'\S'))
        capture('ontvangen')
        assert requests.count('submit') == 1
        assert page.evaluate('order.count()') == 0
        print('Referentie', loc('.rg-reference').inner_text(), flush=True)
        hit('.vo-primary[data-vo=close]')
    else:
        hit('.rg-ticket [data-vo=checkout]')
        expect(loc('#vo-address [name=email]')).to_have_value(guest['email'])
        page.keyboard.press('Escape')
    loc('dialog[open]').wait_for(state='detached')
    expect(loc('.cartOpen')).to_be_focused()
    page.reload(wait_until='domcontentloaded')
    ready(page)
    assert page.evaluate('order.cart()') == ({} if submit else classic)
    private()
    assert not errors, errors
    ctx.close()
    print(f'{w} × {h} OK', flush=True)


with sync_playwright() as pw:
    browser = pw.chromium.launch()
    for dimensions in [(1440, 900), (844, 390), (320, 568), (390, 844)]:
        check(browser, *dimensions)
    browser.close()
