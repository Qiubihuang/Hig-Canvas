import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {promisify} from 'node:util'
import {execFile} from 'node:child_process'
import {binding,identity,lookup,objectPath,refName,resolveRef,status,summary,managedFile,verifyFile} from './filmStorage.js'
import {archiveProject} from './filmArchive.js'
import {drain} from './filmReturn.js'
import {editScanner} from './filmEdits.js'
import {psName} from './filmStorage.js'
import {STUDIO_CONFIG} from './config.js'
import {bucketFile} from './storageLayout.js'

const cacheBase=store=>path.join(store.dataDir,'film-cache')
export function cached(store,hash,kind,write=false){
  return bucketFile(path.join(cacheBase(store),kind),hash,hash+(kind==='proxies'?'.mp4':'.preview'),{write})
}
function mediaPreview(store,ref){
  const file=cached(store,ref.sha256,'proxies')
  return fs.existsSync(file)?file:null
}
const running=new Map()
async function proxy(store,id,url){
  const ref=lookup(store,url,id)?.ref
  if(ref?.kind!=='video')throw Error('请选择已经关联的视频')
  const dest=cached(store,ref.sha256,'proxies',true)
  if(fs.existsSync(dest))return
  if(running.has(dest))return running.get(dest)
  const source=resolveRef(store,url,id)
  const tmp=dest+'.'+randomUUID()+'.mp4'
  const work=(async()=>{
    await fs.promises.mkdir(path.dirname(dest),{recursive:true})
    try{
      await promisify(execFile)(STUDIO_CONFIG.ffmpegPath,['-nostdin','-v','error','-protocol_whitelist','file,pipe','-i',source,
        '-map','0:v:0','-map','0:a:0?','-vf','scale=960:540:force_original_aspect_ratio=decrease:force_divisible_by=2','-c:v','libx264','-threads','2','-preset','veryfast','-crf','26','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart',tmp],{timeout:1800000,windowsHide:true})
      await fs.promises.rename(tmp,dest)
    }finally{await fs.promises.rm(tmp,{force:true});running.delete(dest)}
  })()
  running.set(dest,work)
  return work
}
async function clearCache(store){
  let bytes=0
  for(const kind of ['thumbnails','proxies']){
    const base=path.join(cacheBase(store),kind)
    if(!fs.existsSync(base))continue
    for(const ent of await fs.promises.readdir(base,{recursive:true,withFileTypes:true})){
      if(!ent.isFile()||!/^([0-9a-f]{64})\.(mp4|preview)$/.test(ent.name))continue
      const file=cached(store,ent.name.slice(0,64),kind)
      if(path.join(ent.parentPath||ent.path,ent.name)!==file||path.relative(file,fs.realpathSync.native(file)))continue
      bytes+=fs.statSync(file).size
      await fs.promises.unlink(file)
    }
  }
  return bytes
}
export function filmRoutes(app,store,broadcast){
  // Existing PS sessions are adopted when their image is opened again.
  const scan=editScanner(store,broadcast,{archiveImages:false})
  setInterval(()=>void scan().catch(console.error),1000).unref()
  app.use((req,res,next)=>{req.filmId=store.currentProjectId();next()})
  app.get('/exports/:name',(req,res,next)=>{
    if(!/^out-\d{8}-[a-z0-9-]+\.mp4$/i.test(req.params.name)&&!store.vault?.exports.has(req.params.name))return next()
    const f=store.resolveMediaPath('/exports/'+req.params.name)
    if(!f||!fs.existsSync(f))return res.sendStatus(404)
    res.sendFile(f)
  })
  app.use('/media',async(req,res,next)=>{
    let name
    try{name=decodeURIComponent(req.path.slice(1))}catch{return res.sendStatus(400)}
    if(!name||/[/\\:?#\x00-\x1f]|^\.|\.(?:part|tmp)$/i.test(name))return res.sendStatus(404)
    const url='/media/'+name
    if(psName.test(name)){
      const file=store.resolveMediaPath(url)
      if(!file)return res.sendStatus(404)
      return res.sendFile(file,{cacheControl:false,headers:{'Cache-Control':'no-store'}})
    }
    const pair=lookup(store,url,undefined,true)
    if(!pair&&!objectPath(store,name)&&!refName.test(name)&&!store.vault?.resolve(name))return next()
    try{
      if(pair){
        const {lib,ref}=pair
        const cachedVideo=mediaPreview(store,ref)
        if(req.query.proxy==='1'&&cachedVideo)return res.sendFile(cachedVideo)
        const info=await status(store,url,lib.projectId)
        if(info.state==='online')return res.sendFile(resolveRef(store,url,lib.projectId),{cacheControl:false,headers:{'Cache-Control':'private,no-cache'}})
        if(ref.archiveUrl){
          const file=managedFile(store,path.basename(ref.archiveUrl))
          await verifyFile(file,ref.sha256)
          return res.sendFile(file)
        }
        if(refName.test(name))return res.status(409).json({error:'项目原件不可用',state:info.state})
        await verifyFile(managedFile(store,name),ref.sha256)
      }
      const file=managedFile(store,name)
      if(!fs.existsSync(file))return res.sendStatus(404)
      res.sendFile(file)
    }catch{res.sendStatus(409)}
  })
  const route=(name,fn)=>app.post('/api/film/'+name,async(req,res)=>{
    try{
      if(!req.is('application/json')||req.body.projectId!==store.currentProjectId())throw Error('请重新打开当前项目')
      const id=req.body.projectId
      res.json(await fn(req.body,id,binding(store,id)))
    }catch(e){res.status(409).json({error:e.message})}
  })
  route('status',async({url},id,lib)=>{
    if(!url)return {storage:summary(lib),pending:lib?.pending?.map(x=>x.error||'正在写回')||[]}
    const info=await status(store,url,id)
    if(info.sha256){
      info.proxy=!!mediaPreview(store,info)
      info.thumbnail=fs.existsSync(cached(store,info.sha256,'thumbnails'))
    }
    return info
  })
  route('proxy',async({url},id)=>{await proxy(store,id,url);return {ok:true}})
  route('clear-cache',async()=>({bytes:await clearCache(store)}))
  route('retry',async(_,id,lib)=>{await drain(store,id);return {pending:lib?.pending?.length||0}})
  route('bind',async({root,dryRun},id,lib)=>{
    const p=store.db.project,meta=identity(root)
    const result=await archiveProject(store,{projectId:id,projectKey:p.production?.archive?.key||meta.projectKey||meta.localId,
      projectName:p.projectName,batchId:'bind-'+randomUUID(),exchange:{root,localId:meta.localId,bind:true,migrate:!lib,rebind:!!lib,dryRun:dryRun!==false}})
    if(result.restoreId)broadcast({type:'project-restored',projectId:id,restoreId:result.restoreId})
    return result
  })
}
