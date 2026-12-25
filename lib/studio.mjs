import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { origin, configured, redis } from './config.mjs';
import * as oauth from './oauth.mjs';
import { withProvider } from './provider.mjs';
import { endFrame } from './end-frame.mjs';

const prefix = 'rikbbq:studio:';
const ledgerKey = prefix+'ledger';
const sessionName = '__Host-rikstudio';
const secretId = () => randomBytes(32).toString('base64url');
const isId = s => typeof s === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(s);
const hash = s => createHash('sha256').update(s).digest();
const sessionKey = id => prefix+'login:'+hash(process.env.RIK_ADMIN_SECRET+'|'+id).toString('hex');
const cookie = (id,age) => sessionName+'='+id+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+age;
const slot = ({format,scene}) => format+':'+scene;
const limit = (name, cap) => {
  const value = Number(process.env[name] ?? cap);
  return Number.isFinite(value) && value > 0 ? Math.min(value, cap) : 0;
};
class Problem extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function check(ok,status=400,message='Controleer de aanvraag.') {
  if (!ok) throw new Problem(status,message);
}
function input(body, fields) {
  check(Object.keys(body).every(key => key === 'action' || fields.includes(key)));
}
function sceneOf({format, scene}) {
  check(['desktop','mobiel'].includes(format) && Number.isInteger(scene) && scene>=1 && scene<=6);
  return {format,scene};
}
function ready(ledger, selection) {
  const {scene,format} = selection;
  const job = ledger.jobs[slot(selection)];
  check(!job || job.status === 'failed',409,'Deze scène staat al in de studio. Controleer de status.');
  check(scene===1 || ledger.jobs[slot({format,scene:scene-1})]?.status === 'completed',
    409,'Rond eerst de vorige scène in dit formaat af.');
}
async function startingImage({format,scene}, frame, previous) {
  const landscape = format==='desktop';
  let source;
  if (scene===1) {
    check(frame===undefined);
    source = await readFile(join(process.cwd(),'public','assets',landscape?'brisket.webp':'brisket-m.webp'));
  } else if (frame==='previous') {
    try { source=await endFrame(previous); }
    catch {throw new Problem(502,'Laatste beeld niet beschikbaar. Controleer de vorige video of kies het laatste frame als bestand.');}
  } else {
    check(typeof frame==='string' && frame.length<3800000 && /^data:image\/(jpeg|png);base64,/.test(frame),
      400,'Voeg het laatste beeld toe als JPEG of PNG.');
    source = Buffer.from(frame.slice(frame.indexOf(',')+1),'base64');
    check(source.length<=2800000 && source.length>0,413,'Gebruik een beeld tot 2,8 MB.');
  }
  try {
    const photo=sharp(source,{limitInputPixels:12500000,failOn:'warning'});
    const info=await photo.metadata();
    if (scene>1) {
      check(['jpeg','png'].includes(info.format) && (frame==='previous'||frame.startsWith('data:image/'+info.format+';')) &&
        (!info.orientation || info.orientation===1) && (info.pages || 1)===1 &&
        Math.min(info.width,info.height)>=360 && Math.abs(info.width/info.height/(landscape?16/9:9/16)-1)<=.006);
    }
    return await photo.resize(landscape?1920:1080,landscape?1080:1920,{fit:'cover'}).jpeg({quality:95}).toBuffer();
  } catch {throw new Problem(400,'Gebruik één geldig beeld in de gekozen beeldverhouding.');}
}
const release = "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0";
const save = "if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end redis.call('SET',KEYS[2],ARGV[2]) return 1";
const throttle = "local n=redis.call('INCR',KEYS[1]) if n==1 then redis.call('EXPIRE',KEYS[1],60) end return n";

// Single-owner studio. All writes are fenced by the same Redis lease, including
// the pre-submit reservation. An interrupted submission is never retried.
export function studio(db=redis, auth=oauth, run=withProvider) {
  async function locked(operation) {
    const lock=prefix+'lock', key=secretId();
    check(await db('SET',lock,key,'NX','EX',180),409,'De studio is bezig. Probeer het zo opnieuw.');
    try {
      return await operation(async ledger => {
        check(await db('EVAL',save,2,lock,ledgerKey,key,JSON.stringify(ledger))===1,409,'De bewerking is verlopen.');
      });
    } finally { await db('EVAL',release,1,lock,key).catch(()=>{}); }
  }
  async function readLedger() {
    const data=await db('GET',ledgerKey);
    const ledger=data===null ? {spent:0,jobs:{}} : JSON.parse(data);
    check(Number.isFinite(ledger.spent) && ledger.spent>=0 && ledger.jobs && typeof ledger.jobs==='object',503,'Budget niet beschikbaar.');
    return ledger;
  }
  async function session(req) {
    const entry=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(sessionName+'='));
    const id=entry?.slice(sessionName.length+1);
    return isId(id) && await db('GET',sessionKey(id))==='1' ? id : null;
  }
  function host(req) {return req.headers.host===new URL(origin()).host;}
  async function callback(req,res) {
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    let ok=false;
    try {
      check(configured() && req.method==='GET' && host(req));
      const id=await session(req);
      check(id);
      const params=new URL(req.url,origin()).searchParams;
      await locked(async()=>{
        await db('INCR',prefix+'epoch');
        await auth.complete(id,params.get('code'),params.get('state'));
      });
      ok=true;
    } catch { /* Never echo an OAuth error, state or authorization code. */ }
    res.writeHead(303,{Location:ok?'/studio':'/studio?oauth=error'});
    res.end();
  }
  async function action(req,res) {
    check(req.method==='POST',405,'Alleen POST is toegestaan.');
    check(req.headers['x-rik-studio']==='1' && /^application\/json(?:;|$)/i.test(req.headers['content-type']||''),403);
    check(Number(req.headers['content-length'] || 0)<=3900000,413);
    let b;
    try { b=req.body; if(typeof b==='string'||Buffer.isBuffer(b)) b=JSON.parse(b.toString()); }
    catch {throw new Problem(400,'Ongeldige JSON.');}
    check(b && typeof b==='object' && !Array.isArray(b) && typeof b.action==='string');
    if (!configured() || !host(req)) {
      if (b.action==='state') return {configured:false,loggedIn:false};
      throw new Problem(503,'De studio is op dit domein nog niet ingesteld.');
    }
    check(req.headers.origin===origin(),403,'Open de studio op het ingestelde domein.');
    if (b.action==='login') {
      input(b,['password']);
      check(await db('EVAL',throttle,1,prefix+'attempts')<=15,429,'Probeer het over een minuut opnieuw.');
      check(typeof b.password==='string' && b.password.length<=1024 &&
        timingSafeEqual(hash(b.password),hash(process.env.RIK_ADMIN_SECRET)),401,'De toegangscode klopt niet.');
      const id=secretId();
      check(await db('SET',sessionKey(id),'1','EX',14400),503);
      res.setHeader('Set-Cookie',cookie(id,14400));
      return {ok:true};
    }
    const id=await session(req);
    const enabled=process.env.RIK_ENABLE_RENDER==='true';
    const max=limit('RIK_MAX_CREDITS',55), budget=limit('RIK_BUDGET_CREDITS',660);
    if (b.action==='state') {
      input(b,[]);
      if (!id) return {configured:true,loggedIn:false};
      const {spent,jobs}=await readLedger();
      return {configured:true,loggedIn:true,connected:await auth.connected(),enabled,limit:max,budget,spent,jobs:Object.values(jobs)};
    }
    check(id,401,'Log opnieuw in bij de studio.');
    if (b.action==='logout') {
      await db('DEL',sessionKey(id));
      res.setHeader('Set-Cookie',cookie('',0));
      return {ok:true};
    }
    return locked(async persist=>{
      if (b.action==='connect') {
        input(b,[]);
        return {url:await auth.begin(id)};
      }
      if (b.action==='disconnect') {
        input(b,[]);
        await db('INCR',prefix+'epoch');
        await auth.disconnect();
        return {ok:true};
      }
      check(['balance','refresh','quote','compare','start'].includes(b.action));
      check(await auth.connected(),409,'Verbind eerst met Higgsfield.');
      const provider=async fn=>run(await auth.token(),fn);
      if (b.action==='balance') {
        input(b,[]);
        return provider(async p=>({credits:await p.balance()}));
      }
      const ledger=await readLedger();
      if (b.action==='refresh') {
        input(b,['format','scene']);
        const job=ledger.jobs[slot(sceneOf(b))];
        check(job?.jobId,409,'Er is geen bevestigde opdracht voor deze scène.');
        const result=await provider(p=>p.status(job.jobId));
        Object.assign(job,result);
        await persist(ledger);
        return job;
      }
      if (b.action==='start') check(enabled,403,'Betaalde opnamen staan uit.');
      const epoch=await db('GET',prefix+'epoch');
      const quoteKey=nonce=>prefix+'quote:'+hash(id+':'+nonce).toString('hex');
      function affordable(cost,credits) {
        check(Number.isFinite(cost) && cost>=0 && cost<=max && cost+ledger.spent<=budget,
          409,Number.isFinite(cost) ? `Prijsopgave: ${cost} credits. Deze opname is geblokkeerd door de prijs of het budget.` : 'De prijs kon niet worden vastgesteld.');
        check(credits>=cost,409,'Onvoldoende tegoed bij Higgsfield.');
      }
      if (b.action==='quote' || b.action==='compare') {
        input(b,['format','scene','frame']);
        const selection=sceneOf(b);
        ready(ledger,selection);
        const {format,scene}=selection;
        const frame=await startingImage(selection,b.frame,ledger.jobs[slot({format,scene:scene-1})]);
        const prompt=await readFile(join(process.cwd(),'film','prompts',format,'0'+scene+'.txt'),'utf8');
        return provider(async p=>{
          const credits=await p.balance();
          const mediaId=await p.upload(frame,'image/jpeg');
          const params={prompt,ratio:format==='desktop'?'16:9':'9:16',mediaId};
          if (b.action==='compare') return {credits,rows:await p.compare(params)};
          const cost=await p.quote(params);
          if (!enabled) return {cost,credits,quote:null};
          affordable(cost,credits);
          const quote=secretId();
          check(await db('SET',quoteKey(quote),JSON.stringify({selection,params,cost,epoch}),'EX',300,'NX'),503);
          return {quote,cost,credits};
        });
      }
      input(b,['quote','approvedCost']);
      check(isId(b.quote));
      const ticket=JSON.parse(await db('GETDEL',quoteKey(b.quote)));
      check(ticket && epoch===ticket.epoch,409,'Vraag een nieuwe prijs op. De prijsopgave is verlopen of al gebruikt.');
      const {params,selection,cost}=ticket;
      check(b.approvedCost===cost,409,'Bevestig eerst de actuele prijs van deze opname.');
      ready(ledger,selection);
      return provider(async p=>{
        const credits=await p.balance();
        const latest=await p.quote(params);
        check(latest===cost,409,'De prijs is gewijzigd. Vraag een nieuwe prijs op.');
        affordable(cost,credits);
        const job={...selection,cost,status:'unknown',jobId:''};
        ledger.jobs[slot(selection)]=job;
        ledger.spent+=cost;
        await persist(ledger);
        try {
          job.jobId=await p.generate(params);
          job.status='pending';
          await persist(ledger);
        } catch {throw new Problem(502,'Start niet bevestigd. Het bedrag blijft gereserveerd. Controleer de opdracht bij Higgsfield.');}
        return job;
      });
    });
  }
  async function handle(req,res) {
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('Content-Type','application/json; charset=utf-8');
    try {res.end(JSON.stringify(await action(req,res)));}
    catch(e) {
      res.statusCode=e instanceof Problem ? e.status : 502;
      res.end(JSON.stringify({error:e instanceof Problem ? e.message :
        e?.code==='PROVIDER_ERROR' && e.resultHost ? 'Video gereed. Controleer het afleverdomein '+e.resultHost+' voordat je de video opent.' :
        e?.code==='PROVIDER_ERROR' ? 'Higgsfield kon deze actie niet bevestigen. Controleer de verbinding en het tegoed.' :
        'Controleer de studio-instellingen en de verbinding met de opslag en Higgsfield.'}));
    }
  }
  return {handle,callback};
}

