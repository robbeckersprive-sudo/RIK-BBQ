// Alleen de afzonderlijk ingeschakelde bestelroutes praten met Medusa.
;(() => {
  'use strict'
  const payMode=window.rookCheckoutMode==='pay'
  if (!payMode && window.rookCheckoutMode !== 'request') return
  const state = {ready:false, busy:false, error:'', notice:'', receipt:null, payment:null,
    simulator:false, paymentError:'', recovering:false}
  const products = window.VP.products
  const pendingKey = payMode?'rookgoed:betaling:1':'rookgoed:aanvraag:1'
  const returning = () => new URLSearchParams(location.search).get('betaling')==='terug'
  const settled = p => ['paid','refunded','partial_refund'].includes(p?.status)
  const ordered = p => Object.fromEntries(p.items.map(item=>[item.id,item.qty]))
  const updated = () => window.dispatchEvent(new Event('rookcommerce'))
  const same = (a,b) => Object.keys(a).length===Object.keys(b).length && Object.keys(a).every(k=>a[k]===b[k])
  const exclusive = fn => navigator.locks?.request ? navigator.locks.request('rookgoed-box',fn) : fn()
  const problem = (message,code='RETRY') => Object.assign(new Error(message),{code})
  let store, revision, accepted={}, version=0, running, pending, submission, review, oldShortage
  function conflict(message) {
    state.notice=message
    window.dispatchEvent(new CustomEvent('rookconflict',{detail:message}))
  }
  async function post(data) {
    let response, body
    try {
      response=await fetch('/api/commerce',{method:'POST',cache:'no-store',credentials:'same-origin',
        headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(30000)})
      body=await response.json()
    } catch {throw problem('Geen verbinding met de keuken. Je box blijft bewaard.')}
    if(!response.ok)throw problem(body.error||'We kunnen je box nu niet controleren. Probeer het nog eens.',body.code)
    return body
  }
  function catalog(menu) {
    let changed=false
    const changes=[]
    for (const p of products) {
      const row=menu[p.id], stock=row?.stock??0, price=row?.price??p.price
      if(!Number.isSafeInteger(stock)||!Number.isSafeInteger(price))throw problem('We kunnen de kaart nu niet ophalen.')
      if(p.price!==price)changes.push(p.name+' kost nu '+window.VP.money(price)+'.')
      if(!stock && p.stock)changes.push(p.name+' is uitverkocht.')
      if(p.stock!==stock||p.price!==price)changed=true
      p.stock=stock
      p.price=price
    }
    if(changes.length)state.notice=changes.join(' ')
    if(changed)window.dispatchEvent(new Event('rookcatalog'))
  }
  function accept(result) {
    accepted=result.box
    revision=result.revision
    catalog(result.menu)
  }
  // Een terugkeer of herstel uit de browsercache vraagt alleen de status op.
  // Alleen de server kan een betaling bevestigen en de gekochte box afboeken.
  function payment(result) {
    state.payment=result
    state.recovering=false
    state.paymentError=''
    remember({id:result.id,box:ordered(result)})
  }
  async function restorePayment() {
    const before=version
    let restored
    if(pending) {
      try {
        restored=await post({action:'status',id:pending.id})
      } catch(e) {
        if(e.code!=='REVIEW')throw e
        remember(null)
        state.paymentError=e.message
        state.recovering=false
      }
    }
    // Ophalen ná de statuscontrole: de controle kan de order hebben voltooid.
    const setup=await post({action:'setup'})
    state.simulator=setup.simulator===true
    accept(setup)
    const latest=setup.lastPayment
    // Terwijl status onderweg was kan de webhook de betaling hebben bevestigd.
    const active=restored&&latest?.id===restored.id&&settled(latest)
      ? latest : restored||setup.payment||(returning()&&!state.paymentError&&latest)
    if(active)payment(active)
    else if(returning()&&!state.paymentError)state.paymentError='We kunnen deze betaling niet terugvinden. Controleer of je deze browser hebt gebruikt.'
    const local=store.cart()
    const prior=active||latest
    if(before===version && settled(prior) && same(local,ordered(prior)) &&
       (active||!version))store.replace(accepted)
  }
  async function reconcile() {
    const initial=revision===undefined
    if(initial) {
      if(payMode)await restorePayment()
      else accept(await post({action:'setup'}))
      if(!version&&!Object.keys(store.cart()).length&&Object.keys(accepted).length)store.replace(accepted)
    }
    const before=version, box=store.cart()
    if(same(box,accepted)&&initial)return
    try {
      const result=await post({action:'sync',revision,box})
      accept(result)
      oldShortage=false
      if(before!==version)return
      if(result.conflict) {
        store.replace(accepted)
        conflict('Je box is ook in een ander venster gewijzigd. Controleer je porties.')
      }
    } catch(e) {
      if(e.code!=='REVIEW')throw e
      accept(await post({action:'setup'}))
      if(before!==version)return
      // Laat een oude box met een voorraadtekort staan zodat de gast die kan aanpassen.
      const short=products.filter(p=>box[p.id]>p.stock)
      if(!version&&short.length)oldShortage=true
      if(!oldShortage)store.replace(accepted)
      const names=short.map(p=>p.name+(p.stock?' · nog '+p.stock+' beschikbaar':' is uitverkocht')).join(', ')
      conflict(names?names+'. '+(oldShortage?'Pas je porties aan.':'Je vorige box is bewaard.'):e.message)
    }
  }
  function synchronize() {
    if(running||submission)return
    state.busy=true
    state.error=''
    updated()
    running=exclusive(async()=>{
      let v
      do {
        v=version
        if(pending&&!payMode)await complete()
        await reconcile()
      } while(v!==version)
      state.ready=true
    }).catch(e=>{state.error=e.message}).finally(()=>{
      running=null
      state.busy=false
      updated()
    })
  }
  function remember(value) {
    pending=value
    try {
      if(value)sessionStorage.setItem(pendingKey,JSON.stringify(value))
      else sessionStorage.removeItem(pendingKey)
    } catch { /* Beperkte opslag. De aanvraag blijft in dit tabblad bekend. */ }
  }
  async function complete() {
    const {id,box}=pending
    try {
      const receipt=await post({action:'submit',id})
      remember(null)
      const current=store.cart()
      if(same(current,box))store.replace({})
      revision=undefined
      state.receipt=receipt
      state.notice=''
      state.error=''
      return receipt
    } catch(e) {
      if(e.code==='REVIEW') {
        remember(null)
        revision=undefined
      } else {
        state.error='We weten nog niet of je aanvraag is ontvangen. Controleer opnieuw met dezelfde aanvraag.'
      }
      throw e
    }
  }
  async function startPayment() {
    const {id}=pending
    try {
      const result=await post({action:'pay',id})
      payment(result)
      if(settled(result))revision=undefined
      return result
    } catch(e) {
      if(e.code==='REVIEW'){
        remember(null)
        revision=undefined
      } else {
        state.recovering=true
        state.paymentError='Geen antwoord van de betaalpagina. Probeer dezelfde betaling opnieuw. Je box blijft bewaard.'
      }
      throw e
    }
  }
  async function idealReady() {
    try {
      const response=await fetch('/api/ideal-ready',{method:'GET',cache:'no-store',credentials:'same-origin',
        redirect:'error',signal:AbortSignal.timeout(8000)})
      return response.ok && (await response.json()).ready===true
    } catch {return false}
  }
  async function submit(id,active) {
    if(submission)return submission
    // Controleer ook een herstelde poging. Bewaar geen poging zolang de testkoppeling uitstaat.
    if(payMode&&state.simulator===false) {
      if(!await idealReady())throw problem('iDEAL is niet beschikbaar. Probeer het opnieuw zodra de testverbinding actief is.','IDEAL_OFFLINE')
      if(active&&!active())throw problem('De betaalstap is gesloten.','CLOSED')
      if(submission)return submission
    }
    if(payMode&&state.recovering&&pending)id=pending.id
    if(!review||id!==review.id||!same(store.cart(),review.box)||running||state.payment)
      return Promise.reject(problem('Je box is gewijzigd. Controleer je box opnieuw.','REVIEW'))
    if(payMode)state.paymentError=''
    remember(review)
    const before=version
    state.busy=true
    updated()
    submission=exclusive(payMode?startPayment:complete).finally(()=>{
      submission=null
      state.busy=false
      if(!pending||before!==version||revision===undefined)synchronize()
      else updated()
    })
    return submission
  }
  function checkPayment() {
    if(running||submission)return
    if(!pending||!state.ready||state.error){revision=undefined;synchronize();return}
    const {id}=pending
    const before=version
    state.busy=true
    updated()
    running=exclusive(async()=>{
      const result=await post({action:'status',id})
      if(pending?.id!==id)return
      if(settled(result)) {
        const setup=await post({action:'setup'})
        if(pending?.id!==id)return
        accept(setup)
        if(before===version && (same(store.cart(),ordered(result))||!Object.keys(store.cart()).length))
          store.replace(accepted)
      }
      payment(result)
    }).catch(e=>{
      if(pending?.id===id)state.paymentError=e.message
    }).finally(()=>{
      running=null
      state.busy=false
      if(before!==version)synchronize()
      else updated()
    })
    return running
  }
  window.rookCommerce={
    state:()=>({...state}),
    connect(hooks) {
      store=hooks
      try {
        const previous=JSON.parse(localStorage.getItem('vuurpost:box:1')||'{}')
        if(Object.keys(previous).some(k=>!products.some(p=>p.id===k)))state.notice='Een gerecht uit je oude box staat niet meer op de kaart. Controleer je keuze.'
        const saved=JSON.parse(sessionStorage.getItem(pendingKey)||'null')
        if(saved?.box && typeof saved.id==='string') {
          pending=saved
          if(payMode)state.resume=true
        }
      } catch { /* Bij ontbrekende opslag is alleen de serverbox beschikbaar. */ }
      synchronize()
    },
    sync() {
      version++
      state.notice=''
      synchronize()
    },
    retry(){ revision=undefined; synchronize() },
    delivery:postcode=>post({action:'delivery',postcode}),
    async quote(details) {
      const box=store.cart(), v=version
      try {
        const q=await post({action:'quote',details,box,revision})
        if(v!==version)throw problem('Controleer je gewijzigde box.','REVIEW')
        catalog(q.menu)
        review={id:q.id,box}
        return q
      } catch(e) {
        if(e.code==='REVIEW'){revision=undefined;synchronize()}
        throw e
      }
    },
    submit,checkPayment,
    finishPayment(){
      if(!payMode)return
      remember(null)
      state.payment=null
      state.resume=false
      state.paymentError=''
      state.recovering=false
      review=null
    },
    acknowledge(){state.receipt=null;review=null;updated()}
  }
})()
