import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {fingerprint} from './mediaReuse.js'
import {managedName} from './mediaVault.js'
import {reusableFile} from './filmReuse.js'
import {binding,addRef,linkUrl,projectPath,checkRoot,catalog,verifyFile,writeNew,digest,managedFile,objectPath,resolveRef,register} from './filmStorage.js'

export async function publish(source,out,hash){
  if(!fs.existsSync(out)){
    await fs.promises.mkdir(path.dirname(out),{recursive:true})
    const temp=out+'.'+randomUUID()+'.part'
    try{
      await fs.promises.copyFile(source,temp,fs.constants.COPYFILE_EXCL)
      await verifyFile(temp,hash)
      try{await fs.promises.link(temp,out)}catch(e){
        if(['EPERM','ENOTSUP','EACCES','ENOSYS'].includes(e.code))await fs.promises.copyFile(temp,out,fs.constants.COPYFILE_EXCL)
        else if(e.code!=='EEXIST')throw e
      }
    }finally{await fs.promises.rm(temp,{force:true})}
  }
  await verifyFile(out,hash)
}
export async function managedOutput(store,file){
  const ext=path.extname(file).toLowerCase()
  if(!managedName('output'+ext))return
  const hash=await fingerprint(file)
  const name='film-'+hash+ext
  const target=managedFile(store,name)
  if(store.vault&&path.dirname(file)===store.mediaDir)store.vault.publish(file,name,hash,fs.statSync(file).size)
  else await publish(file,fs.existsSync(target)?target:objectPath(store,name,true),hash)
  return '/media/'+name
}
const safe=t=>typeof t==='string'&&!/(?:https?:\/\/\S+\?|[a-z]:[\\/]|api[_-]?key|token=|password=|authorization:)/i.test(t)?t:undefined
// Only collect an upload when a completed job actually used it. Never scan the upload library.
async function intakeInput(store,lib,url,at){
  if(lib.refs[url])return lib.refs[url]
  const asset=store.db.assets?.find(x=>x.url===url&&x.source==='upload')
  if(!asset||!/^\/media\/(?:film-[0-9a-f]{64}|upload_[a-f0-9-]{36})\.[a-z0-9]+$/i.test(url))return
  const file=managedFile(store,path.basename(url))
  if(!fs.lstatSync(file,{throwIfNoEntry:false})?.isFile())return
  const hash=await fingerprint(file)
  if(url.startsWith('/media/film-')&&!url.startsWith('/media/film-'+hash+'.'))throw Error('上传参考文件校验不符')
  const {mediaType}=await import('./filmArchive.js')
  const header=Buffer.alloc(32),handle=await fs.promises.open(file,'r')
  try{await handle.read(header,0,32,0)}finally{await handle.close()}
  const kind=mediaType(path.extname(file).slice(1).toLowerCase(),header)
  const matches=catalog(lib.root).byHash.get(hash)||[]
  if(matches.length===1){
    // Keep the exact identity of a previously registered input.
    const ref=await register(lib,matches[0],mediaType)
    addRef(lib,url,ref)
    return ref
  }
  await receive(store,lib,{url,kind,at,key:'hig-input-'+hash.slice(0,20),version:'v001',
    inputs:[],meta:{tool:'Hig 上传参考'},reference:true})
  return lib.refs[url]
}
async function receive(store,lib,task){
  const project=checkRoot(lib)
  const {url,kind,meta,inputs,key,version,at}=task
  if(!/^\/(media|exports)\/[^/\\:?]+$/.test(url))throw Error('仅接收本机任务输出')
  const src=store.resolveMediaPath(url)
  if(!src||!fs.lstatSync(src).isFile())throw Error('待接收的输出缺失')
  const ext=path.extname(src).toLowerCase()
  if(!/^\.(png|jpe?g|webp|gif|avif|mp4|webm|mov|mkv|m4v|wav|mp3|aac|ogg|flac|m4a)$/.test(ext))throw Error('未支持的输出类型')
  const sha256=await fingerprint(src)
  const cat=catalog(lib.root)
  const old=cat.byId.get(key+'@'+version)
  if(old&&old.sha256!==sha256)throw Error('收件版本冲突')
  const group=task.reference?'参考':meta.tool==='editor-export'?'成片':task.post?'后期':kind==='image'?'元素':kind==='audio'?'声音':'镜头'
  const folder={参考:'03_素材库/06_参考资料',元素:'03_素材库/05_通用元素',声音:'06_后期制作/04_声音',镜头:'05_镜头制作/未分镜原片',后期:'06_后期制作/合成原件',成片:'06_后期制作/成片候选'}[group]
  const flat=project.layout==='flat-2.2'?'Hig生成':project.layout==='flat-2.1'?'AI生成资料':null
  if(!['legacy','compact'].includes(project.numbering??'legacy'))throw Error('未知制片目录编号，已暂停收件')
  const library=project.numbering==='compact'?'01_素材库':'03_素材库'
  if(project.numbering==='compact'&&(!flat||!fs.statSync(projectPath(lib.root,library+'/'+flat)).isDirectory()))throw Error('请核对项目的收件目录')
  const destination=flat?library+'/'+flat+'/'+key+'__'+version+ext:folder+'/'+key+'/'+version+ext
  const reused=old?.file||await reusableFile(lib,cat,sha256,ext,fs.statSync(src).size)
  const file=reused||destination
  const target=projectPath(lib.root,file,!reused)
  if(reused)await verifyFile(target,sha256)
  else await publish(src,target,sha256)
  const bytes=fs.statSync(target).size
  if(!old){
    const metadata={...meta,inputs:[],missing:[]}
    for(const u of inputs){
      const r=await intakeInput(store,lib,u,at)
      if(r&&resolveRef(store,u,lib.projectId))metadata.inputs.push({file:r.file,sha256:r.sha256,key:r.key,version:r.version,relation:task.post?'post':'input'})
      else metadata.missing.push('输入尚未绑定 · '+path.basename(u).slice(0,140))
    }
    if(!task.reference&&!metadata.prompt)metadata.missing.push('提示词缺失或已过滤')
    writeNew(lib,'接收记录/'+key+'__'+version+'.json',{schema:2,key,version,group,origin:task.reference?'Hig上传':'Hig',shot:null,source_name:path.basename(src),
      file,sha256,bytes,received:at,metadata,recordProvided:true})
  }
  const links=inputs.map(u=>lib.refs[u]).filter(Boolean).map(r=>({id:r.key+'@'+r.version,relation:task.post?'post':'input'}))
  const ref={key,version,kind,file,sha256,bytes,status:'received',links}
  if(lib.mode==='archive')ref.archiveUrl=await managedOutput(store,src)
  const linked=linkUrl(lib,ref)
  addRef(lib,linked,ref)
  if(!task.transient||task.error)addRef(lib,url,ref)
  return linked
}

const work=new WeakMap()
export function serializeFilm(store,run){
  const pending=work.get(store)||Promise.resolve()
  const task=pending.catch(()=>{}).then(run)
  work.set(store,task)
  return task
}
export function drain(store,id){
  return serializeFilm(store,async()=>{
    const lib=binding(store,id)
    if(!lib)return
    let result
    for(const item of [...lib.pending]){
      try{
        if(item.record)writeNew(lib,'审批记录/Hig-'+item.id+'.json',item.record)
        else result=await receive(store,lib,item)
        if(binding(store,id)!==lib)throw Error('绑定已更新')
        lib.pending.splice(lib.pending.indexOf(item),1)
        store.save()
      }catch(e){
        item.error=e.message
        if(!lib.pending.includes(item))lib.pending.push(item)
        store.save()
      }
    }
    return result
  })
}
export async function collect(store,id,file,spec={}){
  const lib=id&&binding(store,id)
  const src=file.fullPath||store.resolveMediaPath(file.url)
  if(!src||!fs.existsSync(src))return
  const transient=!!file.fullPath&&path.dirname(src)===store.mediaDir&&path.basename(file.url)===path.basename(src)&&
    /^(hf-|chatgpt-|comfy_|lastframe_|trim_|crop_\d+x\d+_|audio32k_|audio_trim_|tts_(?:batch_)?)[\da-f-]{8,}\.[a-z0-9]+$/i.test(path.basename(src))
  if(lib){
    const key='hig-'+digest(String(spec.nodeId||file.url)).slice(0,20)
    const version='v'+digest([spec.job,file.url].join('/')).slice(0,20)
    const inputs=[...new Set([spec.firstFrameUrl,spec.lastFrameUrl,spec.refVideoUrl,spec.refAudioUrl,spec.sourceMediaUrl,...(spec.refImageUrls||[])].filter(u=>typeof u==='string'&&/^\/(media|exports)\/[^/\\:?]+$/.test(u)))]
    const meta={tool:safe(spec.engine)||'Hig',modelPreset:safe(spec.modelPreset),prompt:safe(spec.prompt),job:safe(spec.job),aspect:safe(spec.aspect),
      resolution:safe(spec.resolution),resolutionTier:safe(spec.resolutionTier),duration:Number(spec.duration)||undefined}
    const post=['editor-export','audio-trim','ffmpeg-trim','ffmpeg-crop','last-frame'].includes(spec.engine)
    if(post){
      meta.prompt='后期处理：'+({'editor-export':'时间线合成导出','audio-trim':'音频裁剪','ffmpeg-trim':'视频裁剪','ffmpeg-crop':'画幅裁切','last-frame':'提取尾帧'})[spec.engine]
      meta.settings=spec.postSettings
    }
    const item={url:file.url,key,version,kind:file.mediaType,at:new Date().toISOString(),meta,inputs,transient,post}
    lib.pending.push(item);store.save()
    await drain(store,id)
    if(lib.pending.includes(item))return {error:item.error||'等待收件'}
    const url=Object.keys(lib.refs).find(u=>lib.refs[u].key===key&&lib.refs[u].version===version&&u.startsWith('/media/ref-'))
    if(!url)return
    if(transient){
      const target=resolveRef(store,url,id)
      file.url=url;file.fullPath=target
      if(target!==src)await fs.promises.unlink(src).catch(()=>{})
    }
    return {url}
  }
  if(transient){
    const url=await managedOutput(store,src)
    if(url){file.url=url;file.fullPath=store.resolveMediaPath(url);await fs.promises.unlink(src).catch(()=>{})}
  }
}
export function reviewChanges(store,before,after){
  const lib=binding(store,after.projectId)
  if(!lib)return
  const prior=before.production?.files||[],next=after.production?.files||[]
  const queue=(action,f)=>{
    if((after.canvases||[]).find(c=>c.id===f.canvasId)?.testOnly)return
    const ref=lib.refs[f.url]
    if(!ref)return
    lib.pending.push({id:randomUUID(),record:{schema:2,source:'Hig',projectId:after.projectId,action,
      key:ref.key,version:ref.version,sha256:ref.sha256,scope:f.folder,title:f.title,at:new Date().toISOString()}})
  }
  const has=(list,f)=>list.some(t=>t.url===f.url&&t.nodeId===f.nodeId&&t.canvasId===f.canvasId)
  for(const f of prior)if(!has(next,f))queue('revoked',f)
  for(const f of next)if(!has(prior,f))queue('approved',f)
  for(const note of after.production?.entries||[]){
    if(!['user','assistant','codex'].includes(note.role)||note.batchId||!safe(note.text)||before.production?.entries?.some(v=>v.id===note.id))continue
    lib.pending.push({id:randomUUID(),record:{schema:2,source:'Hig',action:'feedback',projectId:after.projectId,at:note.at,text:note.text,role:note.role,
      links:(note.links||[]).map(l=>({canvasId:l.canvasId,nodeId:l.nodeId}))}})
  }
  if(lib.pending.length){store.save();void drain(store,after.projectId).catch(console.error)}
}
