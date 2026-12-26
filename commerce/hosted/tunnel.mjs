import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { isAbsolute } from 'node:path'

// Alleen het reeds gecontroleerde lokale Windows-programma. Geen download of automatische update.
const binary=fileURLToPath(new URL('../../../phase12/cloudflared.exe',import.meta.url))
const fingerprint='6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264'
export const tunnelOrigin=value=>typeof value==='string' && /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.trycloudflare\.com$/.test(value)

export async function available(path=binary) {
  if(process.platform!=='win32' || !isAbsolute(path))return false
  try {
    const hash=createHash('sha256')
    for await(const part of createReadStream(path))hash.update(part)
    return hash.digest('hex')===fingerprint
  } catch {return false}
}

export async function startTunnel({signal,port,onLost,path=binary}) {
  if(!Number.isInteger(port) || port<1024 || port>65535 || !await available(path) || signal.aborted)
    throw Error('Geen tijdelijke verbinding.')
  // De tunnel krijgt alleen een vaste lokale callbackserver en geen applicatievariabelen.
  const env={}
  for (const name of ['SystemRoot','WINDIR','TEMP','TMP','LOCALAPPDATA','APPDATA','USERPROFILE','PROGRAMDATA']){
    if(process.env[name])env[name]=process.env[name]
  }
  return new Promise((resolve,reject)=>{
    const child=spawn(path,['tunnel','--no-autoupdate','--protocol','http2','--metrics','127.0.0.1:0',
      '--url','http://127.0.0.1:'+port],{windowsHide:true,stdio:['ignore','pipe','pipe'],shell:false,env})
    let found=false,closed=false
    const timer=setTimeout(()=>stop(false),35000)
    function stop(intentional){
      if(closed)return
      closed=true
      signal.removeEventListener('abort',cancel)
      clearTimeout(timer)
      if(child.exitCode===null && !child.killed)child.kill()
      if(!found)reject(Error('Geen tijdelijke verbinding.'))
      else if(!intentional)onLost()
    }
    function cancel(){stop(true)}
    signal.addEventListener('abort',cancel,{once:true})
    child.once('error',()=>stop(false))
    child.once('exit',()=>stop(false))
    // Stream de uitvoer zonder logbestanden. Bewaar alleen het tijdelijke HTTPS-adres in geheugen.
    for(const input of [child.stdout,child.stderr]){
      let tail=''
      input.on('data',part=>{
        if(found||closed)return
        const chunk=tail+part.toString('utf8')
        const url=chunk.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com(?=[\s|"])/)?.[0]
        tail=chunk.slice(-128)
        if(tunnelOrigin(url)) {
          found=true
          tail=''
          clearTimeout(timer)
          resolve(url)
        }
      })
      input.on('error',()=>stop(false))
    }
  })
}
