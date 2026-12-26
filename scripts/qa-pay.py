"""Lokale proef met Medusa en de eigen simulator. Maakt proeforders aan."""
import json
import urllib.request
from urllib.error import HTTPError
from pathlib import Path
from http.cookiejar import CookieJar
from concurrent.futures import ThreadPoolExecutor

BASE = 'http://127.0.0.1:4492'
MED = 'http://127.0.0.1:9082'
SIM = 'http://127.0.0.1:4493'
conf = dict(line.split('=',1) for line in (Path(__file__).resolve().parents[1]/'commerce'/'.env').read_text(encoding='utf-8-sig').splitlines() if '=' in line)
if conf.get('ROOK_PAY_MODE')!='simulator' or conf.get('ROOK_TEST_MODE')!='true' or conf.get('STOREFRONT_URL')!=BASE:
    raise SystemExit('Deze controle is uitsluitend voor de lokale simulator.')
box=dict(brisket=1,pork=1,mac=1,corn=1)

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

def browser():
    return urllib.request.build_opener(NoRedirect(),urllib.request.ProxyHandler({}), urllib.request.HTTPCookieProcessor(CookieJar()))

def command(client, action, *, expect=200, **values):
    req=urllib.request.Request(BASE+'/api/commerce',json.dumps(dict(action=action,**values)).encode(),
        {'Origin':BASE,'Content-Type':'application/json'})
    try:
        r=client.open(req,timeout=38)
    except HTTPError as e:
        r=e
    reply=json.load(r)
    assert r.code==expect,(action,r.code,reply.get('error'))
    return reply

def quote(b, chosen=box):
    setup=command(b,'setup')
    assert setup['simulator']
    synced=command(b,'sync',revision=setup['revision'],box=chosen)
    day=command(b,'delivery',postcode='1012 AB')['days'][0]
    details=dict(guest='Robin Test',email='controle@example.test',street='Teststraat',houseNumber='17',town='Amsterdam',postcode='1012 AB',day=day['date'])
    return command(b,'quote',box=chosen,revision=synced['revision'],details=details)

def pay(b,q):
    p=command(b,'pay',id=q['id'],total=1,status='paid')
    assert p['id']==q['id'] and p['total']==q['total'] and p['status']=='open',p
    assert p['checkoutUrl'].startswith(SIM+'/checkout/tr_')
    return p

def simulate(p,status,webhook=True):
    ext=p['checkoutUrl'].rsplit('/',1)[1]
    req=urllib.request.Request(SIM+'/sim/status',json.dumps(dict(id=ext,status=status,webhook=webhook)).encode(),
            {'Authorization':'Bearer '+conf['ROOK_SIM_TOKEN'],'Content-Type':'application/json'})
    assert browser().open(req,timeout=28).status==200

def state(b,p):
    return command(b,'status',id=p['id'])

def run():
    b=browser()
    q=quote(b)
    assert q['total']==4730
    with ThreadPoolExecutor(2) as pool:
        first,second=pool.map(lambda _:pay(b,q),range(2))
    assert first==second
    command(browser(),'status',id=q['id'],expect=409)
    command(b,'submit',id=q['id'],expect=403)
    assert state(b,first)['status']=='open'
    print('OK · dubbelklik, bedragen, sessie en terugkeer vóór webhook')
    for s in ['pending','authorized','paid','paid']:
        simulate(first,s)
        receipt=state(b,first)
        assert receipt['status']==s,(s,receipt)
        if s!='paid':
            assert not receipt.get('reference') and command(b,'setup')['box']==box
    assert receipt['reference'].startswith('RG-') and not command(b,'setup')['box']
    print('OK · in behandeling, autorisatie, betaald en herhaling',receipt['reference'])
    for s in ['canceled','failed','expired']:
        b=browser()
        p=pay(b,quote(b))
        simulate(p,s)
        assert state(b,p)['status']==s and command(b,'setup')['box']==box
        if s=='canceled':
            next_attempt=pay(b,quote(b))
            assert next_attempt['id']!=p['id']
            simulate(p,'paid')
            assert state(b,p)['status']=='review'
            simulate(next_attempt,'failed')
    print('OK · annuleren, mislukken, verlopen, opnieuw proberen en late betaalmelding')
    b=browser()
    p=pay(b,quote(b))
    rev=command(b,'setup')['revision']
    command(b,'sync',revision=rev,box={'beans':1})
    simulate(p,'paid')
    simulate(p,'paid')
    restored=command(b,'setup')
    assert restored['box']=={'beans':1} and restored['lastPayment']['status']=='paid'
    print('OK · geen terugkeer, nieuwe box behouden',restored['lastPayment']['reference'])

if __name__=='__main__':
    run()
