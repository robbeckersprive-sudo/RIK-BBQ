"""Exercise recovery with a real local request. Drop the first acknowledgement, never the request."""
from playwright.sync_api import sync_playwright,expect
import json

base='http://127.0.0.1:4490'
with sync_playwright() as pw:
    browser=pw.chromium.launch()
    ctx=browser.new_context(viewport=dict(width=390,height=844),has_touch=True,is_mobile=True)
    observed=[]
    errors=[]
    def intercept(route):
        req=route.request
        if not req.url.startswith(base+'/'):
            errors.append('Extern verzoek')
            return route.abort()
        if req.method=='POST':
            assert req.url==base+'/api/commerce'
            data=req.post_data_json
            if data['action']=='submit':
                assert len(observed)<2
                res=route.fetch(max_retries=0)
                assert res.status==200
                observed.append((data['id'],res.json()['reference']))
                if len(observed)==1:
                    return route.abort('connectionclosed')
                return route.fulfill(response=res)
        return route.continue_()
    ctx.route('**/*',intercept)
    page=ctx.new_page()
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.set_default_timeout(16000)
    def ready():
        page.wait_for_function('()=> window.rookCommerce?.state().ready && !rookCommerce.state().busy')
    page.goto(base+'/bestellen')
    ready()
    page.locator('.goCart').tap()
    ready()
    page.locator('.cartOpen').tap()
    page.locator('[data-vo=trash][data-id=mac]').tap()
    page.locator('[data-vo=undo]').tap()
    ready()
    assert page.evaluate('order.total()')==4035
    page.locator('.vo-primary[data-vo=checkout]').tap()
    for name,value in dict(guest='Proefgast',email='herstel@example.test',postcode='1012 AB',houseNumber='17',street='Teststraat',town='Amsterdam').items():
        page.locator('#vo-address [name='+name+']').fill(value)
    page.locator('label.rg-day').first.tap()
    page.set_viewport_size(dict(width=844,height=390))
    expect(page.locator('.vo-primary')).to_be_in_viewport()
    page.locator('.vo-primary').tap()
    page.locator('[data-vo=request]').wait_for()
    page.set_viewport_size(dict(width=390,height=844))
    page.locator('[data-vo=request]').tap()
    expect(page.locator('[data-vo=retry]')).to_be_visible(timeout=25000)
    assert page.evaluate('order.count()')==4 and len(observed)==1
    assert 'herstel@example.test' not in page.evaluate('JSON.stringify([localStorage,sessionStorage])')
    page.locator('[data-vo=retry]').tap()
    expect(page.locator('.rg-reference')).to_have_text(observed[0][1])
    ready()
    assert page.evaluate('order.count()')==0
    assert len(observed)==2 and observed[0]==observed[1] and not errors
    print('OK · herstel, scherm draaien en herhaling met dezelfde referentie',observed[0][1])
    ctx.close()
    browser.close()
