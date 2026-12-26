"""Run against the loopback preview only. Creates one unpaid test request."""
import json
import urllib.request
from urllib.error import HTTPError
from concurrent.futures import ThreadPoolExecutor
from http.cookiejar import CookieJar

BASE = 'http://127.0.0.1:4490'
def guest():
    return urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPCookieProcessor(CookieJar()))

def command(client, action, *, status=200, origin=BASE, **values):
    req = urllib.request.Request(BASE+'/api/commerce', json.dumps(dict(action=action, **values)).encode(),
                                 {'Origin':origin,'Content-Type':'application/json'})
    try:
        res = client.open(req, timeout=30)
    except HTTPError as e:
        res = e
    result = json.load(res)
    assert res.code == status, (action, res.code, result.get('error'))
    return result

def run():
    a,b = guest(), guest()
    command(a,'setup',origin='http://invalid.test',status=403)
    initial = command(a,'setup')
    assert initial['revision']==0 and len(initial['menu'])==10 and initial['menu']['brisket']['price']==1695
    box = dict(brisket=1,pork=1,mac=1,corn=1)
    command(a,'sync',revision=0,box={**box,'mac':100000},status=409)
    assert not command(a,'setup')['box']
    first = command(a,'sync',revision=0,box=box)
    assert first['box']==box and first['revision']==1
    assert command(a,'sync',revision=0,box=box)==first
    stale = command(a,'sync',revision=0,box={'pork':3})
    assert stale['conflict'] and stale['box']==box
    print('OK · voorraad, volledige box, versies en herhaling')
    code = '1012 AB'
    command(a,'delivery',postcode='9999 ZZ',status=409)
    offer = command(a,'delivery',postcode=code)
    fields = dict(postcode=code,guest='Robin Proef',email='proef@example.test',houseNumber='17',street='Teststraat',town='Amsterdam',day=offer['days'][0]['date'])
    command(a,'quote',box=box,revision=1,details={**fields,'day':'1999-01-01'},status=409)
    q = command(a,'quote',box=box,revision=1,details=fields,total=1)
    print('OK · controle',q['subtotal'],q['shipping'],q['total'])
    assert (q['subtotal'],q['shipping'],q['total'])==(4035,695,4730)
    command(b,'submit',id=q['id'],status=409)
    final = command(a,'quote',box=box,revision=1,details=fields)
    command(a,'submit',id=q['id'],status=409)
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(lambda _:command(a,'submit',id=final['id'],total=1),range(2)))
    assert results[0]==results[1] and results[0]['total']==4730 and results[0]['reference'][3:].isdigit(),results
    after=command(a,'setup')
    assert after['revision']==2 and not after['box']
    command(a,'sync',revision=2,box={'corn':1})
    assert command(a,'submit',id=final['id'])==results[0] and command(a,'setup')['box']=={'corn':1}
    print('OK · dubbelklik, gastisolatie en nieuwe box',results[0]['reference'])

if __name__=='__main__':
    run()
