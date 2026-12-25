/* Vuurpost • scroll-world. Een scrollpositie voor beelden, productinformatie en bediening.
   Geen videodownload tenzij voor het gekozen formaat een reeks is ingesteld. */
window.createStory = function({products, icon, amount, openProduct, add, goMenu}) {
  const q = s=>document.querySelector('#story '+s);
  const el=document.getElementById('story'), stage=q('.stage'), images=q('.pictures'), copy=q('.copy');
  const portrait=matchMedia('(max-aspect-ratio: 4/5), (max-width: 700px) and (orientation:portrait)');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const photosOnly=()=>reduced.matches || navigator.connection?.saveData;
  // Tijdlijn uitgedrukt in schermhoogtes. De vier sides delen hun hoofdstuk met het vlees.
  const keyframes=[
    ['brisket',0,0,'Uren in de rook.','Bij jou op tafel.'],
    ['pork',1,1,'Pulled','Pork.'],
    ['mac',1,1.76,'Mac &','Cheese.'],
    ['beef',2,2.50,'Pulled','Beef.'],
    ['mash',2,3.26,'Mashed','Potatoes.'],
    ['chicken',3,4,'Pulled','Chicken.'],
    ['corn',3,4.76,'Gegrilde','maïs.'],
    ['ribs',4,5.50,'Spare','ribs.'],
    ['beans',4,6.26,'Baked','Beans.'],
    ['tomahawk',5,7,'Tomahawk.','']
  ].map(([id,ch,at,a,b],idx)=>({id,ch,at,a,b,idx,product:products.find(p=>p.id===id)}));
  const chapters=keyframes.filter(k=>k.product.category==='meat');
  const media=window.VP_FILMS||[]; // zes {clip,clipMobile,still,stillMobile} indien beschikbaar
  const sceneMap = new Map(), clipMap=new Map();
  const clamp=n=>Math.min(1,Math.max(0,n)), mix=t=>t*t*(3-2*t);
  let frame=0, stop=-1, height=0, width=0, loaded=false, penDown=false;
  const intro=copy.innerHTML;
  let pictureCache='';
  function init() {
    el.hidden=false;
    q('.stops').innerHTML=chapters.map(k=>'<button class="stop" aria-label="Naar '+k.product.name+'" data-jump="'+k.idx+'"><img alt="" src="'+k.product.image+'"><span>'+k.product.name+'</span></button>').join('');
    for(const node of q('.stops').children) node.onclick=()=>jump(+node.dataset.jump);
    q('.scrollHint').onclick=()=>jump(Math.min(keyframes.length-1,stop+1));
    for (let b of q('.arrows').querySelectorAll('button')){
      b.onclick=()=>jump(chapters[(keyframes[stop].ch + Number(b.dataset.step)+6)%6].idx);
    }
    const hotspot=q('.hotspot');
    let held;
    hotspot.addEventListener('pointerdown',()=>{held=stop;penDown=true});
    function release(){penDown=false;setTimeout(()=>{if(!penDown)held=null},100)}
    document.addEventListener('pointerup',release);
    document.addEventListener('pointercancel',release);
    q('.dishLabel').onclick=()=>openProduct(keyframes[held??stop].id);
    q('.spotAdd').onclick=()=>add(keyframes[held??stop].id);
    window.addEventListener('resize',()=>{if(innerWidth!==width||!matchMedia('(pointer:coarse)').matches) measure()});
    reduced.addEventListener('change',reset);
    portrait.addEventListener('change',reset);
    document.addEventListener('scroll',queue,{passive:true});
    loaded=true;measure();emberField();
  }
  function jump(idx){
    const y=el.offsetTop+keyframes[idx].at*height;
    // Keep every gesture interruptible, including repeated next/previous taps.
    scrollTo({top:y,behavior:photosOnly()||Math.abs(scrollY-y)>height*1.6?'instant':'smooth'});
  }
  function reset(){
    for(const entry of clipMap.values())entry.destroy();
    clipMap.clear();images.replaceChildren();sceneMap.clear();pictureCache='';
    measure();
  }
  function measure(){
    if(el.hidden) return;
    const prev=height, at=prev?scrollY/prev:0;
    height=stage.offsetHeight;
    width=innerWidth;
    el.style.height=Math.round(height*8.98)+'px';
    if(prev&&prev!==height&&at>0&&at<7.98)scrollTo(0,at*height);
    paint();
  }
  function photo(k) {
    if(sceneMap.has(k.idx)) return sceneMap.get(k.idx);
    const img=new Image();
    img.className='frame';img.alt='';
    img.decoding=k.idx?'async':'auto';
    if(!k.idx)img.fetchPriority='high';
    img.style.zIndex=k.idx+1;
    const native=media[k.ch];
    const poster=k.product.category==='side'?null:portrait.matches?native?.stillMobile:native?.still;
    img.src=poster||(portrait.matches?k.product.portrait:k.product.image);
    images.append(img);
    sceneMap.set(k.idx,img);
    return img;
  }
  function updateClips(ch,progress) {
    // De daadwerkelijke film heeft eigen cues per oriëntatie. Posters blijven zichtbaar tot de decoder beeld geeft.
    const url=k=>portrait.matches?media[k]?.clipMobile:media[k]?.clip;
    for(const [i,v] of clipMap) {
      if(photosOnly() || Math.abs(ch-i)>1) {v.destroy();clipMap.delete(i)}
      else v.el.style.visibility=i===ch?'visible':'hidden';
    }
    if(photosOnly()||!url(ch))return;
    for(const i of [ch,ch+1,ch-1]){
      if(!url(i)||clipMap.has(i))continue;
      let objectURL,dead=false,target=0;
      const ctrl=new AbortController(), v=document.createElement('video');
      v.playsInline=true;v.muted=true;v.preload='auto';v.className='frame film';v.style.visibility=i===ch?'visible':'hidden';
      function seek(t){target=t;if(!v.seeking&&v.readyState>=1&&v.duration&&Math.abs(v.currentTime-target*v.duration)>.015)v.currentTime=Math.max(0,Math.min(v.duration-.042,target*v.duration))}
      v.onloadedmetadata=()=>seek(target);v.onseeked=()=>seek(target);
      v.onloadeddata=()=>{seek(target);v.classList.add('ready')};
      v.onerror=()=>{v.classList.remove('ready')};
      const prime=()=>{v.play().then(()=>{v.pause();seek(target)}).catch(()=>{})};
      document.addEventListener('touchstart',prime,{passive:true,once:true,signal:ctrl.signal});
      images.append(v);
      fetch(url(i),{signal:ctrl.signal}).then(r=>{if(!r.ok)throw Error();return r.blob()}).then(b=>{if(!dead){objectURL=URL.createObjectURL(b);v.src=objectURL}}).catch(()=>{});
      clipMap.set(i,{el:v,seek,destroy(){dead=true;ctrl.abort();v.remove();if(objectURL)URL.revokeObjectURL(objectURL)}})
    }
    clipMap.get(ch).seek(progress);
  }
  function show(k) {
    const p=k.product;
    stop=k.idx;
    q('.meter strong').textContent=String(k.ch+1).padStart(2,'0');
    [...q('.stops').children].forEach((el,i)=>el.setAttribute('aria-current',String(i===k.ch)));
    stage.dataset.item=p.id;
    if(!k.idx){copy.innerHTML=intro}
    else {
      const first=p.category==='side'?'Bijgerecht':'Low & slow BBQ';
      const secondary=k.idx===9?'Stel je BBQ samen':'Alle gerechten';
      const pair=p.pair&&p.id!=='tomahawk'?'<button class="sideLink" data-detail="'+p.pair+'">Erbij · '+products.find(x=>x.id===p.pair).name+'</button>':'';
      copy.innerHTML='<div class="kicker"><b></b><span>'+first+'</span><em></em><span>'+p.weight+' g</span></div>'+
        '<h1 class="headline worn"><span>'+k.a+'</span><span>'+k.b+'</span></h1><p>'+p.description+'</p>'+
        '<div class="choices"><button class="btn mainCta" data-add="'+p.id+'">Toevoegen · '+VP.money(p.price)+' '+icon('plus')+'</button>'+
        '<a href="#bestellen" data-menu class="secondary">'+secondary+' '+icon('arrow-right')+'</a></div>'+pair;
    }
    q('.dishLabel span').textContent=p.name;
    q('.dishLabel small').textContent=p.weight+' g  ·  '+VP.money(p.price);
    q('.dishLabel').setAttribute('aria-label','Bekijk '+p.name+', '+p.weight+' gram, '+VP.money(p.price));
    q('.spotAdd').setAttribute('aria-label',p.name+' toevoegen');
    if(k.idx===9){q('.scrollHint').lastChild.textContent='Stel je BBQ samen';q('.scrollHint').onclick=goMenu}
    else {q('.scrollHint').lastChild.textContent='Scroll door het menu';q('.scrollHint').onclick=()=>jump(stop+1)}
  }
  function queue(){if(!frame&&!el.hidden)frame=requestAnimationFrame(paint)}
  function paint(){
    frame=0;if(!height||el.hidden||scrollY>height*9.15)return;
    const t=Math.max(0,scrollY/height);let i=0;
    while(i<9&&keyframes[i+1].at<=t)i++;
    const a=keyframes[i],b=keyframes[Math.min(9,i+1)];
    const pct=i===9?0:clamp((t-a.at)/(b.at-a.at));
    const s=photosOnly()?Number(pct>=.5):mix(clamp((pct-.32)/.36));
    const active=s<.5?a:b;
    if(stop!==active.idx)show(active);
    const only=s===1||s===0;
    const cache=only?'one'+active.id:'two'+a.id;
    if(pictureCache!==cache){
      pictureCache=cache;
      photo(active);if(!only){photo(a);photo(b)}
      for(const [key,im] of sceneMap){
        const off=only?key!==active.idx:key!==i&&key!==i+1;
        im.style.visibility=off?'hidden':'visible';
        if(!off){im.style.clipPath='none';im.style.opacity=1}
      }
      if(!navigator.connection?.saveData&&stop<9)photo(keyframes[stop+1]);
    }
    if(!only){
      const incoming=photo(b);
      // Expression of each transition follows the featured ingredient.
      const lead=133*s-17;
      const paths=[
        'polygon(0 0, '+(lead+14)+'% 0, '+(lead-12)+'% 100%, 0 100%)',
        'circle('+s*100+'% at 64% 50%)',
        'polygon(0 0,100% 0,100% '+(lead-8)+'%,65% '+(lead+4)+'%,54% '+lead+'%,28% '+(lead+7)+'%,0 '+(lead-4)+'%)',
        'circle('+s*99+'% at 55% 52%)',
        'ellipse('+s*97+'% '+s*95+'% at 80% 34%)',
        'polygon(0 100%,100% 100%,100% '+(110-lead)+'%,0 '+(87-lead)+'%)',
        'polygon('+(104-lead)+'% 0,100% 0,100% 100%,'+(88-lead)+'% 100%)',
        'ellipse('+s*99+'% '+s*95+'% at 65% 58%)',
        'polygon(0 0,'+(lead-9)+'% 0,'+(lead+10)+'% 100%,0 100%)'
      ];
      incoming.style.clipPath=paths[i];
      incoming.style.opacity=1;
    }
    // A full-size ink word travels between two settled product shots.
    const strength=photosOnly()?0:Math.sin(Math.PI*s);
    const out=s<.5?s:s-1;
    copy.style.transform='translate3d('+(-out*16)+'%,0,0)';
    const final=photosOnly()?Number(t>=7.4):mix(clamp((t-7.15)/.55));
    const visible=(1-clamp(strength**2*1.6))*(1-final);
    copy.style.opacity=visible;
    q('.hotspot').style.opacity=visible;
    copy.inert=q('.hotspot').inert=visible<.25;
    const finish=q('.finale');
    finish.style.visibility=final?'visible':'hidden';
    finish.style.setProperty('--reveal',final);
    finish.inert=final<.72;
    const word=q('.ink-word');
    if(word.textContent!==b.product.name)word.textContent=b.product.name;
    word.style.opacity=clamp((strength-.68)*3.2);
    word.style.transform='translate3d('+((.5-s)*70)+'%,-50%,0) rotate(-5deg)';
    const ch=chapters.reduce((v,k)=>t>=k.at?k.ch:v,0);
    if(media.length)updateClips(ch,clamp((t-chapters[ch].at)/((chapters[ch+1]?.at||7.46)-chapters[ch].at)));
    stage.style.setProperty('--ink-fill', (s*100).toFixed(2)+'%');
  }
  function emberField(){
    const canv=q('#embers'),ctx=canv.getContext('2d');if(!ctx)return;
    const flecks=Array.from({length:42},(_,i)=>({x:.32+Math.random()*.73,y:Math.random(),speed:.000025+Math.random()*.000065,r:.45+Math.random()**3*1.2,phase:Math.random()*6}));
    let last=0,id=0,seen=true;
    function draw(time){
      id=0;if(!seen||el.hidden||photosOnly()||document.hidden){ctx.clearRect(0,0,canv.width,canv.height);return}
      id=requestAnimationFrame(draw);if(time-last<35)return;
      const dt=Math.min(75,time-last);last=time;
      if(canv.width!==width||canv.height!==height){canv.width=width;canv.height=height}
      ctx.clearRect(0,0,width,height);
      ctx.shadowBlur=6;ctx.shadowColor='#ff4300';
      for(const p of flecks){
        p.y-=dt*p.speed;if(p.y<0)p.y=1;
        const x=p.x*width+Math.sin(time*.001+p.phase)*10;
        const y=p.y*height;
        ctx.globalAlpha=(.44+.32*Math.sin(p.phase+time*.002))*Math.sin(Math.PI*p.y);
        ctx.strokeStyle='#ff892d';ctx.lineWidth=p.r;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x-p.r,y+p.r*1.9);ctx.stroke();
      }
    }
    function run(){if(!id)id=requestAnimationFrame(draw)}
    new IntersectionObserver(([e])=>{seen=e.isIntersecting;run()}).observe(el);
    document.addEventListener('visibilitychange',run);reduced.addEventListener('change',run);run();
  }
  return {start(){if(!loaded)init();else{el.hidden=false;measure()}},hide(){el.hidden=true;for(const entry of clipMap.values())entry.destroy();clipMap.clear()}};
};
