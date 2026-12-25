(() => {
  'use strict';
  const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s));
  const {products,money}=VP, find=id=>products.find(p=>p.id===id);
  const icon=id=>'<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">'+icons[id]+'</svg>';
  $$('[data-icon]').forEach(n=>n.outerHTML=icon(n.dataset.icon));
  const dialog=$('#product'), toast=$('.toast'), reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let filter='all', guests=2, timer, menuMode=false;
  const groups={meat:'01 / Grote stukken',pulled:'02 / Geplukt',ribs:'03 / Spareribs',side:'04 / Bijgerechten'};
  const brand=window.createIdentity(document.getElementById('brandMark'));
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
      brand.add();
      note(p.name+' toegevoegd',true);
    }else if(dialog.open) $('.stockNotice').textContent='Niet meer beschikbaar in dit aantal.';
    else note('Niet meer beschikbaar in dit aantal.');
  }
  function openProduct(id){
    const p=find(id);
    dialog.innerHTML='<button autofocus aria-label="Sluiten" class="xBtn" data-close>'+icon('x')+'</button>'+
      '<img class="detailPhoto" alt="'+p.name+', serveerimpressie" src="'+p.image+'">'+
      '<div class="detailContent"><div class="detailBrand" data-detail-brand></div><h2 id="dishName">'+p.name+'<i class="ember-end" aria-hidden="true"></i></h2><p>'+p.description+'</p>'+
      '<p><b>'+p.weight+' g · '+money(p.price)+'</b> per portie</p>'+
      '<p class="deliveryLine">Gegaard · Gekoeld bezorgd · Thuis opwarmen</p>'+
      '<details><summary>Zo warm je het op</summary><p>'+(p.heat||'Je gerecht is al gegaard. Volg de opwarminstructies op de verpakking.')+'</p></details>'+
      '<details><summary>Zo komt het aan</summary><p>We bezorgen alles gekoeld. Hieronder zie je een voorbeeld van een gevulde box.</p><img src="assets/delivery.webp" width="100%" alt="Voorbeeld van gekoelde verpakkingen in de BBQ-box"></details>'+
      '<details><summary>Allergenen</summary><p>'+p.allergens+'</p><a class="textAction" href="mailto:robbeckers.prive@gmail.com?subject='+encodeURIComponent('rookgoed. — Allergenen '+p.name)+'">Mail de keuken '+icon('arrow-right')+'</a></details>'+
      (p.pair?'<button class="textAction" data-detail="'+p.pair+'">Lekker erbij · '+find(p.pair).name+icon('arrow-right')+'</button>':'')+'</div>'+
      '<div class="detailActions"><div class="stockNotice" role="status"></div><button class="btn" data-add="'+id+'" '+(p.stock?'':'disabled')+'>'+(p.stock?'Toevoegen · '+money(p.price)+' '+icon('plus'):'Uitverkocht')+'</button></div>';
    dialog.setAttribute('aria-labelledby','dishName');
    if(!dialog.open)dialog.showModal();
    brand.detail(id);
    dialog.scrollTop=0;dialog.querySelector('.xBtn').focus({preventScroll:true});
  }
  dialog.addEventListener('click',e=>{
    const r=dialog.getBoundingClientRect();
    if(e.target===dialog&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))dialog.close();
  });
  function renderMenu(){
    $$('#bestellen [data-filter]').forEach(el=>el.setAttribute('aria-pressed',el.dataset.filter===filter));
    $('#dishes').innerHTML=products.filter(p=>filter==='all'||p.group===filter).map(p=>'<article class="dishCard">'+
      '<button data-detail="'+p.id+'" class="dishPhoto" aria-label="Bekijk '+p.name+'"><img loading="lazy" src="'+p.image+'" alt=""></button>'+
      '<div class="dishType">'+icon(p.group)+groups[p.group]+'</div><h3><button data-detail="'+p.id+'">'+p.name+'</button></h3>'+
      '<p>'+p.description+'</p><div class="dishPrice"><span><b>'+p.weight+' g</b>'+money(p.price)+'</span>'+
      '<button class="plusBtn" aria-label="'+p.name+' toevoegen" data-add="'+p.id+'" '+(p.stock?'':'disabled')+'>'+(p.stock?icon('plus')+'Toevoegen':'Uitverkocht')+'</button></div></article>').join('');
  }
  function renderBox(){
    const cart=order.cart(), entries=Object.entries(cart).map(([id,n])=>[find(id),n]),n=order.count(),total=order.total();
    $('#counter').textContent=n;$('.cartOpen').setAttribute('aria-label','Mijn box, '+n+(n===1?' artikel':' artikelen'));$('#amount').textContent=n+' '+(n===1?'artikel':'artikelen');
    const mobile=$('.mobileBox');mobile.innerHTML=icon('shopping-bag')+'Bekijk je box ('+n+') · '+money(total);
    const bowl=(p,c)=>'<div class="item '+p.category+'"><img src="'+p.bowl+'" alt="'+p.name+'">'+(c?'<b>×'+c+'</b>':'')+'</div>';
    $('#tray').innerHTML=n?entries.slice(0,5).map(([p,c])=>bowl(p,c)).join('')+(entries.length>5?'<strong class="more">+'+(entries.length-5)+'</strong>':''):'<span><img src="assets/rookgoed-ink.svg" alt="rookgoed."></span>';
    $('.finalItems').innerHTML=n?entries.slice(0,4).map(([p,c])=>bowl(p,c)).join(''):['brisket','mac','corn','pork'].map(id=>bowl(find(id))).join('');
    const list=$('#selections'),prev=list.scrollTop,focus=document.activeElement?.dataset;
    const oldIndex=Array.from(list.children).indexOf(document.activeElement?.closest('.entry'));
    $('#selections').innerHTML=entries.map(([p,c])=>'<div class="entry"><strong>'+p.name+'<small>'+p.weight+' g per stuk</small></strong><div class="stepper">'+
      '<button data-qty="-1" data-item="'+p.id+'" aria-label="'+(c===1?'Verwijder ':'Minder ')+p.name+'">'+icon(c===1?'trash':'minus')+'</button><span>'+c+'</span>'+
      '<button data-qty="1" data-item="'+p.id+'" aria-label="Meer '+p.name+'" '+(p.stock<=c?'disabled':'')+'>'+icon('plus')+'</button></div><b>'+money(p.price*c)+'</b></div>').join('');
    list.scrollTop=prev;
    if(focus?.qty){
      const current=list.querySelector('[data-item="'+focus.item+'"][data-qty="'+focus.qty+'"]:enabled');
      const neighbor=list.children[Math.min(oldIndex,entries.length-1)]?.querySelector('button');
      (current||neighbor||$('.goCart')).focus({preventScroll:true});
    }
    $('.goCart b').textContent=money(total);
    $('#guests').textContent=guests;
    $('[data-people="-1"]').disabled=guests<=1;
    $('[data-people="1"]').disabled=guests>=30;
    $('.perGuest').textContent=n?money(total/guests)+' per persoon, exclusief bezorging.':'Kies je gerechten om de prijs per persoon te zien.';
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
  const narrow=matchMedia('(max-width:960px)');
  function navToggle(open){
    if(open===document.body.classList.contains('navOpen'))return;
    const y=scrollY;
    document.body.classList.toggle('navOpen',open);
    brand.menu(open);
    const m=$('.menuToggle');m.setAttribute('aria-expanded',String(open));
    m.setAttribute('aria-label',open?'Navigatie sluiten':'Navigatie openen');m.innerHTML=icon(open?'x':'menu-2');
    for(const n of $$('main,footer,.skip,.mobileBox,.toast'))n.inert=open;
    if(open){
      clearTimeout(timer);
      toast.classList.remove('show');
      $('#nav a').focus({preventScroll:true});
    }else if(narrow.matches&&$('#nav').contains(document.activeElement))m.focus({preventScroll:true});
    // Firefox kan bij het sluiten van het vaste menu de pagina naar boven zetten.
    if(scrollY!==y)scrollTo({top:y,behavior:'instant'});
  }
  narrow.addEventListener('change',()=>navToggle(false));
  const story=createStory({products,icon,openProduct,add,goMenu,brand});
  const direct=location.protocol!=='file:';
  const menuURL=direct?'/bestellen':'#bestellen',homeURL=direct?'/':location.href.split('#')[0];
  history.scrollRestoration='manual';
  function route(menu,y=0){
    menuMode=menu;document.body.classList.toggle('menuRoute',menu);
    document.title=menu?'Stel je box samen · rookgoed.':'rookgoed. · Low & slow BBQ aan huis';
    brand.route(menu);
    if(menu){story.hide()}else{story.start()}
    scrollTo(0,y);
    dock();
  }
  function navigate(menu){
    const y=scrollY;
    navToggle(false);
    if(menu!==menuMode){
      history.replaceState({menu:menuMode,y},'',location.href);
      try{history.pushState({menu,y:0},'',menu?menuURL:homeURL)}catch{location.hash=menu?'bestellen':''}
    }
    route(menu);
    if(menu)$('#shop-title').focus({preventScroll:true});
  }
  function goMenu(){filter='all';renderMenu();navigate(true)}
  window.addEventListener('vpmenu',goMenu);
  window.addEventListener('cartchange',renderBox);
  window.addEventListener('popstate',e=>{
    navToggle(false);
    for(const modal of $$('dialog[open]'))modal.close();
    toast.classList.remove('show');
    route(!!e.state?.menu,e.state?.y||0);
    if(!menuMode&&scrollY<shop.offsetTop) $('.brand').focus({preventScroll:true});
  });
  window.addEventListener('resize',dock);
  document.addEventListener('scroll',dock,{passive:true});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&document.body.classList.contains('navOpen')){
      navToggle(false);
      $('.menuToggle').focus({preventScroll:true});
    }
  });
  document.addEventListener('click',e=>{
    const a=e.target.closest('button,a');
    if(a?.closest('.vo'))return;
    if(a?.matches('.menuToggle')){navToggle(!document.body.classList.contains('navOpen'));return}
    if(a?.matches('[data-menu]')){e.preventDefault();goMenu();return}
    if(document.body.classList.contains('navOpen'))navToggle(false);
    if(!a)return;
    const d=a.dataset;
    if(d.panel){
      if(dialog.open)dialog.close();
      if(toast.contains(a))$('.cartOpen').focus({preventScroll:true});
      else if(a.closest('#nav')&&narrow.matches)$('.menuToggle').focus({preventScroll:true});
      toast.classList.remove('show');order.open(d.panel)
    }
    else if(d.add)add(d.add);
    else if(d.detail)openProduct(d.detail);
    else if('close' in d) dialog.close();
    else if(d.people){guests=Math.max(1,Math.min(30,guests+Number(d.people)));renderBox()}
    else if(d.qty){if(order.set(d.item,(order.cart()[d.item]||0)+Number(d.qty))&&+d.qty>0)brand.add()}
    else if(d.filter){filter=d.filter;renderMenu();dock()}
    else if('home' in d){e.preventDefault();navigate(false)}
    else if(a.hash&&$(a.hash)){
      e.preventDefault();const node=$(a.hash);if(node.tagName==='DETAILS')node.open=true;
      const heading=node.querySelector('h2,summary')||node;
      if(heading.tagName!=='SUMMARY')heading.tabIndex=-1;
      heading.focus({preventScroll:true});
      scrollTo({top:Math.max(0,scrollY+node.getBoundingClientRect().top-header.offsetHeight),behavior:reduced.matches||scrollY<shop.offsetTop?'instant':'smooth'})
    }
  });
  const startMenu=location.pathname.endsWith('/bestellen')||location.hash==='#bestellen';
  renderMenu();
  document.body.classList.remove('booting');
  $('.opening')?.remove();
  route(startMenu);renderBox();
  history.replaceState({menu:startMenu,y:0},'',location.href);
  if(!startMenu&&location.hash){
    const target=document.getElementById(location.hash.slice(1));
    if(target&&target!==shop){
      if(target.tagName==='DETAILS')target.open=true;
      requestAnimationFrame(()=>scrollTo(0,scrollY+target.getBoundingClientRect().top-header.offsetHeight));
    }
  }
})();
