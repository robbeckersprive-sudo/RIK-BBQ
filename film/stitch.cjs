#!/usr/bin/env node
// Lokale montage. Vereist Node.js 22, FFmpeg met libx264/libwebp en FFprobe.
// node film/stitch.cjs [--plan film/plan.json]
// Voorbeeld van een optioneel plan (dezelfde velden gelden ook voor mobiel)
// {"desktop":{"trims":[[0,0],[1,0],[0,0],[0,0],[0,0],[0,0]],
//   "overlap":[3,3,3,3,3],"sides":[0.5,0.5,0.5,0.5],"maxrate":6000}}
// trims verwijdert per clip de eerste en laatste opgegeven aantallen frames.
// overlap telt frames per overgang, sides zijn de posities van de bijgerechten
// binnen de bijgesneden clips 02 t/m 05. maxrate is de videolimiet in kbit/s.
'use strict';
const fs = require('node:fs');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');

const root = __dirname;
const site = join(root, '..', 'public');
const auditDir = join(root, 'controle');
const names = ['01','02','03','04','05','06'];
const formats = {
  desktop: { width:1920, height:1080, maxrate:6000, poster:'still' },
  mobiel:  { width:720, height:1280, maxrate:2800, poster:'stillMobile' }
};
const fps = 24;
const gop = 5;
const rel = 'assets/film/';
const guard = (condition, msg) => { if (!condition) throw new Error(msg); };
const input = file => ['-protocol_whitelist','file','-threads','2','-f','mov','-i',file];
function run(bin, args) {
  const res = spawnSync(bin, ['-v','error',...args], { windowsHide:true, maxBuffer:48*1024*1024 });
  if (res.error) throw res.error;
  guard(res.status === 0 && !res.stderr.length, bin + ' ' + res.stderr.toString().trim());
  return res.stdout;
}
const ff = (...args) => run('ffmpeg',['-nostdin','-xerror','-y','-filter_threads','2',...args]);
const integer = (n, low, high) => Number.isInteger(n) && n>=low && n<=high;
const list = (v, size) => Array.isArray(v) && v.length===size;
const object = value => value && typeof value==='object' && !Array.isArray(value);

function probe(file, format, encoded = false) {
  guard(fs.existsSync(file),'Bestand ontbreekt. '+file);
  const info = JSON.parse(run('ffprobe', ['-show_streams','-count_frames','-of','json',...input(file)]));
  const streams = info.streams.filter(s=>s.codec_type==='video');
  const v=streams[0], {width,height}=formats[format];
  guard(streams.length===1 && !v.disposition?.attached_pic && v.width===width && v.height===height &&
    !v.side_data_list?.some(s=>Number(s.rotation)) && !Number(v.tags?.rotate) &&
    ['1:1','0:1',undefined,'N/A'].includes(v.sample_aspect_ratio) &&
    v.avg_frame_rate==='24/1' && v.r_frame_rate==='24/1',
    'Verwacht één native '+width+' × '+height+'-video met 24 fps. '+file);
  const count=Number(v.nb_read_frames);
  guard(integer(count,48,encoded ? 1800 : 300),'Ongeldig aantal frames. '+file);
  if (encoded) {
    guard(info.streams.length===1 && v.codec_name==='h264' && v.pix_fmt==='yuv420p' &&
      Math.abs(Number(v.duration)-count/fps)<.001,'Verkeerde uitvoerindeling. '+file);
    const bytes=fs.readFileSync(file);
    guard(bytes.indexOf('moov')>0 && bytes.indexOf('moov')<bytes.indexOf('mdat'),'Faststart ontbreekt.');
    const report = JSON.parse(run('ffprobe',['-show_packets','-show_entries','packet=pts_time,flags','-of','json',...input(file)]));
    let key=-Infinity;
    for (const [i,packet] of report.packets.entries()) {
      if (packet.flags.includes('K')) key=i;
      guard(i-key<gop && Math.abs(Number(packet.pts_time)-i/fps)<.001,'Fout in sleutelbeelden of tijdlijn op frame '+i);
    }
    guard(report.packets.length===count,'Niet alle frames zijn gecodeerd.');
  }
  return count;
}

function timeline(format, options={}) {
  guard(object(options) && Object.keys(options).every(k=>['trims','overlap','sides','maxrate','tongs','alignSteak'].includes(k)),
    'Onbekende montageoptie voor '+format);
  const { trims=names.map(()=>[0,0]), overlap=[3,3,3,3,3], sides=[.5,.5,.5,.5], maxrate=formats[format].maxrate }=options;
  guard(list(trims,6) && trims.every(pair=>list(pair,2) && pair.every(v=>integer(v,0,300))), 'Verwacht zes paren bij trims.');
  guard(list(overlap,5) && overlap.every(v=>integer(v,0,12)), 'Verwacht vijf waarden van 0 tot 12 bij overlap.');
  guard(list(sides,4) && sides.every(v=>Number.isFinite(v) && v>0 && v<1), 'Verwacht vier fracties bij sides.');
  guard(integer(maxrate,800,30000),'Ongeldige maxrate.');
  let total=0;
  const clips=names.map((n,i)=>{
    const file=join(root,'bron',format,n+'.mp4');
    const [head,tail]=trims[i], size=probe(file,format)-head-tail;
    const left=overlap[i-1]||0, right=overlap[i]||0;
    guard(size-left-right>=24,'Te weinig beelden over in '+file);
    const start=total-left;
    total=start+size;
    return {file,head,size,left,right,start};
  });
  const chapters=clips.map(c=>c.start+Math.floor(c.left/2));
  const frames=[0];
  for (let i=1;i<=5;i++) {
    frames.push(chapters[i]);
    if (i<5) frames.push(clips[i].start+Math.round((clips[i].size-1)*sides[i-1]));
  }
  frames.push(total);
  guard(frames.every((n,i)=>!i || n>frames[i-1]),'Bijgerecht valt buiten het eigen hoofdstuk.');
  // Een fractie van een frame voorkomt dat de speler door afronding het vorige beeld toont.
  const cues=frames.map(n=>n===0?0:n===total?1:Number(((n+.3)/total).toFixed(7)));
  return {clips,chapters,frames,cues,total,maxrate,tongs:format==='desktop'&&options.tongs===true,
    alignSteak:format==='mobiel'&&options.alignSteak===true};
}

// Alleen de korte overlappen mengen. De rest van elk beeld blijft in de
// oorspronkelijke YUV420-kleurruimte, met precies één tijdstap per bronframe.
function graph(clips,tongs,alignSteak) {
  const lines=[], sequence=[];
  if(tongs){
    // Clip 04 begint met de tang al in beeld. Laat diezelfde tang tijdens
    // de laatste negen frames van 03 vanuit rechtsboven op de kip landen.
    const end=clips[2].head+clips[2].size-1;
    const d='pow(max(0,('+end+'-t*24)/9),1.25)';
    lines.push('[3:v:0]split=2[rest04][sample]',
      '[sample]trim=end_frame=1,setpts=PTS-STARTPTS,crop=708:456:710:0[steel]',
      '[6:v]format=gray,gblur=sigma=2[matte]',
      '[steel][matte]alphamerge[utensil]',
      "[2:v:0]setpts=PTS-STARTPTS[dish]",
      "[dish][utensil]overlay=x='710+495*"+d+"':y='-452*"+d+"':eof_action=repeat:enable='gte(t,("+end+"-9)/24)'[rest03]");
  }
  for (const [i,c] of clips.entries()) {
    const {head,size,left,right}=c;
    const pieces=[];
    if (left) pieces.push(['in'+i,0,left]);
    pieces.push(['main'+i,left,size-right]);
    if (right) pieces.push(['out'+i,size-right,size]);
    const parts=pieces.map(([label])=>'[src'+label+']').join('');
    const split=pieces.length>1?',split='+pieces.length:'';
    const stream=tongs && (i===2||i===3)?'rest0'+(i+1):i+':v:0';
    let align='';
    if(alignSteak && i===5){
      // Mobiel 05 sluit aan op frame 24 van 06. Vergroot tot 816 × 1452,
      // centreer het bot en laat de correctie in twee seconden aflopen.
      const progress='min(1,n/48)';
      const weight='(1-('+progress+')*('+progress+')*(3-2*'+progress+'))';
      align=",scale=w='720+2*round(48*"+weight+")':h='1280+2*round(86*"+weight+")':eval=frame:flags=lanczos"+
        ",crop=720:1280:x='(iw-720)*40/96':y='(ih-1280)*68/172'";
    }
    lines.push('['+stream+']trim=start_frame='+head+':end_frame='+(head+size)+align+',setsar=1,format=yuv420p'+split+parts);
    for (const [label,a,b] of pieces) {
      lines.push('[src'+label+']trim=start_frame='+a+':end_frame='+b+',settb=1/24,setpts=N['+label+']');
    }
    if (left) {
      // FFmpeg telt N vanaf 1. Eén frame geeft het gemiddelde van de twee aansluitbeelden.
      lines.push('[out'+(i-1)+'][in'+i+']blend=all_expr=A+(B-A)*N/'+(left+1)+':shortest=1[join'+i+']');
      sequence.push('[join'+i+']');
    }
    sequence.push('[main'+i+']');
  }
  lines.push(sequence.join('')+'concat=n='+sequence.length+':v=1:a=0,settb=1/24,setpts=N[film]');
  return lines.join(';');
}

function encode(path, edit, mask) {
  ff('-filter_complex_threads','3',...edit.clips.flatMap(c=>input(c.file)),
    ...(edit.tongs?['-i',mask]:[]),'-filter_complex',graph(edit.clips,edit.tongs,edit.alignSteak),'-map','[film]','-an','-sn','-dn','-map_metadata','-1','-map_chapters','-1',
    '-c:v','libx264','-threads','4','-preset','medium','-crf','18','-maxrate',edit.maxrate+'k',
    '-bufsize',Math.floor(edit.maxrate/2)+'k','-pix_fmt','yuv420p','-bf','0','-r','24','-fps_mode','cfr',
    '-g',String(gop),'-sc_threshold','0','-movflags','+faststart',path);
}

const choose = indexes => 'select='+indexes.map(n=>'eq(n\\,'+n+')').join('+');
function validate(path, format, edit, tmp) {
  const {chapters,total}=edit;
  guard(probe(path,format,true)===total,'Aantal beelden wijkt af in '+path);
  const bytes=fs.statSync(path).size;
  console.log(format+' · '+total+' frames · '+(total/fps).toFixed(2)+' s · '+(bytes/1e6).toFixed(2)+' MB');
  const scale=format==='desktop'?'160:90':'90:160';
  const buf=ff(...input(path),'-vf','scale='+scale+':flags=area,format=gray','-f','rawvideo','pipe:1');
  const length=160*90;
  guard(buf.length===total*length,'Beeldcontrole onvolledig.');
  const change=[0];
  for (let n=0;n<total;n++) {
    let sum=0,lit=0;
    for (let j=n*length;j<(n+1)*length;j++) {
      if (buf[j]>12) lit++;
      if (n) sum+=Math.abs(buf[j]-buf[j-length]);
    }
    guard(lit>length*.01,'Zwart beeld in '+format+' op frame '+n);
    if (n) change.push(sum/length);
  }
  const cuts=chapters.slice(1);
  const joins=cuts.map((n,i)=>{
    const deltas=change.slice(n-5,n+6).map(v=>Number(v.toFixed(2)));
    const peak=Math.max(...deltas);
    console.log('  Naar '+names[i+1]+' · frame '+n+' · grootste helderheidsverschil '+peak+'/255'+
      (peak>12?' · controleer beweging':''));
    return {frame:n,deltas};
  });
  const sample=cuts.flatMap(n=>[-5,-2,0,2,5].map(delta=>n+delta));
  const thumb=format==='desktop'?'288:162':'144:256';
  ff(...input(path),'-vf',choose(sample)+',scale='+thumb+':flags=area,tile=5x5:padding=2',
    '-frames:v','1','-q:v','2',join(tmp,format+'-overgangen.jpg'));
  ff(...input(path),'-vf',choose(chapters),'-fps_mode','passthrough','-c:v','libwebp','-quality','90',
    '-threads','2',join(tmp,format+'-%02d.webp'));
  for (const n of names) guard(fs.statSync(join(tmp,format+'-'+n+'.webp')).size>0,'Poster ontbreekt.');
  return {bytes,total,frames:edit.frames,joins};
}

async function main() {
  const args=process.argv.slice(2);
  if (args[0]==='--help') return console.log('node film/stitch.cjs [--plan film/plan.json]');
  guard(!args.length || (args.length===2 && args[0]==='--plan'),'Gebruik node film/stitch.cjs [--plan film/plan.json]');
  const plan=args.length ? JSON.parse(fs.readFileSync(args[1],'utf8').replace(/^\uFEFF/,'')) : {};
  guard(object(plan) && Object.keys(plan).every(f=>Object.hasOwn(formats,f)), 'Onbekend beeldformaat.');
  const edits=Object.keys(formats).map(f=>[f,timeline(f,plan[f])]);
  fs.mkdirSync(auditDir,{recursive:true});
  const tmp=fs.mkdtempSync(join(auditDir,'montage-'));
  const posters=names.map(()=>({})), movies={}, audit={}, files=[];
  for (const [format,edit] of edits) {
    const mp4=format+'.mp4';
    const path=join(tmp,mp4);
    const mask=join(tmp,'tang.png');
    if(edit.tongs)await require('sharp')(join(root,'tongs.svg')).png().toFile(mask);
    encode(path,edit,mask);
    audit[format]=validate(path,format,edit,tmp);
    files.push(mp4);
    movies[format]={url:rel+mp4,cues:edit.cues};
    names.forEach((n,i)=>{
      const file=format+'-'+n+'.webp';
      files.push(file);
      posters[i][formats[format].poster]=rel+file;
    });
  }
  fs.writeFileSync(join(tmp,'films.js'),'window.VP_FILMS = '+JSON.stringify(posters,null,2)+';\n'+
    'window.VP_MOVIE = '+JSON.stringify(movies,null,2)+';\n');
  fs.writeFileSync(join(tmp,'controle.json'),JSON.stringify({plan,audit},null,2)+'\n');
  // Pas na succesvolle controle van beide films de nieuwe versie lokaal activeren.
  fs.mkdirSync(join(site,rel),{recursive:true});
  for (const file of files) fs.renameSync(join(tmp,file),join(site,rel,file));
  fs.renameSync(join(tmp,'films.js'),join(site,'films.js'));
  console.log('Bekijk de twee contactbladen en controle.json in '+tmp);
}
main().catch(e=>{console.error('Montage gestopt. '+e.message); process.exitCode=1;});
