#!/usr/bin/env node
// Vuurpost. Alleen lokale bestanden. Geen upload, modelaanroep of betaling.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const { join } = path;
const root = __dirname;
const site = join(root, '..', 'public');
const check = join(root, 'controle');
const formats = ['desktop', 'mobiel'];
const numbers = ['01','02','03','04','05','06'];
const sources = formats.flatMap(f => numbers.map(n => [f,n]));
const source = (f,n) => join(root, 'bron', f, n + '.mp4');
const fail = msg => { throw new Error(msg); };
const mkdir = p => fs.mkdirSync(p, {recursive:true});
const save = (p,s) => fs.writeFileSync(p,s,'utf8');
const read = p => fs.readFileSync(p,'utf8');
const hash = p => createHash('sha256').update(fs.readFileSync(p)).digest('hex');
function run(bin, args) {
  const res = spawnSync(bin, ['-v','error',...args], { windowsHide:true, maxBuffer:4*1024*1024 });
  if(res.error) fail(bin + ' kon niet starten. ' + res.error.message);
  if(res.status !== 0 || res.stderr.length) fail(bin + ' ' + res.stderr.toString().trim());
  return res.stdout;
}
const ff = (...args) => run('ffmpeg',['-nostdin','-xerror','-y',...args]);
const input = p => ['-protocol_whitelist','file','-f','mov','-i',p];
function inspect(file,f) {
  if(!fs.existsSync(file)) fail('Bestand ontbreekt. ' + file);
  const info = JSON.parse(run('ffprobe',['-count_frames','-show_streams','-of','json',...input(file)]));
  const streams = info.streams.filter(v => v.codec_type === 'video' && !v.disposition?.attached_pic);
  if(streams.length!==1 || streams[0].index!==info.streams.find(v=>v.codec_type==='video').index)
    fail('Gebruik één videostream zonder ingebedde thumbnail. ' + file);
  const v=streams[0], frames=Number(v.nb_read_frames), duration=Number(v.duration);
  const ratio=f==='desktop'?16/9:9/16;
  const rotated = v.side_data_list?.some(s => Number(s.rotation)) || Number(v.tags?.rotate);
  if(rotated || Math.abs(v.width/v.height/ratio-1)>.006 || Math.min(v.width,v.height)<720 ||
     ![undefined,'N/A','1:1','0:1'].includes(v.sample_aspect_ratio))
    fail('Verwacht vierkante pixels, korte zijde vanaf 720 px en native ' + (f==='desktop'?'16:9':'9:16') + ' zonder rotatiemetadata. ' + file);
  if(!Number.isInteger(frames) || frames<48 || !(duration>=3.9 && duration<=12.1) || frames/duration<19 || frames/duration>61)
    fail('Verwacht een decodeerbare clip van 4 tot 12 seconden met 20 tot 60 beelden per seconde. ' + file);
  return {width:v.width, height:v.height, frames, duration};
}
function capture(f,n,all=false) {
  const p = source(f,n), dir=join(check,f,n);
  const meta = inspect(p,f);
  mkdir(dir);
  const end=meta.frames-1;
  const indices = all ? [0,.25,.5,.75,1] : [0,1];
  const names = all ? ['eerste','kwart','midden','driekwart','laatste'] : ['eerste','laatste'];
  const expr = indices.map(x=>'eq(n\\,'+Math.round(x*end)+')').join('+');
  const tag=randomUUID();
  ff(...input(p),'-map','0:v:0','-vf','select='+expr,'-fps_mode','passthrough',join(dir,tag+'-%d.png'));
  names.forEach((name,k)=>fs.renameSync(join(dir,tag+'-'+(k+1)+'.png'),join(dir,name+'.png')));
  const last=join(dir,'laatste.png');
  if(fs.statSync(last).size>2800000) {
    ff('-i',last,'-frames:v','1','-q:v','2',join(dir,'laatste.jpg'));
    console.log('Gebruik laatste.jpg voor de upload. Het originele PNG-bestand blijft bewaard.');
  }
  console.log(f+' '+n+'  '+meta.width+' × '+meta.height+'  '+meta.frames+' frames  '+meta.duration.toFixed(2)+' s');
  return meta;
}
function seam(a,b) {
  // Vergelijk de compositie met kleine RGB-kopieën. De controleur beoordeelt de echte frames.
  const pixels = file => ff('-i',file,'-vf','scale=96:96:flags=area','-pix_fmt','rgb24','-f','rawvideo','pipe:1');
  const left=pixels(a), right=pixels(b);
  return (left.reduce((sum,c,i)=>sum+Math.abs(c-right[i]),0)/left.length).toFixed(2);
}
function snapshot() {
  return Object.fromEntries(sources.map(([f,n])=>[f+'/'+n,hash(source(f,n))]));
}
function control() {
  const before = JSON.stringify(snapshot());
  let html='<!doctype html><html lang="nl"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Controle Vuurpost</title>'+
    '<style>body{background:#181411;color:#fff1d8;max-width:1220px;margin:3vw auto;padding:0 12px;font:16px/1.5 system-ui}h1,h2{color:#ff763b}section{display:flex;gap:4px}a{flex:1;min-width:0}img{width:100%}article{max-width:850px;margin:30px auto}</style>'+
    '<h1>Vuurpost · filmcontrole</h1><p>Klik voor volledig formaat. Elke rij toont het begin, een kwart, de helft, driekwart en het einde. Beoordeel ook beweging en timing in de originele clips.</p>';
  const img = name => '<a href="'+name+'.png"><img alt="'+name+'" src="'+name+'.png"></a>';
  for(const f of formats) {
    html+='<h2>'+f+'</h2>';
    let prev=null, ref=null;
    for (const n of numbers) {
      const meta=capture(f,n,true);
      if(ref && (ref.width!==meta.width || ref.height!==meta.height))
        fail('Houd de resolutie binnen de reeks gelijk. ' + f + ' ' + n);
      ref=meta;
      const dir=f+'/'+n+'/';
      if(prev) {
        const diff=seam(join(check,prev+'laatste.png'),join(check,dir+'eerste.png'));
        html+='<article><b>Overgang naar '+n+'</b> · gemiddeld kleurverschil '+diff+' op 255<section>'+img(prev+'laatste')+img(dir+'eerste')+'</section></article>';
        console.log('  Overgang naar '+n+'  gemiddeld kleurverschil '+diff+' / 255');
      }
      html+='<h3>'+f+' '+n+'</h3><section>'+['eerste','kwart','midden','driekwart','laatste'].map(k=>img(dir+k)).join('')+'</section>';
      prev=dir;
    }
  }
  if(before!==JSON.stringify(snapshot())) fail('De bestanden zijn gewijzigd tijdens de controle. Controleer opnieuw.');
  save(join(check,'index.html'),html+'</html>');
  save(join(check,'bronnen.json'),before);
  console.log('Bekijk de twaalf clips en de tien overgangen. Open '+join(check,'index.html'));
}
function publish() {
  const record=join(check,'bronnen.json');
  const unchanged = () => fs.existsSync(record) && read(record)===JSON.stringify(snapshot());
  if(!unchanged()) fail('Voer eerst de controle uit op de huidige twaalf bronbestanden.');
  const manifest=join(site,'films.js');
  if(!fs.existsSync(manifest) || !fs.existsSync(join(site,'index.html'))) fail('De map ../public met films.js en index.html ontbreekt.');
  const version='reeks-'+Date.now();
  const rel='assets/film/'+version+'/';
  const dest=join(site,rel);
  mkdir(dest);
  const table=numbers.map(()=>({}));
  for (const [f,n] of sources) {
    const mobile=f==='mobiel', type=mobile?'Mobile':'';
    const filename=n+(mobile?'-m':'');
    const video=join(dest,filename+'.mp4'), poster=join(dest,filename+'.webp');
    const filter=mobile?'scale=720:1280:flags=lanczos,setsar=1':'crop=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1';
    const gop=mobile?'4':'8';
    ff(...input(source(f,n)),'-map','0:v:0','-an','-sn','-dn','-map_metadata','-1','-map_chapters','-1',
       '-vf',filter,'-c:v','libx264','-preset','medium','-crf',mobile?'23':'20','-pix_fmt','yuv420p',
       '-g',gop,'-keyint_min',gop,'-sc_threshold','0','-movflags','+faststart',video);
    inspect(video,f);
    ff(...input(video),'-frames:v','1','-c:v','libwebp','-quality','92',poster);
    table[Number(n)-1]['clip'+type]=rel+filename+'.mp4';
    table[Number(n)-1]['still'+type]=rel+filename+'.webp';
    console.log('Gereed '+filename);
  }
  if(!unchanged()) fail('Bronnen gewijzigd. De bestaande filmselectie blijft actief.');
  const backup=join(check,version+'-vorige-films.js');
  fs.copyFileSync(manifest,backup,fs.constants.COPYFILE_EXCL);
  const temp=join(site,version+'.tmp');
  save(temp,'window.VP_FILMS = '+JSON.stringify(table,null,2)+';\n');
  fs.renameSync(temp,manifest);
  console.log('Lokaal actief. Vorige filmselectie bewaard in '+backup);
}
try {
  const [cmd,arg,num]=process.argv.slice(2);
  if(cmd==='start') {
    for (const f of formats) {
      mkdir(join(root,'bron',f));
      const src=join(site,'assets',f==='desktop'?'brisket.webp':'brisket-m.webp');
      mkdir(join(check,f));
      ff('-i',src,'-vf',f==='desktop'?'crop=1664:936':'null','-frames:v','1',join(check,f,'start.png'));
    }
    console.log('Startbeelden en bronmappen zijn gereed.');
  } else if(cmd==='frames' && formats.includes(arg) && numbers.includes(num)) {
    capture(arg,num); console.log('Gebruik het laatste beeld voor de volgende clip. '+join(check,arg,num,'laatste.png'));
  } else if(cmd==='controle') control();
  else if(cmd==='importeer' && arg==='--goedgekeurd') publish();
  else {
    console.log('node film.cjs start | frames desktop 01 | frames mobiel 01 | controle | importeer --goedgekeurd');
    if(cmd && cmd!=='--help') process.exitCode=1;
  }
} catch(e) { console.error('Gestopt. '+e.message); process.exitCode=1; }
