import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createWriteStream} from 'node:fs';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pipeline} from 'node:stream/promises';

// Only an existing completed job in the server ledger can provide this URL.
export async function endFrame(job) {
  if (job?.status!=='completed' || !job.jobId) throw Error('job');
  const u=new URL(job.url);
  if (u.origin!=='https://d8j0ntlcm91z4.cloudfront.net' || u.username || u.password ||
    !/^\/user_[\w-]+\/hf_[\w-]+\.mp4$/.test(u.pathname)) throw Error('host');
  const dir=await mkdtemp(join(tmpdir(),'vp-'));
  try {
    const file=join(dir,'source.mp4');
    const res=await fetch(u,{redirect:'error',signal:AbortSignal.timeout(20000),credentials:'omit'});
    const size=Number(res.headers.get('content-length'));
    if(!res.ok || !res.headers.get('content-type')?.startsWith('video/mp4') || !size || size>32000000) {
      await res.body?.cancel();
      throw Error('video');
    }
    await pipeline(res.body,createWriteStream(file,{flags:'wx'}));
    const binary=process.platform==='linux'
      ?join(process.cwd(),'node_modules','@ffmpeg-installer','linux-x64','ffmpeg'):'ffmpeg';
    const {stdout}=await promisify(execFile)(binary,[
      '-nostdin','-v','error','-xerror','-protocol_whitelist','file','-threads','2',
      '-sseof','-1','-f','mov','-i',file,'-map','0:v:0','-an','-sn','-dn',
      '-vf','reverse','-frames:v','1','-threads','1','-f','image2pipe','-c:v','png','pipe:1'
    ],{encoding:'buffer',maxBuffer:9000000,timeout:18000,windowsHide:true});
    return stdout;
  } finally {await rm(dir,{force:true,recursive:true});}
}
