import path from 'node:path'
import fs from 'node:fs/promises'
import {createWriteStream,unlinkSync} from 'node:fs'
import {pipeline} from 'node:stream/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {randomUUID} from 'node:crypto'
import sharp from 'sharp'
import {STUDIO_CONFIG} from './config.js'
import {createPreviewCache} from './mediaPreview.js'
import {bucketFile} from './storageLayout.js'

const day=86400000
const allowed=[0,30,60,90]
const valid=id=>/^[a-f0-9-]{36}$/i.test(id)
const managed=a=>a.source==='higgsfield'&&valid(a.hfJobId)&&/^\/media\/hf-[a-f0-9-]{36}\.(png|jpg|webp|avif|mp4|webm)$/i.test(a.url)
async function size(file){
 const s=await fs.lstat(file).catch(()=>null)
 return s?.isFile()?s.size:0
}
export function protectedFile(store,queue,a){
 if(!managed(a)||a.saved||a.recipeId||a.cloudAliases?.length||!store.listAssets().includes(a)||store.vault?.protected(a.url))return true
 const {assets,hfTrash,...projects}=store.db
 const used=data=>{const json=JSON.stringify(data);return [a.url,a.id,a.hfJobId].some(k=>k&&json.includes(k))}
 return assets.some(other=>other!==a&&other.url===a.url)||used(projects)||used(queue.jobs||[])
}

export function installRetention(app,cloud,verify){
 const {store,queue}=cloud
 const dir=path.join(store.dataDir,'hf-previews')
 const file=(id,kind)=>{
   const name=id+'-'+kind+(kind==='video'?'.mp4':'.webp')
   const flat=path.join(dir,name)
   return store.vault&&/^[0-9a-f]{4}/i.test(id)&&valid(id)?bucketFile(dir,id,name,{flat:true,write:true}):flat
 }
 const preview=createPreviewCache(store.dataDir,{...STUDIO_CONFIG,shardPreviews:!!store.vault})
 const days=()=>allowed.includes(store.db.hfRetention)?store.db.hfRetention:60
 const jobs=new Map()
 let tail=Promise.resolve(),busy=false,dirty
 function touch(a){
   if(!a||!managed(a))return
   a.hfLastUsed=Date.now()
   if(!dirty)dirty=setTimeout(()=>{dirty=null;try{store.save()}catch{}},1500)
 }
 cloud.touch=touch
 const lookup=id=>store.listAssets().find(a=>a.hfJobId===id)
 const current=Date.now()
 let changed=false
 for(const a of store.listAssets())if(managed(a)&&!a.hfLastUsed){a.hfLastUsed=current;changed=true}
 if(changed)store.save()
 async function build(id,type,source){
   await fs.mkdir(dir,{recursive:true})
   for(const kind of ['thumb','hd','video'])await fs.mkdir(path.dirname(file(id,kind)),{recursive:true})
   const tmp=path.join(dir,randomUUID())
   try{
     if(type==='video'&&!await size(file(id,'video'))){
       await promisify(execFile)(STUDIO_CONFIG.ffmpegPath,['-nostdin','-v','error','-protocol_whitelist','file,pipe','-threads','1','-i',source,
         '-vf','scale=min(1280\\,iw):min(1280\\,ih):force_original_aspect_ratio=decrease:force_divisible_by=2','-c:v','libx264','-threads','2','-preset','veryfast','-crf','25','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart','-f','mp4',tmp],{windowsHide:true,timeout:180000})
       await fs.rename(tmp,file(id,'video'))
     }
     for(const kind of type==='video'?['thumb']:['thumb','hd']){
       if(await size(file(id,kind)))continue
       const buf=await preview(source,kind==='hd'?1920:320)
       await fs.writeFile(tmp,type==='video'?await sharp(buf).webp().toBuffer():buf)
       await fs.rename(tmp,file(id,kind))
     }
   }finally{await fs.unlink(tmp).catch(()=>{})}
 }
 function ensure(id,type,source){
   if(jobs.has(id))return jobs.get(id)
   const task=tail.then(async()=>{
     if(source&&await size(source))return build(id,type,source)
     if(type!=='video')throw Error('无本地文件')
     const row=await cloud.scoped(scope=>cloud.findJob(scope,type,id))
     if(!row)throw Error('无视频')
     await fs.mkdir(dir,{recursive:true})
     const tmp=path.join(dir,randomUUID()+'.mp4')
     try{
       const r=await cloud.request(row.url,{signal:AbortSignal.timeout(120000),redirect:'error'})
       if(!r.ok||Number(r.headers.get('content-length'))>256*1024**2)throw Error('视频不可用')
       await pipeline(r.body,createWriteStream(tmp))
       await build(id,type,tmp)
     }finally{await fs.unlink(tmp).catch(()=>{})}
   }).finally(()=>jobs.delete(id))
   jobs.set(id,task)
   tail=task.catch(()=>{})
   return task
 }
 app.get('/api/higgsfield/cached/:id/:kind',async(req,res)=>{
   const {id,kind}=req.params
   if(!valid(id)||!['thumb','video','hd'].includes(kind))return res.sendStatus(400)
   const a=lookup(id)
   if(kind!=='thumb')touch(a)
   const dest=file(id,kind)
   try{
     if(!await size(dest))await ensure(id,a?.type||'video',a&&store.resolveMediaPath(a.url))
     if(!await size(dest))return res.sendStatus(404)
     res.set('Cache-Control','private, max-age=86400').sendFile(dest)
   }catch{res.sendStatus(404)}
 })
 app.use('/media',async(req,res,next)=>{
   const a=store.listAssets().find(x=>x.url==='/media'+req.path)
   if(!a||!managed(a))return next()
   touch(a)
   if(a.hfEvicted){
     try{await cloud.import(a.type,a.hfJobId)}catch{return res.sendStatus(503)}
   }
   next()
 })
 app.get('/api/v2/preview',async(req,res,next)=>{
   const a=store.listAssets().find(x=>x.url===req.query.url)
   if(!a||!managed(a))return next()
   if(req.query.hd==='1')touch(a)
   if(!a.hfEvicted)return next()
   res.sendFile(file(a.hfJobId,a.type==='video'||(!req.query.large&&!req.query.hd)?'thumb':'hd'))
 })
 async function stats(){
   let originals=0,previews=0
   for(const a of store.listAssets())if(managed(a))originals+=await size(store.resolveMediaPath(a.url))
   for(const name of await fs.readdir(dir,{recursive:true}).catch(()=>[]))previews+=await size(path.join(dir,name))
   return {days:days(),originals,previews,busy}
 }
 const trash=store.db.hfTrash??={}
 app.post('/api/higgsfield/trash',(req,res)=>{
   if(req.get('X-Hig-Assets')!=='1'||!req.is('application/json'))return res.sendStatus(403)
   const {add=[],restore=[]}=req.body||{}
   if(![add,restore].every(ids=>Array.isArray(ids)&&ids.length<=20000&&ids.every(id=>typeof id==='string'&&valid(id))))return res.sendStatus(400)
   const now=Date.now()
   let changed=false
   for(const id of add)if(!trash[id]){trash[id]=now;changed=true}
   for(const id of restore)if(trash[id]&&now-trash[id]<10*day){delete trash[id];changed=true}
   if(changed)store.save()
   res.json({trash:Object.keys(trash),expired:Object.keys(trash).filter(id=>now-trash[id]>=10*day)})
 })
 async function clean(){
   if(busy)return 0
   busy=true
   let removed=0
   try{
     for(const [id,at] of Object.entries(trash)){
       if(!valid(id)||Date.now()-at<10*day||jobs.has(id)||cloud.pending.size)continue
       const a=lookup(id)
       if(a&&protectedFile(store,queue,a))continue
       try{
         if(a){
           const source=store.resolveMediaPath(a.url)
           const bytes=await size(source)
           if(!trash[id]||cloud.pending.size||jobs.has(id)||protectedFile(store,queue,a)||bytes&&bytes!==a.byteSize)continue
           if(bytes){unlinkSync(source);removed+=bytes}
           store.db.assets=store.db.assets.filter(row=>row!==a)
           store.save()
         }
         for(const kind of ['thumb','hd','video']){
           try{unlinkSync(file(id,kind))}catch(err){if(err.code!=='ENOENT')throw err}
         }
       }catch{/* Retry locked files on the next sweep. */}
     }
     if(!days())return removed
     for(const a of store.listAssets()){
       const eligible=()=>!trash[a.hfJobId]&&days()&&!a.hfEvicted&&Date.now()-(a.hfLastUsed||Date.parse(a.createdAt))>=days()*day&&!cloud.pending.size&&!protectedFile(store,queue,a)
       if(!eligible())continue
       try{
         const f=store.resolveMediaPath(a.url)
         const bytes=await size(f)
         if(!bytes||bytes!==a.byteSize)continue
         await ensure(a.hfJobId,a.type,f)
         if(!await size(file(a.hfJobId,'thumb'))||!await size(file(a.hfJobId,a.type==='video'?'video':'hd')))continue
         const digest=await verify(a,f)
         if(!digest||!eligible())continue
         a.hfEvicted=digest
         try{store.save();unlinkSync(f);removed+=bytes}
         catch{delete a.hfEvicted;store.save()}
       }catch{/* Keep originals on any verification or file error. */}
     }
   }finally{busy=false}
   return removed
 }
 app.get('/api/higgsfield/cache',async(_req,res)=>res.json(await stats()))
 app.post('/api/higgsfield/cache',async(req,res)=>{
   if(req.get('X-Hig-Assets')!=='1'||!req.is('application/json'))return res.sendStatus(403)
   try{
     const {action,days:value,id}=req.body
     if(action==='touch'){touch(lookup(id));return res.json({ok:true})}
     if(action==='set'&&allowed.includes(value)){store.db.hfRetention=value;store.save()}
     else if(action==='open'){
       await fs.mkdir(dir,{recursive:true})
       execFile(process.platform==='win32'?'explorer.exe':process.platform==='darwin'?'open':'xdg-open',[dir],{windowsHide:true},()=>{})
     }else if(action!=='clean')return res.sendStatus(400)
     const removed=action==='clean'?await clean():undefined
     res.json({...await stats(),removed})
   }catch{res.status(500).json({error:'缓存管理失败'})}
 })
 const tick=()=>clean().catch(()=>{})
 setTimeout(tick,90000).unref()
 setInterval(tick,6*3600000).unref()
}
