'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const scenes = [
    ['brisket','Brisket','Volg het mes langs de peperkorst en eindig bij de twee vorken in de pulled pork.'],
    ['pork','Pulled Pork','Ga tussen de vorken door naar de Mac & Cheese. Achter de kaasdraden wacht de pulled beef.'],
    ['beef','Pulled Beef','Draai om de donkere randjes van het rundvlees en volg de lepel door de aardappelpuree.'],
    ['chicken','Pulled Chicken','Ga met de plukjes kip omlaag naar de gegrilde maïs. Volg de rijen korrels richting de ribben.'],
    ['ribs','Spareribs','Volg de kwaststreek op de ribben. Beweeg langs de pan Baked Beans naar de Tomahawk.'],
    ['tomahawk','Tomahawk','Beweeg langs het bot omhoog naar de steak. Eindig recht boven de open BBQ-box.']
  ];
  const status = {pending:'Bezig',completed:'Gereed',failed:'Mislukt',unknown:'Status onbekend'};
  const formats = {desktop:'Desktop 16:9',mobiel:'Mobiel 9:16'};
  const nf = new Intl.NumberFormat('nl-NL',{maximumFractionDigits:4});
  const credits = n => Number.isFinite(n) ? nf.format(n) + (n===1?' credit':' credits') : 'Onbekend';
  const number = n => String(n).padStart(2,'0');
  const jobs = () => state.jobs || [];
  const job = (i=scene) => jobs().find(j=>j.format===format && j.scene===i);
  let state={};
  let format='desktop',scene=1,available=null,locked=false,confirmAction=null;
  const trial=new URLSearchParams(location.search).get('proef');
  if(trial==='mobiel')format='mobiel';
  const text = (node,str) => {node.textContent=str};
  function node(tag,parent,str){
    const el=document.createElement(tag);
    if(str)text(el,str);
    parent.append(el);
    return el;
  }
  function show(id,visible){$(id).hidden=!visible}
  function warn(message=''){
    text($('notice'),message);
    show('notice',message);
    if(message)$('notice').scrollIntoView({block:'nearest'});
  }
  function https(value,auth=false){
    try {
      const url=new URL(value);
      if(url.protocol!=='https:'||url.password||url.username)return null;
      if(auth && (url.port || !/(^|\.)higgsfield\.ai$/i.test(url.hostname)))return null;
      return url.href;
    } catch {return null}
  }
  function freeze(value){
    locked=value;
    document.querySelectorAll('button,input').forEach(el=>{el.disabled=value});
    document.querySelector('main').setAttribute('aria-busy',String(value));
  }
  async function api(action,payload={}){
    const response=await fetch('/api/studio',{
      method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
      headers:{'Content-Type':'application/json','X-Rik-Studio':'1'},
      body:JSON.stringify({action,...payload})
    });
    const data=await response.json().catch(()=>null);
    if(!response.ok||!data||typeof data!=='object'||data.error){
      if(response.status===401 && state.loggedIn){
        state={loggedIn:false,configured:true};available=null;paint();
      }
      throw new Error(typeof data?.error==='string'?data.error:'Geen geldig antwoord van de studio. Controleer de verbinding.');
    }
    return data;
  }
  async function perform(message,action){
    if(locked)return;
    freeze(true);warn();text($('activity'),message);
    try {await action()}
    catch(e){warn(e instanceof TypeError?'De studio is niet bereikbaar. Controleer de verbinding.':e.message)}
    finally {freeze(false);text($('activity'),'')}
  }
  async function load(){
    const result=await api('state');
    if(typeof result.configured!=='boolean'||typeof result.loggedIn!=='boolean')throw Error('De studio gaf geen geldige configuratie terug.');
    state=result;
    if(!state.loggedIn||!state.connected)available=null;
    paint();
  }
  function init(){
    perform('Studio laden…',async()=>{
      try{
        await load();
        if(new URLSearchParams(location.search).get('oauth')==='error'){
          history.replaceState(null,'',location.pathname);
          warn('Higgsfield heeft de verbinding niet bevestigd. Controleer het ingestelde domein en start de koppeling opnieuw.');
        }
      }
      catch(e){
        text($('access'),'De winkel blijft bereikbaar terwijl de studio offline is.');
        show('retry',true);
        throw e;
      }
    });
  }
  scenes.forEach(([key,name],i)=>{
    const photo=node('figure',document.querySelector('.contactsheet'));
    const img=node('img',photo);
    img.src='/assets/'+key+'-m.webp';img.alt='';
    const caption=node('figcaption',photo);
    node('b',caption,number(i+1));
    caption.append(name);
    const choice=node('button',$('scenes'));
    const thumbnail=node('img',choice);
    thumbnail.src='/assets/'+key+'.webp';thumbnail.alt='';
    node('span',choice,number(i+1)+' · '+name);
    node('small',choice);
    choice.onclick=()=>{
      if(scene===i+1||locked)return;
      scene=i+1;resetFrame();paint();choice.scrollIntoView({block:'nearest',inline:'nearest'});
    };
  });
  function paint(){
    const active=state.configured&&state.loggedIn;
    show('retry',false);show('session',active);show('logout',active);
    show('entrance',!active);show('login',state.configured&&!active);
    if(!active){
      $('preview').removeAttribute('src');
      resetFrame();
      $('save').removeAttribute('href');
      text($('access'),state.configured?'':'De studio is nog niet ingericht. Laat de beheerder de afgeschermde toegang, opslag en Higgsfield-koppeling in de serveromgeving instellen. Tot die tijd toont de winkel de productfoto’s en worden er geen credits gebruikt.');
      return;
    }
    const connected=!!state.connected;
    show('connect',!connected);show('disconnect',connected);show('balance',connected);
    text($('linkStatus'),connected?'Gekoppeld':'Niet gekoppeld');
    text($('credits'),connected?credits(available):'Onbekend');
    for(const k of ['spent','budget','limit'])text($(k),credits(state[k]));
    const message=!connected?'Koppel je account via Higgsfield om een prijs op te vragen. Je bevestigt elke betaalde opname apart.':
      !state.enabled?'Je kunt prijzen opvragen. Opnamen starten staat uit in Vercel.':'';
    show('mode',message);text($('mode'),message);
    document.querySelectorAll('[data-format]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.format===format)));
    let done=0;
    Array.from($('scenes').children).forEach((item,i)=>{
      const s=job(i+1)?.status;
      item.setAttribute('aria-pressed',String(i+1===scene));
      text(item.querySelector('small'),s?status[s]||status.unknown:'Nog te maken');
      if(s==='completed')done++;
    });
    text($('progress'),done+' van 6 gereed');
    const [key,title,description]=scenes[scene-1];
    const current=job();
    $('image').src='/assets/'+key+(format==='mobiel'?'-m':'')+'.webp';
    $('image').classList.toggle('portrait',format==='mobiel');
    text($('chapter'),number(scene)+' / 06 · '+formats[format]);
    text($('title'),title);text($('description'),description);
    show('job',current);show('refresh',current?.jobId&&connected);
    const url=current?.status==='completed' && https(current.url);
    show('save',url);
    const preview=$('preview');
    show('preview',url);
    if(url && preview.getAttribute('src')!==url){
      preview.src=url;
      if(trial===format && scene===1) requestAnimationFrame(()=>preview.scrollIntoView({block:'center'}));
    }
    if(!url)preview.removeAttribute('src');
    if(url)$('save').href=url;else $('save').removeAttribute('href');
    if(current)text($('jobText'),(status[current.status]||status.unknown)+' · '+credits(current.cost)+
      (current.status==='unknown'?'. Controleer deze opname bij Higgsfield. De reservering blijft staan om dubbele kosten te voorkomen.':
      current.status==='completed'&&!url?'. Haal de status op voor een downloadlink.':''));
    const missing=scene>1&&job(scene-1)?.status!=='completed';
    const ready=connected&&(!current||current.status==='failed');
    show('order',ready&&!missing);show('wait',ready&&missing);
    text($('wait'),'Rond eerst scène '+number(scene-1)+' af in dit formaat. Gebruik daarna het laatste beeld van die video.');
    show('uploader',scene>1);show('startHint',scene===1);
    text($('startHint'),'De Brisket-foto in dit formaat is het eerste beeld.');
    text($('frameHint'),'Standaard gebruiken we automatisch het laatste beeld van scène '+number(scene-1)+'. Kies alleen voor handmatige vervanging een JPEG of PNG tot 2,8 MB.');
  }
  function clearPrices(){show('estimate',false);show('prices',false);warn()}
  function resetFrame(){$('frame').value='';clearPrices()}
  $('frame').onchange=clearPrices;
  document.querySelectorAll('[data-format]').forEach(btn=>{
    btn.onclick=()=>{if(format!==btn.dataset.format&&!locked){format=btn.dataset.format;resetFrame();paint()}};
  });
  async function frameURL(){
    const file=$('frame').files[0];
    if(!file)return 'previous';
    if(!['image/png','image/jpeg'].includes(file.type) || !file.size || file.size>2800000)
      throw Error('Kies een PNG- of JPEG-bestand tot 2,8 MB.');
    const pic=await createImageBitmap(file).catch(()=>{throw Error('Dit bestand is geen leesbare afbeelding.')});
    const ratio=pic.width/pic.height;
    pic.close();
    if(Math.abs(ratio/(format==='desktop'?16/9:9/16)-1)>.006)
      throw Error('Kies een beeld met de verhouding voor '+formats[format]+'.');
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=()=>reject(Error('Het beeld kon niet worden gelezen.'));
      reader.readAsDataURL(file);
    });
  }
  function confirm(which,title,charge,caution,label,action){
    confirmAction=action;
    text($('which'),which);text($('question'),title);text($('charge'),charge);
    text($('caution'),caution);text($('accept'),label);
    $('confirmation').showModal();
  }
  $('cancel').onclick=()=>$('confirmation').close();
  $('confirmation').onclose=()=>{confirmAction=null};
  $('accept').onclick=()=>{
    const send=confirmAction;confirmAction=null;
    $('confirmation').close();if(send)send();
  };
  $('retry').onclick=init;
  $('login').onsubmit=e=>{
    e.preventDefault();
    perform('Inloggen…',async()=>{
      const password=$('password').value;$('password').value='';
      await api('login',{password});await load();
    });
  };
  $('logout').onclick=()=>perform('Uitloggen…',async()=>{
    await api('logout');available=null;state={loggedIn:false,configured:true};paint();
  });
  $('connect').onclick=()=>perform('Verbinding voorbereiden…',async()=>{
    const url=https((await api('connect')).url,true);
    if(!url)throw Error('De aanmeldlink van Higgsfield is ongeldig.');
    location.assign(url);
  });
  $('disconnect').onclick=()=>confirm('Higgsfield','Ontkoppelen?','De studio verliest toegang tot dit account.',
    'Lopende opdrachten worden hiermee niet geannuleerd.','Ontkoppelen',()=>perform('Ontkoppelen…',async()=>{
      await api('disconnect');available=null;resetFrame();await load();
    }));
  $('balance').onclick=()=>perform('Tegoed ophalen…',async()=>{
    available=(await api('balance')).credits;paint();
  });
  $('refresh').onclick=()=>perform('Status ophalen…',async()=>{
    await api('refresh',{format,scene});await load();
  });
  $('compare').onclick=()=>perform('Prijzen vergelijken…',async()=>{
    clearPrices();
    const data={scene,format};
    if(scene>1)data.frame=await frameURL();
    const result=await api('compare',data);
    available=result.credits;paint();
    const box=$('prices');
    box.replaceChildren();
    node('p',box,'Seedance 2.0 · '+formats[format]+' · alleen prijsindicaties');
    for(const row of result.rows){
      const name=(row.mode==='fast'?'Fast ':'')+row.resolution+' · '+row.duration+' s';
      node('small',box,name+' — '+(row.credits===null?'geen prijs':credits(row.credits)+' per scène · '+credits(row.credits*6)+' voor zes'));
    }
    node('p',box,'Bij gelijke prijs per scène, zonder herkansingen. De opname-instellingen blijven ongewijzigd.');
    show('prices',true);
  });
  $('quote').onclick=()=>perform('Kosten berekenen…',async()=>{
    show('estimate',false);
    const data={scene,format};
    if(scene>1)data.frame=await frameURL();
    const result=await api('quote',data);
    const {quote,cost}=result;
    available=result.credits;paint();
    if(!Number.isFinite(cost)||cost<0||!Number.isFinite(available))
      throw Error('De prijsopgave is onvolledig. Er is geen opname gestart.');
    const remaining=state.budget-state.spent;
    const summary='Seedance 2.0 · '+(format==='desktop'?'4 seconden in 1080p':'8 seconden in 720p')+' kost '+credits(cost)+'. Bij dezelfde prijs kosten zes scènes in dit formaat '+credits(cost*6)+'.';
    text($('estimate'),summary+' Dit is een schatting zonder herkansingen. Resterend projectbudget is '+credits(remaining)+'.');
    show('estimate',true);
    if(!quote || !state.enabled)return;
    if(cost>available)throw Error('Onvoldoende tegoed. Deze opname kost '+credits(cost)+'.');
    confirm(formats[format]+' · '+number(scene)+' · '+scenes[scene-1][1],'Opname starten?',
      summary+' Na deze opname blijft er '+credits(remaining-cost)+' van het projectbudget over.',
      'Je geeft alleen akkoord voor deze scène. De prijsopgave is vijf minuten geldig. Een gestarte opname kun je niet terugdraaien.',
      'Akkoord voor '+credits(cost),()=>perform('Opname starten…',async()=>{
        let response;
        try{response=await api('start',{quote,approvedCost:cost})}
        catch(e){
          try{await load()}catch{ /* Toon de oorspronkelijke fout. */ }
          throw Error(e.message+' Controleer de opdrachtstatus voor je opnieuw begint.');
        }
        resetFrame();available=null;
        state.jobs=[response,...jobs().filter(j=>j.format!==format||j.scene!==scene)];
        paint();
        await load();
      }));
  });
  init();
})();
