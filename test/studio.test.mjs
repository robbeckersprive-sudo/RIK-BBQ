import {test} from 'node:test';
import assert from 'node:assert/strict';
import {studio} from '../lib/studio.mjs';
import sharp from 'sharp';
Object.assign(process.env,{
  VERCEL_ENV:'production', RIK_ORIGIN:'https://demo.example', RIK_ADMIN_SECRET:'s'.repeat(48),
  RIK_OAUTH_KEY:Buffer.alloc(32,7).toString('base64'), UPSTASH_REDIS_REST_TOKEN:'mock',
  UPSTASH_REDIS_REST_URL:'https://test.upstash.io', RIK_ENABLE_RENDER:'true',
  RIK_MAX_CREDITS:'55', RIK_BUDGET_CREDITS:'80'
});
const selection={format:'desktop',scene:1};
const admin=process.env.RIK_ADMIN_SECRET;

function fake(){
  let store=new Map(),session='';
  const get=k=>store.get(k)??null;
  const incr=k=>{const n=Number(get(k))+1;store.set(k,String(n));return n;};
  async function db(op,k,v,...rest){
    if(op==='SET'){
      if(rest.includes('NX') && store.has(k))return null;
      store.set(k,v);
      return 'OK';
    }
    if(op==='GET')return get(k);
    if(op==='GETDEL'){const old=get(k);store.delete(k);return old;}
    if(op==='INCR')return incr(k);
    if(op==='DEL')return Number(store.delete(k));
    if(op==='EVAL'){
      const [lock,a,b,c]=rest;
      if(k.includes('INCR'))return incr(lock);
      if(v===2){
        if(get(lock)!==b)return 0;
        store.set(a,c);return 1;
      }
      return get(lock)===a ? Number(store.delete(lock)) : 0;
    }
    assert.fail(op);
  }
  const provider={
    cost:40,submitted:0,
    balance: async()=>200, upload:async data=>{assert.equal(data[0],255);return 'uploaded';},
    quote:async input=>{provider.latest=input;return provider.cost;},
    generate:async input=>{
      provider.submitted++;
      assert.deepEqual(input,provider.latest);
      if(provider.timeout)throw Error('private data');
      return 'job-1';
    },
    status:async job=>({status:'completed',url:'https://media.higgsfield.ai/'+job})
  };
  const auth={connected:async()=>true,token:async()=>'internal',disconnect:async()=>{}};
  const api=studio(db,auth,async (token,fn)=>fn(provider));
  async function call(action,params={},overrides={}){
    const req={method:'POST',headers:{host:'demo.example',origin:process.env.RIK_ORIGIN,
      cookie:session,'content-type':'application/json','x-rik-studio':'1',...overrides},body:{action,...params}};
    const res={statusCode:200,setHeader(k,v){if(k==='Set-Cookie')session=v.split(';')[0];},end(s){this.body=JSON.parse(s);}};
    await api.handle(req,res);
    return {code:res.statusCode,...res.body};
  }
  const login=()=>call('login',{password:admin});
  return {call,login,provider,store};
}
test('Closed until configured, same-origin admin cookie required, rate-limited login',async()=>{
  const {call,login}=fake();
  assert.equal((await call('state',{}, {host:'preview.example'})).configured,false);
  assert.equal((await call('login',{password:admin},{origin:'https://other.example'})).code,403);
  assert.equal((await call('login',{password:admin},{'x-rik-studio':''})).code,403);
  assert.equal((await call('quote',selection)).code,401);
  assert.equal((await call('login',{password:'x'})).code,401);
  await login();
  assert.equal((await call('state')).loggedIn,true);
  await call('logout');
  assert.equal((await call('state')).loggedIn,false);
  for(let i=0;i<13;i++)await call('login',{password:'x'});
  assert.equal((await login()).code,429);
});
test('Reject client tools, custom prompts, incorrect order and frame overrides',async()=>{
  const {call,login,provider}=fake();
  await login();
  for(const params of [{...selection,prompt:'x'},{...selection,format:'../private'},{...selection,scene:7},{...selection,frame:'url'}])
    assert.equal((await call('quote',params)).code,400);
  assert.equal((await call('generate_video')).code,400);
  assert.equal((await call('quote',{...selection,scene:2})).code,409);
  process.env.RIK_ENABLE_RENDER='false';
  try{
    const estimate=await call('quote',selection);
    assert.equal(estimate.cost,40);
    assert.equal(estimate.quote,null);
    assert.equal((await call('start',{quote:null})).code,403);
  }finally{process.env.RIK_ENABLE_RENDER='true';}
  assert.equal(provider.submitted,0);
});
test('Single submission, refresh, next scene, frame validation and shared budget',async()=>{
  const {call,login,provider}=fake();
  await login();
  const ticket=await call('quote',selection);
  assert.equal(ticket.cost,40);
  assert.equal(provider.latest.ratio,'16:9');
  assert.match(provider.latest.prompt,/brisket/i);
  const a=await Promise.all([0,1].map(()=>call('start',{quote:ticket.quote,approvedCost:40})));
  assert.equal(a.filter(r=>r.status==='pending').length,1);
  assert.equal((await call('start',{quote:ticket.quote})).code,409);
  assert.equal((await call('quote',selection)).code,409);
  assert.equal((await call('refresh',selection)).status,'completed');
  const next={format:'desktop',scene:2};
  assert.equal((await call('quote',{...next,frame:'data:image/png;base64,ZWVl'})).code,400);
  const bytes=await sharp({create:{width:640,height:360,channels:3,background:'black'}}).png().toBuffer();
  const q=await call('quote',{...next,frame:'data:image/png;base64,'+bytes.toString('base64')});
  assert.equal((await call('start',{quote:q.quote,approvedCost:40})).code,200);
  assert.equal((await call('quote',{format:'mobiel',scene:1})).code,409);
  assert.equal(provider.latest.ratio,'9:16');
  assert.equal((await call('state')).spent,80);
  assert.equal(provider.submitted,2);
});
test('Quote bound to session and account, price rise and per-job limit fail closed',async()=>{
  const {call,login,provider}=fake();
  await login();
  let q=await call('quote',selection);
  await login();
  assert.equal((await call('start',{quote:q.quote})).code,409);
  q=await call('quote',selection);
  await call('disconnect');
  assert.equal((await call('start',{quote:q.quote})).code,409);
  q=await call('quote',selection);
  provider.cost=41;
  assert.equal((await call('start',{quote:q.quote,approvedCost:40})).code,409);
  provider.cost=56; const blocked=await call('quote',selection); assert.equal(blocked.code,409); assert.match(blocked.error,/Prijsopgave: 56 credits/);
  assert.equal((await call('quote',selection)).code,409);
  assert.equal(provider.submitted,0);
});
test('Ambiguous start keeps its reservation and prevents duplicate charge',async()=>{
  const {call,login,provider}=fake();
  await login();
  const {quote}=await call('quote',selection);
  provider.timeout=true;
  const failure=await call('start',{quote,approvedCost:40});
  assert.equal(failure.code,502);
  assert.doesNotMatch(failure.error,/private data/);
  const state=await call('state');
  assert.equal(state.spent,40);
  assert.equal(state.jobs[0].status,'unknown');
  assert.equal((await call('quote',selection)).code,409);
  assert.equal(provider.submitted,1);
});
test('No paid start without approval of this exact price',async()=>{
  const {call,login,provider}=fake();
  await login();
  for(const approvedCost of [undefined,0,39,41]){
    const {quote}=await call('quote',selection);
    assert.equal((await call('start',{quote,approvedCost})).code,409);
  }
  assert.equal(provider.submitted,0);
  assert.equal((await call('state')).spent,0);
});

