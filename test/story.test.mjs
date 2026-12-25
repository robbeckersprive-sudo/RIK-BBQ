import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

const playerSource=await readFile(new URL('../public/frames.js',import.meta.url),'utf8');

for(const format of ['desktop','mobiel']){
  test('Scrollfilm '+format+' leest echte beeldgroepen en geeft ze weer vrij',async()=>{
    const bytes=await readFile(new URL('../public/assets/film/'+format+'.mp4',import.meta.url));
    const shown=[],chunks=[],pending=[];
    let closed=0,frames=0,count=0,decoderClosed=false;
    const canvas={
      classList:{toggle(){}},remove(){},
      getContext:()=>({drawImage(frame){shown.push(frame.number)}})
    };
    class Decoder{
      constructor(opts){this.output=opts.output}
      configure(opts){assert.match(opts.codec,/^avc1\.[a-f\d]{6}$/)}
      decode(chunk){
        const number=Math.round(chunk.timestamp*24/1e6);
        chunks.push([number,chunk.type]);
        assert.ok(chunk.data.length);
        pending.push(()=>{frames++;this.output({number,timestamp:chunk.timestamp,close(){closed++}})});
      }
      close(){decoderClosed=true}
    }
    const api={VideoDecoder:Decoder,EncodedVideoChunk:class{constructor(opts){Object.assign(this,opts)}},
      document:{createElement:()=>canvas},navigator:{},location:{protocol:'https:'},ReadableStream,
      TextDecoder,Blob,AbortController,setTimeout,clearTimeout,fetch:async()=>new Response(bytes,{
        headers:{'content-length':String(bytes.length)}
      })};
    runInNewContext(playerSource,{...api,window:api});
    let fallback=false;
    const player=api.createFramePlayer({
      url:'assets/film/'+format+'.mp4',images:{append(){}},onReady(){},fallback(){fallback=true},
      select:(t,n)=>{count=n;return Math.min(n-1,Math.floor(t*n))}
    });
    try{
      await new Promise(resolve=>setImmediate(resolve));
      const drain=()=>{while(pending.length)pending.shift()()};
      drain();
      assert.equal(fallback,false);
      assert.ok(count>24);
      player.seek(13.5/count);
      drain();
      assert.deepEqual(chunks.slice(1),[[10,'key'],[11,'delta'],[12,'delta'],[13,'delta']]);
      player.seek(11.5/count);
      assert.equal(chunks.length,5,'Terugscrollen gebruikt een bewaard beeld');
      player.seek(.5);
      player.seek(1);
      drain();
      assert.deepEqual(shown.slice(0,3),[0,13,11]);
      assert.equal(shown.at(-1),count-1);
      assert.equal(fallback,false);
    }finally{player.destroy()}
    assert.equal(decoderClosed,true);
    assert.equal(frames,closed);
  });
}
