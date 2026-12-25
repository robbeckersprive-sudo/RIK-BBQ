(() => {
  'use strict';
  const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s));
  const {products,money}=VP, find=id=>products.find(p=>p.id===id);
  const icon=id=>'<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">'+icons[id]+'</svg>';
  $$('[data-icon]').forEach(n=>n.outerHTML=icon(n.dataset.icon));
  const dialog=$('#product'), toast=$('.toast'), reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let filter='all', guests=2, timer, menuMode=false;
  // Drukinkt met kleine openingen, deterministisch getekend op een herhaalbaar masker.
  function typography(){
    const c=document.createElement('canvas'),x=c.getContext('2d');c.width=700;c.height=460;
    x.fillStyle='black';x.fillRect(0,0,c.width,c.height);x.globalCompositeOperation='destination-out';
    let seed=873,rand=()=>((seed=seed*16807%2147483647)/2147483647);
    for(let i=0;i<16500;i++){
      const r=rand()**3*1.6+.15;
      x.globalAlpha=rand()*.84;x.beginPath();x.ellipse(rand()*700,rand()*460,r*1.2,r*.75,rand()*3,0,Math.PI*2);x.fill()
    }
    document.documentElement.style.setProperty('--inkmask','url('+c.toDataURL()+')');
  }
  typography();
  function note(message,link=false){
    clearTimeout(timer);
    toast.textContent=message;
    if(link) toast.insertAdjacentHTML('beforeend','<button data-panel="cart">Bekijk box</button>');
    toast.classList.add('show');
    timer=setTimeout(()=>toast.classList.remove('show'),2800);
  }
  function add(id,qty=1){
    const p=find(id);
    if(!p) return;
    if(order.add(id,qty)){
      if(dialog.open) dialog.close();
      note(p.name+' toegevoegd',true);
    }else if(dialog.open) $('.stockNotice').textContent='Niet meer beschikbaar in dit aantal.';
    else note('Niet meer beschikbaar in dit aantal.');
  }
  function openProduct(id){
    const p=find(id);
    dialog.innerHTML='<button autofocus aria-label="Sluiten" class="xBtn" data-close>'+icon('x')+'</button>'+
      '<img class="detailPhoto" alt="'+p.name+', serveerimpressie" src="'+p.image+'">'+
      '<div class="detailContent"><h2>'+p.name+'</h2><p>'+p.description+'</p>'+
      '<p><b>'+p.weight+' g · '+money(p.price)+'</b> per stuk <small> · Demoprijs</small></p>'+
      '<p class="deliveryLine">Gegaard · Gekoeld bezorgd · Thuis opwarmen</p>'+
      '<details><summary>Zo warm je het op</summary><p>'+(p.heat||'Je gerecht is al gegaard. Volg de opwarminstructies op de verpakking. In deze demo zijn de exacte bereidingswijze en tijden nog niet bevestigd.')+'</p></details>'+
      '<details><summary>Zo komt het aan</summary><p>We bezorgen alles gekoeld. Hieronder zie je een voorbeeld van een gevulde box.</p><img src="assets/delivery.webp" width="100%" alt="Voorbeeld van gekoelde verpakkingen in de BBQ-box"></details>'+
      '<details><summary>Allergenen</summary><p>'+p.allergens+'</p></details>'+
      '<div class="stockNotice" role="status"></div><button class="btn" data-add="'+id+'" '+(p.stock?'':'disabled')+'>'+(p.stock?'Toevoegen · '+money(p.price)+' '+icon('plus'):'Uitverkocht')+'</button>'+
      (p.pair?'<button class="textAction" data-detail="'+p.pair+'">Lekker erbij · '+find(p.pair).name+icon('arrow-right')+'</button>':'')+'</div>';
    if(!dialog.open)dialog.showModal();
    dialog.scrollTop=0;dialog.querySelector('.xBtn').focus({preventScroll:true});
  }
  dialog.addEventListener('click',e=>{
    const r=dialog.getBoundingClientRect();
    if(e.target===dialog&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))dialog.close();
  });
  function renderMenu(){
    $$('#bestellen [data-filter]').forEach(el=>el.setAttribute('aria-pressed',el.dataset.filter===filter));
    $('#dishes').innerHTML=products.filter(p=>filter==='all'||p.category===filter).map(p=>'<article class="dishCard">'+
      '<button data-detail="'+p.id+'" class="dishPhoto" aria-label="Bekijk '+p.name+'"><img loading="lazy" src="'+p.image+'" alt=""></button>'+
      '<h3><button data-detail="'+p.id+'">'+p.name+'</button></h3>'+
      '<p>'+p.description+'</p><div class="dishPrice"><span><b>'+p.weight+' g</b>'+money(p.price)+'</span>'+
      '<button class="plusBtn" aria-label="'+p.name+' toevoegen" data-add="'+p.id+'" '+(p.stock?'':'disabled')+'>'+(p.stock?icon('plus')+'Toevoegen':'Uitverkocht')+'</button></div></article>').join('');
  }
  function renderBox(){
    const cart=order.cart(), entries=Object.entries(cart).map(([id,n])=>[find(id),n]),n=order.count(),total=order.total();
    $('#counter').textContent=n;$('#amount').textContent=n+' '+(n===1?'artikel':'artikelen');
    const mobile=$('.mobileBox');mobile.innerHTML=icon('shopping-bag')+'Bekijk je box ('+n+') · '+money(total);
    const bowl=(p,c)=>'<div class="item '+p.category+'"><img src="'+p.bowl+'" alt="'+p.name+'">'+(c?'<b>×'+c+'</b>':'')+'</div>';
    $('#tray').innerHTML=n?entries.slice(0,5).map(([p,c])=>bowl(p,c)).join('')+(entries.length>5?'<strong class="more">+'+(entries.length-5)+'</strong>':''):'<span>VUURPOST</span>';
    $('.finalItems').innerHTML=n?entries.slice(0,4).map(([p,c])=>bowl(p,c)).join(''):['brisket','mac','corn','pork'].map(id=>bowl(find(id))).join('');
    let prev=$('#selections').scrollTop,focus=document.activeElement?.dataset;
    $('#selections').innerHTML=entries.map(([p,c])=>'<div class="entry"><strong>'+p.name+'<small>'+p.weight+' g per stuk</small></strong><div class="stepper">'+
      '<button data-qty="-1" data-item="'+p.id+'" aria-label="'+(c===1?'Verwijder ':'Minder ')+p.name+'">'+icon(c===1?'trash':'minus')+'</button><span>'+c+'</span>'+
      '<button data-qty="1" data-item="'+p.id+'" aria-label="Meer '+p.name+'" '+(p.stock<=c?'disabled':'')+'>'+icon('plus')+'</button></div><b>'+money(p.price*c)+'</b></div>').join('');
    $('#selections').scrollTop=prev;
    if(focus?.qty)$('#selections [data-item="'+focus.item+'"][data-qty="'+focus.qty+'"]')?.focus({preventScroll:true});
    $('.goCart b').textContent=money(total);
    $('#guests').textContent=guests;
    $('[data-people="-1"]').disabled=guests<=1;
    $('[data-people="1"]').disabled=guests>=30;
    $('.perGuest').textContent=n?money(total/guests)+' per persoon, exclusief bezorging.':'Kies je gerechten om de prijs per persoon te zien.';
    $$('.postcode span').forEach(el=>el.textContent=order.postcode()||'Check je postcode');
    dock();
  }
  const header=$('#topnav'),shop=$('#bestellen'),mobileBox=$('.mobileBox');
  function dock(){
    const rect=shop.getBoundingClientRect();
    const docked=menuMode||rect.top<header.offsetHeight;
    const hide=!(rect.top<innerHeight*.6&&rect.bottom>innerHeight*.58&&order.count()&&$('.boxPreview').getBoundingClientRect().top>innerHeight*.52);
    header.classList.toggle('docked',docked);
    if(mobileBox.hidden!==hide)mobileBox.hidden=hide;
  }
  function navToggle(open){
    document.body.classList.toggle('navOpen',open);
    const m=$('.menuToggle');m.setAttribute('aria-expanded',String(open));
    m.setAttribute('aria-label',open?'Navigatie sluiten':'Navigatie openen');m.innerHTML=icon(open?'x':'menu-2');
  }
  const story=createStory({products,icon,openProduct,add,goMenu});
  const direct=!!$('meta[name="vuurpost-api"]');
  const menuURL=direct?'/bestellen':'#bestellen',homeURL=direct?'/':location.href.split('#')[0];
  history.scrollRestoration='manual';
  function route(menu,y=0){
    menuMode=menu;document.body.classList.toggle('menuRoute',menu);
    document.title=menu?'Stel je BBQ samen · Vuurpost':'Vuurpost · Low & slow BBQ aan huis';
    if(menu){story.hide()}else{story.start()}
    scrollTo(0,y);
    dock();
  }
  function navigate(menu){
    navToggle(false);
    if(menu!==menuMode){
      history.replaceState({menu:menuMode,y:scrollY},'',location.href);
      try{history.pushState({menu,y:0},'',menu?menuURL:homeURL)}catch{location.hash=menu?'bestellen':''}
    }
    route(menu);
    if(menu)$('#shop-title').focus({preventScroll:true});
  }
  function goMenu(){filter='all';renderMenu();navigate(true)}
  window.addEventListener('vpmenu',goMenu);
  window.addEventListener('cartchange',renderBox);
  window.addEventListener('popstate',e=>{navToggle(false);if(dialog.open)dialog.close();route(!!e.state?.menu,e.state?.y||0)});
  window.addEventListener('resize',dock);
  document.addEventListener('scroll',dock,{passive:true});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')navToggle(false)});
  document.addEventListener('click',e=>{
    const a=e.target.closest('button,a');
    if(a?.closest('.vo'))return;
    if(a?.matches('.menuToggle')){navToggle(!document.body.classList.contains('navOpen'));return}
    if(document.body.classList.contains('navOpen'))navToggle(false);
    if(!a)return;
    const d=a.dataset;
    if(d.panel){if(dialog.open)dialog.close();toast.classList.remove('show');order.open(d.panel)}
    else if(d.add)add(d.add);
    else if(d.detail)openProduct(d.detail);
    else if('close' in d) dialog.close();
    else if(d.people){guests=Math.max(1,Math.min(30,guests+Number(d.people)));renderBox()}
    else if(d.qty)order.set(d.item,(order.cart()[d.item]||0)+Number(d.qty));
    else if(d.filter){filter=d.filter;renderMenu();dock()}
    else if('menu' in d){e.preventDefault();goMenu()}
    else if('home' in d){e.preventDefault();navigate(false)}
    else if(a.hash&&$(a.hash)){
      e.preventDefault();const node=$(a.hash);if(node.tagName==='DETAILS')node.open=true;
      scrollTo({top:Math.max(0,scrollY+node.getBoundingClientRect().top-header.offsetHeight),behavior:reduced.matches||scrollY<shop.offsetTop?'instant':'smooth'})
    }
  });
  const startMenu=location.pathname.endsWith('/bestellen')||location.hash==='#bestellen';
  renderMenu();route(startMenu);renderBox();
  history.replaceState({menu:startMenu,y:0},'',location.href);
  if(!reduced.matches){
    const io=new IntersectionObserver(list=>list.forEach(e=>{if(e.isIntersecting){
      if(e.target.matches('figure'))e.target.animate([{clipPath:'circle(0% at 50% 50%)'},{clipPath:'circle(51% at 50% 50%)'}],{duration:860,easing:'ease-out'});
      else {
        const words=document.createTreeWalker(e.target,NodeFilter.SHOW_TEXT),parts=[];
        while(words.nextNode())parts.push(words.currentNode);
        let word=0;
        for(const node of parts){
          const tokens=node.textContent.split(/(\s+)/).map(token=>{
            if(!token.trim())return document.createTextNode(token);
            const span=document.createElement('span');span.textContent=token;
            span.animate([{opacity:.18},{opacity:1}],{duration:470,delay:word++*100,fill:'backwards'});return span;
          });node.replaceWith(...tokens);
        }
      }
      io.unobserve(e.target)
    }}),{threshold:.15});
    $$('.steps figure,.closing').forEach(n=>io.observe(n));
  }
})();
