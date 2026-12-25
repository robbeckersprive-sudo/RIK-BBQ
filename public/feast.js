/* De voorstellen staan los van de bestelling. Dezelfde tafel toont daarna de eigen box. */
window.createFeast=function({icon,brand,tasting}){
  const $=s=>document.querySelector(s), {products,money}=VP;
  const byId=new Map(products.map(p=>[p.id,p]));
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const preview=$('.boxPreview'), stage=$('.feastScene'), tray=$('#tray'), slip=$('.orderSlip');
  const edit=$('.editFeast[data-slip]'), action=$('.goCart'), pocket=$('.pocketBox'), shop=$('#bestellen');
  const menus=window.pitMenus;
  let index=0, guests=2, suggestion, showingSlip=false, start, travel=0;
  let viewingTips=false;
  const weight=g=>g<1000?g+' g':(g/1000).toLocaleString('nl-NL')+' kg';
  const describe=([p,n])=>(n>1?n+' × ':'')+p.name;

  // Middelpunt en breedte als percentages van het bakpapier.
  function placement(i,n){
    if(n===1)return [50,50,73];
    if(n===2)return [[30,28,58],[71,72,56]][i];
    if(n===3)return [[25,27,51],[75,26,50],[51,75,52]][i];
    if(n===4)return [[25,26,52],[76,26,51],[26,75,47],[75,75,48]][i];
    const rows=n<=6?2:n<=9?3:4, perRow=Math.ceil(n/rows);
    const row=Math.floor(i/perRow), count=Math.min(perRow,n-row*perRow);
    return [(i%perRow+.5)*100/count,(row+.5)*100/rows,99/Math.max(rows,count)];
  }
  function move(el,frames,duration=380,delay=0){
    if(!reduce.matches&&el.animate)el.animate(frames,{duration,delay,fill:'backwards',easing:'cubic-bezier(.2,.8,.24,1)'});
  }
  function pack(entries,idea){
    const old=new Map(Array.from(tray.children,b=>[b.dataset.plate,b]));
    const all=entries.map(([p,n],i)=>{
      let b=old.get(p.id);
      old.delete(p.id);
      const fresh=!b;
      if(fresh){
        b=document.createElement('button');
        b.type='button';
        b.dataset.plate=p.id;
        b.innerHTML='<img src="'+p.bowl+'" alt="" draggable="false"><b></b><span></span>';
        tray.append(b);
      }
      const [x,y,w]=placement(i,entries.length);
      const dx=((parseFloat(b.style.left)||x)-x)*tray.clientWidth/100;
      const dy=((parseFloat(b.style.top)||y)-y)*tray.clientHeight/100;
      const changed=b.dataset.qty!==String(n);
      b.style.left=x+'%';b.style.top=y+'%';b.style.width=w+'%';
      b.style.setProperty('--tilt',[-4,3,7,-4,4,-3][i%6]+'deg');
      b.dataset.qty=n;
      b.classList.toggle('labelLeft',x<32);b.classList.toggle('labelRight',x>68);
      b.querySelector('b').textContent='×'+n;
      b.querySelector('b').hidden=idea&&n===1;
      b.querySelector('span').textContent=describe([p,n])+' · '+money(p.price*n);
      b.setAttribute('aria-label',(idea?'Bekijk ':'Wijzig ')+n+' × '+p.name+', '+money(p.price*n));
      if(idea)b.dataset.detail=p.id;else delete b.dataset.detail;
      if(fresh||travel)move(b,[
        {translate:(travel?travel*95:4)+'px -32px',scale:.78,rotate:travel*12-8+'deg',opacity:0},
        {translate:'0px 2px',scale:1.04,rotate:'0deg',opacity:1,offset:.74},
        {translate:'0px 0px',scale:1,rotate:'0deg',opacity:1}
      ],445,i*46);
      else if(dx||dy)move(b,[{translate:dx+'px '+dy+'px'},{translate:'0px 0px'}]);
      else if(changed)move(b,[{scale:1},{scale:1.11,offset:.35},{scale:1}]);
      return b;
    });
    for(const b of old.values())b.remove();
    all.forEach((b,i)=>{if(tray.children[i]!==b)tray.insertBefore(b,tray.children[i]||null)});
    travel=0;
  }
  const list=$('#selections'), range=$('.slipRange');
  function showRange(){
    if(!showingSlip)return;
    range.hidden=list.scrollHeight<=list.clientHeight+1;
    if(range.hidden)return;
    const r=list.getBoundingClientRect();
    const rows=[...list.children],visible=rows.filter(el=>{
      const b=el.getBoundingClientRect();
      return b.top+b.height/2>=r.top&&b.top+b.height/2<=r.bottom;
    });
    const first=rows.indexOf(visible[0])+1, last=rows.indexOf(visible.at(-1))+1;
    const more=last<rows.length;
    range.dataset.next=more?last:0;
    range.setAttribute('aria-label',(more?'Volgende gerechten':'Terug naar het begin')+', '+rows.length+' gerechten');
    range.innerHTML=first+(first!==last?'–'+last:'')+' van '+rows.length+icon(more?'arrow-down':'arrow-up');
  }
  range.onclick=()=>{
    const row=list.children[Number(range.dataset.next)];
    if(row)list.scrollBy({top:row.getBoundingClientRect().top-list.getBoundingClientRect().top,behavior:reduce.matches?'instant':'smooth'});
  };
  list.addEventListener('scroll',showRange,{passive:true});
  new ResizeObserver(showRange).observe(list);
  function flip(open,id){
    const changed=showingSlip!==open;
    if(changed)tasting.dismiss();
    showingSlip=open;
    slip.hidden=!open;
    $('.unbox').inert=open;
    preview.classList.toggle('showReceipt',open);
    edit.setAttribute('aria-expanded',String(open));
    edit.querySelector('span').textContent=open?'Terug':'Wijzig';
    if(changed)move(open?slip:$('.unbox'),[
      {opacity:0,translate:'0 13px',scale:.95},{opacity:1,translate:'0 0',scale:1}
    ],280);
    if(open&&!id)list.scrollTop=0;
    if(id){
      const btn=slip.querySelector('[data-item="'+id+'"]');
      list.scrollTop+=btn.getBoundingClientRect().top-list.getBoundingClientRect().top-15;
      btn.focus({preventScroll:true});
      move(btn.closest('.entry'),[{backgroundColor:'#ff542e55'},{backgroundColor:'transparent'}],980);
    }
    showRange();
  }
  function update(cart,people){
    guests=people;
    const n=order.count();
    const idea=!n||viewingTips;
    suggestion=idea?menus[index].forGuests(guests):null;
    const entries=Object.entries(suggestion||cart).map(([id,n])=>[byId.get(id),n]);
    const grams=entries.reduce((t,[p,n])=>t+n*p.weight,0);
    const sum=entries.reduce((t,[p,n])=>t+n*p.price,0);
    const extra=idea&&n>0;
    if(idea&&showingSlip)flip(false);
    if(showingSlip)showRange();
    preview.classList.toggle('suggestion',idea);
    $('.recipeArrows').hidden=!idea;
    edit.hidden=idea;
    $('.recipeNumber').hidden=!idea||extra;
    $('.backBox').hidden=!extra;
    $('.pitTips').hidden=idea;
    $('.recipeNumber').textContent='0'+(index+1)+' / 0'+menus.length;
    $('#amount').textContent=idea?(extra?'Extra menu · '+(index+1)+' / 3':'Tip van de pitmaster'):n+(n===1?' portie':' porties')+'  ·  '+weight(grams);
    $('#mixName').textContent=idea?menus[index].name:'Jouw BBQ-box';
    $('.recipeContents').textContent=idea?entries.map(describe).join(' · '):
      (entries.length<=4?entries.map(describe).join(' · '):entries.slice(0,3).map(describe).join(' · ')+' en '+(entries.length-3)+' meer');
    $('.slipWeight').textContent='Totaal '+weight(grams)+' · '+money(sum);
    $('.perGuest').textContent=money(sum/guests)+' p.p. excl. bezorging';
    $('.goCart span').textContent=extra?'Menu toevoegen':idea?'Kies dit menu':'Bekijk je box';
    $('.goCart b').textContent=(extra?'+ ':'')+money(sum);
    if(idea)delete action.dataset.panel;else action.dataset.panel='cart';
    pack(entries,idea);
    const mini=Object.keys(n?cart:suggestion).slice(-3).map(id=>'<img alt="" src="'+byId.get(id).bowl+'">').join('');
    pocket.innerHTML='<i>'+mini+'</i><span>'+(!n?'Tip van de pitmaster':n+(n===1?' portie':' porties'))+'<strong>'+
      (!n?'Bekijk het voorstel':money(order.total()))+'</strong></span>'+icon('arrow-up');
    pocket.setAttribute('aria-label',n?'Naar jouw BBQ-box, '+money(order.total()):'Terug naar het voorstel');
    $('.mobileBox .btn').hidden=!n;
    shop.classList.toggle('hasBox',!!n);
    $('.shopHead .deliveryLine').textContent=idea?'Sleep je favorieten naar de box of kies de tip van de pitmaster.':'Sleep een gerecht naar je box of voeg een portie toe met de plus.';
  }

  function browse(dir){
    if(!suggestion)return;
    travel=dir;
    index=(index+dir+menus.length)%menus.length;
    update(order.cart(),guests);
  }
  function jump(node,focus){
    tasting.dismiss();
    focus?.focus({preventScroll:true});
    const edge=$('#topnav').offsetHeight+12;
    scrollTo({top:scrollY+node.getBoundingClientRect().top-edge,behavior:reduce.matches?'instant':'smooth'});
  }
  // De tik op een voorstel mag de nieuwe knop voor afrekenen niet activeren.
  action.addEventListener('click',e=>{
    if(!suggestion)return;
    e.stopPropagation();
    const before=order.cart(),after={...before};
    for(const [id,n] of Object.entries(suggestion)){
      after[id]=(before[id]||0)+n;
      if(after[id]>byId.get(id).stock)return tasting.limit(byId.get(id));
    }
    if(order.replaceIf(before,after)){
      brand.add();
      move($('.seal'),[{scale:1.9,rotate:'-19deg',opacity:0},{scale:.92,rotate:'0deg',opacity:1,offset:.7},{scale:1,opacity:1}],410);
      tasting.offerReceipt(menus[index].name,before,after);
    }
  });
  window.addEventListener('cartchange',()=>{viewingTips=false});
  $('#dishes').addEventListener('servestart',()=>{
    if(viewingTips){viewingTips=false;update(order.cart(),guests)}
    if(showingSlip)flip(false);
  });
  for(const button of shop.querySelectorAll('[data-tips]'))button.onclick=()=>{
    tasting.dismiss();
    viewingTips=!viewingTips;
    travel=viewingTips?1:-1;
    update(order.cart(),guests);
    (viewingTips?$('.recipeArrows button'):edit).focus({preventScroll:true});
  };
  preview.addEventListener('click',e=>{
    const b=e.target.closest('button');
    if(!b)return;
    if(b.dataset.mix)browse(Number(b.dataset.mix));
    else if(b.hasAttribute('data-slip')){
      flip(!showingSlip);
      (showingSlip?$('.slipHead [data-slip]'):edit).focus({preventScroll:true});
    }
    else if(b.dataset.plate&&!suggestion)flip(true,b.dataset.plate);
  });
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||!showingSlip||$('dialog[open],body.navOpen')||e.target.closest('.toast'))return;
    if(preview.contains(e.target)||e.target===document.body){
      flip(false);
      edit.focus({preventScroll:true});
    }
  });
  stage.addEventListener('touchstart',e=>{
    start=suggestion&&e.touches.length===1?e.touches[0]:null;
  },{passive:true});
  // Voorkom dat een horizontale veeg uitloopt als browsergebaar en de
  // eerstvolgende tik opvangt. Verticaal scrollen en zoomen blijven vrij.
  stage.addEventListener('touchmove',e=>{
    if(!start||e.touches.length!==1){start=null;return}
    const dx=Math.abs(e.touches[0].clientX-start.clientX),dy=Math.abs(e.touches[0].clientY-start.clientY);
    if(dx>6&&dx>dy*1.45&&e.cancelable)e.preventDefault();
  },{passive:false});
  stage.addEventListener('touchend',e=>{
    if(!start||!suggestion)return;
    const dx=e.changedTouches[0].clientX-start.clientX,dy=e.changedTouches[0].clientY-start.clientY;
    if(Math.abs(dx)>44&&Math.abs(dx)>Math.abs(dy)*1.45){
      browse(dx<0?1:-1);
    }
    start=null;
  },{passive:true});
  stage.addEventListener('touchcancel',()=>{start=null});
  pocket.onclick=()=>{
    if(viewingTips){viewingTips=false;update(order.cart(),guests)}
    jump($('.shopHead'),suggestion?$('.recipeArrows button'):edit);
  };
  $('[data-pick-own]').onclick=()=>{
    const chosen=$('.filters [aria-pressed=true]');
    jump($('.leftShop'),chosen);
  };
  return {update};
};
