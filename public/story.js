/* Vuurpost • scroll-world. Een scrollpositie voor beelden, productinformatie en bediening.
   Geen videodownload tenzij voor het gekozen formaat een reeks is ingesteld. */
window.createStory = function({products, icon, amount, openProduct, add, goMenu}) {
  const q = s=>document.querySelector('#story '+s);
  const el=document.getElementById('story'), stage=q('.stage'), images=q('.pictures'), copy=q('.copy');
  const portrait=matchMedia('(max-aspect-ratio: 4/5), (max-width: 700px) and (orientation:portrait)');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let saveData=Boolean(navigator.connection?.saveData);
  const photosOnly=()=>reduced.matches||saveData;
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
  const media=window.VP_FILMS||[]; // De zes openingsbeelden blijven beschikbaar als de film niet kan laden.
  const sceneMap=new Map();
  const end=7.98;
  const positions=[...keyframes.map(k=>k.at),end];
  // Schuif de lage kommen uit de schaduw van de mobiele besteltekst.
  const portraitLift=[0,.13,0,.16,0,0,.05,.015,.025,0,.19];
  let movie;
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
    navigator.connection?.addEventListener?.('change',()=>{
      if(saveData!==Boolean(navigator.connection.saveData)){
        saveData=Boolean(navigator.connection.saveData);reset();
      }
    });
    document.addEventListener('scroll',queue,{passive:true});
    loaded=true;measure();emberField();
  }
  function jump(idx){
    const y=el.offsetTop+keyframes[idx].at*height;
    // Keep every gesture interruptible, including repeated next/previous taps.
    scrollTo({top:y,behavior:photosOnly()||Math.abs(scrollY-y)>height*1.6?'instant':'smooth'});
  }
  function reset(){
    movie?.destroy();movie=undefined;
    images.replaceChildren();sceneMap.clear();pictureCache='';
    measure();
  }
  function measure(){
    if(el.hidden) return;
    const prev=height, at=prev?scrollY/prev:0;
    height=stage.offsetHeight;
    width=innerWidth;
    el.style.height=Math.round(height*(end+1))+'px';
    if(prev&&prev!==height&&at>0&&at<end)scrollTo(0,at*height);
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
    const poster=photosOnly()||k.product.category==='side'?null:portrait.matches?native?.stillMobile:native?.still;
    img.src=poster||(portrait.matches?k.product.portrait:k.product.image);
    images.append(img);
    sceneMap.set(k.idx,img);
    return img;
  }
  // Eén tijdlijn voor alle hoofdstukken. Dezelfde snelheid links en rechts van
  // elk ijkpunt voorkomt haperingen wanneer twee shots verschillend lang zijn.
  function timeline(cues) {
    const speeds=keyframes.map((k,i)=>(cues[i+1]-cues[i])/(positions[i+1]-k.at));
    const tangent=cues.map((_,i)=>{
      if(!i)return speeds[0];
      if(i===speeds.length)return speeds[i-1];
      return 2/(1/speeds[i-1]+1/speeds[i]);
    });
    return (i,t)=>{
      const span=positions[i+1]-positions[i];
      const x=clamp((t-positions[i])/span);
      return cues[i]+mix(x)*(cues[i+1]-cues[i])+
        x*(1-x)*span*((1-x)*tangent[i]-x*tangent[i+1]);
    };
  }
  function createMovie(asset) {
    const {url,cues}=asset;
    if(!url||!Array.isArray(cues)||cues.length!==positions.length||
       !cues.every((c,i)=>Number.isFinite(c)&&c>=0&&c<=1&&(!i||c>cues[i-1])))return null;
    const timeAt=timeline(cues);
    const v=document.createElement('video');
    const ctrl=new AbortController();
    const fps=24; // Beide webfilms hebben een vaste beeldfrequentie.
    let target=0, requested=0, dead=false, ready=false, timeout;
    v.playsInline=true;v.muted=true;v.defaultMuted=true;v.preload='auto';
    v.disablePictureInPicture=true;v.className='frame film';
    function reveal(value) {
      if(ready===value)return;
      ready=value;
      v.classList.toggle('ready',ready);
      stage.classList.toggle('playingFilm',ready);
      if(!ready)queue();
    }
    // Houd hooguit één zoekopdracht tegelijk actief. Gebruik na het decoderen
    // direct de nieuwste scrollpositie, ook als de richting intussen omkeert.
    function sync(){
      if(dead||v.seeking||!v.readyState||!Number.isFinite(v.duration)||v.duration<=0)return;
      clearTimeout(timeout);
      const next=Math.floor(Math.min(target*v.duration*fps,v.duration*fps-.5));
      // Ook na een trage start hoeft de bezoeker niet stil te staan voordat
      // het eerste bruikbare videobeeld de foto's kan vervangen.
      if(v.readyState>=2&&Math.abs(next-requested)<v.duration*fps*.02)reveal(true);
      if(next!==requested){
        requested=next;
        timeout=setTimeout(()=>{if(v.seeking||v.readyState<2)reveal(false)},450);
        v.currentTime=next?(next+.5)/fps:0;
      }
    }
    v.onloadedmetadata=v.onloadeddata=v.onseeked=v.oncanplay=sync;
    function destroy(){
      if(dead)return;
      dead=true;ctrl.abort();clearTimeout(timeout);
      reveal(false);v.pause();v.removeAttribute('src');v.load();v.remove();
    }
    v.onerror=destroy;
    // Sommige telefoons beginnen pas bij de eerste aanraking met decoderen.
    document.addEventListener('touchstart',()=>{
      if(ready||v.readyState>=2)return;
      v.play().then(()=>{v.pause();requested=-1;sync()}).catch(()=>{});
    },{passive:true,once:true,signal:ctrl.signal});
    images.append(v);
    v.src=url; // Met faststart en byte ranges kan het eerste beeld direct laden.
    return {destroy,seek(i,t){target=timeAt(i,t);sync();return ready}};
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
  function paintPhotos(i,a,b,s,active){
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
      if(!saveData&&stop<9)photo(keyframes[stop+1]);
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
    if(movie===undefined){
      const asset=window.VP_MOVIE?.[portrait.matches?'mobiel':'desktop'];
      movie=!photosOnly()&&asset?createMovie(asset):null;
    }
    if(!movie?.seek(i,t))paintPhotos(i,a,b,s,active);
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
    if(portrait.matches){
      const progress=i===9?(t-7.49)/.49:pct;
      const lift=portraitLift[i]+(portraitLift[i+1]-portraitLift[i])*mix(clamp(progress));
      images.style.setProperty('--lift',(-100*lift).toFixed(3)+'%');
    }
    finish.style.visibility=final?'visible':'hidden';
    finish.style.setProperty('--reveal',final);
    finish.style.setProperty('--packed',mix(clamp((t-7.69)/.27)));
    finish.inert=final<.72;
    const word=q('.ink-word');
    if(word.textContent!==b.product.name)word.textContent=b.product.name;
    word.style.opacity=clamp((strength-.68)*3.2);
    word.style.transform='translate3d('+((.5-s)*70)+'%,-50%,0) rotate(-5deg)';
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
  return {start(){if(!loaded)init();else{el.hidden=false;measure()}},hide(){el.hidden=true;movie?.destroy();movie=undefined}};
};
