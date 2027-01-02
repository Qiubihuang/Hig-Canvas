import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {followEdit} from './filmTakes.js'
import {binding,identity,catalog,projectPath,verifyFile,register,linkUrl,managedFile,addRef,digest,summary,writeNew,sameProjectPath} from './filmStorage.js'

const roles=new Set(['approved','adopted','review','candidate','revision','test','failed','excluded','dependency'])
const relations=new Set(['input','edit','post','design','candidate','replace'])
const actual=new Set(['input','edit','post'])
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x
const canonical=x=>digest(JSON.stringify(stable(x)))
function graph(entries,cat){
  if(!Array.isArray(entries)||entries.length>5000)throw Error('请核对选用表')
  const byId=new Map(),selected=new Map(),stack=new Set()
  for(const e of entries){
    const id=e.key+'@'+e.version,row=cat.byId.get(id)
    if(!row||e.sha256!==row.sha256||byId.has(id)||!roles.has(e.status))throw Error('版本未登记、重复或校验不符 · '+id)
    if(e.status==='approved'&&(!e.evidence?.trim()||!e.scope?.trim()))throw Error('定稿缺少审批范围或依据 · '+id)
    byId.set(id,{...e,id,row})
  }
  function visit(e){
    if(stack.has(e.id))throw Error('依赖成环 · '+e.id)
    if(selected.has(e.id))return
    stack.add(e.id)
    const links=structuredClone(e.links||[])
    for(const input of e.row.metadata?.inputs||[]){
      const candidates=(cat.byHash.get(input.sha256)||[]).filter(x=>x.file===input.file&&
        (!input.key||input.key===x.key)&&(!input.version||input.version===x.version))
      const matched=links.find(l=>actual.has(l.relation)&&candidates.some(r=>l.id===r.key+'@'+r.version))
      if(matched){
        if(matched.relation==='input'&&actual.has(input.relation))matched.relation=input.relation
        continue
      }
      if(candidates.length!==1)throw Error('需要明确登记输入版本 · '+input.file)
      const r=candidates[0]
      links.push({id:r.key+'@'+r.version,relation:actual.has(input.relation)?input.relation:'input'})
    }
    e.links=links
    for(const l of links){
      const r=cat.byId.get(l.id)
      if(!r||l.id===e.id||!relations.has(l.relation))throw Error('关系或版本无效 · '+l.id)
      if(!actual.has(l.relation))continue
      const dep=byId.get(l.id)||{id:l.id,key:r.key,version:r.version,row:r,status:'dependency'}
      if(dep.status==='failed')throw Error('不能使用失败版本 · '+l.id)
      visit(dep)
    }
    stack.delete(e.id)
    selected.set(e.id,e)
  }
  const series=new Set()
  for(const e of byId.values())if(['approved','adopted','review'].includes(e.status)){
    visit(e);series.add(e.series||e.key)
  }
  for(const e of byId.values())if(['candidate','revision'].includes(e.status)&&series.has(e.series||e.key))visit(e)
  return selected
}
export function oldUrls(p){
  const urls=new Set()
  const visit=x=>{
    if(typeof x==='string'&&/^\/media\/film-[a-f0-9]{64}\.[a-z0-9]+$/.test(x))urls.add(x)
    else if(x&&typeof x==='object')Object.values(x).forEach(visit)
  }
  visit(p)
  return urls
}
async function migrate(store,p,lib,cat,detect){
  let bytes=0
  const unmatched=[],urls=oldUrls(p)
  for(const url of urls){
    const hash=path.basename(url).slice(5,69)
    const items=cat.byHash.get(hash)||[]
    const file=managedFile(store,path.basename(url))
    if(items.length!==1){unmatched.push(url);continue}
    const ref=await register(lib,items[0],detect)
    if(fs.existsSync(file)){
      await verifyFile(file,hash)
      bytes+=fs.statSync(file).size
    }
    addRef(lib,url,ref)
  }
  return {matched:urls.size-unmatched.length,unmatched,bytes}
}
function nodeFor(p,key,url){
  const found=[]
  for(const c of p.canvases||[])for(const n of c.nodes){
    if(n.archiveKey===key&&!c.testOnly)found.push({c,n})
  }
  // A job run on the canvas can already have this exact project version on its own node.
  if(!found.length&&url&&key.startsWith('hig-')){
    const matching=p.canvases.filter(c=>!c.testOnly).flatMap(c=>c.nodes
      .filter(n=>!n.archiveKey&&['image','video','audio'].includes(n.kind)&&
        (n.mediaUrl===url||n.audioData?.url===url||n.versions?.some(t=>t.url===url))).map(n=>({c,n})))
    if(matching.length===1)return matching[0]
  }
  const approved=p.production?.files?.find(f=>f.assetKey===key)
  return found.find(x=>x.n.id===approved?.nodeId&&x.n.versions?.some(v=>v.url===url))
    ||found.find(x=>x.n.versions?.some(v=>v.url===url))
    ||found.find(x=>x.n.id===approved?.nodeId)||found[0]
}
const compareTakes=(a,b)=>/^v[0-9a-f]{20}$/.test(a.filmVersion)&&/^v[0-9a-f]{20}$/.test(b.filmVersion)
  ?Date.parse(a.at)-Date.parse(b.at):a.filmVersion.localeCompare(b.filmVersion,'en',{numeric:true})
function representative(versions){
  return ['approved','adopted','review'].map(s=>versions.findLast(t=>t.status===s)).find(Boolean)
}
function updateCanvas(p,a,groups,makePage,now){
  const data=p.production
  const nodes=new Map()
  const newItems=[]
  for(const [key,x] of groups){
    // Graph traversal visits dependencies first. This must not set V1/V2 order.
    x.versions.sort(compareTakes)
    const v=representative(x.versions)||x.versions.at(-1)
    const existing=nodeFor(p,key,v.url)
    if(existing){
      const {n}=existing
      if(n.kind!==x.kind)throw Error('资产类型已改变 · '+key)
      n.archiveKey??=key
      n.archiveFolder??=x.folder
      n.versions??=[]
      for(const item of x.versions){
        const old=n.versions.find(i=>i.url===item.url)
        if(old){
          if(item.status==='dependency')continue
          const originalAt=old.at
          Object.assign(old,item)
          if(originalAt)old.at=originalAt
        }
        else n.versions.push(item)
      }
      // Preserve manual ordering in legacy nodes with unnumbered takes.
      if(n.versions.every(t=>t.filmVersion)){
        n.versions.sort(compareTakes)
        for(const file of data.files.filter(t=>t.nodeId===n.id&&t.canvasId===existing.c.id)){
          const index=n.versions.findIndex(t=>t.url===file.url)
          if(index>=0)file.version=index+1
        }
      }
      nodes.set(key,existing)
    }else newItems.push(x)
  }
  if(newItems.length){
    const keys=new Set(newItems.map(x=>x.key))
    const {page}=makePage({...a,notes:[],canvasName:a.canvasName||'制作'},newItems.map(x=>({...x,inputs:x.inputs.filter(k=>keys.has(k))})),now)
    let dest=p.canvases.find(c=>c.id===data.archive.mainCanvasId&&!c.testOnly)||p.canvases.find(c=>c.name===page.name&&!c.testOnly)
    if(!dest&&!p.canvases.length){dest=page;p.canvases.push(dest)}
    else if(!dest&&p.canvases.length===1&&!p.canvases[0].nodes.length){
      dest=p.canvases[0];Object.assign(dest,page,{id:dest.id})
    }else if(!dest) {dest=page;p.canvases.push(dest)}
    else{
      const offset=Math.max(0,...dest.nodes.map(n=>n.x+(n.width||320)))+360
      for(const n of page.nodes)n.x+=offset
      dest.nodes.push(...page.nodes);dest.groups.push(...page.groups)
    }
    data.archive.mainCanvasId=dest.id
    for(const n of page.nodes)nodes.set(n.archiveKey,{c:dest,n})
    if(dest===page)dest.edges=[]
    else dest.edges=dest.edges.filter(e=>!page.nodes.some(n=>n.id===e.targetId))
  }
  for(const [key,x] of groups){
    const {n,c}=nodes.get(key)
    const f=x.versions.find(t=>t.status==='approved')
    const chosen=representative(x.versions)
    const v=chosen||n.versions.find(t=>t.url===n.mediaUrl)||x.versions.at(-1)
    const parent=chosen?.status==='review'&&chosen.links?.find(l=>l.relation==='edit'&&l.id.split('@')[0]===key)
    const base=parent&&x.versions.find(t=>key+'@'+t.filmVersion===parent.id)
    if(base&&n.versions.some(t=>t.url===base.url)){
      followEdit(p,new Set([base.url]),chosen,x.kind)
      continue
    }
    if(chosen&&n.mediaUrl!==v.url||!n.mediaUrl){
      Object.assign(n,{mediaUrl:v.url,prompt:v.prompt||'',modelPreset:v.modelPreset||'',resolution:v.resolution,duration:v.duration,
        aspect:v.aspect,resolutionTier:v.resolutionTier,clipDuration:v.duration})
      if(n.audioData)n.audioData.url=v.url
    }
    if(f){
      const keep=data.files.find(t=>t.assetKey===key)
      if(keep?.url!==f.url){
        data.files=data.files.filter(t=>t.assetKey!==key)
        data.files.push({...f,kind:x.kind,title:n.title,folder:n.archiveFolder,assetKey:key,canvasId:c.id,nodeId:n.id,version:n.versions.indexOf(n.versions.find(t=>t.url===f.url))+1,approvedAt:now,batchId:a.batchId})
      }
    }
    c.edges=c.edges.filter(edge=>!(edge.filmInput&&edge.targetId===n.id))
    for(const l of v.links||[]){
      if(!actual.has(l.relation))continue
      const src=nodes.get(l.id.split('@')[0])
      if(!src||src.c!==c||src.n===n||c.edges.some(e=>e.sourceId===src.n.id&&e.targetId===n.id))continue
      c.edges.push({id:randomUUID(),sourceId:src.n.id,targetId:n.id,role:src.n.kind==='image'?'ref_image':'context',filmInput:l.id})
    }
  }
  for(const m of a.notes||[]){
    if(!['user','codex','assistant'].includes(m.role)||!m.text?.trim())throw Error('无效对话')
    const links=(m.assetKeys||[]).map(k=>{
      const x=nodes.get(k)||nodeFor(p,k)
      if(!x)throw Error('找不到关联资产 · '+k)
      return {canvasId:x.c.id,nodeId:x.n.id,title:x.n.title}
    })
    data.entries.push({role:m.role,text:m.text,at:m.at||now,id:randomUUID(),batchId:a.batchId,links,pinned:!!m.pinned})
  }
}
export async function exchangeProject(store,a,previous,helpers,created){
  const {mediaType,makePage,appendDocuments,copyMedia,locate}=helpers
  const e=a.exchange
  if(a.assets?.length)throw Error('引用模式请使用已登记的版本清单')
  const existing=previous&&binding(store,previous.projectId)
  if(e.rollback){
    if(!existing||!/^[a-f0-9-]{36}$/.test(e.rollback)||existing.batches[a.batchId]?.receipt.rollback!==e.rollback)throw Error('请核对本机回退记录')
    const stamp=existing.batches[a.batchId].receipt.at
    const file=path.join(store.dataDir,'film-backups',stamp.slice(0,4),stamp.slice(5,7),e.rollback+'.json')
    const snap=JSON.parse(fs.readFileSync(file,'utf8'))
    if(existing.localId!==e.localId||snap.after!==canonical(previous)||snap.binding!==canonical(existing))throw Error('迁移后项目已经变化，不能直接回退')
    // Do not remove the only mapping after a deliberate release of managed duplicates.
    for(const url of oldUrls(snap.previous)){
      if(snap.existing?.refs?.[url])continue
      const name=path.basename(url),file=managedFile(store,name)
      if(!fs.existsSync(file))throw Error('回退前请先从项目原件恢复已释放的旧副本 · '+name)
      await verifyFile(file,name.slice(5,69))
    }
    if(locate(store,a)!==previous||binding(store,previous.projectId)!==existing||snap.after!==canonical(previous)||snap.binding!==canonical(existing))throw Error('项目已变更，请重新预检')
    const restored={...snap.previous,restoreId:randomUUID(),updatedAt:new Date().toISOString()}
    if(!e.dryRun){
      const before=store.db,filmLibraries={...before.filmLibraries}
      if(snap.existing)filmLibraries[previous.projectId]=snap.existing
      else delete filmLibraries[previous.projectId]
      store.db={...before,filmLibraries,project:before.project===previous?restored:before.project,
        otherProjects:(before.otherProjects||[]).map(p=>p===previous?restored:p)}
      try{store.save()}catch(err){store.db=before;throw err}
    }
    return {projectId:previous.projectId,dryRun:!!e.dryRun,rolledBack:!e.dryRun,restoreId:restored.restoreId}
  }
  const root=e.root||existing?.root
  const meta=identity(root)
  const projectId=previous?.projectId||randomUUID()
  if(meta.localId!==e.localId||existing&&existing.localId!==meta.localId||
    meta.projectKey&&meta.projectKey!==a.projectKey||meta.projectId&&meta.projectId!==projectId||
    Object.values(store.db.filmLibraries||{}).some(l=>l.localId===meta.localId&&l.projectId!==projectId))
    throw Error('影片目录与画布项目身份不一致')
  const mode=e.mode||existing?.mode||'linked'
  if(!['linked','archive'].includes(mode))throw Error('交换模式无效')
  const lib=structuredClone(existing||{localId:e.localId,projectId,refs:{},batches:{},pending:[]})
  const sig=canonical({...a,exchange:{...e,root:undefined,dryRun:undefined}})
  const same=Object.hasOwn(lib.batches,a.batchId)?lib.batches[a.batchId]:undefined
  if(same){
    if(same.sig!==sig)throw Error('此批次已保存其他内容，请换批次标识')
    if(!sameProjectPath(lib.root,root))throw Error('请用新批次重连')
    if(!e.dryRun)writeNew(lib,'Hig/回执/'+digest(a.batchId)+'.json',same.receipt)
    return {...same.receipt,duplicate:true}
  }
  if(previous?.production?.archive?.batches?.includes(a.batchId))throw Error('批次标识已占用')
  if(existing&&!sameProjectPath(root,lib.root)&&!e.rebind)throw Error('重连请确认新目录')
  lib.root=root;lib.mode=mode
  const beforeBinding=existing&&canonical(existing)
  const cat=catalog(root),now=new Date().toISOString()
  const selected=graph(e.items||[],cat)
  const excluded=(e.items||[]).filter(i=>!selected.has(i.key+'@'+i.version)).map(i=>i.key+'@'+i.version)
  if(e.rebind){
    for(const ref of Object.values(lib.refs)){
      const row=cat.byId.get(ref.key+'@'+ref.version)
      if(!row||row.sha256!==ref.sha256)throw Error('新位置缺少已关联版本 · '+ref.key)
      delete ref.release;delete ref.delivery
      Object.assign(ref,await register(lib,row,mediaType))
    }
  }
  const migrated=e.migrate?await migrate(store,previous,lib,cat,mediaType):undefined
  if(migrated?.unmatched.length&&!e.dryRun)throw Error('存在未匹配或多义的旧文件，请先核对预检结果')
  const groups=new Map(),copied=new Set()
  let addedBytes=0,reused=0
  for(const entry of selected.values()){
    const {row,key,version,links,status}=entry
    const r=await register(lib,row,mediaType)
    let url=linkUrl(lib,r)
    const old=Object.entries(lib.refs).find(([,f])=>f.key===key&&f.version===version)
    if(old){
      if(old[1].sha256!==row.sha256)throw Error('已关联的版本被改写 · '+entry.id)
      url=old[0];reused++
    }
    if(mode==='archive'){
      const name='film-'+r.sha256+path.extname(r.file).toLowerCase()
      if(!copied.has(name)&&!fs.existsSync(managedFile(store,name)))addedBytes+=r.bytes
      if(!e.dryRun)await copyMedia(store,projectPath(root,r.file),created)
      copied.add(name)
      r.archiveUrl='/media/'+name
    }
    const series=entry.series||key
    const retained=old?.[1]
    const inputOnly=status==='dependency'&&retained
    Object.assign(r,{series:inputOnly?retained.series||series:series,links:inputOnly&&retained.links?.length?retained.links:links,
      status:inputOnly?retained.status||status:status,scope:entry.scope||retained?.scope,evidence:entry.evidence||retained?.evidence})
    addRef(lib,url,r)
    const folder=entry.folder||({场景:'环境',产品:'物体',镜头:'镜头生成',预演:'3D 预演',后期:'后期合成'})[row.group]||row.group
    const group=groups.get(key)||{key,kind:r.kind,title:entry.title||key,folder,versions:[],inputs:[]}
    if(group.kind!==r.kind||group.versions.some(v=>v.url===url||status==='approved'&&v.status==='approved'))throw Error('请核对资产类型、重复或多个定稿 · '+key)
    if(entry.title)group.title=entry.title
    const m=row.metadata||{}
    const take={url,filmVersion:version,sha256:r.sha256,series:r.series,links:r.links,status,scope:r.scope,at:m.at||row.received||now}
    for(const name of ['tool','prompt','resolution','modelPreset','modelName','aspect','resolutionTier','duration','job','settings','missing'])if(m[name]!=null&&m[name]!=='')take[name]=m[name]
    if(folder==='后期合成'&&!take.modelPreset&&!take.prompt?.startsWith('后期处理：'))take.prompt='后期处理：'+(take.prompt||entry.description||'未提供操作说明')
    if(entry.description)group.description=entry.description
    group.versions.push(take)
    for(const link of links)if(actual.has(link.relation)){
      const id=link.id.split('@')[0]
      if(id!==key&&!group.inputs.includes(id))group.inputs.push(id)
    }
    groups.set(key,group)
  }
  if(locate(store,a)!==previous||existing&&(binding(store,projectId)!==existing||beforeBinding!==canonical(existing)))throw Error('项目已变更，请重新预检')
  const p=structuredClone(previous||{projectId,projectName:a.projectName,canvases:[]})
  p.production??={files:[],entries:[],documents:[]}
  const data=p.production
  data.archive??={key:a.projectKey,batches:[]}
  // First-time Studio setup creates an empty page without a placeholder asset.
  if(!previous&&e.bind&&meta.layout==='flat-2.2'&&!groups.size&&!e.items?.length){
    const {page}=makePage({...a,canvasName:a.canvasName||'制作',notes:[]},[],now)
    p.canvases.push(page)
    data.archive.mainCanvasId=page.id
  }
  for(const id of e.testCanvasIds||[]){
    const page=p.canvases.find(c=>c.id===id)
    if(!page||!p.canvases.some(c=>c.id!==id&&!c.testOnly))throw Error('请保留一个制作画布')
    page.testOnly=true
  }
  const empty=!groups.size&&!a.notes?.length&&!a.documents?.length&&!e.migrate&&!e.rebind&&!e.bind&&!e.testCanvasIds?.length
  updateCanvas(p,a,groups,makePage,now)
  data.documents=appendDocuments(a.documents||[],data,p.canvases,a.batchId)
  const receipt={projectId,projectKey:a.projectKey,projectName:p.projectName,localId:lib.localId,batchId:a.batchId,mode,
    selected:selected.size,reused,excluded,addedBytes,migrated,canvasCount:p.canvases.length,finalCount:data.files.length,
    versions:[...selected.values()].map(t=>({id:t.id,sha256:t.sha256,status:t.status,links:t.links,scope:t.scope,evidence:t.evidence})),at:now}
  if(empty||e.dryRun)return {...receipt,dryRun:!!e.dryRun,skipped:empty}
  if(!p.canvases.length)throw Error('新项目需要先选用素材')
  data.archive.batches.push(a.batchId)
  lib.batches={...lib.batches,[a.batchId]:{sig,receipt}}
  data.archive.storage=summary(lib)
  const active=p.canvases.find(c=>c.id===p.activeCanvasId&&!c.testOnly)||p.canvases.find(c=>!c.testOnly)
  Object.assign(p,{activeCanvasId:active.id,nodes:active.nodes,edges:active.edges,groups:active.groups,updatedAt:now,restoreId:randomUUID()})
  const before=store.db
  if(previous&&(e.migrate||e.rebind||e.bind)){
    const backup=path.join(store.dataDir,'film-backups',now.slice(0,4),now.slice(5,7))
    fs.mkdirSync(backup,{recursive:true})
    const token=randomUUID()
    receipt.rollback=token
    fs.writeFileSync(path.join(backup,token+'.json'),JSON.stringify({previous,existing,after:canonical(p),binding:canonical(lib)}),{flag:'wx',flush:true})
  }
  const filmLibraries={...before.filmLibraries,[projectId]:lib}
  store.db=previous&&before.project===previous?{...before,filmLibraries,project:p}:
    {...before,filmLibraries,otherProjects:[p,...(before.otherProjects||[]).filter(x=>x!==previous)]}
  try{store.save()}catch(err){store.db=before;throw err}
  try{writeNew(lib,'Hig/回执/'+digest(a.batchId)+'.json',receipt)}
  catch{return {...receipt,restoreId:p.restoreId,warning:'画布已写入，回执写入失败。请以同一批次重试'}}
  return {...receipt,restoreId:p.restoreId}
}
