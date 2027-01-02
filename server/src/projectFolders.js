import {resolveRef,status,sameProjectPath} from './filmStorage.js'
import fs from 'node:fs'
import path from 'node:path'
import {atomicWrite,hashText,readJson} from './studioState.js'
import {managedName,regular} from './mediaVault.js'

const safe=(v,fallback)=>{
  const text=Array.from(String(v||'').replace(/[<>:"/\\|?*\x00-\x1f]/g,' ').replace(/\s+/g,' ').trim()).slice(0,42).join('').replace(/[. ]+$/,'')
  return !text?fallback:/^(?:aux|con|nul|prn|com\d|lpt\d)(?:\.|$)/i.test(text)?'_'+text:text
}
const same=(a,b)=>{
  if(!a||!b||!a.isFile()||!b.isFile()||a.isSymbolicLink()||b.isSymbolicLink())return false
  return a.dev===b.dev&&a.ino===b.ino&&a.ino!==0n&&a.nlink>1n
}
const stat=file=>fs.lstatSync(file,{bigint:true,throwIfNoEntry:false})
const kind=name=>/\.(mp4|mov|webm|avi|mkv|m4v)$/i.test(name)?'video':/\.(mp3|wav|aac|m4a|flac|opus|ogg)$/i.test(name)?'audio':'image'
function viewProjects(store,includeLinked=false){
  const dirs=new Set()
  return [store.db.project,...store.db.otherProjects||[]]
    .filter(p=>p&&(!store.db.filmLibraries?.[p.projectId]||includeLinked&&store.db.filmLibraries[p.projectId].mode==='linked'))
    .sort((a,b)=>String(a.projectId).localeCompare(String(b.projectId)))
    .map(p=>{
      const projectId=p.projectId||'legacy',projectName=p.projectName||'未命名项目'
      const base=safe(projectName,'项目')
      let project=base
      for(let i=1;dirs.has(project.toLowerCase());i++)project=base+' · '+hashText(projectId+'-'+i).slice(0,6)
      dirs.add(project.toLowerCase())
      return {p,projectId,projectName,project}
    })
}
export function projectMedia(store,projects=viewProjects(store)){
  const rows=[]
  for(const {p,projectId,projectName,project} of projects){
    const lib=store.db.filmLibraries?.[projectId]
    for(const page of p.canvases?.length?p.canvases:[{id:p.activeCanvasId||'',nodes:p.nodes,groups:p.groups}]){

      if(lib&&page.testOnly)continue
      for(const n of page.nodes||[]){
        const g=page.groups?.find(x=>x.id===n.groupId)||page.groups?.find(x=>x.nodeIds?.includes(n.id))
        const urls=new Set()
        const add=(value,index,at)=>{
          if(typeof value!=='string')return
          const url=value.split('?')[0],name=url.slice(7)
          if(urls.has(url))return
          if(lib){
            if(!lib.refs[url]||!managedName(path.basename(url)))return
          }else if(!url.startsWith('/media/')||!managedName(name)||/^(ref-|hf-job-)/i.test(name))return
          urls.add(url)
          const type=kind(name)
          const group=safe(g?.title||n.archiveFolder,{image:'图片',video:'视频',audio:'音频'}[type])

          const label=safe(n.title||n.name,group)
          const ext=path.extname(url)
          const title=(lib&&ext&&label.toLowerCase().endsWith(ext.toLowerCase())?safe(label.slice(0,-ext.length),group):label)+(index?' · V'+String(index).padStart(2,'0'):'')
          rows.push({projectId,projectName,canvasId:page.id,nodeId:n.id,folder:group,url,type,name:title,
            ...(lib?{linked:true,root:lib.root,hash:lib.refs[url].sha256}:{}),
            createdAt:at||n.createdAt||p.updatedAt||'',dir:project,historical:!!index})
        }
        const versions=Array.isArray(n.versions)?n.versions:[]
        add(n.mediaUrl||n.audioData?.url||n.editorData?.exportedUrl,0,versions.find(v=>v?.url===n.mediaUrl)?.at)
        versions.forEach((v,i)=>add(v?.url,i+1,v?.at))
      }
    }
  }
  return rows.sort((a,b)=>Number(a.historical)-Number(b.historical))
}
function checkedDir(base,relative,create){
  let here=base
  for(const segment of relative.split(path.sep)){
    if(!segment||segment==='.'||segment==='..'||/[:/\\]/.test(segment))throw Error('目录名称不合法')
    here=path.join(here,segment)
    if(!fs.existsSync(here)){
      if(!create)return
      fs.mkdirSync(here)
    }
    if(!fs.lstatSync(here).isDirectory()||!sameProjectPath(here,fs.realpathSync.native(here)))throw Error('项目目录被重定向')
  }
  return here
}
function sourceFor(store,row){
  if(!row.linked)return store.resolveMediaPath(row.url)
  try{return resolveRef(store,row.url,row.projectId)}catch{return null}
}
export function syncFolders(store,rows=projectMedia(store,viewProjects(store,true))){
  const parent=path.dirname(store.mediaDir)
  const root=checkedDir(parent,'按项目查看',true)
  const index=path.join(store.dataDir,'database','views-'+hashText(root).slice(0,16)+'.json')
  const prior=fs.existsSync(index)?readJson(index):[]
  const previous=Array.isArray(prior)?prior:prior.files
  const folders=viewProjects(store,true).map(r=>r.project)
  const active=new Set(folders.map(n=>n.toLowerCase()))
  for(const folder of folders)checkedDir(root,folder,true)
  const next=[],used=new Set(),resolved=[],destinations=new Map()
  const note=path.join(root,'使用说明.txt')
  const oldNote='\uFEFF这里按项目、画布和分组展示本机原件。与画布共用同一份文件，修改前请先另存副本。文件名和分组随画布更新。此目录不是备份。'
  const newNote='\uFEFF每个项目一个文件夹。Hig 自动同步项目名、节点名和历史版本。同一项目引用同一原件时只显示一次。修改前请先另存副本，原地编辑会影响画布。此目录不能替代备份。'
  if(!fs.existsSync(note))fs.writeFileSync(note,newNote,{flag:'wx'})
  else if(stat(note).isFile()&&stat(note).size<1024n&&fs.readFileSync(note,'utf8')===oldNote)atomicWrite(note,newNote)
  const volume=stat(root).dev
  for(const r of rows){
    const file=sourceFor(store,r)
    if(!file||(!r.linked&&!file.startsWith(store.mediaDir+path.sep))||!fs.existsSync(file))continue
    const identity=JSON.stringify([r.projectId,r.hash||file])
    if(destinations.has(identity)){
      resolved.push({...r,dest:destinations.get(identity)})
      continue
    }
    regular(file)
    const src=stat(file)
    if(src.dev!==volume)continue
    const dir=checkedDir(root,r.dir,true)
    const ext=path.extname(file)
    for(let i=0;i<1000;i++){
      const filename=r.name+(i?' ('+(i+1)+')':'')+ext
      const dest=path.join(dir,filename),key=dest.toLowerCase()
      if(used.has(key))continue
      const old=stat(dest)
      if(old&&!same(src,old))continue
      if(!old)try{fs.linkSync(file,dest)}catch(e){
        if(r.linked&&['EXDEV','EPERM','EACCES','ENOTSUP','EMLINK'].includes(e.code))break
        throw e
      }
      used.add(key)
      destinations.set(identity,dest)
      next.push({rel:path.relative(root,dest),url:r.url,...(r.linked?{linked:true,projectId:r.projectId}:{})})
      resolved.push({...r,dest})
      break
    }
  }
  // Only retire our own directory entries if a second, identical link still exists in managed storage.
  const empty=new Set()
  for(const row of previous){
    const {rel,url}=row
    if(!rel||typeof url!=='string'||!/^\/(media|exports)\//.test(url)||!managedName(path.basename(url)))continue
    const dest=path.join(root,rel)
    if(used.has(dest.toLowerCase())||!dest.startsWith(root+path.sep)||!managedName(path.basename(dest)))continue
    const dir=checkedDir(root,path.dirname(rel),false)
    if(!dir)continue
    const source=sourceFor(store,row)
    if(row.linked&&!source){if(stat(dest))next.push(row);continue}
    if(!source||(!row.linked&&!source.startsWith(store.mediaDir+path.sep))||!same(stat(source),stat(dest)))continue
    regular(source)
    fs.unlinkSync(dest)
    for(let d=dir;d!==root&&d.startsWith(root+path.sep);d=path.dirname(d))empty.add(d)
  }
  for(const folder of prior.folders||[]){
    if(!active.has(folder.toLowerCase())&&safe(folder,'')===folder){
      const dir=checkedDir(root,folder,false)
      if(dir)empty.add(dir)
    }
  }
  for(const d of [...empty].sort((a,b)=>b.length-a.length)){
    if(active.has(path.relative(root,d).toLowerCase()))continue
    if(!fs.readdirSync(d).length)fs.rmdirSync(d)
  }
  const manifest=JSON.stringify({folders,files:next})
  if(manifest!==JSON.stringify(prior))atomicWrite(index,manifest)
  return resolved
}
export function installFolders(store){
  let timer,signature,byUrl=new Map()
  store.refreshFolders=(force=false)=>{
    const projects=viewProjects(store,true)
    const rows=projectMedia(store,projects)
    const sig=hashText(JSON.stringify([store.mediaDir,projects.map(p=>p.project),rows.map(({createdAt,...r})=>r)]))
    if(!force&&sig===signature)return
    const index=new Map()
    for(const r of syncFolders(store,rows)){
      if(r.linked)continue
      if(!index.has(r.url))index.set(r.url,[])
      index.get(r.url).push(r)
    }
    byUrl=index
    signature=sig
  }
  // Hash external originals asynchronously on first use, before creating links.
  let warmed=new Set()
  async function warm(){
    const online=new Set()
    for(const r of projectMedia(store,viewProjects(store,true))){
      if(!r.linked)continue
      const key=JSON.stringify([r.projectId,r.root,r.url,r.hash])
      if(online.has(key))continue
      if(warmed.has(key)||(await status(store,r.url,r.projectId)).state==='online')online.add(key)
    }
    if(online.size!==warmed.size)signature=undefined
    warmed=online
  }
  store.scheduleFolders=()=>{
    if(timer)return
    timer=setTimeout(async()=>{
      try{await warm();store.refreshFolders()}catch(e){console.warn('项目目录同步暂停',e.message)}
      finally{timer=undefined}
    },1200).unref()
  }
  store.folderFor=(url,nodeId,canvasId,projectId)=>{
    // Unregistered imports in film projects never have a project-view link.
    // A miss should open the managed original immediately, not rebuild all views.
    if(store.db.filmLibraries?.[projectId])return
    const all=byUrl.get(url)
    if(!all)return
    const local=all.filter(r=>r.projectId===projectId)
    const dest=(local.find(r=>nodeId&&r.nodeId===nodeId)||local.find(r=>r.canvasId===canvasId)||local[0]||all[0])?.dest
    try{
      if(dest&&same(stat(dest),stat(store.resolveMediaPath(url))))return dest
    }catch{/* Repair stale links outside the reveal request. */}
    signature=undefined
    store.scheduleFolders()
  }
  store.scheduleFolders()
}
