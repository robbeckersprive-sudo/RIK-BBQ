(() => {
  'use strict';
  const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s));
  const {products,money}=VP, find=id=>products.find(p=>p.id===id);
  const icon=id=>'<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">'+icons[id]+'</svg>';
  $$('[data-icon]').forEach(n=>n.outerHTML=icon(n.dataset.icon));
  const dialog=$('#product'), toast=$('.toast'), reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let filter='all', guests=2, menuMode=false;
  const groups={meat:'01 / Grote stukken',pulled:'02 / Geplukt',ribs:'03 / Spareribs',side:'04 / Bijgerechten'};
  const brand=window.createIdentity(document.getElementById('brandMark'));
  const productPanel=createPanel(dialog);
  const portions=createPortions(dialog,icon);
  const tasting=createTasting(icon);
  const feast=createFeast({icon,brand,tasting});
  createServe(add);
  function add(id,qty=1,source){
    const p=find(id);
    if(!p) return;
    const before=order.cart()[id]||0, after=before+qty;
    const rect=source?.getBoundingClientRect();
    if(order.set(id,after)){
      const confirm=()=>{
        if(qty>0)brand.add();
        tasting.receipt(p,before,after,rect);
      };
      if(dialog.open)productPanel.close(confirm);
      else confirm();
    }else if(dialog.open) $('.stockNotice').textContent='Dit aantal past niet meer in je box.';
    else tasting.limit(p);
  }
  function openProduct(id,source){
    tasting.dismiss();
    const p=find(id);
    productPanel.sheet.innerHTML='<button autofocus aria-label="Sluiten" class="xBtn" data-close>'+icon('x')+'</button>'+
      '<div class="detailMedia"><img class="detailPhoto" alt="'+p.name+', serveerimpressie" src="'+p.image+'"></div>'+
      '<div class="detailContent"><div class="detailBrand" data-detail-brand></div><h2 id="dishName">'+p.name+'<i class="ember-end" aria-hidden="true"></i></h2><p>'+p.description+'</p>'+
      '<p><b>'+p.weight+' g · '+money(p.price)+'</b> per portie</p>'+
      '<p class="deliveryLine">Gegaard · Gekoeld bezorgd · Thuis opwarmen</p>'+
      '<details><summary>Zo warm je het op</summary><p>'+(p.heat||'Je gerecht is al gegaard. Volg de opwarminstructies op de verpakking.')+'</p></details>'+
      '<details><summary>Zo komt het aan</summary><p>We bezorgen alles gekoeld. Hieronder zie je een voorbeeld van een gevulde box.</p><img src="assets/delivery.webp" width="100%" alt="Voorbeeld van gekoelde verpakkingen in de BBQ-box"></details>'+
      '<details><summary>Allergenen</summary><p>'+p.allergens+'</p><a class="textAction" href="mailto:robbeckers.prive@gmail.com?subject='+encodeURIComponent('rookgoed. — Allergenen '+p.name)+'">Mail de keuken '+icon('arrow-right')+'</a></details>'+
      (p.pair?'<button class="textAction" data-detail="'+p.pair+'">Lekker erbij · '+find(p.pair).name+icon('arrow-right')+'</button>':'')+'</div>'+
      '<div class="detailActions"></div>';
    dialog.setAttribute('aria-labelledby','dishName');
    portions.open(p);
    productPanel.show(source);
    brand.detail(id);
    dialog.scrollTop=0;dialog.querySelector('.xBtn').focus({preventScroll:true});
  }
  function renderMenu(){
    $$('#bestellen [data-filter]').forEach(el=>el.setAttribute('aria-pressed',el.dataset.filter===filter));
    $('#dishes').innerHTML=products.filter(p=>filter==='all'||p.group===filter).map(p=>'<article class="dishCard">'+
      '<button data-detail="'+p.id+'" class="dishPhoto" aria-label="Bekijk '+p.name+'"><img loading="lazy" src="'+p.image+'" alt=""></button>'+
      '<div class="dishType">'+icon(p.group)+groups[p.group]+'</div><h3>'+p.name+'</h3>'+
      '<div class="dishPrice"><span><b>'+p.weight+' g</b>'+money(p.price)+'</span>'+
      tasting.picker(p)+'</div></article>').join('');
    tasting.sync();
  }
  function renderBox(){
    const cart=order.cart(), entries=Object.entries(cart).map(([id,n])=>[find(id),n]),n=order.count(),total=order.total();
    tasting.sync();
    $('#counter').textContent=n;$('.cartOpen').setAttribute('aria-label','Mijn box, '+n+(n===1?' artikel':' artikelen'));
    const bowl=(p,c)=>'<div class="item '+p.category+'"><img src="'+p.bowl+'" alt="'+p.name+'">'+(c?'<b>×'+c+'</b>':'')+'</div>';
    $('.finalItems').innerHTML=n?entries.slice(0,4).map(([p,c])=>bowl(p,c)).join(''):['brisket','mac','corn','pork'].map(id=>bowl(find(id))).join('');
    const finish=$('.finale .btn');
    finish.toggleAttribute('data-menu',!n);
    if(n)finish.dataset.panel='cart';
    else delete finish.dataset.panel;
    finish.innerHTML=(n?'Bekijk je box · '+money(total):'Stel je box samen')+icon('arrow-right');
    $('.finaleCopy p').textContent=n?
      'Je hebt '+n+(n===1?' portie':' porties')+' gekozen. We bezorgen je box gekoeld aan huis.':
      'Mix je favoriete vlees en bijgerechten. Wij bezorgen je box gekoeld aan huis.';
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
    $('#guests').textContent=guests;
    $('[data-people="-1"]').disabled=guests<=1;
    $('[data-people="1"]').disabled=guests>=30;
    feast.update(cart,guests);
    dock();
  }
  const header=$('#topnav'),shop=$('#bestellen'),mobileBox=$('.mobileBox');
  function dock(){
    const rect=shop.getBoundingClientRect();
    const docked=menuMode||rect.top<header.offsetHeight;
    const hide=!narrow.matches||rect.bottom<innerHeight*.45||$('.goCart').getBoundingClientRect().bottom>header.offsetHeight;
    header.classList.toggle('docked',docked);
    if(mobileBox.hidden!==hide)mobileBox.hidden=hide;
  }
  const narrow=matchMedia('(max-width:960px)');
  function section(node,covered=false){
    if(node.tagName==='DETAILS')node.open=true;
    const heading=node.querySelector('h2,summary')||node;
    if(heading.tagName!=='SUMMARY')heading.tabIndex=-1;
    const top=Math.max(0,scrollY+node.getBoundingClientRect().top-header.offsetHeight);
    scrollTo({top,behavior:covered||reduced.matches||scrollY<shop.offsetTop?'instant':'smooth'});
    return heading;
  }
  // Onder het dichte menu staat de bestemming al klaar. Dialoogvensters
  // mogen pas na het terugvouwen boven de pagina verschijnen.
  const navigation=createNavigation({narrow,reduced,brand,tasting,prepare(a){
    const d=a.dataset;
    if(d.panel)return ()=>order.open(d.panel);
    if(d.detail)return ()=>openProduct(d.detail);
    let target;
    if('menu' in d){goMenu();target=$('#shop-title')}
    else if('home' in d){navigate(false);target=$('.brand')}
    else if(a.hash&&$(a.hash))target=section($(a.hash),true);
    dock();
    return ()=>target?.focus({preventScroll:true});
  }});
  const story=createStory({products,icon,openProduct,add,goMenu,brand,tasting});
  if(window.rookCheckoutMode==='manual'){
    $('[data-faq=order]').textContent='Stel je box samen en vul je gegevens in. Kies ‘Vraag mijn box aan’ en bewaar je aanvraagnummer. De keuken controleert de beschikbaarheid. Daarna krijg je per e-mail het totaal inclusief bezorgkosten en de betaalinstructies. Je betaalt niets bij je aanvraag.';
    $('[data-faq=delivery]').textContent='Met je postcode en woonplaats kijken we of we bij je bezorgen. Je kunt een voorkeursdag doorgeven. We stemmen de bezorgdag en kosten per e-mail met je af. Na bevestiging vragen we je volledige adres.';
    $('[data-faq=support]').textContent='Gaat je vraag over een bestaande aanvraag? Vermeld dan ook je aanvraagnummer.';
  }
  if(window.rookCheckoutMode==='request'){
    $('[data-faq=order]').textContent='Stel je box samen, vul je adres in en kies een voorkeursdag. Controleer het totaal en vraag je box aan. Je ziet meteen je aanvraagnummer. In deze testomgeving betaal je niets en wordt er niets bezorgd.';
    $('[data-faq=delivery]').textContent='Vul je postcode in bij Bezorging. Je ziet het testtarief en de mogelijke bezorgdagen voordat je de aanvraag verstuurt. De gekozen dag is een voorkeur.';
    $('[data-faq=support]').textContent='Vermeld bij een vraag over je box ook je aanvraagnummer.';
  }
  if(window.rookCheckoutMode==='pay'){
    $('[data-faq=order]').textContent='Stel je box samen, vul je adres in en kies een voorkeursdag. Controleer het totaal en ga naar de betaalpagina. Je ziet je bestelnummer zodra je betaling is bevestigd. In deze testomgeving wordt niets afgeschreven of bezorgd.';
    $('[data-faq=delivery]').textContent='Na de postcodecontrole zie je meteen de mogelijke voorkeursdagen en het testtarief voor gekoelde bezorging.';
    $('[data-faq=support]').textContent='Gaat je vraag over een bestelling? Vermeld dan ook je bestelnummer.';
    window.addEventListener('rookfaq',()=>section($('#vragen')).focus({preventScroll:true}));
  }
  if(window.rookCommerce){
    window.addEventListener('rookcatalog',()=>{
      renderMenu();
      story.refresh();
      window.dispatchEvent(new Event('cartchange'));
    });
    window.addEventListener('rookconflict',e=>{
      if(!document.querySelector('dialog[open]'))tasting.message(e.detail);
    });
  }
  const direct=location.protocol!=='file:';
  const menuURL=direct?'/bestellen':'#bestellen',homeURL=direct?'/':location.href.split('#')[0];
  history.scrollRestoration='manual';
  function route(menu,y=0){
    tasting.dismiss();
    menuMode=menu;document.body.classList.toggle('menuRoute',menu);
    document.title=menu?'Stel je box samen · rookgoed.':'rookgoed. · Low & slow BBQ aan huis';
    brand.route(menu);
    if(menu){story.hide()}else{story.start()}
    scrollTo(0,y);
    dock();
  }
  function navigate(menu){
    const y=scrollY;
    if(menu!==menuMode){
      history.replaceState({menu:menuMode,y},'',location.href);
      try{history.pushState({menu,y:0},'',menu?menuURL:homeURL)}catch{location.hash=menu?'bestellen':''}
    }
    route(menu);
    if(menu)$('#shop-title').focus({preventScroll:true});
  }
  function goMenu(){filter='all';renderMenu();navigate(true)}
  window.addEventListener('vpmenu',goMenu);
  window.addEventListener('cartchange',()=>{tasting.dismiss();renderBox()});
  window.addEventListener('popstate',e=>{
    navigation.reset();
    productPanel.reset();
    order.reset();
    route(!!e.state?.menu,e.state?.y||0);
    if(!menuMode&&scrollY<shop.offsetTop) $('.brand').focus({preventScroll:true});
  });
  window.addEventListener('resize',dock);
  document.addEventListener('scroll',dock,{passive:true});
  document.addEventListener('click',e=>{
    const a=e.target.closest('button,a');
    if(a?.closest('.vo'))return;
    if(navigation.handle(e,a))return;
    if(a?.matches('[data-menu]')){e.preventDefault();goMenu();return}
    if(!a)return;
    const d=a.dataset;
    if(d.panel){
      const source=dialog.contains(a)?$('.cartOpen'):a;
      tasting.dismiss();
      if(dialog.open)productPanel.close(()=>order.open(d.panel,source),true);
      else order.open(d.panel,source);
    }
    else if('undo' in d)tasting.undo();
    else if(d.adjust)add(d.id,Number(d.adjust),a);
    else if(d.add)add(d.add,dialog.contains(a)?portions.quantity():1,a);
    else if(d.detail)openProduct(d.detail,a);
    else if('close' in d)productPanel.close();
    else if(d.people){guests=Math.max(1,Math.min(30,guests+Number(d.people)));renderBox()}
    else if(d.qty)add(d.item,Number(d.qty),a)
    else if(d.filter){filter=d.filter;renderMenu();dock()}
    else if('home' in d){e.preventDefault();navigate(false)}
    else if(a.hash&&$(a.hash)){
      e.preventDefault();
      section($(a.hash)).focus({preventScroll:true});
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
