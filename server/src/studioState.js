import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'

export const hashText=s=>createHash('sha256').update(s).digest('hex')
export const readJson=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''))
export function atomicWrite(file,body){
  fs.mkdirSync(path.dirname(file),{recursive:true})
  const temp=file+'.'+randomUUID()+'.part'
  try{
    fs.writeFileSync(temp,body,{flush:true,flag:'wx'})
    fs.renameSync(temp,file)
  }finally{fs.rmSync(temp,{force:true})}
}
const key=id=>/^(legacy|[0-9a-f-]{36})$/.test(id)?id:hashText(String(id))
function fileFor(root,rel){
  if(!/^projects\/(?:legacy|[a-f0-9-]{36}|[a-f0-9]{64})\/(?:project|canvases)\/[a-f0-9]{64}\.json$/.test(rel))
    throw Error('无效的项目索引')
  return path.join(root,rel)
}
function readPart(root,rel){
  const body=fs.readFileSync(fileFor(root,rel),'utf8')
  if(!rel.endsWith('/'+hashText(body)+'.json'))throw Error('项目文件校验失败 '+rel)
  return JSON.parse(body)
}
function mapProjects(d,fn){
  const next={...d}
  if(next.project)next.project=fn(next.project)
  for(const k of ['otherProjects','projectTrash'])if(Array.isArray(d[k]))next[k]=d[k].map(fn)
  return next
}
export function readState(root){
  const raw=readJson(path.join(root,'db.json'))
  if(raw.storageSchema!==3)return raw
  delete raw.storageSchema
  return mapProjects(raw,ref=>{
    const project=readPart(root,ref.path)
    if(Array.isArray(project.canvases))project.canvases=project.canvases.map(x=>readPart(root,x.path))
    const active=project.canvases?.find(c=>c.id===project.activeCanvasId)
    for(const k of ref.live||[]){
      if(!active||!['nodes','edges','groups'].includes(k))throw Error('当前画布索引缺失')
      project[k]=active[k]
    }
    return project
  })
}
// Immutable canvas files first. A single atomic switch of the manifest commits the whole save.
export function writeState(root,db){
  const manifest=path.join(root,'db.json')
  const put=(dir,obj)=>{
    const body=JSON.stringify(obj)
    const rel=dir+'/'+hashText(body)+'.json'
    const dest=fileFor(root,rel)
    if(!fs.existsSync(dest))atomicWrite(dest,body)
    return {path:rel}
  }
  const raw=mapProjects(db,p=>{
    const folder='projects/'+key(p.projectId||'legacy')
    const q={...p},live=[]
    if(Array.isArray(p.canvases)){
      const active=p.canvases.find(c=>c.id===p.activeCanvasId)
      for(const k of ['nodes','edges','groups'])if(active&&Array.isArray(active[k])&&
        (active[k]===p[k]||JSON.stringify(active[k])===JSON.stringify(p[k]))){
        live.push(k);delete q[k]
      }
      q.canvases=p.canvases.map(c=>put(folder+'/canvases',c))
    }
    return {...put(folder+'/project',q),projectId:p.projectId,projectName:p.projectName,live}
  })
  raw.storageSchema=3
  const next=JSON.stringify(raw)
  const prior=fs.existsSync(manifest)?fs.readFileSync(manifest,'utf8'):''
  if(prior===next)return raw
  // Only retire a revision after both the new and previous manifests no longer need it.
  const backup=path.join(root,'database','previous.json')
  const old=fs.existsSync(backup)?readJson(backup):null
  if(prior)atomicWrite(backup,prior)
  atomicWrite(manifest,next)
  try{
    if(old?.storageSchema!==3)return raw
    const before=JSON.parse(prior)
    const paths=m=>[m.project,...m.otherProjects||[],...m.projectTrash||[]].filter(Boolean).map(r=>r.path)
    const activePaths=new Set([...paths(raw),...paths(before)])
    if(paths(old).every(p=>activePaths.has(p)))return raw
    const refs=m=>{
      const names=new Set()
      if(m.storageSchema===3)mapProjects(m,r=>{
        names.add(r.path)
        for(const c of readPart(root,r.path).canvases||[])names.add(c.path)
      })
      return names
    }
    const keep=new Set([...refs(raw),...refs(before)])
    for(const rel of refs(old))if(!keep.has(rel))fs.unlinkSync(fileFor(root,rel))
  }catch(e){console.warn('保留旧项目修订',e.message)}
  return raw
}
export function dateParts(date=new Date()){
  return [String(date.getFullYear()),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')]
}
export function recipePath(store,id,create=false){
  if(!/^[\w-]+$/.test(id))throw Error('无效的任务编号')
  const old=path.join(store.dataDir,'recipes',id+'.json')
  if(!store.vault||fs.existsSync(old))return old
  const day=store.vault.recipeDay(id,create)
  if(!day)return old
  const dir=path.join(store.dataDir,'generations',day)
  if(create)fs.mkdirSync(dir,{recursive:true})
  return path.join(dir,id+'.json')
}
export function snapshotPath(root,name){
  const stamp=/^autosave_(\d{4})-(\d{2})-/.exec(name)
  const old=path.join(root,name)
  return !stamp||fs.existsSync(old)?old:path.join(root,stamp[1],stamp[2],name)
}
