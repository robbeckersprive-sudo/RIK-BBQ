/* De miniaturen, porties en ontvangstmelding delen dezelfde box. */
window.createTasting=function(icon){
  const $=s=>document.querySelector(s);
  const {products,money}=VP, items=new Map(products.map(p=>[p.id,p]));
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const toast=$('.toast'), counter=$('#counter');
  const line=$('.stops'), strip=$('.railWindow'), label=$('.railPreview');
  const spot=$('.spotAdd');
  let buttons=[], current=null, last=null, timer, flight, pointer=false;

  function reveal(index,instant=false){
    const button=buttons[index];
    if(!button||pointer||strip.scrollWidth<=strip.clientWidth)return;
    const width=line.offsetWidth/buttons.length;
    const slots=Math.round(strip.clientWidth/width);
    const left=(index-Math.floor((slots-1)/2))*width;
    strip.scrollTo({left,behavior:instant||motion.matches?'instant':'smooth'});
  }
  function preview(button){
    const p=items.get(button.dataset.id);
    const b=button.getBoundingClientRect(), rail=label.parentElement.getBoundingClientRect();
    const x=b.left+b.width/2-rail.left;
    label.innerHTML='<strong>'+p.name+'</strong> <b>·</b> '+money(p.price);
    label.style.left=Math.max(86,Math.min(rail.width-86,x))+'px';
    label.classList.add('peek');
  }
  function clear(){label.classList.remove('peek')}
  function rail(chapters,choose){
    line.innerHTML=chapters.map(({product:p,idx})=>
      '<button class="stop" type="button" data-jump="'+idx+'" data-id="'+p.id+'">'+
      '<i class="sample"><img src="'+p.bowl+'" alt="" draggable="false" decoding="async" fetchpriority="low"></i>'+
      '<b aria-hidden="true"></b></button>').join('');
    buttons=Array.from(line.children);
    buttons.forEach((b,index)=>{
      b.onclick=()=>{clear();choose(index)};
      b.onpointerenter=e=>{if(e.pointerType==='mouse')preview(b)};
      b.onpointerleave=clear;
      b.onfocus=()=>{if(b.matches(':focus-visible'))preview(b)};
      b.onblur=clear;
      b.onkeydown=e=>{
        const key=e.key;
        if(key==='Escape'){clear();return}
        if(!['ArrowLeft','ArrowRight','Home','End'].includes(key))return;
        e.preventDefault();
        const i=key==='Home'?0:key==='End'?buttons.length-1:
          (index+(key==='ArrowLeft'?-1:1)+buttons.length)%buttons.length;
        buttons[i].focus({preventScroll:true});
        reveal(i,true);preview(buttons[i]);
      };
    });
    strip.addEventListener('pointerdown',()=>{pointer=true},{passive:true});
    for(const type of ['pointerup','pointercancel'])window.addEventListener(type,()=>{pointer=false},{passive:true});
    strip.addEventListener('scroll',()=>{
      const focused=document.activeElement;
      if(line.contains(focused)&&focused.matches(':focus-visible'))preview(focused);
      else clear();
    },{passive:true});
    window.addEventListener('resize',clear);
    sync();
  }

  function adjust(p,dir){
    return '<button class="pickStep" data-adjust="'+dir+'" data-id="'+p.id+'" aria-label="'+
      (dir<0?'Minder ':'Meer ')+p.name+'">'+icon(dir<0?'minus':'plus')+'</button>';
  }
  function picker(p){
    if(!p.stock)return '<strong>Uitverkocht</strong>';
    return '<div class="dishPick" data-pick="'+p.id+'">'+adjust(p,-1)+'<b></b>'+
      '<button class="plusBtn" aria-label="'+p.name+' toevoegen" data-add="'+p.id+'">'+icon('plus')+'</button></div>';
  }
  function scene(p){
    current=p;
    const cta=$('.copy .mainCta');
    cta.insertAdjacentHTML('afterend','<div class="heroPick" hidden>'+adjust(p,-1)+
      '<button data-panel="cart" class="pickTotal"></button>'+adjust(p,1)+'</div>');
    syncScene(order.cart()[p.id]||0);
  }
  function syncScene(qty){
    if(!current)return;
    const cta=$('.copy .mainCta'), group=$('.heroPick');
    const active=document.activeElement, focused=group.contains(active)||active===cta;
    const pending=qty>=current.stock;
      if(cta.dataset.add){
        cta.disabled=!current.stock;
        if(!current.stock)cta.textContent='Uitverkocht';
      }
    cta.hidden=!!qty;
    group.hidden=!qty;
    spot.disabled=pending;
    spot.setAttribute('aria-label',pending?'Maximum voor '+current.name+' bereikt':current.name+' toevoegen');
    if(qty){
      const total=group.querySelector('.pickTotal');
      total.innerHTML='<b>'+qty+' in je box</b><small>'+money(current.price*qty)+'</small>';
      total.setAttribute('aria-label','Bekijk je box, '+qty+' × '+current.name+', '+money(current.price*qty));
      group.lastElementChild.disabled=pending;
      group.firstElementChild.setAttribute('aria-label',(qty===1?'Verwijder ':'Minder ')+current.name);
    }
    if(focused&&(!qty||active===cta||active.disabled))
      (qty?group.querySelector('.pickTotal'):cta).focus({preventScroll:true});
  }
  function sync(){
    const cart=order.cart();
    if(current)syncScene(cart[current.id]||0);
    for(const b of buttons){
      const p=items.get(b.dataset.id), n=cart[p.id]||0;
      if(b.dataset.count===String(n)&&b.dataset.price===String(p.price))continue;
      b.dataset.price=p.price;
      b.dataset.count=n;
      b.querySelector('b').textContent=n||'';
      b.setAttribute('aria-label','Naar '+p.name+', '+money(p.price)+(n?', '+n+' in je box':''));
    }
    for(const group of document.querySelectorAll('.dishPick')){
      const p=items.get(group.dataset.pick), n=cart[p.id]||0;
      const minus=group.firstElementChild, plus=group.lastElementChild;
      const active=document.activeElement;
      group.dataset.count=n;
      group.closest('.dishCard').classList.toggle('picked',!!n);
      group.querySelector('b').textContent=n||'';
      minus.setAttribute('aria-label',(n===1?'Verwijder ':'Minder ')+p.name);
      plus.setAttribute('aria-label',p.name+' toevoegen'+(n?', nu '+n+' in je box':''));
      plus.disabled=n>=p.stock;
      if(active===minus&&!n)plus.focus({preventScroll:true});
      if(active===plus&&plus.disabled)minus.focus({preventScroll:true});
    }
  }

  // De foto reist alleen visueel. Aantallen en prijzen kloppen al bij de tik.
  function animateDish(p,rect){
    if(motion.matches||!rect||!rect.width||!Element.prototype.animate)return;
    flight?.cancel();
    const photo=document.querySelector('#tray [data-plate="'+p.id+'"]');
    const dest=[photo,document.querySelector('.pocketBox'),counter].find(node=>{
      if(!node||!node.offsetWidth||node.closest('[inert]'))return false;
      const b=node.getBoundingClientRect();
      return b.top>=0&&b.bottom<=innerHeight;
    })||counter;
    const end=dest.getBoundingClientRect();
    const chip=new Image();
    chip.className='flyingDish';chip.src=p.bowl;chip.alt='';
    document.body.append(chip);
    const x=rect.left+rect.width/2, y=rect.top+rect.height/2;
    const dx=end.left+end.width/2-x, dy=end.top+end.height/2-y;
    chip.style.left=x+'px';chip.style.top=y+'px';
    const pose=(u,s,angle,lift=0)=>'translate(-50%,-50%) translate('+dx*u+'px,'+(dy*u-lift)+'px) scale('+s+') rotate('+angle+'deg)';
    flight=chip.animate([
      {transform:pose(0,.35,-12),opacity:0},
      {transform:pose(.09,1,-7,26),opacity:1,offset:.20},
      {transform:pose(.55,.79,7,Math.min(y*.32,105)),opacity:1,offset:.6},
      {transform:pose(1,.13,18),opacity:.2}
    ],{duration:540,easing:'cubic-bezier(.27,.12,.33,1)'});
    flight.oncancel=()=>chip.remove();
    flight.onfinish=()=>{
      chip.remove();
      const target=dest.querySelector('img')||counter;
      target.animate([{scale:1},{scale:1.13},{scale:1}],{duration:310});
    };
  }
  function dismiss(){
    clearTimeout(timer);
    toast.classList.remove('show');
    toast.inert=true;
    last=null;
  }
  function expire(){
    clearTimeout(timer);
    timer=setTimeout(()=>{if(!toast.contains(document.activeElement))dismiss()},toast.querySelector('button')?4200:1450);
  }
  toast.onpointerenter=e=>{if(e.pointerType==='mouse')clearTimeout(timer)};
  toast.onpointerleave=expire;
  toast.onfocusin=()=>clearTimeout(timer);
  toast.onfocusout=expire;
  toast.onkeydown=e=>{if(e.key==='Escape'){dismiss();$('.cartOpen').focus({preventScroll:true})}};
  function announce(html){
    toast.innerHTML=html;toast.inert=false;
    toast.classList.add('show');
    expire();
  }
  function receipt(p,before,after,rect){
    last={id:p.id,before,after};
    if(after>before)animateDish(p,rect);
    const delta=after-before, signal=delta>0?'toegevoegd':after?'· nog '+after+' in je box':'verwijderd';
    const quantity=Math.abs(delta);
    announce('<button class="receipt" data-panel="cart">'+
      '<img src="'+p.bowl+'" alt=""><span><strong>'+(quantity>1?quantity+' × ':'')+p.name+' '+signal+'</strong>'+
      '<small>Bekijk box · '+money(order.total())+' '+icon('arrow-right')+'</small></span></button>'+
      '<button data-undo aria-label="Laatste wijziging ongedaan maken"><svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M8 4 3 9l5 5M3 9h11a6 6 0 1 1 0 12h-2"/></svg>Herstel</button>');
  }
  function offerReceipt(name,before,after){
    last={before,after};
    announce('<button class="receipt" data-panel="cart"><span><strong>'+name+' toegevoegd</strong>'+
      '<small>Bekijk box · '+money(order.total())+' '+icon('arrow-right')+'</small></span></button>'+
      '<button data-undo>Herstel</button>');
  }
  function undo(){
    if(!last)return;
    const {id,before,after}=last;
    if(id?(order.cart()[id]||0)===after&&order.set(id,before):order.replaceIf(after,before)){
      announce('Wijziging ongedaan gemaakt.');
      $('.cartOpen').focus({preventScroll:true});
    }else dismiss();
  }
  function message(text){
    dismiss();
    toast.textContent=text;
    toast.inert=false;
    toast.classList.add('show');
    expire();
  }
  function limit(p){message(p.stock?'Maximaal '+p.stock+' porties '+p.name+' per box.':p.name+' is uitverkocht. Je box is ongewijzigd.')}
  return {rail,reveal,picker,scene,sync,dismiss,receipt,offerReceipt,undo,limit,message};
};
