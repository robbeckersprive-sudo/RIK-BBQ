/* rookgoed. | versie 1.0 | SVG, zonder bibliotheken */
(function(global){
'use strict';
const paths=[[0,"M0 100V0H32V17Q42 -3 65 -1V24L55 32Q32 35 32 59V100Z","r"],[65,"M52.5 -2C20 -2 0 18 0 50S20 102 52.5 102S105 82 105 50S85 -2 52.5 -2ZM52 25C67 25 73 33 73 46C73 64 66 75 52 75C37 75 32 67 32 54C32 36 39 25 52 25Z","o-links"],[175,"M52.5 -2C20 -2 0 18 0 50S20 102 52.5 102S105 82 105 50S85 -2 52.5 -2ZM53 25C67 25 73 36 73 54C73 67 68 75 53 75C39 75 32 64 32 46C32 33 38 25 53 25Z","o-rechts"],[285,"M0 -34H32V38L62 0H100L62 44L101 100H63L40 66L32 75V100H0Z","k"],[389,"M72 0H104V89C104 121 84 139 51 139Q20 139 5 122L29 103Q37 114 52 114Q72 114 72 94V84Q62 97 43 97C18 97 0 79 0 48C0 17 18 -2 44 -2Q63 -2 72 12ZM52 24C39 24 32 33 32 48C32 63 39 71 52 71C65 71 73 63 73 48C73 33 65 24 52 24Z","g"],[498,"M52.5 -2C20 -2 0 18 0 50S20 102 52.5 102S105 82 105 50S85 -2 52.5 -2ZM52.5 25C66 25 72.5 34 72.5 50S66 75 52.5 75S32.5 66 32.5 50S39 25 52.5 25Z","o-derde"],[608,"M102 59H32Q34 80 54 80Q68 80 74 69H101Q92 102 53 102C21 102 0 82 0 50C0 19 21 -2 52 -2C87 -2 105 22 102 59ZM32 40H71Q69 21 52 21Q35 21 32 40Z","e"],[715,"M72 -34H104V100H73V87Q63 102 44 102C17 102 0 81 0 50S17 -2 44 -2Q63 -2 72 12ZM52 25C39 25 32 34 32 50S39 75 52 75S73 66 73 50S65 25 52 25Z","d"]], chips=["M7.1 75.7A50 50 0 0 1 92.9 24.3L51 48L44 43Z","M12.7 83.3L51 56L58 61L96.7 32.2A50 50 0 0 1 12.7 83.3Z"];
let seq=0;
const clamp=t=>Math.max(0,Math.min(1,t)),ease=t=>{t=clamp(t);return t*t*(3-2*t)},take=(t,a,b)=>ease((t-a)/(b-a)),mix=(a,b,t)=>a+(b-a)*t;
const effects={brisket:'char',beef:'char',pork:'fibres',chicken:'fibres',mac:'flow',mash:'flow',ribs:'glaze',beans:'glaze',tomahawk:'fire',corn:'fire'};
const times={open:1300,home:880,scroll:1050,product:960,add:830,cart:480,checkout:360,done:840,menu:530};
// Geef kleine kooltjes een leesbaar vlammetje; de logobasis houdt zijn bestaande maat.
function emberGeometry(diameter){
 const d=Math.max(1,Number(diameter)||1);
 const flameScale=Math.max(1,Math.min(1.75,12/d));
 const smokeScale=Math.max(1,Math.min(1.6,11/d));
 return {flameScale,smokeScale,flameRise:(60*flameScale-10)*d/100,
  smokeRise:(170*smokeScale-10)*d/100,rightExtent:(.2+.65*Math.max(flameScale,smokeScale))*d};
}
function svg(id,ember){
 const letters=paths.map(([x,d,k])=>'<path data-part="'+k+'" fill-rule="evenodd" transform="translate('+x+' 0)" d="'+d+'"/>');
 return '<svg viewBox="-1 -36 880 177" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" style="display:block;width:100%;height:auto;overflow:visible"><defs>'+
 '<radialGradient id="'+id+'a"><stop stop-color="#ffac59" stop-opacity=".85"/><stop offset=".27" stop-color="#ff5527" stop-opacity=".44"/><stop offset="1" stop-color="#ff4f16" stop-opacity="0"/></radialGradient>'+
 '<clipPath id="'+id+'m"><rect data-part="masker" x="48" y="-42" width="795" height="191"/></clipPath>'+
 '<clipPath id="'+id+'c"><path d="'+chips.join(' ')+'"/></clipPath>'+
 (ember?'<radialGradient id="'+id+'eh"><stop stop-color="#ff6935" stop-opacity=".36"/><stop offset=".4" stop-color="#ff582d" stop-opacity=".16"/><stop offset="1" stop-color="#ff582d" stop-opacity="0"/></radialGradient>'+
 '<radialGradient id="'+id+'ec" cx="65%" cy="35%" r="70%"><stop stop-color="#ffbe70" stop-opacity=".70"/><stop offset=".5" stop-color="#ff883f" stop-opacity=".40"/><stop offset="1" stop-color="#ff542e" stop-opacity="0"/></radialGradient>'+
 '<linearGradient id="'+id+'ef" x1="0" y1="1" x2=".2" y2="0"><stop stop-color="#ff572d"/><stop offset=".65" stop-color="#ff8e40"/><stop offset="1" stop-color="#ffb165"/></linearGradient>'+
 '<linearGradient id="'+id+'es" x1="0" y1="1" x2="0" y2="0"><stop stop-color="#cbbba8" stop-opacity="0"/><stop offset=".28" stop-color="#cbbba8" stop-opacity=".18"/><stop offset=".70" stop-color="#cbbba8" stop-opacity=".10"/><stop offset="1" stop-color="#cbbba8" stop-opacity="0"/></linearGradient>'+
 '<clipPath id="'+id+'eg"><rect x="-18" y="-70" width="180" height="240"/></clipPath>':'')+'</defs>'+
 '<g data-part="vorm"><g fill="currentColor" data-part="letters">'+letters[0]+'<g clip-path="url(#'+id+'m)">'+letters.slice(1).join('')+'</g></g>'+
 '<g data-part="punt"><circle data-part="warmte" fill="url(#'+id+'a)" r="128" cx="50" cy="50"/>'+
 (ember?'<g clip-path="url(#'+id+'eg)"><circle data-part="ember-halo" fill="url(#'+id+'eh)" r="96" cx="50" cy="48" opacity="0"/></g>':'')+
 '<g data-part="kern"><path data-part="boven" d="'+chips[0]+'"/><path data-part="onder" d="'+chips[1]+'"/></g>'+
 (ember?'<g data-part="ember-effects" aria-hidden="true" pointer-events="none">'+
 '<g clip-path="url(#'+id+'c)"><circle data-part="ember-core" cx="50" cy="50" r="51" fill="url(#'+id+'ec)" opacity="0"/>'+
 '<path data-part="ember-seam" d="M9 74 L44 43 L51 48 L92 24.5" fill="none" stroke="#ffb165" stroke-width="2" stroke-linecap="round" opacity="0"/></g>'+
 '<g data-part="ember-fire-size"><g data-part="ember-flame" opacity="0" style="transform-origin:66px 10px"><path d="M55 11 C43 4 44 -8 52 -20 C60 -32 60 -37 58 -45 C76 -32 68 -19 79 -11 C90 0 81 13 69 14Z" fill="url(#'+id+'ef)"/>'+
 '<path d="M62 9 C55 2 62 -8 67 -19 C67 -9 77 -4 73 5 C71 10 66 12 62 9Z" fill="#ffc17a" fill-opacity=".6"/></g></g>'+
 '<g data-part="ember-smoke-size"><g data-part="ember-smoke" opacity="0" style="transform-origin:69px 10px"><path d="M69 10 C58 -8 91 -20 85 -40 C75 -62 74 -71 92 -91 C108 -108 109 -121 95 -135" fill="none" stroke="url(#'+id+'es)" stroke-width="6" stroke-linecap="round"/>'+
 '<path d="M70 7 C65 -7 88 -18 84 -36 C78 -57 76 -71 92 -90" fill="none" stroke="url(#'+id+'es)" stroke-width="2" stroke-linecap="round"/></g></g></g>':'')+
 '<g clip-path="url(#'+id+'c)"><g data-part="draad" fill="none" stroke="#ffe0a6" stroke-width="4" stroke-linecap="round"><path d="M-50 103 Q15 87 49 32 T175 -20 M-45 120 Q12 108 56 48 T164 -4 M-40 135 Q30 116 68 65 T170 15"/></g><path data-part="glans" d="M-37 124 L31 -16 L56 -16 L-14 123Z M-5 124 L63 -16 L68 -16 L1 124Z" fill="#ffdeb4"/></g>'+
 '<circle data-part="ring" cx="50" cy="50" r="63" stroke="var(--rg-ember,#ff542e)" fill="none" stroke-linecap="round" stroke-width="5" pathLength="100" transform="rotate(-90 50 50)"/>'+
 '<g data-part="vink"><circle fill="var(--rg-ember,#ff542e)" cx="50" cy="50" r="50"/><path data-part="check" fill="none" stroke="#151310" stroke-width="11" stroke-linejoin="round" stroke-linecap="round" pathLength="1" d="M24 50 L43 68 77 32"/></g>'+
 '</g></g></svg>';
}
class RookgoedMark{
 constructor(node,{center=false,reduced=false,onFrame=null,ember=false}={}){
  this.host=node;this.center=center;this.reduced=reduced;this.onFrame=onFrame;this.emberEnabled=ember;
  this.mq=matchMedia('(prefers-reduced-motion: reduce)');
  node.innerHTML=svg('rg'+(++seq)+'-',ember);
  this.el=Object.fromEntries([...node.querySelectorAll('[data-part]')].map(e=>[e.dataset.part,e]));
  if(!node.hasAttribute('aria-label'))node.setAttribute('aria-label','rookgoed.');
  if(node.tagName==='DIV'&&!node.hasAttribute('role'))node.setAttribute('role','img');
  this.current=0;this.count=0;this.state='home';this.product='brisket';this.last=1;
  this.change=()=>this.motion(this.reduced);this.mq.addEventListener('change',this.change);
  this.draw(1);
 }
 get quiet(){return !!(this.reduced||this.mq.matches)}
 motion(reduced){this.reduced=!!reduced;if(this.quiet)this.finish()}
 stop(){clearTimeout(this.timer);cancelAnimationFrame(this.frame);this.frame=0;this.stopEmber()}
 stopEmber(){
  this.emberTracks?.forEach(animation=>animation.cancel());this.emberTracks=[];
  delete this.host.dataset.ember;
 }
 ember(mode){
  this.stopEmber();
  if(this.quiet||!this.el['ember-core']||!this.el['ember-core'].animate)return;
  const matrix=this.el.punt.getScreenCTM();
  if(!matrix)return;
  const geometry=emberGeometry(100*Math.hypot(matrix.a,matrix.b));
  this.el['ember-fire-size'].setAttribute('transform','translate(66 10) scale('+geometry.flameScale+') translate(-66 -10)');
  this.el['ember-smoke-size'].setAttribute('transform','translate(69 10) scale('+geometry.smokeScale+') translate(-69 -10)');
  this.host.dataset.ember=mode;
  const options={duration:4200,fill:'none',easing:'linear'};
  const animate=(part,frames)=>this.emberTracks.push(this.el['ember-'+part].animate(frames,options));
  animate('halo',[{opacity:0,offset:0},{opacity:.75,offset:3/14},{opacity:.62,offset:.37},{opacity:.19,offset:.65},{opacity:0,offset:1}]);
  animate('core',[{opacity:0,offset:0},{opacity:.94,offset:3/14},{opacity:.79,offset:.38},{opacity:.26,offset:.68},{opacity:0,offset:1}]);
  animate('seam',[{opacity:0,offset:0},{opacity:.54,offset:.22},{opacity:.38,offset:.43},{opacity:0,offset:.89},{opacity:0,offset:1}]);
  if(mode==='glow')return;
  animate('flame',[
   {opacity:0,transform:'scale(.42,.10) rotate(-5deg)',offset:0},
   {opacity:0,transform:'scale(.42,.10) rotate(-5deg)',offset:900/4200},
   {opacity:.82,transform:'scale(.88,.82) rotate(-3deg)',offset:.27},
   {opacity:.88,transform:'scale(.93,1) rotate(3deg)',offset:.31},
   {opacity:.64,transform:'scale(.80,.73) rotate(-2deg)',offset:.365},
   {opacity:0,transform:'scale(.44,.18) rotate(-3deg)',offset:1700/4200},
   {opacity:0,transform:'scale(.44,.18)',offset:1}
  ]);
  if(mode!=='full')return;
  animate('smoke',[
   {opacity:0,transform:'translate(0,20px) scale(.80,.43)',offset:0},
   {opacity:0,transform:'translate(0,20px) scale(.80,.43)',offset:1500/4200},
   {opacity:.75,transform:'translate(1px,10px) scale(.86,.64)',offset:.47},
   {opacity:1,transform:'translate(5px,-3px) scale(1,1)',offset:.60},
   {opacity:.35,transform:'translate(13px,-13px) scale(1.05,1)',offset:.75},
   {opacity:0,transform:'translate(19px,-20px) scale(1.1,1)',offset:3600/4200},
   {opacity:0,transform:'translate(19px,-20px) scale(1.1,1)',offset:1}
  ]);
 }
 finish(){this.stop();this.current=this.target??this.current;this.draw(1)}
 destroy(){this.stop();this.mq.removeEventListener('change',this.change);this.host.replaceChildren()}
 scroll(progress){
  this.stop();this.state='scroll';this.current=this.target=clamp(+progress||0);
  this.draw(1);
 }
 play(state='open',opts={}){
  if(!(state in times))return;
  this.stop();this.product=opts.product||this.product;this.count=Math.min(99,Math.max(0,Number(opts.count??this.count)||0));
  this.state=state;
  const from=this.current,to=state==='open'||state==='menu'||state==='home'?0:state==='scroll'||state==='checkout'||state==='done'?1:state==='add'?from:state==='cart'?1:opts.compact?1:0;
  this.target=to;
  if(this.quiet){this.finish();if(state==='add'){this.draw(.5);this.timer=setTimeout(()=>this.draw(1),600)}return}
  this.tracking=false;
  const duration=times[state],start=performance.now(),run=now=>{
   const t=clamp((now-start)/duration);
   if(!this.tracking)this.current=state==='open'?0:mix(from,to,take(t,0,state==='scroll'?1:state==='menu'?.98:.56));
   this.draw(t);
   if(t<1)this.frame=requestAnimationFrame(run);else this.frame=0;
  };
  run(start)
 }
 follow(progress){
  const p=clamp(progress);
  if(this.frame&&(this.state==='add'||this.state==='product')){
   this.current=this.target=p;
   this.tracking=true;
   return;
  }
  if(this.current!==p||this.state==='open'&&p>0)this.scroll(p);
 }
 draw(t){
  const el=this.el,s=this.state,p=this.quiet?+(this.current>=.53):this.current,fx=s==='product'?effects[this.product]:'',open=s==='open',u=open?take(t,.08,.92):1;
  const envelope=t===1||this.quiet?0:Math.sin(Math.PI*t)**2;
  const set=(name,attr,val)=>{const a=el[name],v=String(val);if(a.getAttribute(attr)!==v)a.setAttribute(attr,v)};
  const tr=(n,v)=>set(n,'transform',v),alpha=(n,v)=>set(n,'opacity',clamp(v).toFixed(4));
  const tail=1-p,edge=65+754*tail*u;
  const dotX=mix(28,edge+34.5,u===1?1:take(u,0,.035)),rise=1-u;
  const mag=this.center?1+.24*p:1+.45*p;
  const offset=this.center?(878-(edge+59)*mag)*.5:0;
  tr('vorm','translate('+offset+' '+(50*(1-mag))+') scale('+mag+')');
  alpha('r',open?take(t,.1,.25):1);
  set('masker','width',Math.max(0,edge-48));
  for(let i=1;i<paths.length;i++){
    const [x,,k]=paths[i],v=take(edge,x+1,x+72);
    alpha(k,v);
    tr(k,'translate('+x+' '+((1-v)*10)+')')
  }
  const blink=s==='add'?take(t,0,.23)*(1-take(t,.69,.97)):s==='done'?take(t,.31,.64):0;
  let heat=0,wave=0,swell=0;
  if(open){heat=rise*.85+envelope*.34;swell=rise*.62}
  if(s==='home'||s==='menu')heat=envelope*.48;
  if(fx==='char')heat=envelope*(.83+.16*Math.sin(13*t));
  if(fx==='fire'){heat=take(t,.03,.24)*(1-take(t,.24,.89))*1.4;swell=heat*.19}
  if(fx==='flow')wave=Math.sin(2*Math.PI*t)*envelope*.32;
  if(s==='add'||s==='done')heat=envelope*.45;
  if(s==='scroll')heat=this.quiet?0:.32*Math.sin(p*Math.PI);
  if(s==='cart')heat=(this.count>0?.16:0)+envelope*.48;
  if(this.quiet||this.emberEnabled){heat=0;wave=0;swell=0}const pump=1+swell+blink*(this.center?.32:.68)+(s==='cart'?.14*Math.min(1,this.count/4):0)+(fx&&this.center?.24*envelope:0);
  const size=.47*pump;
  const cy=77.5-rise*24;
  tr('punt','translate('+dotX+' '+cy+') scale('+(size*(1+wave))+' '+(size/(1+wave))+') translate(-50 -50)');
  alpha('warmte',heat);tr('warmte','translate(50 50) scale('+(1+heat*.39)+') translate(-50 -50)');
  const spread=heat*3.2;
  tr('boven','translate('+(-spread*.52)+' '+(-spread)+')');
  tr('onder','translate('+(spread*.52)+' '+spread+')');
  set('kern','fill',heat>.006?'rgb(255,'+Math.round(84+Math.min(1,heat)*75)+','+Math.round(46+heat*9)+')':'var(--rg-ember,#ff542e)');
  alpha('kern',1-blink);alpha('vink',blink);set('check','stroke-dasharray',(s==='done'?take(t,.43,.84):take(t,.12,.43))+' 2');
  alpha('draad',fx==='fibres'?envelope*.91:0);tr('draad','translate('+(61-126*t)+' '+(10*Math.sin(6*t))+')');
  alpha('glans',fx==='glaze'?envelope*.94:0);tr('glans','translate('+(235*t-70)+' 0)');
  const ring=s==='cart'?Math.min(.95,this.count/6):s==='scroll'?p:0;
  alpha('ring',ring>0&&s==='cart'?.95:s==='scroll'&&!this.quiet?Math.sin(p*Math.PI):0);
  set('ring','stroke-dasharray',(100*ring)+' 110');
  this.last=t;if(this.onFrame)this.onFrame({progress:t,compact:this.current,state:s})
 }
}
RookgoedMark.durations=Object.freeze(times);
RookgoedMark.emberGeometry=emberGeometry;
global.RookgoedMark=RookgoedMark
})(window);
