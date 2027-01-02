// A binding belongs to this machine. Never accept it from a restored canvas JSON.
import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {fingerprint} from './mediaReuse.js'
import {mediaFile} from './storageLayout.js'

export const digest=value=>createHash('sha256').update(value).digest('hex')
export const archiveDir='90_制片档案'
const cache=new Map()
export const refName=/^ref-[a-f0-9]{64}\.[a-z0-9]+$/
// The revision in the public URL invalidates browser caches, never a filename on disk.
export const psName=/^ps-([a-f0-9]{32})-[a-f0-9]{16}\.(png|jpe?g|webp|gif|avif)$/i
export function workingImagePath(store,session){
  const key=session.legacyKey||'image'
  const ext=path.extname(session.head).toLowerCase()
  if(!/^[a-z0-9_\-\u3400-\u9fff]{1,64}$/i.test(key)||!psName.test('ps-'+session.id+'-0000000000000000'+ext))throw Error('无效的工作文件')
  const dir=digest(session.legacyScope||'local-'+session.projectId).slice(0,16)
  return projectPath(store.dataDir,'film-edits/'+dir+'/'+key+'-'+session.id+ext,true)
}
export function psFile(store,name){
  const match=psName.exec(name)
  const session=match&&store.db.localEdits?.find(t=>t.id===match[1]&&t.local)
  if(!session||path.extname(session.head).toLowerCase()!=='.'+match[2].toLowerCase())return null
  const file=workingImagePath(store,session)
  const stat=fs.lstatSync(file,{throwIfNoEntry:false})
  return stat?.isFile()&&stat.nlink===1?file:null
}
const objectName=/^film-([a-f0-9]{64})(\.[a-z0-9]+)$/
export const binding=(store,id=store.currentProjectId?.())=>store.db.filmLibraries?.[id]
export function objectPath(store,name,write=false){
  const m=objectName.exec(name)
  return m&&m[2].length<=11?mediaFile(store.mediaDir,m[1],m[2],write):null
}
export function managedFile(store,name){
  const alias=store.vault?.resolve(name)
  if(alias)return alias
  const flat=path.join(store.mediaDir,name)
  const obj=objectPath(store,name)
  return obj&&fs.existsSync(obj)?obj:flat
}
// Some Mac volumes return decomposed names. Only accept equivalent spellings
// after checking the actual entries, including on case-sensitive volumes.
export function sameProjectPath(a,b){
  if(!path.relative(a,b))return true
  if(process.platform!=='darwin'||path.resolve(a).normalize('NFC')!==path.resolve(b).normalize('NFC'))return false
  const stat=p=>fs.lstatSync(p,{bigint:true,throwIfNoEntry:false})
  const x=stat(a),y=stat(b)
  return !!(x&&y&&!x.isSymbolicLink()&&!y.isSymbolicLink()&&x.ino&&x.dev===y.dev&&x.ino===y.ino)
}
export function projectPath(root,file,create=false){
  if(typeof file!=='string'||!file||/[\\:\x00-\x1f]/.test(file)||file.split('/').some(x=>!x||x==='.'||x==='..'||/[ .]$/.test(x))||/^(98_临时收件|99_可重建缓存)\//.test(file))throw Error('无效的项目相对路径')
  let dst=root
  for(const part of file.split('/')){
    dst=path.join(dst,part)
    const stat=fs.lstatSync(dst,{throwIfNoEntry:false})
    if(!stat){if(create)continue;throw Object.assign(Error('项目文件缺失 · '+file),{code:'ENOENT'})}
    if(stat.isSymbolicLink()||!sameProjectPath(dst,fs.realpathSync.native(dst)))throw Error('请使用项目内真实路径 · '+file)
  }
  return dst
}
const read=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
export function identity(root){
  if(typeof root!=='string'||!path.isAbsolute(root)||/^[\\/]{2}/.test(root)||path.parse(root).root===root||!sameProjectPath(root,fs.realpathSync.native(root)))throw Error('请选择本机影片项目根目录')
  const meta=read(projectPath(root,archiveDir+'/项目.json'))
  if(meta.schema!==2||!meta.localId||typeof meta.localId!=='string')throw Error('需要制片 2.0 项目身份')
  return meta
}
export function checkRoot(lib){
  const meta=lib&&identity(lib.root)
  if(!meta||meta.localId!==lib.localId)throw Error('项目身份不匹配，请重新关联')
  return meta
}
export function catalog(root){
  const a=archiveDir+'/',hist=projectPath(root,a+'资产登记/历史资产.json',true)
  const rows=fs.existsSync(hist)?read(hist).assets:[]
  // Flat projects need not have received any new items yet.
  const dir=projectPath(root,a+'接收记录',true)
  const names=fs.existsSync(dir)?fs.readdirSync(dir):[]
  for(const name of names.filter(s=>s.endsWith('.json'))){
    const file=projectPath(root,a+'接收记录/'+name)
    if(name.startsWith('._')){
      const fd=fs.openSync(file,'r'),magic=Buffer.alloc(4)
      try{fs.readSync(fd,magic,0,4,0)}finally{fs.closeSync(fd)}
      if(magic.readUInt32BE()===0x00051607)continue // AppleDouble sidecar on external drives
    }
    const item=read(file)
    const extra=projectPath(root,a+'补充记录/'+name,true)
    if(fs.existsSync(extra)){
      const add=read(extra)
      if(['key','version','sha256'].some(k=>add[k]!==item[k]))throw Error('补充记录不匹配 · '+name)
      item.metadata=add.metadata
    }
    rows.push(item)
  }
  const byId=new Map(),byHash=new Map()
  for(const r of rows){
    const id=r.key+'@'+r.version
    if(!r.key||!r.version||/[@\x00-\x1f]/.test(r.key+r.version)||byId.has(id)||!/^[0-9a-f]{64}$/.test(r.sha256))throw Error('登记冲突 · '+id)
    byId.set(id,r)
    if(!byHash.has(r.sha256))byHash.set(r.sha256,[])
    byHash.get(r.sha256).push(r)
  }
  return {byId,byHash}
}
function signature(f){
  const s=fs.statSync(f,{bigint:true})
  if(!s.isFile()||!s.size)throw Error('无法读取项目原件')
  return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join('/')
}
export async function verifyFile(file,hash){
  const before=signature(file)
  if(cache.get(file)!==hash+before){
    if(await fingerprint(file)!==hash||signature(file)!==before)throw Error('原件已变化，请登记新版本 · '+path.basename(file))
    if(cache.size>=5000)cache.clear()
    cache.set(file,hash+before)
  }
}
export function verifiedSync(file,hash){
  const stamp=signature(file)
  if(cache.get(file)===hash+stamp)return file
  const fd=fs.openSync(file,'r'),buf=Buffer.allocUnsafe(1024*1024),h=createHash('sha256')
  try{
    let n
    while((n=fs.readSync(fd,buf,0,buf.length,null)))h.update(buf.subarray(0,n))
  }finally{fs.closeSync(fd)}
  if(h.digest('hex')!==hash||signature(file)!==stamp)throw Error('原件已变化，请登记新版本')
  cache.set(file,hash+stamp)
  return file
}
export function lookup(store,url,projectId=store.currentProjectId?.(),cross=false){
  if(typeof url!=='string'||!/^\/(media|exports)\/[^/\\:?]+$/.test(url))return
  let lib=binding(store,projectId)
  if(!lib?.refs[url]&&cross){
    const name=path.basename(url)
    const old=objectName.exec(name)
    // Old autosaves and the project gallery can request an archived URL while a
    // different canvas is active. Preserve managed files' priority when present.
    if(refName.test(name))lib=Object.values(store.db.filmLibraries||{}).find(x=>x.refs[url])
    else if(old&&store.mediaDir&&!fs.existsSync(managedFile(store,name))){
      lib=Object.values(store.db.filmLibraries||{}).find(x=>x.refs[url]?.sha256===old[1])
    }
  }
  const ref=lib?.refs[url]
  if(ref)return {lib,ref}
}
// Only a missing original can follow a move. Never substitute a similar name,
// a release copy, another version, or a file that failed integrity checks.
function locateOriginal(lib,ref){
  try{return {path:projectPath(lib.root,ref.file),file:ref.file}}
  catch(err){
    if(err.code!=='ENOENT')throw err
    const row=catalog(lib.root).byId.get(ref.key+'@'+ref.version)
    if(!row||row.sha256!==ref.sha256||row.file===ref.file)throw err
    return {path:projectPath(lib.root,row.file),file:row.file}
  }
}
export function resolveRef(store,url,projectId,which='file'){
  const pair=lookup(store,url,projectId,!projectId)
  if(!pair)return
  const {lib,ref}=pair
  checkRoot(lib)
  if(!['file','release','delivery'].includes(which)||!ref[which])throw Error('此版本没有对应文件')
  if(which!=='file')return verifiedSync(projectPath(lib.root,ref[which]),ref.sha256)
  const source=locateOriginal(lib,ref)
  verifiedSync(source.path,ref.sha256)
  ref.file=source.file
  return source.path
}
export async function status(store,url,projectId){
  const pair=lookup(store,url,projectId)
  if(!pair)return {state:refName.test(path.basename(url))?'unbound':'managed'}
  const {lib,ref}=pair
  let state='offline'
  try{
    checkRoot(lib)
    state='missing'
    const source=locateOriginal(lib,ref)
    state='changed'
    await verifyFile(source.path,ref.sha256)
    ref.file=source.file
    state='online'
  }catch{}
  return {...ref,state}
}
// Managed copies are fallback bytes for playback / export, never a reveal target.
export function mediaSource(store,url){
  const pair=lookup(store,url,undefined,true)
  if(!pair)return
  try{return resolveRef(store,url,pair.lib.projectId)}
  catch{
    const copy=pair.ref.archiveUrl||(url.startsWith('/media/film-')?url:null)
    if(!copy)return null
    try{return verifiedSync(managedFile(store,path.basename(copy)),pair.ref.sha256)}
    catch{return null}
  }
}
export function writeNew(lib,rel,data){
  checkRoot(lib)
  const out=projectPath(lib.root,archiveDir+'/'+rel,true)
  fs.mkdirSync(path.dirname(out),{recursive:true})
  const body=JSON.stringify(data,null,2)+'\n'
  if(fs.existsSync(out)){
    if(fs.readFileSync(out,'utf8')!==body)throw Error('接收记录存在冲突')
    return
  }
  const tmp=out+'.'+randomUUID()+'.part'
  try{
    fs.writeFileSync(tmp,body,{flag:'wx',encoding:'utf8',flush:true})
    try{fs.linkSync(tmp,out)}catch(e){
      if(!['EPERM','ENOTSUP','EACCES','ENOSYS'].includes(e.code))throw e
      fs.copyFileSync(tmp,out,fs.constants.COPYFILE_EXCL)
    }
  }finally{fs.rmSync(tmp,{force:true})}
}
export async function register(lib,row,detect){
  const file=projectPath(lib.root,row.file)
  await verifyFile(file,row.sha256)
  const buf=Buffer.alloc(32),fh=await fs.promises.open(file,'r')
  try{await fh.read(buf,0,32,0)}finally{await fh.close()}
  const ext=path.extname(file).slice(1).toLowerCase()
  const kind=detect(ext,buf)
  const ref={key:row.key,version:row.version,file:row.file,sha256:row.sha256,kind,bytes:fs.statSync(file).size}
  for(const copy of row.copies||[]){
    const field=copy.file?.startsWith('01_定稿/')?'release':copy.file?.startsWith('08_交付/')?'delivery':null
    if(field&&copy.sha256===row.sha256){
      await verifyFile(projectPath(lib.root,copy.file),row.sha256)
      ref[field]=copy.file
    }
  }
  return ref
}
export function linkUrl(lib,ref){
  return '/media/ref-'+digest(JSON.stringify([lib.projectId,lib.localId,ref.key,ref.version,ref.sha256]))+path.extname(ref.file).toLowerCase()
}
export function addRef(lib,url,ref){
  const prior=lib.refs[url]
  if(prior&&prior.sha256!==ref.sha256)throw Error('原件版本冲突 · '+ref.key)
  lib.refs[url]={...prior,...ref}
}
export function summary(lib){
  if(!lib)return
  const refs=Object.values(lib.refs)
  return {localId:lib.localId,mode:lib.mode,count:refs.length,unique:new Set(refs.map(r=>r.sha256)).size,
    batches:Object.keys(lib.batches),pending:lib.pending?.length||0}
}
