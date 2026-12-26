from playwright.sync_api import sync_playwright,expect
# Optionele lokale controle met reeds aanwezige Playwright en Chromium.
# Alleen de simulator op 4571. De controle blokkeert elk ander adres.
from pathlib import Path
artifacts = Path(__file__).resolve().parents[1] / '.local' / 'screens'
artifacts.mkdir(parents=True, exist_ok=True)
BASE='http://127.0.0.1:4571'
with sync_playwright() as pw:
 b=pw.chromium.launch()
 cases=[('ideal','paid','before'),('paypal','paid','after'),('creditcard','paid','none'),('bancontact','failed','before'),('ideal','canceled','none'),('creditcard','expired','before'),('paypal','pending','before'),('creditcard','authorized','before'),('ideal','open','none')]
 for i,(method,state,sequence) in enumerate(cases):
  mobile=i%2==1
  c=b.new_context(viewport={'width':390 if mobile else 1440,'height':844 if mobile else 950},is_mobile=mobile,has_touch=mobile)
  outside=[];errors=[]
  def guard(r):
    if r.request.url.startswith(BASE+'/'):return r.continue_()
    outside.append(r.request.url)
    r.abort()
  c.route('**/*',guard)
  p=c.new_page()
  p.on('pageerror',lambda e: errors.append(str(e)))
  p.on('response', lambda r:errors.append(str(r.status)+' '+r.url) if r.status>=400 else None)
  p.set_default_timeout(6500)
  p.goto(BASE)
  expect(p.locator('#mode')).to_contain_text('simulatie')
  expect(p.locator('#amount')).to_contain_text('30,85')
  assert p.evaluate('document.documentElement.scrollWidth <= innerWidth')
  tag='mobiel' if mobile else 'desktop'
  if i<2:
   p.screenshot(path=artifacts / ('checkout-'+tag+'.png'),full_page=True)
   p.locator('[data-increase=brisket]').click()
   expect(p.locator('#amount')).to_contain_text('47,80')
   p.locator('[data-decrease=brisket]').click()
   expect(p.locator('#amount')).to_contain_text('30,85')
   p.locator('#methods').click()
   expect(p.locator('#method-list li')).to_have_count(4)
   expect(p.locator('#method-note')).to_contain_text('niet gecontroleerd')
  p.locator('#start').click()
  p.locator('select[name=method]').select_option(method)
  p.locator('select[name=status]').select_option(state)
  p.locator('select[name=delivery]').select_option(sequence)
  if i<2:p.screenshot(path=artifacts / ('simulatie-'+tag+'.png'),full_page=True)
  p.locator('form button').click()
  expect(p.locator('#reference')).to_contain_text('TEST-')
  name={'open':'staat open','pending':'geduld','authorized':'Toestemming','paid':'gelukt','failed':'mislukt','canceled':'geannuleerd','expired':'verlopen'}[state]
  expect(p.locator('#page-title')).to_contain_text(name)
  reference=p.locator('#reference').inner_text()
  if sequence=='after':
   expect(p.locator('#verification')).to_contain_text('Terugkeer')
   expect(p.locator('#webhook')).to_contain_text('Gesimuleerd',timeout=8600)
  if i<2:p.screenshot(path=artifacts / ('resultaat-'+tag+'.png'),full_page=True)
  if state in ['authorized','pending','open']:
   expect(p.locator('#new')).to_be_hidden()
   p.locator('#continue' if state=='open' else '#simulate').click()
   p.locator('select[name=status]').select_option('paid')
   p.locator('form button').click()
   expect(p.locator('#page-title')).to_contain_text('gelukt')
  p.reload()
  expect(p.locator('#reference')).to_have_text(reference)
  p.locator('#new').click()
  expect(p.locator('#start')).to_be_visible()
  expect(p.locator('#amount')).to_contain_text('30,85')
  assert not outside and not errors,(outside,errors)
  print(tag,method,state,sequence,'OK',flush=True)
  c.close()
 b.close()
