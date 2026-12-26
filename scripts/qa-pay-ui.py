"""Chromium end to end. Alleen de aparte lokale simulator is toegestaan."""
from playwright.sync_api import sync_playwright,expect
from urllib.parse import urlsplit
import re
store='http://127.0.0.1:4492'
sim='http://127.0.0.1:4493'
with sync_playwright() as pw:
    browser=pw.chromium.launch()
    for width,height,result in [(320,568,'canceled'),(844,390,'expired'),(390,844,'failed'),(1440,900,'paid')]:
        mobile=width<=960
        ctx=browser.new_context(viewport=dict(width=width,height=height),has_touch=mobile,is_mobile=mobile,
                                reduced_motion='reduce' if width==320 else 'no-preference')
        page=ctx.new_page()
        page.set_default_timeout(22000)
        errors=[]
        attempts=[]
        def local(route):
            req=route.request
            if not req.url.startswith((store+'/',sim+'/')):
                errors.append('Onverwacht domein')
                return route.abort()
            if req.method=='POST' and req.url==store+'/api/commerce' and req.post_data_json['action']=='pay':
                attempts.append(req.post_data_json['id'])
            return route.continue_()
        ctx.route('**/*',local)
        page.on('pageerror',lambda e: errors.append(str(e)))
        hit=lambda s:page.locator(s).first.tap() if mobile else page.locator(s).first.click()
        page.goto(store+'/bestellen')
        page.wait_for_function('()=>window.rookCommerce?.state().simulator===true')
        hit('.goCart')
        hit('.cartOpen')
        hit('.vo-primary[data-vo=checkout]')
        for k,v in dict(guest='Proefgast',email='controle@example.test',street='Teststraat',houseNumber='17',town='Amsterdam',postcode='1012 AB').items():
            page.locator('#vo-address [name='+k+']').fill(v)
        hit('label.rg-day')
        hit('.vo-primary')
        pay=page.locator('[data-vo=pay]')
        expect(pay).to_be_in_viewport(ratio=.95)
        expect(pay).to_contain_text('47,30')
        pay.evaluate('b=>{b.click(); b.click()}')
        page.wait_for_url(sim+'/checkout/*')
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        if width==320:
            hit('[data-status=return]')
            expect(page.locator('#vo-title')).to_contain_text('controleren')
            hit('[data-vo=continue]')
            page.wait_for_url(sim+'/checkout/*')
        if width==844:
            # Alleen de lokale simulator kan een uitgestelde test handmatig afronden.
            hit('[data-status=pending]')
            expect(page.locator('#vo-title')).to_contain_text('controleren')
            expect(page.locator('[data-vo=continue]')).to_contain_text('Kies de testuitkomst')
            hit('[data-vo=continue]')
            page.wait_for_url(sim+'/checkout/*')
        hit('[data-status='+result+']')
        page.wait_for_url(store+'/bestellen*')
        page.wait_for_function('(s)=>window.rookCommerce?.state().payment?.status===s',arg=result)
        expect(page.locator('.vo-primary')).to_be_in_viewport(ratio=.95)
        assert page.locator('.vo-main').evaluate('el=>el.scrollWidth<=el.clientWidth+1')
        assert len(attempts)==1 and not errors,(attempts,errors)
        assert page.evaluate('order.count()')==(0 if result=='paid' else 4)
        assert 'controle@example.test' not in page.evaluate('JSON.stringify([localStorage,sessionStorage,location.href])')
        if result!='paid':
            hit('[data-vo=restart]')
            expect(page.locator('#vo-address')).to_be_visible()
            page.keyboard.press('Escape')
            page.locator('dialog[open]').wait_for(state='detached')
            assert page.evaluate('order.count()')==4
        else:
            expect(page.locator('.rg-reference')).to_have_text(re.compile(r'RG-\d+'))
            hit('[data-vo=heating]')
            page.wait_for_timeout(900)
            assert not errors
        print(width,result,'OK',flush=True)
        ctx.close()
    browser.close()
