import {createHash,randomUUID} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {stat,readFile,writeFile,rename,mkdir,unlink} from 'node:fs/promises'
import path from 'node:path'

const sha=value=>createHash('sha256').update(value).digest('hex')
const hashes=new Map()
export async function fingerprint(file,{fresh=false}={}){
  const s=await stat(file)
  const stamp=[s.size,s.mtimeMs,s.ctimeMs,s.ino].join('/')
  if(!fresh&&hashes.get(file)?.stamp===stamp)return hashes.get(file).promise
  const promise=(async()=>{
    const hash=createHash('sha256')
    for await(const chunk of createReadStream(file))hash.update(chunk)
    return hash.digest('hex')
  })()
  if(hashes.size>=2048)hashes.delete(hashes.keys().next().value)
  hashes.set(file,{stamp,promise})
  try{return await promise} catch(err){hashes.delete(file);throw err}
}

// Serialize the lookup and insertion only for identical imports.
const imports=new Map()
const sizes=new WeakMap()
export async function importOnce(store,file,asset){
  if(!['image','video','audio'].includes(asset.type))return store.addAsset(asset)
  const projectId=asset.projectId||store.currentProjectId?.()
  const library=store.db?.filmLibraries?.[projectId]
  const digest=await fingerprint(file.path)
  hashes.delete(file.path)
  const key=store.mediaDir+asset.type+digest
  const previous=imports.get(key)
  const work=(async()=>{
    await previous?.catch(()=>{})
    // Reuse only an unambiguous, verified reference in this project. Never
    // remove a caller's source file or merge two distinct version identities.
    if(library?.mode==='linked'&&path.dirname(file.path)===store.mediaDir&&/^upload_[a-f0-9-]{36}\./i.test(path.basename(file.path))){
      const matches=Object.entries(library.refs).filter(([,r])=>r.sha256===digest&&r.kind===asset.type)
      if(!matches.length){
        const {checkRoot,catalog,register,linkUrl,addRef}=await import('./filmStorage.js')
        const {mediaType}=await import('./filmArchive.js')
        let ref
        try{
          checkRoot(library)
          const records=catalog(library.root).byHash.get(digest)
          if(records?.length===1)ref=await register(library,records[0],mediaType)
        }catch{/* An offline project can still receive a managed upload. */}
        if(ref?.kind===asset.type&&store.db.filmLibraries?.[projectId]===library){
          const url=linkUrl(library,ref)
          addRef(library,url,ref)
          matches.push([url,ref])
        }
      }
      if(matches.length&&new Set(matches.map(([,r])=>r.key+'@'+r.version)).size===1){
        const {resolveRef}=await import('./filmStorage.js')
        const url=matches.find(([u])=>u.startsWith('/media/ref-'))?.[0]||matches[0][0]
        let source
        try{source=resolveRef(store,url,projectId)}catch{}
        if(source&&source!==file.path){
          const prior=store.listAssets('uploaded').find(a=>a.projectId===projectId&&a.url===url)
          const saved=prior||store.addAsset({...asset,projectId,url,byteSize:file.size})
          await unlink(file.path).catch(()=>{})
          return saved
        }
      }
    }
    for(const row of store.listAssets('uploaded')){
      if(row.url?.startsWith('/media/ps-'))continue
      if((library||store.db?.filmLibraries?.[row.projectId])&&row.projectId!==projectId)continue
      if(row.type!==asset.type || (row.byteSize!=null && row.byteSize!==file.size))continue
      const existing=store.resolveMediaPath(row.url)
      if(!existing || existing===file.path)continue
      try{
        if(!sizes.has(row))sizes.set(row,(await stat(existing)).size)
        if(sizes.get(row)!==file.size || await fingerprint(existing)!==digest)continue
      }catch{continue}
      if(!store.db.assets.includes(row))continue
      await unlink(file.path)
      return row
    }
    // Only promote fresh uploads in the managed directory, never external source files.
    if(store.dataDir&&path.dirname(file.path)===store.mediaDir&&/^upload_[a-f0-9-]{36}\./i.test(path.basename(file.path))){
      const {managedOutput}=await import('./filmReturn.js')
      const url=await managedOutput(store,file.path)
      if(url){
        const saved=store.addAsset({...asset,url,byteSize:file.size})
        await unlink(file.path).catch(()=>{})
        return saved
      }
    }
    return store.addAsset({...asset,byteSize:file.size})
  })()
  imports.set(key,work)
  try{return await work}finally{if(imports.get(key)===work)imports.delete(key)}
}

const uuid=/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i
const flags=new Set(['--start-image','--end-image','--image-references','--video-references'])
export class MediaReuse {
  pending=new Map()
  constructor(hf){this.hf=hf}
  active=0
  changing=false
  reset(){this.identity=null}
  async changeIdentity(fn){
    if(this.changing||this.active||this.pending.size)throw Error('正在处理参考素材，请稍后再切换账号或工作区')
    this.changing=true
    try{return await fn()}finally{this.reset();this.changing=false}
  }
  async scope(){
    if(!this.identity || Date.now()>this.identity.until){
      const promise=Promise.all([
        this.hf.run(['account','status','--json']),
        this.hf.run(['workspace','list','--json'])
      ]).then(([account,rows])=>{
        const workspace=rows.find(w=>w.is_selected)
        if(!account.email || !workspace?.id)throw Error('请先连接 Higgsfield 并选择工作区')
        return sha(JSON.stringify([account.email,workspace.id]))
      })
      this.identity={promise,until:Date.now()+30000}
      promise.catch(()=>{if(this.identity?.promise===promise)this.reset()})
    }
    return this.identity.promise
  }
  async resolve(scope,file,invalid){
    const key=sha(scope+await fingerprint(file))
    if(this.pending.has(key))return this.pending.get(key)
    const work=this.lookup(key,file,invalid)
    this.pending.set(key,work)
    try{return await work}finally{this.pending.delete(key)}
  }
  async lookup(key,file,invalid){
    const dir=path.join(this.hf.store.dataDir,'hf-media')
    const entry=path.join(dir,key+'.json')
    let saved
    try{saved=JSON.parse(await readFile(entry,'utf8')).id}catch{}
    if(uuid.test(saved)&&saved!==invalid)return saved
    await mkdir(dir,{recursive:true})
    const raw=await this.hf.run(['upload','create',file,'--json'],300000)
    const item=Array.isArray(raw)?raw[0]:raw
    const id=[item?.id,item?.upload_id,item?.media_id,item?.data?.id,item?.upload?.id,item?.uuid,item?.data?.upload_id,item].find(x=>typeof x==='string'&&uuid.test(x))
    if(!id)throw Error('上传结果中未找到有效素材 ID，请核对 Higgsfield 上传记录。')
    const temp=entry+'.'+randomUUID()
    await writeFile(temp,JSON.stringify({id}))
    await rename(temp,entry)
    return id
  }
  async run(args,timeout){
    const refs=[]
    for(let i=4;i<args.length;i+=2)if(flags.has(args[i]))refs.push({index:i+1,file:args[i+1]})
    if(!refs.length)return this.hf.run(args,timeout)
    if(this.changing)throw Error('正在切换账号或工作区，请稍后重试')
    this.active++
    try{return await this.submit(args,refs,timeout)}finally{this.active--}
  }
  async submit(args,refs,timeout){
    const scope=await this.scope()
    const bound=[...args]
    await Promise.all(refs.map(async r=>{
      if(typeof r.file==='object'){
        if(r.file.parent){
          const ref=await this.hf.cloudAssets.reference(scope,r.file.parent,r.file.reference).catch(()=>null)
          if(!ref)throw Error('当前工作区找不到原参考图，请刷新 Hig 云端或重新选择参考图')
          bound[r.index]=ref.id
          r.file=undefined
          return
        }
        const {job,type}=r.file
        const row=uuid.test(job)&&await this.hf.cloudAssets.findJob(scope,type,job).catch(()=>null)
        // A cloud reference must never fall back to uploading the offline copy.
        if(!row)throw Error('无法确认云端素材，请检查账号和工作区后重试。未上传本地副本。')
        bound[r.index]=job
        r.file=undefined
        return
      }
      bound[r.index]=await this.resolve(scope,r.file)
    }))
    try{return await this.hf.run(bound,timeout)}catch(err){
      // Never retry a possibly accepted paid job on timeout or ambiguous failure.
      const msg=String(err.message)
      if(!/\b(?:upload|media|asset|reference)(?:[_ -]id)?[ _:-]+(?:not[ _]found|expired|deleted|does not exist)\b/i.test(msg))throw err
      const stale=refs.filter(r=>msg.includes(bound[r.index]))
      if(!stale.length&&refs.length===1)stale.push(refs[0])
      if(!stale.length||stale.some(r=>!r.file))throw err
      await Promise.all(stale.map(async r=>{bound[r.index]=await this.resolve(scope,r.file,bound[r.index])}))
      return this.hf.run(bound,timeout)
    }
  }
}
