import path from 'node:path'
import fs from 'node:fs'
import {fingerprint} from './mediaReuse.js'
import {backupRoutes} from './storageBackup.js'
import {installFolders,projectMedia} from './projectFolders.js'
import {managedName,regular,contentPath} from './mediaVault.js'

async function scan(dir,visit){
  if(!fs.existsSync(dir))return
  const st=await fs.promises.lstat(dir)
  if(!st.isDirectory()||st.isSymbolicLink())return
  for await(const item of await fs.promises.opendir(dir)){
    const file=path.join(dir,item.name)
    if(item.isDirectory())await scan(file,visit)
    else if(item.isFile())await visit(file,item.name)
  }
}
const hashName=/^([a-f0-9]{64})\.[a-z0-9]+$/
export async function storageReport(store,action='summary'){
  const totals={originals:0,images:0,videos:0,audio:0,files:0,flat:0,previews:0,cloud:0,proxies:0,exports:0,backups:0,temporary:0,removed:0,checked:0,errors:[]}
  const mediaDir=store.mediaDir
  const {dataDir,vault}=store
  const size=async f=>(await fs.promises.stat(f).catch(()=>null))?.size||0
  const found=new Set(),failed=new Set()
  await scan(mediaDir,async(file,name)=>{
    const flat=path.dirname(file)===mediaDir
    if(!flat&&!file.startsWith(path.join(mediaDir,'managed')+path.sep))return
    if(!managedName(name))return
    const bytes=await size(file)
    totals.originals+=bytes
    totals.files++
    if(flat)totals.flat++
    totals[/\.(mp4|mov|mkv|m4v|webm|avi)$/i.test(name)?'videos':/\.(wav|mp3|m4a|flac|aac|ogg|opus)$/i.test(name)?'audio':'images']+=bytes
    if(action==='verify'){
      const expected=hashName.exec(name)?.[1]||vault.find.get(name)?.hash
      if(!expected){totals.errors.push(name);return}
      try{
        regular(file)
        if(await fingerprint(file,{fresh:true})!==expected)throw Error()
        if(!flat&&file!==contentPath(mediaDir,expected,path.extname(name)))throw Error()
        if(!flat)found.add(file)
        totals.checked++
      }catch{failed.add(file);totals.errors.push(name)}
    }
  })
  if(action==='verify'){
    const evicted=new Set(store.db.assets.filter(a=>a.hfEvicted).map(a=>a.url))
    for(const r of vault.sql.prepare('SELECT name,hash,ext FROM aliases JOIN objects USING(hash)').all()){
      const url='/media/'+r.name
      const pathOnDisk=contentPath(mediaDir,r.hash,r.ext)
      if(found.has(pathOnDisk)||failed.has(pathOnDisk)||evicted.has(url))continue
      const id=/^hf-([a-f0-9-]{36})\./i.exec(r.name)?.[1]
      if(!id||!store.db.hfTrash?.[id]||store.db.assets.some(a=>a.url===url)){
        failed.add(pathOnDisk)
        totals.errors.push(r.name)
      }
    }
  }
  const locations=[
    ['previews',path.join(dataDir,'previews-v1')],
    ['cloud',path.join(dataDir,'hf-previews')],
    ['proxies',path.join(dataDir,'film-cache')],
    ['exports',store.exportsDir]
  ]
  totals.backups=store._listAutosaveFilesAsc().reduce((n,f)=>n+f.sizeBytes,0)
  for(const [key,dir] of locations)await scan(dir,async(file,name)=>{
    const bytes=await size(file)
    // Offline review proxies, cloud previews and media originals have separate lifetimes.
    if(action==='trim'&&key==='previews'&&/^[a-f0-9]{64}\.preview$/.test(name)){
      regular(file)
      await fs.promises.unlink(file)
      totals.removed+=bytes
    }else totals[key]+=bytes
  })
  return {...totals,mediaDir,errors:totals.errors.slice(0,12),errorCount:totals.errors.length,
    aliases:vault.sql.prepare('SELECT count(*) AS n FROM aliases').get().n,
    projects:store.listProjects().length,trash:(store.db.assetTrash||[]).length+(store.db.projectTrash||[]).length}
}

export async function cleanAbandoned(store){
  const cutoff=Date.now()-86400000
  for(const dir of [store.mediaDir,path.join(store.mediaDir,'.staging'),path.join(store.dataDir,'previews-v1')]){
    if(!fs.existsSync(dir))continue
    const check=async(file,name)=>{
      if(!/^(?:hf-[a-f0-9-]{36}(?:\.[a-z0-9]+)?\.part|\.film-[a-f0-9-]{36}\.tmp|[a-f0-9]{64}\.preview\.[a-f0-9-]{36}\.tmp)$/.test(name))return
      if(regular(file).mtimeMs<cutoff)await fs.promises.unlink(file)
    }
    if(dir===store.mediaDir){
      for(const file of await fs.promises.readdir(dir,{withFileTypes:true}))if(file.isFile())await check(path.join(dir,file.name),file.name)
    }else await scan(dir,check)
  }
}

export function storageRoutes(app,store){
  if(!store.vault)return
  backupRoutes(app,store)
  installFolders(store)
  app.get('/api/storage/library',(_,res)=>{
    const seen=new Set(store.db.assets.map(a=>a.url))
    const extra=[]
    for(const r of projectMedia(store)){
      if(seen.has(r.url))continue
      const file=store.resolveMediaPath(r.url)
      if(!file||!fs.existsSync(file))continue
      seen.add(r.url)
      extra.push({...r,id:'view-'+r.url,source:'project-node'})
    }
    res.set('Cache-Control','no-store').json({...store.vault.scopes(),extra})
  })
  let busy=false
  app.post('/api/storage/report',async(req,res)=>{
    const action=req.body?.action
    if(!req.is('application/json')||!['summary','verify','trim'].includes(action))return res.sendStatus(400)
    if(busy)return res.status(409).json({error:'有检查正在进行'})
    busy=true
    try{res.json(await storageReport(store,action))}
    catch(err){res.status(400).json({error:err.message})}
    finally{busy=false}
  })
  const clean=()=>cleanAbandoned(store).catch(err=>console.warn('保留暂存文件',err.message))
  void clean()
  setInterval(clean,86400000).unref()
}
