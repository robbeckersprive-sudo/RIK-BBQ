/* rookgoed. • scroll-world. Een scrollpositie voor beelden, productinformatie en bediening.
   Geen videodownload tenzij voor het gekozen formaat een reeks is ingesteld. */
window.createStory = function({products, icon, openProduct, add, goMenu, brand, tasting}) {
  const q = s=>document.querySelector('#story '+s);
  const el=document.getElementById('story'), stage=q('.stage'), images=q('.pictures'), copy=q('.copy');
  const hotspot=q('.hotspot'), finish=q('.finale'), word=q('.ink-word'), embers=q('#embers');
  const stops=q('.stops'), progress=document.createElement('i');
  const touch=matchMedia('(pointer:coarse)');
  const portrait=matchMedia('(max-aspect-ratio: 4/5), (max-width: 700px) and (orientation:portrait)');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let saveData=Boolean(navigator.connection?.saveData);
  const photosOnly=()=>reduced.matches||saveData;
  // Tijdlijn uitgedrukt in schermhoogtes. De vier sides delen hun hoofdstuk met het vlees.
  const keyframes=[
    ['brisket',0,0,'Geduld','proef je.'],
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
  const chapters=keyframes;
  const media=window.VP_FILMS||[]; // De zes openingsbeelden blijven beschikbaar als de film niet kan laden.
  const sceneMap=new Map();
  const end=7.98;
  const positions=[...keyframes.map(k=>k.at),end];
  // Schuif de lage kommen uit de schaduw van de mobiele besteltekst.
  const portraitLift=[0,.13,0,.16,0,0,.05,.015,.025,0,.19];
  let movie;
  const clamp=n=>Math.min(1,Math.max(0,n)), mix=t=>t*t*(3-2*t);
  let frame=0, stop=-1, height=0, width=0, loaded=false, penDown=false;
  let position=0, lead=0, lastTime=0, energy=0, targetChapter=null;
  const intro=copy.innerHTML;
  let pictureCache='', coalVisible=false;
  function init() {
    el.hidden=false;
    tasting.rail(chapters,idx=>{
      if(stop===idx&&targetChapter===null&&!copy.inert&&Math.abs(position-keyframes[idx].at)<.12)openProduct(keyframes[idx].id,stops.children[idx]);
      else jump(idx);
    });
    progress.className='scrollProgress';
    progress.setAttribute('aria-hidden','true');
    stops.append(progress);
    q('.scrollHint').onclick=()=>jump(Math.min(keyframes.length-1,stop+1));
    for (let b of q('.arrows').querySelectorAll('button')){
      b.onclick=()=>jump(chapters[((targetChapter??keyframes[stop].idx)+Number(b.dataset.step)+chapters.length)%chapters.length].idx);
    }
    let held;
    hotspot.addEventListener('pointerdown',()=>{held=stop;penDown=true});
    function release(){penDown=false;setTimeout(()=>{if(!penDown)held=null},100)}
    document.addEventListener('pointerup',release);
    document.addEventListener('pointercancel',release);
    q('.dishLabel').onclick=e=>openProduct(keyframes[held??stop].id,e.currentTarget);
    q('.spotAdd').onclick=e=>add(keyframes[held??stop].id,1,e.currentTarget);
    window.addEventListener('resize',()=>{if(innerWidth!==width||!touch.matches) measure()});
    reduced.addEventListener('change',reset);
    portrait.addEventListener('change',reset);
    navigator.connection?.addEventListener?.('change',()=>{
      if(saveData!==Boolean(navigator.connection.saveData)){
        saveData=Boolean(navigator.connection.saveData);reset();
      }
    });
    document.addEventListener('scroll',queue,{passive:true});
    const interrupt=e=>{if(!e.target.closest?.('.arrows'))targetChapter=null};
    for(const event of ['wheel','touchstart','keydown'])window.addEventListener(event,interrupt,{passive:true});
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden)cancel();else if(!el.hidden)measure();
    });
    loaded=true;measure();emberField();
  }
  function jump(idx){
    const y=el.offsetTop+keyframes[idx].at*height;
    targetChapter=keyframes[idx].idx;
    tasting.reveal(idx);
    scrollTo({top:y,behavior:photosOnly()?'instant':'smooth'});
    queue();
  }
  function cancel(){
    cancelAnimationFrame(frame);
    frame=lastTime=energy=0;
    targetChapter=null;
  }
  function reset(){
    movie?.destroy();movie=undefined;
    images.replaceChildren();sceneMap.clear();pictureCache='';
    measure();
  }
  function measure(){
    if(el.hidden) return;
    const jumpTo=targetChapter;
    cancel();
    const prev=height, at=prev?scrollY/prev:0;
    height=stage.offsetHeight;
    width=innerWidth;
    el.style.height=Math.round(height*(end+1))+'px';
    if(jumpTo!==null)scrollTo({top:keyframes[jumpTo].at*height,behavior:'instant'});
    else if(prev&&prev!==height&&at>0&&at<=end+.001)scrollTo(0,at*height);
    position=lead=Math.min(end,Math.max(0,scrollY/height));
    paint(position);
    tasting.reveal(stop,true);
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
    // Rustiger bij het gerecht, met meer vaart tussen twee gerechten.
    // Naast elkaar liggende delen delen dezelfde raaklijn, ook achteruit.
    const tangent=cues.map((_,i)=>{
      if(!i)return speeds[0]*.78;
      if(i===speeds.length)return speeds[i-1]*.60;
      return .68*2/(1/speeds[i-1]+1/speeds[i]);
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
    let player,value=0,lastDesired=-1,selected=0,objectURL,closed=false;
    function select(fraction,count,previous){
      const desired=Math.min(count-1,Math.floor(fraction*count));
      let next=desired;
      // Stuur tijdens snelle bewegingen op sleutelbeelden die al gepasseerd
      // zijn. Op de eindpositie wint altijd het precieze beeld.
      if(lead!==position&&previous>=0){
        if(desired===lastDesired)next=selected;
        else if(Math.abs(desired-previous)>=5){
          const key=5*(desired>previous?Math.floor(desired/5):Math.ceil(desired/5));
          if(Math.abs(key-previous)>=4&&Math.abs(desired-key)<=2)next=key;
        }
      }
      lastDesired=desired;selected=next;
      return next;
    }
    function onReady(ready){
      if(closed)return;
      stage.classList.toggle('playingFilm',ready);
      queue();
    }
    function fallback(blob){
      lastDesired=-1;
      if(blob)objectURL=URL.createObjectURL(blob);
      player=nativePlayer(objectURL||url,select,onReady);
      player.seek(value);
      onReady(false);
    }
    player=window.createFramePlayer?.({url,images,select,onReady,fallback})||nativePlayer(url,select,onReady);
    return {
      seek(i,t){value=timeAt(i,t);return player.seek(value)},
      destroy(){
        closed=true;player.destroy();
        stage.classList.remove('playingFilm');
        if(objectURL)URL.revokeObjectURL(objectURL);
      }
    };
  }
  function nativePlayer(url,select,onReady) {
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
      onReady(ready);
    }
    // Houd hooguit één zoekopdracht tegelijk actief. Gebruik na het decoderen
    // direct de nieuwste scrollpositie, ook als de richting intussen omkeert.
    function sync(){
      if(dead||v.seeking||!v.readyState||!Number.isFinite(v.duration)||v.duration<=0)return;
      clearTimeout(timeout);
      const next=select(target,Math.round(v.duration*fps),requested);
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
    v.onerror=()=>{destroy();queue()};
    // Sommige telefoons beginnen pas bij de eerste aanraking met decoderen.
    document.addEventListener('touchstart',()=>{
      if(ready||v.readyState>=2)return;
      v.play().then(()=>{v.pause();requested=-1;sync()}).catch(()=>{});
    },{passive:true,once:true,signal:ctrl.signal});
    images.append(v);
    v.src=url; // Met faststart en byte ranges kan het eerste beeld direct laden.
    return {destroy,seek(value){target=value;sync();return ready}};
  }
  function show(k) {
    const p=k.product;
    stop=k.idx;
    q('.meter strong').textContent=String(k.idx+1).padStart(2,'0');
    if(stops.children[k.idx].getAttribute('aria-current')!=='true'){
      chapters.forEach((_,i)=>stops.children[i].setAttribute('aria-current',String(i===k.idx)));
    }
    stage.dataset.item=p.id;
    if(!k.idx){copy.innerHTML=intro}
    else {
      const first=p.category==='side'?'Bijgerecht':'Uit de smoker';
      const secondary='Alle gerechten';
      copy.innerHTML='<div class="kicker"><b></b><span>'+first+'</span><em></em><span>'+p.weight+' g</span></div>'+
        '<h1 class="headline">'+[k.a,k.b].filter(Boolean).map(line=>'<span>'+line.replace(/\.$/,'<i class="ember-end" aria-hidden="true"></i>')+'</span>').join('')+'</h1><p>'+p.description+'</p>'+
        '<div class="choices"><button class="btn mainCta" data-add="'+p.id+'">Voeg toe · '+VP.money(p.price)+' '+icon('plus')+'</button>'+
        '<a href="#bestellen" data-menu class="secondary">'+secondary+' '+icon('arrow-right')+'</a></div>';
    }
    q('.dishLabel span').textContent=p.name;
    q('.dishLabel small').textContent=p.weight+' g  ·  '+VP.money(p.price);
    q('.dishLabel').setAttribute('aria-label','Bekijk '+p.name+', '+p.weight+' gram, '+VP.money(p.price));
    q('.spotAdd').setAttribute('aria-label',p.name+' toevoegen');
    tasting.scene(p);
    if(targetChapter===null||targetChapter===stop)tasting.reveal(stop);
    if(k.idx===9){q('.scrollHint').lastChild.textContent='Stel je box samen';q('.scrollHint').onclick=goMenu}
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
  function queue(){
    if(!frame&&!el.hidden&&!document.hidden)frame=requestAnimationFrame(tick);
  }
  // De browser houdt de native scroll en touch-inertie. Twee gedempte
  // stappen sturen alleen het beeld, met dezelfde timing op 60 en 120 Hz.
  function tick(now){
    frame=0;
    if(!height||el.hidden||document.hidden)return;
    const raw=scrollY/height;
    const target=Math.min(end,Math.max(0,raw));
    const dt=lastTime?Math.max(1,Math.min(50,now-lastTime)):16.67;
    lastTime=now;
    if(raw>end+1){
      cancel();
      // Ook na een directe sprong naar de FAQ hoort het hele woordmerk in de balk.
      if(position!==end){position=lead=end;paint(end)}
      return;
    }
    const prev=position;
    if(photosOnly()||Math.abs(target-position)>1.65||raw>end+.08){
      position=lead=target;energy=0;
    }else{
      // Keer onmiddellijk mee om, ook wanneer de vorige stap nog uitloopt.
      if((lead-position)*(target-position)<=0)lead=position;
      const rate=dt/(touch.matches?25:44);
      const decay=Math.exp(-rate);
      position=target+((position-target)+(lead-target)*rate)*decay;
      lead=target+(lead-target)*decay;
      if(Math.abs(target-position)*height<.35)position=lead=target;
      const impulse=Math.min(1,Math.abs(position-prev)*650/dt);
      energy+=(impulse-energy)*(1-Math.exp(-dt/(impulse>energy?45:85)));
      if(energy<.004)energy=0;
    }
    paint(position);
    if(position!==target||energy)queue();
    else {
      lastTime=0;
      if(targetChapter!==null&&Math.abs(target-chapters[targetChapter].at)*height<1)targetChapter=null;
    }
  }
  function paint(t){
    let i=0;
    while(i<9&&keyframes[i+1].at<=t)i++;
    const a=keyframes[i],b=keyframes[Math.min(9,i+1)];
    const pct=i===9?0:clamp((t-a.at)/(b.at-a.at));
    const lite=photosOnly();
    const s=lite?Number(pct>=.5):mix(clamp((pct-.25)/.50));
    const active=s<.5?a:b;
    if(stop!==active.idx)show(active);
    if(movie===undefined){
      const asset=window.VP_MOVIE?.[portrait.matches?'mobiel':'desktop'];
      movie=!lite&&asset?createMovie(asset):null;
    }
    const playing=movie?.seek(i,t);
    if(!playing)paintPhotos(i,a,b,s,active);
    const final=lite?Number(t>=7.4):mix(clamp((t-7.15)/.55));
    const strength=lite?0:4*s*(1-s);
    // Laat bij stilstand de bestelknop ook midden in een overgang terugkomen.
    const motion=lite?0:mix(clamp(energy*4));
    const travel=strength*motion;
    brand.track(t,active.id,final,motion);
    const shift=(s<.5?s:s-1)*travel;
    // Wissel de twee teksten en hun klikgebieden tegelijk, ook halverwege
    // een teruggaande beweging. Laat een stilgezette scène altijd leesbaar.
    const atBox=final>=.5;
    const handoff=1-4*final*(1-final)*motion;
    const visible=atBox?0:(1-mix(clamp((travel-.08)/.83)))*handoff;
    copy.style.transform='translate3d('+(-shift*25)+'%,'+(-shift*32)+'px,0)';
    hotspot.style.transform='translate3d('+(shift*36)+'px,'+(shift*16)+'px,0)';
    copy.style.opacity=hotspot.style.opacity=visible.toFixed(3);
    if(copy.inert!==(visible<.25))copy.inert=hotspot.inert=visible<.25;
    let lift=0;
    if(portrait.matches){
      const u=i===9?(t-7.49)/.49:pct;
      lift=portraitLift[i]+(portraitLift[i+1]-portraitLift[i])*mix(clamp(u));
    }
    // Alleen de verticale montage gaat even door het donker bij het openen van de doos.
    const coal=playing&&portrait.matches&&!lite ? mix(clamp(1-Math.abs(t-7.475)/.135)) : 0;
    if(coal||coalVisible){
      embers.style.setProperty('--coal',coal.toFixed(3));
      coalVisible=coal>0;
    }
    if(playing){
      const zoom=1+(.034*strength+.012*energy)*(1-final);
      images.style.transform='translate3d(0,'+(-100*lift).toFixed(3)+'%,0) scale('+zoom.toFixed(4)+')';
    }else images.style.transform='';
    if(atBox||finish.style.visibility==='visible'){
      finish.style.visibility=atBox?'visible':'hidden';
      finish.style.setProperty('--reveal',atBox?handoff:0);
      finish.style.setProperty('--packed',mix(clamp((t-7.69)/.27)));
      if(finish.inert!==(!atBox||handoff<.25))finish.inert=!atBox||handoff<.25;
    }
    const opacity=mix(clamp((travel-.48)/.52));
    if(opacity){
      if(word.textContent!==active.product.name)word.textContent=active.product.name;
      word.style.transform='translate3d('+((.5-s)*66)+'%,-50%,0) rotate(-4deg) scale('+(1.07-.14*s)+')';
    }
    word.style.opacity=(opacity*.45).toFixed(3);
    const fraction=i===9?clamp((t-7)/(end-7))*.5:pct;
    progress.style.transform='scaleX('+((i+.5+fraction)/chapters.length).toFixed(5)+')';
    embers.style.transform=lite?'':'translate3d(0,'+(-t*1.6).toFixed(2)+'%,0)';
  }
  // De browser animeert alleen de kleine vonken. Geen groot canvas per beeld.
  function emberField(){
    let seen=true;
    function run(){
      const active=seen&&!photosOnly()&&!document.hidden&&!el.hidden;
      if(active&&!embers.childElementCount){
        for(let i=0;i<18;i++){
          const dot=document.createElement('i');
          dot.style.cssText='left:'+(i*37%99)+'%;top:'+(i*61%114)+'%;animation-duration:'+(5+i%6)+'s;animation-delay:-'+(i*.83)+'s';
          embers.append(dot);
        }
      }
      embers.hidden=!active;
    }
    new IntersectionObserver(([e])=>{seen=e.isIntersecting;run()}).observe(stage);
    document.addEventListener('visibilitychange',run);
    reduced.addEventListener('change',run);
    navigator.connection?.addEventListener?.('change',run);
    run();
  }
  return {
    refresh(){if(loaded&&stop>=0&&!el.hidden)show(keyframes[stop])},
    start(){if(!loaded)init();else{el.hidden=false;measure()}},
    hide(){cancel();el.hidden=true;movie?.destroy();movie=undefined}
  };
};
