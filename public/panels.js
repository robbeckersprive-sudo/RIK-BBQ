/* Eén cirkelbeweging voor het menu, de gerechtkaart en de box. De inhoud
   volgt de oranje onderlaag net iets later en vormt zo de gloeiende rand. */
window.createReveal=function(outer,sheet,origin,duration,tracks,radius=145){
  function track(node,frames){
    if(node)tracks.push(node.animate(frames,{duration,fill:'both'}));
  }
  function sweep(node,offset){
    const edge=' at '+origin+')', closed='circle(0%'+edge, open='circle('+radius+'%'+edge;
    track(node,[
      {clipPath:closed,offset:0},
      {clipPath:closed,offset,easing:'cubic-bezier(.36,.03,.19,1)'},
      {clipPath:open,offset:.68+offset},{clipPath:open}
    ]);
  }
  function rise(node,start,end,distance=25,opacity=0){
    const from={opacity,transform:'translateY('+distance+'px)'};
    const to={opacity:1,transform:'translateY(0)'};
    track(node,[from,{...from,offset:start,easing:'cubic-bezier(.16,.76,.26,1)'},{...to,offset:end},to]);
  }
  sweep(outer,0);
  sweep(sheet,.008);
  return {track,rise};
};

window.createPanel=function(dialog){
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const sheet=document.createElement('div'), duration=560;
  sheet.className='panelSheet';
  dialog.append(sheet);
  const tracks=[];
  const find=s=>sheet.querySelector(s);
  let opener,origin,after,closing=false,outside=false;
  const motion=()=>!reduced.matches&&!!dialog.animate;

  // Projecteer de knop op het venster. Percentages blijven bij draaien en
  // bij een andere inhoud in de box naar hetzelfde deel van het vlak wijzen.
  function anchor(source){
    const frame=dialog.getBoundingClientRect();
    const button=source?.getBoundingClientRect();
    if(!button?.width||!frame.width||!frame.height)return {x:.92,y:.06};
    const clamp=n=>Math.min(.96,Math.max(.04,n));
    const x=clamp((button.left+button.width/2-frame.left)/frame.width);
    const y=clamp((button.top+button.height/2-frame.top)/frame.height);
    return {x,y};
  }
  function build(){
    dialog.classList.add('sweeping');
    // CSS meet de straal als percentage van de diagonaal gedeeld door √2.
    // Geef de verste hoek 6% uitloop, ook als het startpunt in het midden ligt.
    const {width:w,height:h}=dialog.getBoundingClientRect(), {x,y}=origin;
    const far=Math.hypot(w*Math.max(x,1-x),h*Math.max(y,1-y));
    const radius=Math.ceil(106*Math.SQRT2*far/Math.hypot(w,h));
    const point=(100*x)+'% '+(100*y)+'%';
    const {track,rise}=createReveal(dialog,sheet,point,duration,tracks,radius);
    track(find('[data-close],[data-vo=close]'),[
      {transform:'scale(.6) rotate(-65deg)',opacity:0,easing:'cubic-bezier(.25,.78,.22,1.1)'},
      {transform:'scale(1) rotate(0)',opacity:1,offset:.74}
    ]);
    track(find('.detailPhoto'),[
      {transform:'scale(1.115)',easing:'cubic-bezier(.19,.7,.21,1)'},{transform:'scale(1)'}
    ]);
    rise(find('[data-drawer-brand]'),.08,.67,12);
    rise(find('.detailContent'),.04,.78,15,.35);
    rise(find('.vo-main'),.1,.82,18,.16);
    rise(find('.detailActions,.vo-bottom'),.19,1,16);
  }
  function clear(){
    for(const a of tracks){a.onfinish=null;a.cancel()}
    tracks.length=0;
    dialog.classList.remove('sweeping');
  }
  function show(source,refresh=false){
    if(closing)return;
    const first=!dialog.open;
    if(first){
      const target=source||document.activeElement;
      opener=target?.closest('.toast')?document.querySelector('.cartOpen'):target;
      outside=false;
      const root=document.documentElement;
      root.classList.toggle('panelGutter',innerWidth>root.clientWidth);
      dialog.showModal();
      origin=anchor(target);
      if(!motion())return;
      build();
      tracks[0].onfinish=clear;
    }else if(!refresh&&motion()){
      // Een ander gerecht of de volgende bestelstap blijft in hetzelfde venster.
      clear();
      for(const node of sheet.querySelectorAll('.detailPhoto,.detailContent,.vo-main')){
        const photo=node.matches('.detailPhoto');
        node.animate([{opacity:photo ? .55 : .27,transform:photo?'scale(1.07)':'translateY(9px)'},
          {opacity:1,transform:'none'}],{duration:280,easing:'cubic-bezier(.2,.72,.24,1)'});
      }
    }
  }
  function finish(){
    clear();
    const done=after, target=opener;
    after=opener=null;
    closing=false;
    if(!dialog.open)return;
    dialog.close();
    dialog.classList.remove('closing','passing');
    document.documentElement.classList.remove('panelGutter');
    if(target?.isConnected&&target.getClientRects().length)target.focus({preventScroll:true});
    else document.querySelector('.cartOpen').focus({preventScroll:true});
    done?.();
  }
  function close(done,passing=false){
    if(!dialog.open||closing)return;
    closing=true;
    after=done;
    dialog.classList.add('closing');
    if(passing)dialog.classList.add('passing');
    if(!motion())return finish();
    // Een vroege tik of Escape keert direct om op het huidige frame.
    const time=tracks.length?tracks[0].currentTime:duration;
    if(!time)return finish();
    if(!tracks.length)build();
    tracks[0].onfinish=finish;
    for(const a of tracks){
      a.currentTime=time;
      a.playbackRate=-1.52;
      a.play();
    }
  }
  dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
  dialog.addEventListener('pointerdown',e=>{outside=e.target===dialog});
  dialog.addEventListener('click',e=>{
    if(closing||(outside&&e.target===dialog)){
      e.preventDefault();
      e.stopImmediatePropagation();
      if(!closing)close();
    }
    outside=false;
  },true);
  dialog.addEventListener('submit',e=>{
    if(closing){e.preventDefault();e.stopImmediatePropagation()}
  },true);
  reduced.addEventListener('change',()=>{
    if(!reduced.matches)return;
    if(closing)finish();else clear();
  });
  return {sheet,show,close,reset(){
    if(!dialog.open)return;
    after=null;
    finish();
  }};
};
