;(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const { products, money } = window.VP
  const states = new Map([['nieuw','Nieuw'],['contact','In contact'],['afgerond','Afgerond'],['geannuleerd','Geannuleerd']])
  const narrow = matchMedia('(max-width: 800px)')
  const format = options => new Intl.DateTimeFormat('nl-NL',{timeZone:'Europe/Amsterdam',...options})
  const dates = format({day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
  const full = format({day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'})
  const clock = format({hour:'2-digit',minute:'2-digit'})
  const portions = n => n+(n===1?' portie':' porties')
  const count = n => n+(n===1?' aanvraag':' aanvragen')
  const weight = g => g>=1000?(g/1000).toLocaleString('nl-NL')+' kg':g+' g'
  const total = (list,fn) => list.reduce((sum,item)=>sum+fn(item),0)
  const selected = () => orders.find(o=>o.reference===reference)
  let orders=[], reference='', filter='', busy=false, retry='', position=0

  function node(tag,text='',className='') {
    const element=document.createElement(tag)
    element.textContent=text
    if(className)element.className=className
    return element
  }
  function thumbnail(id) {
    const image=node('img')
    image.alt=''
    image.src=products.some(p=>p.id===id)?'/assets/bowl-'+id+'.webp':'/assets/kooltje.svg'
    return image
  }
  function summary() {
    const open=orders.filter(order=>['nieuw','contact'].includes(order.status))
    const items=new Map()
    for(const order of open)for(const item of order.items) {
      const row=items.get(item.id)||{id:item.id,name:item.name,qty:0,grams:0}
      row.qty+=item.qty
      row.grams+=item.weight*item.qty
      items.set(item.id,row)
    }
    const rows=[...items.values()]
    $('summary-count').textContent=open.length+' open · '+portions(total(rows,p=>p.qty))
    $('prep').replaceChildren(...rows.map(p=>{
      const li=node('li')
      li.append(thumbnail(p.id),node('span',p.qty+' × '+p.name),node('small',weight(p.grams)))
      return li
    }))
  }
  function mail(order) {
    const {email,guest}=order.details
    if(!/^[^\s@,;<>?#]+@[a-z\d.-]+\.[a-z]+$/i.test(email))return ''
    const subject='Je BBQ-box bij rookgoed. · '+order.reference
    const lines=[
      'Hallo '+guest+',','',
      'Bedankt voor je aanvraag bij rookgoed. Dit is je box met aanvraagnummer '+order.reference+'.','',
      ...order.items.map(p=>p.qty+' × '+p.name+' ('+p.weight+' g per portie) – '+money(p.qty*p.price)),
      '', 'Subtotaal '+money(order.subtotal),
      'Bezorgdag [invullen]', 'Bezorgkosten € [invullen]', 'Totaal inclusief bezorging € [invullen]',
      '', 'Betaalinstructies', '[invullen]',
      '', 'Groeten uit de keuken,','rookgoed.'
    ]
    const address=encodeURIComponent(email).replace('%40','@')
    return 'mailto:'+address+'?subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent(lines.join('\r\n').replace(/\u00a0/g,' '))
  }
  function detail(order) {
    const info=order.details
    $('reference').textContent=order.reference
    $('date').textContent=full.format(new Date(order.createdAt))
    $('name').textContent=info.guest
    $('email').textContent=info.email
    $('place').textContent=info.postcode+' · '+info.town
    $('preference').textContent=info.preference?'Voorkeur voor '+info.preference:'Geen voorkeursdag'
    $('dishes').replaceChildren(...order.items.map(item=>{
      const li=node('li')
      const dish=node('span',item.qty+' × '+item.name)
      dish.append(node('small',weight(item.weight)+' per portie'))
      li.append(thumbnail(item.id),dish,node('strong',money(item.qty*item.price)))
      return li
    }))
    $('subtotal').textContent=money(order.subtotal)
    $('status').value=order.status
    saveButton()
    const href=mail(order)
    $('reply').hidden=!href
    if(href)$('reply').href=href
    else $('reply').removeAttribute('href')
  }
  function clearDetail() {
    for(const id of ['reference','date','name','email','place','preference','dishes','subtotal'])$(id).replaceChildren()
    $('reply').removeAttribute('href')
    $('detail').hidden=true
    $('board').classList.remove('drill')
  }
  function row(order) {
    const li=node('li'), button=node('button')
    button.type='button'
    button.dataset.reference=order.reference
    button.setAttribute('aria-current',String(order.reference===reference))
    const name=node('strong',order.details.guest)
    const place=node('span',order.details.town+' · '+portions(total(order.items,p=>p.qty)),'meta')
    const badge=node('span',states.get(order.status),'state')
    badge.dataset.status=order.status
    button.append(node('span',order.reference,'label'),node('time',dates.format(new Date(order.createdAt))),
      name,badge,place,node('b',money(order.subtotal)))
    li.append(button)
    return li
  }
  function render() {
    const query=$('search').value.toLowerCase().replace(/\s/g,'')
    const matches=orders.filter(({reference,details:d})=>[reference,d.guest,d.email,d.postcode,d.town]
      .some(value=>value.toLowerCase().replace(/\s/g,'').includes(query)))
    const visible=matches.filter(o=>!filter||o.status===filter)
    for(const button of $('filters').children) {
      const status=button.dataset.filter
      button.setAttribute('aria-pressed',String(status===filter))
      button.lastElementChild.textContent=matches.filter(o=>!status||o.status===status).length
    }
    if(!visible.some(o=>o.reference===reference)) {
      reference=visible[0]?.reference||''
      $('board').classList.remove('drill')
    }
    $('queue').replaceChildren(...visible.map(row))
    $('count').textContent=count(visible.length)+' · Nieuwste eerst'
    $('empty').hidden=!!visible.length
    $('empty').textContent=orders.length?'Geen aanvragen gevonden. Pas je zoekopdracht of filter aan.':'Er zijn nog geen aanvragen.'
    $('detail').hidden=!reference
    if(reference)detail(selected())
    else clearDetail()
  }
  function saveButton() {
    $('change').querySelector('button').disabled=busy||!reference||selected()?.status===$('status').value
  }
  function lock() {
    orders=[]
    reference=filter=''
    $('actions').hidden=$('board').hidden=true
    $('queue').replaceChildren()
    $('prep').replaceChildren()
    $('summary').open=false
    $('password').value=$('search').value=''
    clearDetail()
    $('gate').hidden=false
  }
  async function post(data) {
    const response=await fetch('/api/keuken',{
      method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
      headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(18000)
    })
    if(!response.ok)throw Object.assign(new Error(),{status:response.status})
    return response.json()
  }
  async function run(action,fields={}) {
    if(busy)return
    busy=true
    $('notice').hidden=true
    $('message').textContent=action==='list'?'Aanvragen ophalen…':''
    let saved=false
    if(action==='logout')lock()
    for(const control of document.querySelectorAll('button,select,input'))control.disabled=true
    try {
      if(action!=='list'){
        const result=await post({action,...fields})
        if(result?.ok!==true)throw new Error()
        if(action==='logout')return
        saved=action==='update'
      }
      const result=await post({action:'list'})
      if(!Array.isArray(result?.orders))throw new Error()
      orders=result.orders
      summary()
      render()
      $('stamp').textContent='Bijgewerkt om '+clock.format(new Date())
      $('gate').hidden=true
      $('actions').hidden=$('board').hidden=false
      if(action==='login')$('board').querySelector('h1').focus()
      $('message').textContent=saved?'Status opgeslagen.':''
    } catch(error) {
      const expired=error.status===401
      const signedIn=!$('board').hidden
      if(!signedIn||expired)lock()
      $('message').textContent=''
      if(expired&&!signedIn&&action==='list')return
      const text=expired?(action==='login'?'Controleer je studiocode.':'Log opnieuw in om verder te gaan.'):
        error.status===429?'Te veel pogingen. Wacht even en probeer opnieuw.':
        action==='logout'?'Uitloggen is niet gelukt. Probeer het opnieuw.':
        saved?'De status is opgeslagen. Ververs de lijst om de wijziging te zien.':
        action==='update'?'We konden de wijziging niet bevestigen. Ververs de lijst om de status te controleren.':
        'De keuken is even niet bereikbaar. Probeer het opnieuw.'
      retry=action==='logout'?'logout':'list'
      $('notice').querySelector('p').textContent=text
      $('notice').hidden=false
      $('retry').hidden=expired||action==='login'
    } finally {
      $('password').value=''
      busy=false
      for(const control of document.querySelectorAll('button,select,input'))control.disabled=false
      saveButton()
      if(!$('board').hidden&&action==='update'&&!$('board').classList.contains('drill')&&narrow.matches)restoreList()
      if(!$('gate').hidden&&action==='login')$('password').focus()
    }
  }
  for(const [status,label] of [['','Alles'],...states]) {
    const button=node('button',label)
    button.dataset.filter=status
    button.append(node('span'))
    $('filters').append(button)
    if(status)$('status').add(new Option(label,status))
  }
  $('login').addEventListener('submit',event=>{
    event.preventDefault()
    const password=$('password').value
    $('password').value=''
    run('login',{password})
  })
  $('change').addEventListener('submit',event=>{
    event.preventDefault()
    if(reference&&selected().status!==$('status').value)run('update',{reference,status:$('status').value})
  })
  $('status').addEventListener('change',saveButton)
  $('logout').addEventListener('click',()=>run('logout'))
  $('refresh').addEventListener('click',()=>run('list'))
  $('retry').addEventListener('click',()=>run(retry))
  $('filters').addEventListener('click',event=>{
    const button=event.target.closest('button')
    if(!button)return
    filter=button.dataset.filter
    $('message').textContent=''
    render()
  })
  $('search').addEventListener('input',()=>{
    $('message').textContent=''
    render()
  })
  $('queue').addEventListener('click',event=>{
    const button=event.target.closest('button')
    if(!button)return
    reference=button.dataset.reference
    $('message').textContent=''
    for(const row of $('queue').querySelectorAll('button'))row.setAttribute('aria-current',String(button===row))
    detail(selected())
    if(narrow.matches){
      position=scrollY
      $('board').classList.add('drill')
      scrollTo(0,0)
    }
    $('reference').focus({preventScroll:true})
  })
  function restoreList() {
    $('board').classList.remove('drill')
    $('queue').querySelector('[aria-current=true]')?.focus({preventScroll:true})
    scrollTo(0,position)
  }
  $('back').addEventListener('click',restoreList)
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&$('board').classList.contains('drill'))restoreList()
  })
  narrow.addEventListener('change',()=>$('board').classList.remove('drill'))
  window.addEventListener('pagehide',lock)
  window.addEventListener('pageshow',event=>{if(event.persisted)run('list')})
  run('list')
})()
