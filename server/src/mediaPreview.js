import {lstat, mkdir, readFile, writeFile, rename, unlink, readdir} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';
import {cached} from './filmRoutes.js'
import {bucketFile} from './storageLayout.js'
import {lookup,status} from './filmStorage.js'

/**
 * Fit a depth/control image into the target width×height using contain + black padding
 * so tall full-body poses (e.g. 9:16/2:3) never lose head or feet when rendering 1:1 or 16:9.
 */
export async function fitControlImageToAspect(localPath, width, height) {
  const targetW = Math.max(64, Math.round(Number(width) || 0));
  const targetH = Math.max(64, Math.round(Number(height) || 0));
  if (!localPath || !targetW || !targetH) {
    throw new Error('fitControlImageToAspect requires valid path and dimensions');
  }
  const src = sharp(localPath, { limitInputPixels: 64e6 }).rotate();
  const meta = await src.metadata();
  const srcW = Number(meta.width || 0);
  const srcH = Number(meta.height || 0);
  const buffer = await src
    .resize(targetW, targetH, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 1 },
      kernel: sharp.kernel.lanczos3,
    })
    .png()
    .toBuffer();
  const padded = Boolean(
    srcW > 0 && srcH > 0 && Math.abs(srcW / srcH - targetW / targetH) / (targetW / targetH) > 0.02
  );
  return { buffer, width: targetW, height: targetH, srcWidth: srcW, srcHeight: srcH, padded };
}

// Keep cache hits independent of expensive PNG decodes and ffmpeg.
export function createPreviewCache(dataDir,config={}){
  const dir=path.join(dataDir,'previews-v1')
  const running=new Map(), queue=[]
  let active=0,writes=0
  async function limit(work){
    if(active>=2)await new Promise(resolve=>queue.push(resolve))
    else active++
    try{return await work()}
    finally{
      const next=queue.shift()
      if(next)next()
      else active--
    }
  }
  async function trim(){
    const entries=[]
    let total=0
    for(const name of await readdir(dir,{recursive:true})){
      if(!/^[a-f0-9]{64}\.preview$/.test(path.basename(name)))continue
      const file=path.join(dir,name)
      const st=await lstat(file).catch(()=>null)
      if(!st?.isFile())continue
      total+=st.size
      entries.push({file,size:st.size,time:st.mtimeMs})
    }
    if(total<1024**3)return
    for(const entry of entries.sort((a,b)=>a.time-b.time)){
      if(total<900*1024**2)break
      await unlink(entry.file).catch(()=>{})
      total-=entry.size
    }
  }
  async function produce(file,size){
      if (/\.(mp4|webm|mov|mkv|m4v)$/i.test(file)) {
        const { stdout } = await promisify(execFile)(
          config.ffmpegPath,
          [
            '-v',
            'error',
            '-nostdin',
            '-protocol_whitelist',
            'file,pipe',
            '-threads',
            '1',
            '-i',
            file,
            '-frames:v',
            '1',
            '-vf',
            'scale=' + size + ':' + size + ':force_original_aspect_ratio=decrease',
            '-threads',
            '1',
            '-f',
            'image2pipe',
            '-c:v',
            'mjpeg',
            'pipe:1',
          ],
          { encoding: 'buffer', timeout: 15000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
        );
        if (!stdout.length) throw Error('empty');
        return stdout;
      }
      return sharp(file).rotate()
        .resize(size,size,{fit:'inside',withoutEnlargement:true,fastShrinkOnLoad:true})
        .webp({quality:size<=320?76:85,effort:2}).toBuffer()
  }
  async function load(file,size,target){
    try{
      const hit=await readFile(target)
      if(hit.length)return hit
    }catch{/* First view or cache eviction. */}
    return limit(async()=>{
      const data=await produce(file,size)
      const tmp=target+'.'+randomUUID()+'.tmp'
      try{
        await mkdir(path.dirname(target),{recursive:true})
        await writeFile(tmp,data)
        await rename(tmp,target)
        if(++writes%128===0)void trim().catch(()=>{})
      }catch{await unlink(tmp).catch(()=>{})}
      return data
    })
  }
  return async(file,size,volatile=false)=>{
    const st=await lstat(file)
    if(!st.isFile())throw Error('Not a file')
    const key=createHash('sha256').update(JSON.stringify([file,size,st.size,st.mtimeMs,st.ctimeMs])).digest('hex')
    if(!running.has(key)){
      const target=config.shardPreviews?bucketFile(dir,key,key+'.preview',{write:true,flat:true}):path.join(dir,key+'.preview')
      const task=(volatile?limit(()=>produce(file,size)):load(file,size,target)).finally(()=>running.delete(key))
      running.set(key,task)
    }
    return running.get(key)
  }
}

export function mediaPreview(app, assets, config) {
  const preview=createPreviewCache(assets.dataDir,{...config,shardPreviews:!!assets.vault})
  app.get('/api/v2/preview', async (req, res) => {
    const url=req.query.url
    if(typeof url!=='string'||!/^\/(?:media|exports)\/[^\\/?:]+[.](png|jpg|jpeg|webp|avif|gif|mp4|webm|mov|mkv|m4v)$/i.test(url))
      return res.sendStatus(400)
    const ref=lookup(assets,url,undefined,true)
    const size=req.query.hd==='1'?1920:req.query.large==='1'?960:320
    try{
      const cache=ref&&cached(assets,ref.ref.sha256,'thumbnails',size===320)
      const offline=ref&&(await status(assets,url,ref.lib.projectId)).state!=='online'
      const hit=cache&&(offline||size===320)&&await readFile(cache).catch(()=>null)
      const file=!hit&&assets.resolveMediaPath(url)
      if(!hit&&!file)return res.sendStatus(404)
      const data=hit||await preview(file,size,url.startsWith('/media/ps-'))
      if(cache&&!hit&&size===320){
        await mkdir(path.dirname(cache),{recursive:true})
        await writeFile(cache,data,{flag:'wx'}).catch(()=>{})
      }
      res.set('Cache-Control','private,max-age=3600')
        .type(data[0]===255?'image/jpeg':'image/webp').send(data)
    }catch(error){res.sendStatus(error.code==='ENOENT'?404:422)}
  })
}
