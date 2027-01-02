// Explicit, local maintenance for old flat film copies. No automatic collection.
// Run plan -> stage -> verify the original URLs from the live service -> release.
// restore can be used either before release (move back) or after it (copy from the project).
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
import {catalog,checkRoot,projectPath,verifyFile,objectPath} from '../server/src/filmStorage.js'
import {oldUrls} from '../server/src/filmExchange.js'

const [action,id,token]=process.argv.slice(2)
const requireOk=(ok,why)=>{if(!ok)throw Error(why)}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
requireOk(uuid.test(id)&&['plan','stage','release','restore'].includes(action),'plan|stage|release|restore projectId [manifestId]')
const root=path.resolve(process.env.HIG_DATA_DIR||fileURLToPath(new URL('../server/data/',import.meta.url)))
const mediaDir=path.join(root,'media')
const read=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
import {readState} from '../server/src/studioState.js'
const load=()=>readState(root)
const db=load()
const lib=db.filmLibraries?.[id]
requireOk(lib?.projectId===id&&lib.mode==='linked'&&!lib.pending.length,'需要已关联且收件完毕的项目')
checkRoot(lib)
const matches=(obj,names)=>{
  const found=(JSON.stringify(obj)||'').match(/film-[a-f0-9]{64}\.[a-z0-9]+/gi)||[]
  return found.some(n=>names.has(n.toLowerCase()))
}
const verifyDb=(data,names)=>{
  requireOk(JSON.stringify(data.filmLibraries?.[id])===JSON.stringify(lib),'项目绑定已变化')
  const active=[data.project,...data.otherProjects||[]].filter(Boolean)
  const own=active.filter(p=>p.projectId===id)
  requireOk(own.length===1,'项目身份不唯一')
  const urls=oldUrls(own[0])
  for(const name of names)requireOk(urls.has('/media/'+name),'项目引用已变化')
  const {project,otherProjects,filmLibraries,...other}=data
  requireOk(!matches([other,active.filter(p=>p.projectId!==id),Object.values(filmLibraries).filter(x=>x.projectId!==id)],names),'其他项目、回收站、素材库或独立归档还在使用这些副本')
}
function verifyHistory(names){
  for(const d of ['autosaves','recipes','film-backups']){
    const folder=d==='autosaves'&&db.autosaveSettings?.customDir?db.autosaveSettings.customDir:path.join(root,d)
    if(!fs.existsSync(folder))continue
    for(const child of fs.readdirSync(folder,{recursive:true})){
      if(!child.endsWith('.json'))continue
      const item=read(path.join(folder,child))
      if(!matches(item,names))continue
      const owner=item.project?.projectId||item.previous?.projectId||item.projectId
      requireOk(owner===id&&d!=='recipes','其他历史工程或工作流还在使用这些副本')
    }
  }
  for(const name of ['queue_state.json','agent_tasks.json']){
    const file=path.join(root,name)
    if(fs.existsSync(file))requireOk(!matches(read(file),names),'任务仍引用旧副本')
  }
}
function real(file){
  requireOk(!path.relative(file,fs.realpathSync.native(file))&&!fs.lstatSync(file).isSymbolicLink(),'拒绝联接或重定向路径')
}
for(const dir of [root,mediaDir])real(dir)
const chosen=action==='plan'?randomUUID():token
requireOk(uuid.test(chosen),'请指定已核验的清单编号')
const history=path.join(root,'film-releases')
const dir=path.join(history,chosen)
const manifest=path.join(dir,'manifest.json')
const flat=name=>path.join(mediaDir,name)
const staged=name=>path.join(dir,name)
if(action!=='plan')for(const p of [history,dir,manifest])real(p)
const rows=action==='plan'?Object.entries(lib.refs).filter(([url,r])=>url.startsWith('/media/film-')&&!r.archiveUrl&&fs.existsSync(flat(path.basename(url))))
  .map(([url,{key,version,sha256,bytes,file}])=>({name:path.basename(url),key,version,sha256,bytes,file})):read(manifest).rows
const names=new Set(rows.map(r=>r.name))
const bytes=rows.reduce((s,r)=>s+r.bytes,0)
requireOk(rows.length&&names.size===rows.length,'清单为空或重复')
if(action!=='plan'){
  const m=read(manifest)
  requireOk(m.projectId===id&&m.localId===lib.localId&&m.bytes===bytes&&m.token===chosen,'清单身份不匹配')
}
const cat=catalog(lib.root)
if(action!=='restore'){verifyDb(db,names);verifyHistory(names)}
for(const row of rows){
  const {name,sha256,key,version,bytes}=row
  requireOk(/^film-[0-9a-f]{64}\.[a-z0-9]+$/.test(name)&&path.dirname(flat(name))===mediaDir&&path.dirname(staged(name))===dir&&name.slice(5,69)===sha256,'无效文件名')
  const ref=lib.refs['/media/'+name]
  const entry=cat.byId.get(key+'@'+version)
  requireOk(ref?.key===key&&ref.version===version&&ref.bytes===bytes&&ref.sha256===sha256&&entry?.file===ref.file&&entry.sha256===sha256,'登记已变化')
  const source=projectPath(lib.root,ref.file)
  requireOk(fs.statSync(source).size===bytes&&!source.startsWith(mediaDir+path.sep),'无效原件')
  await verifyFile(source,sha256)
  if(action==='restore')continue
  const copy=action==='release'?staged(name):flat(name)
  real(copy)
  const st=fs.lstatSync(copy)
  requireOk(st.isFile()&&st.size===bytes&&st.nlink===1&&!ref.archiveUrl,'不得清理独立归档或共享文件')
  requireOk(!fs.existsSync(objectPath({mediaDir},name))&&!fs.existsSync(action==='release'?flat(name):staged(name)),'检测到其他托管对象')
  await verifyFile(copy,sha256)
}
function write(name,result){
  fs.writeFileSync(path.join(dir,name+'.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx',flush:true})
}
const result={action,projectId:id,localId:lib.localId,token:chosen,count:rows.length,bytes,at:new Date().toISOString()}
if(action==='plan'){
  if(!fs.existsSync(history))fs.mkdirSync(history)
  real(history)
  fs.mkdirSync(dir)
  write('manifest',{...result,rows})
}else if(action==='restore'){
  for(const row of rows){
    const dst=flat(row.name),temp=staged(row.name)
    if(!fs.existsSync(dst)){
      if(fs.existsSync(temp)){
        real(temp);await verifyFile(temp,row.sha256)
        fs.renameSync(temp,dst)
      }else fs.copyFileSync(projectPath(lib.root,lib.refs['/media/'+row.name].file),dst,fs.constants.COPYFILE_EXCL)
    }
    await verifyFile(dst,row.sha256)
  }
  write('restored-'+Date.now(),result)
}else{
  verifyDb(load(),names)
  checkRoot(lib)
  if(action==='stage'){
    const moved=[]
    try{
      for(const name of names){
        fs.renameSync(flat(name),staged(name))
        moved.push(name)
      }
      write('staged',result)
    }catch(e){
      for(const name of moved)if(!fs.existsSync(flat(name)))fs.renameSync(staged(name),flat(name))
      throw e
    }
  }else{
    requireOk(read(path.join(dir,'staged.json')).token===chosen,'缺少隔离记录')
    const base='http://127.0.0.1:3196'
    const health=await fetch(base+'/api/health',{redirect:'error'}).then(r=>r.json())
    requireOk(health.ok&&!path.relative(path.join(health.studioRoot,'server/data'),root),'服务目录不一致')
    for(const row of rows){
      const res=await fetch(base+'/media/'+row.name,{headers:{Range:'bytes=0-31'},redirect:'error'})
      const block=Buffer.from(await res.arrayBuffer())
      const fd=fs.openSync(staged(row.name),'r'),buf=Buffer.alloc(32)
      try{fs.readSync(fd,buf,0,32,0)}finally{fs.closeSync(fd)}
      requireOk(res.status===206&&block.equals(buf)&&res.headers.get('content-range')==='bytes 0-31/'+row.bytes,'旧地址读取失败 · '+row.name)
    }
    verifyHistory(names)
    verifyDb(load(),names)
    checkRoot(lib)
    write('verified',result)
    for(const row of rows){
      const dst=staged(row.name)
      real(dst)
      await verifyFile(projectPath(lib.root,lib.refs['/media/'+row.name].file),row.sha256)
      await verifyFile(dst,row.sha256)
      fs.unlinkSync(dst)
    }
    write('released',result)
  }
}
console.log(JSON.stringify(result))
