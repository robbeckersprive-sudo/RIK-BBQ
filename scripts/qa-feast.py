"""Publieke werkbank. Test alleen in een lege, geïsoleerde browsersessie."""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright, expect

url=(sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:4188').rstrip('/')+'/bestellen'
shots=Path(sys.argv[2]) if len(sys.argv)>2 else None
engine=sys.argv[3] if len(sys.argv)>3 else 'chromium'

def check(b,w,h):
    touch=w<=960
    p=b.new_page(viewport=dict(width=w,height=h),is_mobile=touch and engine!='firefox',has_touch=touch,
                 reduced_motion='reduce' if w==320 else 'no-preference')
    p.set_default_timeout(6200)
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.on('request',lambda r: errors.append(r.method) if r.method=='POST' else None)
    def press(s):
        node=p.locator(s)
        node.tap() if touch else node.click()
    def cart():
        return p.evaluate('order.cart()')
    def snap(name,ms=580):
        if not shots:return
        p.wait_for_timeout(ms)
        p.screenshot(path=shots/f'{w}-{name}.jpg',quality=92)
    def participants(n):
        expect(p.locator('#guests')).to_have_text(str(n))
    p.goto(url,wait_until='domcontentloaded',timeout=34000)
    p.evaluate('document.fonts.ready')
    participants(2)
    assert not cart() and p.locator('#tray [data-plate]').count()==4
    assert p.evaluate('innerWidth===document.documentElement.clientWidth&&innerWidth===document.body.scrollWidth')
    expect(p.locator('.goCart b')).to_contain_text('40,35')
    snap('start',930)
    for name in ['De pluktafel','Ribs & rook','De klassiekers']:
        press('[data-mix="1"]')
        expect(p.locator('#mixName')).to_have_text(name)
        assert not cart()
    press('[data-people="1"]')
    participants(3)
    expect(p.locator('.goCart b')).to_contain_text('64,25')
    press('.goCart')
    assert cart()==dict(brisket=2,pork=1,mac=2,corn=1)
    assert not p.locator('.vo[open]').count()
    press('.toast [data-undo]')
    assert not cart()
    press('[data-people="-1"]')
    press('.goCart')
    assert p.evaluate('order.total()')==4035
    p.locator('.toast [data-undo]').press('Escape')
    press('[data-plate="pork"]')
    expect(p.locator('.orderSlip')).to_be_visible()
    press('[data-qty="1"][data-item=pork]')
    assert cart()['pork']==2
    p.keyboard.press('Escape')
    expect(p.locator('.orderSlip')).not_to_be_visible()
    press('.editFeast[data-slip]')
    assert p.locator('#selections').evaluate('el=>el.scrollTop')==0
    snap('slip')
    if p.locator('.slipRange').is_visible():
        press('.slipRange')
        p.wait_for_timeout(450)
        assert p.locator('#selections').evaluate('el=>el.scrollTop')>0
    press('.slipHead [data-slip]')
    base=cart()
    press('.pitTips')
    press('[data-mix="1"]')
    assert cart()==base
    press('.backBox')
    assert cart()==base
    press('.pitTips')
    press('.goCart')
    assert cart()==dict(brisket=1,pork=2,mac=1,corn=2,beef=1,chicken=1,mash=1)
    press('.toast [data-undo]')
    assert cart()==base
    snap('chosen',1750)
    if touch:
        press('[data-pick-own]')
        p.wait_for_timeout(800)
        expect(p.locator('.pocketBox')).to_be_visible()
        snap('menu')
        press('.pocketBox')
        p.wait_for_timeout(740)
    else:
        p.locator('[data-detail=beef].dishPhoto').scroll_into_view_if_needed()
        p.locator('[data-detail=beef].dishPhoto').drag_to(p.locator('#tray'))
        assert cart()['beef']==1
        press('.toast [data-undo]')
        assert cart()==base
    press('.goCart')
    expect(p.locator('.vo-dish')).to_have_count(4)
    expect(p.locator('.vo-summary')).to_contain_text('52,30')
    snap('cart',1440)
    press('[data-vo=close]')
    p.reload(wait_until='domcontentloaded')
    assert cart()==base
    assert not errors,errors
    p.close()
    print(engine,w,h,'OK',flush=True)

with sync_playwright() as pw:
    browser=getattr(pw,engine).launch()
    for w,h in [(390,844),(1440,900),(320,568)]:
        check(browser,w,h)
    browser.close()
