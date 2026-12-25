/* De twee lagen komen uit de hamburgerknop. Sluiten speelt hetzelfde
   tijdspad terug, ook als de gebruiker halverwege weer op de knop tikt. */
window.createNavigation=function({narrow,reduced,brand,tasting,prepare}){
  const header=document.querySelector('#topnav'), nav=header.querySelector('#nav');
  const toggle=header.querySelector('.menuToggle'), sheet=nav.querySelector('.navSheet');
  const routes=Array.from(nav.querySelector('.navRoutes').children);
  const dish=nav.querySelector('.navDish'), photo=dish.querySelector('img');
  const behind=document.querySelectorAll('main,footer,.skip,.mobileBox,.toast');
  const duration=650;
  let tracks=[], phase='closed', selected=null, complete=null;
  const focus=node=>node.focus({preventScroll:true});

  function feature(){
    const stage=document.querySelector('.stage');
    const inFilm=stage.closest('#story').getBoundingClientRect().bottom>=innerHeight*.8;
    const id=inFilm?stage.dataset.item:Object.keys(order.cart())[0];
    const p=VP.products.find(item=>item.id===id)||VP.products[0];
    if(dish.dataset.detail===p.id&&photo.hasAttribute('src'))return;
    dish.dataset.detail=p.id;
    photo.src=p.image;
    dish.querySelector('small').textContent=p.category==='side'?'Bijgerecht':'Uit de smoker';
    dish.querySelector('strong span').textContent=p.name;
    dish.querySelector('.navPortion').textContent=p.weight+' g · '+VP.money(p.price);
    dish.setAttribute('aria-label','Bekijk '+p.name+', '+p.weight+' gram, '+VP.money(p.price));
  }

  function build(){
    // Relatieve coördinaten houden ook na schermrotatie het kruisje in het midden.
    const origin=' at calc(100% - var(--edge) - 15px) calc(var(--hdr) / 2))';
    const track=(node,frames)=>tracks.push(node.animate(frames,{duration,fill:'both'}));
    function sweep(node,offset,end){
      const closed='circle(0%'+origin, open='circle(145%'+origin;
      track(node,[
        {clipPath:closed,offset:0},
        {clipPath:closed,offset,easing:'cubic-bezier(.36,.03,.19,1)'},
        {clipPath:open,offset:end},{clipPath:open}
      ]);
    }
    sweep(nav,0,.68);
    sweep(sheet,.008,.688);
    function rise(node,start,end){
      const from={opacity:0,transform:'translateY(25px)'};
      const to={opacity:1,transform:'translateY(0)'};
      track(node,[from,{...from,offset:start,easing:'cubic-bezier(.16,.76,.26,1)'},{...to,offset:end},to]);
    }
    routes.forEach((link,i)=>rise(link,.14+i*.072,.63+i*.072));
    rise(dish.querySelector('.navCaption'),.47,1);
    rise(dish.querySelector('.navAction'),.51,1);
    track(photo,[
      {transform:'scale(1.13)',opacity:0,offset:0},
      {transform:'scale(1.13)',opacity:0,offset:.24,easing:'cubic-bezier(.15,.7,.27,1)'},
      {transform:'scale(1)',opacity:1}
    ]);
  }
  function stop(){
    for(const a of tracks){a.onfinish=null;a.cancel()}
    tracks=[];
  }
  function expanded(on){
    toggle.setAttribute('aria-expanded',String(on));
    toggle.setAttribute('aria-label',on?'Navigatie sluiten':'Navigatie openen');
  }
  function opened(){
    phase='open';
    if(selected)close(selected);
  }
  function finish(){
    stop();
    const y=scrollY, done=complete;
    selected?.classList.remove('chosen');
    selected=complete=null;
    phase='closed';
    nav.inert=false;
    document.body.classList.remove('navOpen','navToPanel');
    for(const el of behind)el.inert=false;
    if(narrow.matches)focus(toggle);
    if(scrollY!==y)scrollTo({top:y,behavior:'instant'});
    done?.();
  }
  function open(){
    if(!narrow.matches||selected)return;
    const y=scrollY;
    if(phase==='closed'){
      // Stop ook een eventueel nog lopende camerabeweging.
      scrollTo({top:y,behavior:'instant'});
      tasting.dismiss();
      feature();
      const top=header.offsetHeight+1;
      for(const link of routes){
        const section=link.hash&&document.querySelector(link.hash)?.getBoundingClientRect();
        if(section&&section.top<=top&&section.bottom>top)link.setAttribute('aria-current','location');
        else link.removeAttribute('aria-current');
      }
      document.body.classList.add('navOpen');
      for(const el of behind)el.inert=true;
      sheet.scrollTop=0;
      if(!reduced.matches&&nav.animate)build();
    }
    phase='opening';
    nav.inert=false;
    brand.menu(true);
    expanded(true);
    focus(routes[0]);
    if(scrollY!==y)scrollTo({top:y,behavior:'instant'});
    if(!tracks.length)return opened();
    tracks[0].onfinish=opened;
    for(const a of tracks){a.playbackRate=1;a.play()}
  }
  function close(link=null){
    if(phase==='closed'||phase==='closing')return;
    if(link){
      selected=link;
      link.classList.add('chosen');
      // Bij een vroege tik eerst het oude scherm volledig afdekken.
      if(phase==='opening'&&tracks.length&&tracks[0].currentTime<duration*.72)return;
    }
    phase='closing';
    expanded(false);
    brand.menu(false);
    focus(toggle);
    nav.inert=true;
    if(selected){
      if(selected.matches('[data-panel],[data-detail]'))document.body.classList.add('navToPanel');
      complete=prepare(selected);
    }
    if(!tracks.length||reduced.matches||tracks[0].currentTime<=0)return finish();
    tracks[0].onfinish=finish;
    for(const a of tracks){a.playbackRate=-1.42;a.play()}
  }
  function reset(){
    if(phase==='closed')return;
    expanded(false);
    brand.menu(false);
    complete=null;
    finish();
  }

  narrow.addEventListener('change',()=>{
    if(narrow.matches||phase==='closed')return;
    if(selected&&!complete)complete=prepare(selected);
    expanded(false);brand.menu(false);finish();
  });
  reduced.addEventListener('change',()=>{
    if(!reduced.matches||phase==='closed')return;
    stop();
    if(phase==='closing')finish();else opened();
  });
  document.addEventListener('keydown',e=>{
    if(phase==='closed')return;
    if(e.key==='Escape'){
      e.preventDefault();
      if(phase!=='closing'){
        selected?.classList.remove('chosen');
        selected=null;
        close();
      }
    }
    if(e.key==='Tab'){
      const first=header.querySelector('.brand');
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();focus(toggle)}
      else if(!e.shiftKey&&document.activeElement===toggle){e.preventDefault();focus(first)}
    }
  });
  return {reset,handle(e,a){
    if(a===toggle){
      e.preventDefault();
      if(phase==='closed'||phase==='closing')open();else close();
      return true;
    }
    if(phase==='closed')return false;
    e.preventDefault();
    if(!selected&&a&&header.contains(a))close(a);
    return true;
  }};
};
