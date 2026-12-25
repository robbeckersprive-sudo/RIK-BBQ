/* Eén logo op de tijdlijn van de film, met afzonderlijke instanties in de dialoogvensters. */
window.createIdentity = function(node) {
  const Mark = window.RookgoedMark;
  const label = node.parentElement;
  const product = document.querySelector('#product');
  let intro=true, routeMenu=false, navOpen=false, productMark, drawerMark, headline;
  let previous='', lastT=-1, lastMotion=0, compact=0, productId='brisket', lastView='';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const base = new Mark(node, {onFrame:({compact:p,state,progress})=>{
    const mode = p>.985 ? 'small' : p<.018 && (state!=='open'||progress>.68) ? 'full' : 'morph';
    if (label.dataset.mark!==mode) label.dataset.mark=mode;
  }});
  base.play('open');

  // Houd de berekening synchroon met de gedempte spelerpositie, ook achteruit.
  // Een kort productaccent mag doorlopen terwijl de naam nog inschuift.
  function track(t,id,final,motion){
    if (routeMenu || navOpen || (lastT===t && lastMotion===motion && previous===id)) return;
    lastT=t;
    lastMotion=motion;
    productId=id;
    const x=Math.min(1,Math.max(0,(t-.03)/.80));
    // Bij afremmen eindigt de transformatie op een leesbaar woordmerk of r.
    // Deze menging gebruikt de bestaande uitloop van de film, ook in achteruit.
    const scrollForm=x*x*(3-2*x)*(1-final);
    const restingForm=id==='brisket'||final>=.5?0:1;
    compact=restingForm+(scrollForm-restingForm)*motion;
    const changed=id!==previous;
    if(changed){
      headline?.destroy();
      const point=document.querySelector('#story .headline .ember-end');
      headline=new Mark(point);
      point.style.background='none';
      point.querySelector('svg').setAttribute('viewBox','830 54 47 47');
      headline.el.letters.style.display='none';
      headline.play('product',{product:id});
    }
    previous=id;
    if(intro && t===0) return;
    intro=false;
    if(changed && final<.7 && !(base.state==='add'&&base.frame)){
      base.current=compact;
      base.play('product',{product:id,compact:compact>.5});
    }
    // Bij continue beweging is de film leidend. Het producteffect wijzigt alleen de punt.
    base.follow(compact);
  }
  function restore(){
    if(routeMenu){base.play('home');return}
    if(compact>.985)base.play('scroll');
    else if(compact<.018)base.play('home');
    else base.scroll(compact);
  }
  function route(menu){
    const changed=menu!==routeMenu;
    routeMenu=menu;
    if(menu){intro=false;base.play('menu')}
    else if(changed){lastT=-1;previous='';intro=true;base.play('open')}
  }
  function menu(open){
    navOpen=open;
    if(open)base.play('menu');else restore();
  }
  function detail(id){
    productMark?.destroy();
    productMark=new Mark(product.querySelector('[data-detail-brand]'));
    productMark.play('product',{product:id});
  }
  product.addEventListener('close',()=>{productMark?.destroy();productMark=null});
  label.addEventListener('pointerenter',ev=>{
    if(ev.pointerType!=='mouse'||base.frame||reduced.matches||navOpen)return;
    if(!routeMenu && compact>.985)base.play('product',{product:productId,compact:true});
    else if(routeMenu||compact<.018)base.play('home');
  });
  window.addEventListener('rookpanel',e=>{
    const view=e.detail.view, el=document.querySelector('[data-drawer-brand]');
    if(view==='closed'||!el){drawerMark?.destroy();drawerMark=null;lastView='';return}
    const prior=drawerMark?.current;
    if(drawerMark?.host!==el){
      drawerMark?.destroy();
      drawerMark=new Mark(el);
      if(prior!=null)drawerMark.scroll(prior);
    }
    if(view==='cart')drawerMark.play('cart',{count:window.order.count()});
    else if(view==='checkout'||view==='review')drawerMark.play('checkout');
    else if(view==='ready')drawerMark.play('done');
    else if(view!==lastView)drawerMark.play('menu');
    lastView=view;
  });
  return {track,route,menu,detail,add(){
    if(base.state==='scroll'&&base.frame)base.scroll(compact);
    base.play('add');
    if(!routeMenu && !label.closest('header').classList.contains('docked'))headline?.play('add');
  }};
};
