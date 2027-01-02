import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import sharp from 'sharp'
import {mediaType} from './filmArchive.js'
import {binding,checkRoot,projectPath,resolveRef,catalog,verifyFile,digest,writeNew,linkUrl,addRef,summary} from './filmStorage.js'
import {reusableFile} from './filmReuse.js'
import {publish,serializeFilm} from './filmReturn.js'
import {psName,workingImagePath} from './filmStorage.js'
import {fingerprint} from './mediaReuse.js'
import {followEdit} from './filmTakes.js'

// Never let an editor write through a shared link. Only files explicitly opened
// for editing are watched. Replacing a file atomically must keep the session.
function workFile(store,lib,session){
  if(session.local)return workingImagePath(store,session)
  const {key,file}=lib.refs[session.head]
  if(!/^[a-z0-9_\-\u3400-\u9fff]{1,64}$/i.test(key)||key.includes('__')||!/^[a-f0-9]{32}$/.test(session.id))throw Error('此资产编号暂不支持外部编辑')
  const ext=path.extname(file).toLowerCase()
  if(!/^\.(png|jpe?g|webp|gif|avif|mp4|mov|webm|mkv|m4v|mp3|wav|m4a|ogg|aac|flac)$/.test(ext))throw Error('不支持此编辑格式')
  return projectPath(store.dataDir,'film-edits/'+digest(lib.localId).slice(0,16)+'/'+key+'-'+session.id+ext,true)
}
function stamp(file){
  const s=fs.lstatSync(file,{bigint:true})
  if(!s.isFile()||s.nlink!==1n||!s.size)throw Error('编辑文件为空或不独立，请另存为独立文件')
  return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join('/')
}
const workingUrl=(session,hash)=>'/media/ps-'+session.id+'-'+hash.slice(0,16)+path.extname(session.head).toLowerCase()
async function prepareLocalImage(store,id,url,nodeId,canvasId,forkWorking=false){
  if(!nodeId||!canvasId||!/^\/media\/[^/\\:?]+\.(png|jpe?g|webp|gif|avif)$/i.test(url))throw Error('请选择本地图片节点')
  const workId=!forkWorking&&psName.exec(path.basename(url))?.[1]
  const current=store.db.localEdits?.find(t=>t.projectId===id&&(workId?t.id===workId:
    t.canvasId===canvasId&&t.nodeId===nodeId&&(t.head===url||t.origin===url)))
  if(workId&&!current)throw Error('请从工作稿所在的项目编辑')
  if(current){
    const file=workFile(store,null,current)
    if(fs.existsSync(file)){
      stamp(file)
      if(!current.origin){
        const prior={...current}
        current.origin=current.head
        current.head=workingUrl(current,current.hash)
        try{store.save()}catch(e){delete current.origin;Object.assign(current,prior);throw e}
      }
      return {file,url:current.head}
    }
  }
  const lib=binding(store,id)
  const legacy=lib?.edits?.find(t=>t.head===url&&lib.refs[url]?.kind==='image')
  if(legacy&&fs.existsSync(workFile(store,lib,legacy))){
    const file=workFile(store,lib,legacy)
    stamp(file)
    const session={...legacy,local:true,projectId:id,canvasId,nodeId,origin:url,legacyKey:lib.refs[url].key,
      legacyScope:lib.localId,hash:lib.refs[url].sha256}
    session.head=workingUrl(session,session.hash)
    const before=lib.edits,local=store.db.localEdits
    lib.edits=before.filter(t=>t!==legacy)
    store.db.localEdits=[...(local||[]),session]
    try{store.save()}catch(e){lib.edits=before;store.db.localEdits=local;throw e}
    return {file,url:session.head}
  }
  const source=store.resolveMediaPath(url)
  if(!source||!fs.existsSync(source))throw Error('本地图片不存在，请先下载原件')
  const session={local:true,projectId:id,canvasId,nodeId,head:url,origin:url,id:randomUUID().replaceAll('-','')}
  const file=workFile(store,null,session)
  session.hash=await fingerprint(source,{fresh:true})
  session.head=workingUrl(session,session.hash)
  await publish(source,file,session.hash)
  session.stamp=stamp(file)
  if(store.currentProjectId()!==id)throw Error('项目已切换，请重试')
  const previous=store.db.localEdits
  store.db.localEdits=[...(previous||[]).filter(v=>v!==current),session]
  try{store.save()}catch(e){store.db.localEdits=previous;throw e}
  return {file,url:session.head}
}
export function prepareImageEdit(store,id,url,nodeId,canvasId,forkWorking=false){
  return serializeFilm(store,async()=>{
    if(store.currentProjectId()!==id)throw Error('项目已切换，请重试')
    return prepareLocalImage(store,id,url,nodeId,canvasId,forkWorking)
  })
}
export function prepareEdit(store,id,url,nodeId,canvasId){
  return serializeFilm(store,async()=>{
    const lib=binding(store,id)
    if(store.currentProjectId()===id&&(!lib?.refs[url]||lib.mode!=='linked')&&nodeId)
      return (await prepareLocalImage(store,id,url,nodeId,canvasId)).file
    if(!lib?.refs[url]||lib.mode!=='linked'||store.currentProjectId()!==id)throw Error('请选择当前关联制片项目中的原件')
    const source=resolveRef(store,url,id)
    const ref=lib.refs[url]
    const current=lib.edits?.find(t=>t.head===url)
    if(current){
      const file=workFile(store,lib,current)
      if(fs.existsSync(file)){stamp(file);return file}
    }
    const session={head:url,id:randomUUID().replaceAll('-','')}
    const file=workFile(store,lib,session)
    await publish(source,file,ref.sha256)
    session.stamp=stamp(file)
    if(binding(store,id)!==lib||store.currentProjectId()!==id)throw Error('项目已切换，请重试')
    const previous=lib.edits
    lib.edits=[...(previous||[]).filter(v=>v!==current),session]
    try{store.save()}catch(e){lib.edits=previous;throw e}
    return file
  })
}
async function inspect(file,kind){
  const handle=await fs.promises.open(file,'r'),head=Buffer.alloc(32)
  try{await handle.read(head,0,32,0)}finally{await handle.close()}
  if(mediaType(path.extname(file).slice(1),head)!==kind)throw Error('请保持原文件格式')
  if(kind==='image'){
    const image=sharp(file,{failOn:'warning'})
    const {width,height}=await image.metadata()
    await image.resize(8,8).raw().toBuffer()
    return {resolution:width+' × '+height}
  }
  const {probeMedia}=await import('./ffmpegService.js')
  const data=await probeMedia(file)
  if(!data.duration||(kind==='audio'?!data.hasAudio:!data.videoCodec))throw Error('请等待音视频完整导出')
  return {duration:data.duration,...(kind==='video'?{resolution:data.width+' × '+data.height}:{})}
}
async function acceptLocalImage(store,session,expected){
  const {projectId,head}=session
  const file=workFile(store,null,session)
  const stable=()=>store.currentProjectId()===projectId&&store.db.localEdits?.includes(session)&&
    session.head===head&&stamp(file)===expected
  if(!stable())return
  const hash=await fingerprint(file,{fresh:true})
  if(!stable())return
  if(hash===session.hash){session.stamp=expected;return}
  const details=await inspect(file,'image')
  if(!stable())return
  const url=workingUrl(session,hash)
  const prefix='/media/ps-'+session.id+'-'
  const p=structuredClone(store.db.project)
  const changes=[]
  for(const page of p.canvases||[]){
    for(const n of page.nodes||[]){
      if(n.kind!=='image'||!n.mediaUrl?.startsWith(prefix))continue
      changes.push({canvasId:page.id,nodeId:n.id,from:n.mediaUrl})
      Object.assign(n,{mediaUrl:url,...details})
    }
  }
  p.nodes=p.canvases?.find(c=>c.id===p.activeCanvasId)?.nodes||p.nodes
  const prior={...session}
  Object.assign(session,{origin:session.origin||head,head:url,hash,stamp:expected})
  try{store.commitProject(p)}catch(e){Object.assign(session,prior);throw e}
  return {type:'ps-save',projectId,prefix,url,changes,...details}
}
async function accept(store,lib,session,expected){
  if(session.local)return acceptLocalImage(store,session,expected)
  const id=lib.projectId
  const active=()=>binding(store,id)===lib&&store.currentProjectId()===id&&lib.edits.includes(session)
  if(!active())return
  const file=workFile(store,lib,session)
  const stable=()=>active()&&workFile(store,lib,session)===file&&stamp(file)===expected
  if(!stable()||session.stamp===expected)return
  const parent=lib.refs[session.head],{key,kind}=parent
  const hash=await fingerprint(file,{fresh:true})
  if(!stable())return
  if(hash===parent.sha256){session.stamp=expected;return}
  const meta=checkRoot(lib)
  const details=await inspect(file,kind)
  const cat=catalog(lib.root),base=cat.byId.get(key+'@'+parent.version)
  if(base?.sha256!==parent.sha256)throw Error('原件登记不匹配')
  await verifyFile(projectPath(lib.root,base.file),parent.sha256)
  const ext=path.extname(file),bytes=fs.statSync(file).size
  const known=Object.entries(lib.refs).find(([,r])=>r.key===key&&r.sha256===hash&&r.kind===kind)
  const version=known?.[1].version||'edit-'+hash.slice(0,20)
  const old=cat.byId.get(key+'@'+version)
  if((known&&!old)||(old&&old.sha256!==hash))throw Error('编辑版本登记冲突')
  const at=old?.received||new Date().toISOString()
  const folder=meta.layout==='flat-2.2'?'Hig生成':'AI生成资料'
  const library=meta.numbering==='compact'?'01_素材库':'03_素材库'
  const name=key+'__'+version
  const found=old?.file||await reusableFile(lib,cat,hash,ext,bytes)
  const rel=found||library+'/'+folder+'/'+name+ext
  if(!stable())return
  const target=projectPath(lib.root,rel,!found)
  if(found)await verifyFile(target,hash)
  else await publish(file,target,hash)
  if(!stable())return
  const input={key,version:base.version,file:base.file,sha256:parent.sha256,relation:'edit'}
  const metadata=old?.metadata||{tool:'外部编辑',inputs:[input],...details}
  if(!old)writeNew(lib,'接收记录/'+name+'.json',{schema:2,key,version,group:base.group,origin:'外部编辑',
    shot:base.shot||null,source_name:path.basename(file),file:rel,sha256:hash,bytes,received:at,metadata,recordProvided:true})
  const ref=known?.[1]||{key,version,kind,file:rel,sha256:hash,bytes,status:'review',series:parent.series||key,
    links:metadata.inputs.map(i=>({id:i.key+'@'+i.version,relation:'edit'}))}
  const url=known?.[0]||linkUrl(lib,ref)
  const take={url,filmVersion:version,sha256:hash,tool:metadata.tool,at,links:ref.links,status:ref.status,...details}
  const previous=store.db.project,p=structuredClone(previous)
  const sources=new Set(Object.keys(lib.refs).filter(u=>lib.refs[u].key===key&&lib.refs[u].version===parent.version))
  const changes=followEdit(p,sources,take,kind)
  const prior={...session},before=lib.refs[url]
  addRef(lib,url,ref)
  Object.assign(session,{head:url,stamp:expected})
  if(p.production?.archive)p.production.archive.storage=summary(lib)
  p.restoreId=randomUUID()
  p.nodes=p.canvases.find(c=>c.id===p.activeCanvasId)?.nodes||p.nodes
  try{store.commitProject(p)}catch(e){
    Object.assign(session,prior)
    if(before)lib.refs[url]=before
    else delete lib.refs[url]
    throw e
  }
  return {type:'film-edit',projectId:id,previous:previous.restoreId,restoreId:p.restoreId,changes,take,kind,storage:p.production?.archive?.storage}
}
export function editScanner(store,broadcast,{archiveImages=true}={}){
  const pending=new WeakMap()
  let busy=false
  return async function scan(now=Date.now()){
    if(busy)return
    const lib=binding(store)
    const projectId=store.currentProjectId()
    const sessions=[...(lib?.mode==='linked'?lib.edits||[]:[]),...(store.db.localEdits||[]).filter(t=>t.projectId===projectId)]
    if(!sessions.length)return
    busy=true
    try{
      for(const session of sessions){
        if(!archiveImages&&!session.local&&lib.refs[session.head]?.kind==='image')continue
        let last=pending.get(session)
        try{
          const current=stamp(workFile(store,lib,session))
          if(current===session.stamp){pending.delete(session);continue}
          if(last?.current!==current){pending.set(session,{current,since:now});continue}
          if(now-last.since<1500)continue
          const event=await serializeFilm(store,()=>accept(store,lib,session,current))
          pending.delete(session)
          if(event)broadcast(event)
        }catch(e){
          if(e.code==='ENOENT'){pending.delete(session);continue}
          if(!last){last={since:now};pending.set(session,last)}
          if(now-last.since>=1500&&!last.reported){
            last.reported=true
            const label=session.local?'本地图片':lib.refs[session.head]?.key
            broadcast({type:'film-edit-error',projectId,message:'外部编辑尚未同步 · '+label+'，请检查文件格式、项目路径与原件'})
          }
          if(last.reported)last.since=now+15000
        }
      }
    }finally{busy=false}
  }
}
