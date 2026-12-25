// Snelle speler voor de stille, aaneengesloten H.264-montages van film/stitch.cjs.
// Bij een andere bestandsindeling blijft het ingebouwde video-element beschikbaar.
(() => {
  const maxBytes=26*1024*1024;
  const gop=5;
  function readIndex(bytes){
    // Alleen de kop lezen. De mdat van deze twee films bevat één spoor,
    // met beelden in presentatievolgorde en een sleutelbeeld per vijf frames.
    const head=new TextDecoder('latin1').decode(bytes.subarray(0,16384));
    const view=new DataView(bytes.buffer);
    const u32=offset=>view.getUint32(offset);
    const box=name=>{
      const at=head.indexOf(name);
      if(at<4||u32(at-4)<8||at-4+u32(at-4)>bytes.length)throw Error('MP4-indeling');
      return at;
    };
    const avc=box('avcC'), sizes=box('stsz'), keys=box('stss'), start=box('mdat')+4;
    const count=u32(sizes+12);
    if(!count||count>1800||u32(sizes+8)||u32(keys+8)!==Math.ceil(count/gop)||
       u32(box('stco')+12)!==start||head.slice(0,start).includes('ctts'))throw Error('MP4-opbouw');
    const offsets=new Uint32Array(count+1);
    offsets[0]=start;
    for(let i=0;i<count;i++){
      if(i%gop===0&&u32(keys+12+4*(i/gop))!==i+1)throw Error('Afwijkende sleutelbeelden');
      const size=u32(sizes+16+4*i);
      if(!size||size>bytes.length-offsets[i])throw Error('MP4-beeld');
      offsets[i+1]=offsets[i]+size;
    }
    if(offsets[count]!==bytes.length)throw Error('Onvolledige film');
    const description=bytes.slice(avc+4,avc-4+u32(avc-4));
    const codec='avc1.'+Array.from(description.slice(1,4),n=>n.toString(16).padStart(2,'0')).join('');
    return {offsets,count,config:{codec,description,optimizeForLatency:true}};
  }

  window.createFramePlayer=function({url,images,select,onReady,fallback}){
    const net=navigator.connection;
    if(!window.VideoDecoder||!window.EncodedVideoChunk||!window.ReadableStream||
       !url.startsWith('assets/film/')||location.protocol==='file:'||
       ['slow-2g','2g','3g'].includes(net?.effectiveType))return null;
    const canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d',{alpha:false});
    if(!ctx)return null;
    const ctl=new AbortController(), cache=new Map();
    let data,index,received=0,decoder,timeout,stall,poster,dead=false,visible=false;
    let fraction=0,goal=0,shown=-1,inFlight=-1,decoded=-1;
    canvas.className='frame film';
    images.append(canvas);
    function reveal(value){
      if(visible===value)return;
      visible=value;
      canvas.classList.toggle('ready',value);
      onReady(value);
    }
    function clearCache(){
      for(const frame of cache.values())frame.close();
      cache.clear();
    }
    function destroy(){
      if(dead)return;
      dead=true;
      clearTimeout(timeout);clearTimeout(stall);clearTimeout(poster);
      ctl.abort();
      if(decoder&&decoder.state!=='closed')decoder.close();
      clearCache();
      canvas.remove();
      canvas.width=canvas.height=0;
      data=null;
    }
    function fail(){
      if(dead)return;
      const blob=data&&received===data.length?new Blob([data],{type:'video/mp4'}):null;
      destroy();
      fallback(blob);
    }
    function draw(frame,n){
      if(canvas.width!==frame.displayWidth||canvas.height!==frame.displayHeight){
        canvas.width=frame.displayWidth;
        canvas.height=frame.displayHeight;
      }
      ctx.drawImage(frame,0,0);
      shown=n;reveal(true);
    }
    function output(frame){
      if(dead){frame.close();return}
      const n=Math.round(frame.timestamp*24/1e6);
      if(n!==inFlight){
        // Bewaar alleen de tussenbeelden van dit groepje voor terugscrollen.
        cache.get(n)?.close();cache.set(n,frame);
        return;
      }
      clearTimeout(timeout);
      decoded=n;inFlight=-1;
      try{
        draw(frame,n);
        pump();
      }catch{fail()}
      finally{frame.close()}
    }
    function pump(){
      if(dead||!decoder||inFlight!==-1)return;
      if(index.offsets[goal+1]>received){
        // Bij ver vooruit springen kan de gewone speler meteen een bytebereik opvragen.
        if(!stall){
          poster=setTimeout(()=>reveal(false),250);
          stall=setTimeout(fail,950);
        }
        return;
      }
      if(stall){clearTimeout(stall);clearTimeout(poster);stall=0}
      if(shown===goal){reveal(true);return}
      if(cache.has(goal)){draw(cache.get(goal),goal);return}
      let from=goal-goal%gop;
      if(decoded>=from&&decoded<goal)from=decoded+1;
      else clearCache();
      inFlight=goal;
      timeout=setTimeout(fail,500);
      for(let n=from;n<=goal;n++){
        const chunk=new EncodedVideoChunk({
          type:n%gop?'delta':'key',timestamp:Math.round(n*1e6/24),
          data:data.subarray(index.offsets[n],index.offsets[n+1])
        });
        decoder.decode(chunk);
      }
    }
    function seek(value){
      fraction=value;
      if(index&&!dead){
        goal=select(fraction,index.count,inFlight===-1?shown:inFlight);
        try{pump()}catch{fail()}
      }
      return visible&&!dead;
    }
    async function read(){
      const res=await fetch(url,{signal:ctl.signal});
      const length=Number(res.headers.get('content-length'));
      if(res.status!==200||!res.body||!Number.isInteger(length)||length<16384||length>maxBytes)throw Error('MP4-formaat');
      data=new Uint8Array(length);
      const reader=res.body.getReader();
      while(!dead){
        const {value,done}=await reader.read();
        if(dead)return;
        if(done){
          if(received!==length)fail();
          return;
        }
        data.set(value,received);received+=value.length;
        if(!index&&received>=16384){
          index=readIndex(data);
          decoder=new VideoDecoder({output,error:fail});
          decoder.configure(index.config);
          seek(fraction);
        }else pump();
      }
    }
    read().catch(fail);
    return {seek,destroy};
  };
})();
