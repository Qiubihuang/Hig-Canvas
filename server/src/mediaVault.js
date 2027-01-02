import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {fingerprint} from './mediaReuse.js'
import {bucketFile,mediaFile as contentPath} from './storageLayout.js'
export {contentPath}
import {atomicWrite,hashText,readJson,dateParts} from './studioState.js'

const media=/^[^/\\:?#\x00-\x1f]+\.(png|jpg|jpeg|webp|gif|avif|bmp|heic|tiff?|mp4|mov|mkv|webm|m4v|avi|wav|mp3|flac|aac|ogg|opus|m4a)$/i
const validHash=/^[a-f0-9]{64}$/
const extOf=name=>path.extname(name).toLowerCase().replace(/^\.jpeg$/,'.jpg')
export const managedName=name=>typeof name==='string'&&media.test(name)

export function regular(file){
  const st=fs.lstatSync(file)
  if(!st.isFile()||st.isSymbolicLink()||path.relative(file,fs.realpathSync.native(file)))throw Error('拒绝链接文件 '+path.basename(file))
  return st
}
export function syncHash(file){
  const h=createHash('sha256'),buf=Buffer.alloc(1024*1024),fd=fs.openSync(file,'r')
  try{let n;while((n=fs.readSync(fd,buf,0,buf.length,null)))h.update(buf.subarray(0,n))}finally{fs.closeSync(fd)}
  return h.digest('hex')
}
const safeMedia=/^\/(?:media|exports)\/[^/\\:?#\x00-\x1f]+$/
function refs(o,out=new Set()){
  if(typeof o==='string'){
    if(o.startsWith('/media/')||o.startsWith('/exports/')){
      const url=o.split('?')[0]
      if(safeMedia.test(url))out.add(url)
    }
  }else if(o&&typeof o==='object')for(const v of Object.values(o))refs(v,out)
  return out
}
export class MediaVault{
  constructor(store){
    this.store=store
    this.base=path.join(store.dataDir,'database')
    fs.mkdirSync(this.base,{recursive:true})
    const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite')
    const db=this.sql=new DatabaseSync(path.join(this.base,'studio.sqlite'))
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;'+
      'CREATE TABLE IF NOT EXISTS objects(hash TEXT PRIMARY KEY,ext TEXT NOT NULL,bytes INTEGER NOT NULL);'+
      'CREATE TABLE IF NOT EXISTS aliases(name TEXT PRIMARY KEY,hash TEXT NOT NULL);'+
      'CREATE INDEX IF NOT EXISTS byhash ON aliases(hash);'+
      'CREATE TABLE IF NOT EXISTS recipes(id TEXT PRIMARY KEY,day TEXT NOT NULL);'+
      'CREATE TABLE IF NOT EXISTS recipe_inputs(id TEXT,url TEXT,PRIMARY KEY(id,url));'+
      'CREATE INDEX IF NOT EXISTS recipe_input_url ON recipe_inputs(url);'+
      'CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY,url TEXT,title TEXT,source TEXT,kind TEXT,created TEXT,project TEXT,saved INTEGER);'+
      'CREATE INDEX IF NOT EXISTS asset_url ON assets(url);'+
      'CREATE INDEX IF NOT EXISTS bytime ON assets(created);'+
      'CREATE TABLE IF NOT EXISTS links(project TEXT,canvas TEXT,node TEXT,url TEXT,PRIMARY KEY(project,canvas,node,url));'+
      'CREATE INDEX IF NOT EXISTS link_url ON links(url)')
    this.find=db.prepare('SELECT * FROM aliases JOIN objects USING(hash) WHERE name=?')
    this.object=db.prepare('SELECT * FROM objects WHERE hash=?')
    this.registerAlias=db.prepare('INSERT OR IGNORE INTO aliases VALUES (?,?)')
    this.registerObject=db.prepare('INSERT OR IGNORE INTO objects VALUES (?,?,?)')
    this.exports=new Map()
    if(store.exportsDir&&fs.existsSync(store.exportsDir)){
      for(const rel of fs.readdirSync(store.exportsDir,{recursive:true})){
        const m=/^(\d{4}\/\d\d\/\d\d)\/([^/]+\.mp4)$/i.exec(rel.replaceAll('\\','/'))
        if(m)this.exports.set(m[2],path.join(store.exportsDir,rel))
      }
    }
    // A zero version means either a new index or an interruption during publication.
    if(db.prepare('PRAGMA user_version').get().user_version!==1)this.rebuild()
    else{
      this.sync()
      for(const {id,day} of db.prepare('SELECT id,day FROM recipes WHERE NOT EXISTS (SELECT 1 FROM recipe_inputs i WHERE i.id=recipes.id)').all()){
        if(!/^[\w-]+$/.test(id)||!/^\d{4}\/\d\d\/\d\d$/.test(day))throw Error('生成记录索引异常')
        const file=path.join(store.dataDir,'generations',day,id+'.json')
        if(fs.existsSync(file))this.transaction(()=>this.readRecipe(id,file))
      }
    }
  }
  close(){this.sql.close()}
  transaction(fn){
    this.sql.exec('BEGIN IMMEDIATE')
    try{fn();this.sql.exec('COMMIT')}catch(e){this.sql.exec('ROLLBACK');throw e}
  }
  rebuild(){
    // The durable URL map survives loss of the search index. Never infer project links from filenames.
    this.transaction(()=>{
      const folder=path.join(this.base,'addresses')
      if(fs.existsSync(folder))for(const rel of fs.readdirSync(folder,{recursive:true})){
        if(!rel.endsWith('.json'))continue
        const row=readJson(path.join(folder,rel))
        this.insert(row)
      }
      const dir=path.join(this.store.dataDir,'generations')
      if(fs.existsSync(dir))for(const rel of fs.readdirSync(dir,{recursive:true})){
        const m=/^(\d{4}\/\d\d\/\d\d)\/([\w-]+)\.json$/.exec(rel.replaceAll('\\','/'))
        if(m){
          this.sql.prepare('INSERT OR REPLACE INTO recipes VALUES (?,?)').run(m[2],m[1])
          this.readRecipe(m[2],path.join(dir,rel))
        }
      }
      const legacy=path.join(this.store.dataDir,'recipes')
      if(fs.existsSync(legacy))for(const name of fs.readdirSync(legacy)){
        if(/^[\w-]+\.json$/.test(name))this.readRecipe(name.slice(0,-5),path.join(legacy,name))
      }
      this.sql.exec('PRAGMA user_version=1')
    })
    this.revisions=this.assetRows=undefined
    this.sync()
  }
  readRecipe(id,file){
    let recipe
    try{recipe=readJson(file)}catch{
      console.warn('生成记录无法读取，保留所有输入原件',id)
      this.sql.prepare("INSERT OR IGNORE INTO recipe_inputs VALUES (?, '*')").run(id)
      return
    }
    this.indexRecipe(id,recipe)
  }
  indexRecipe(id,recipe){
    this.sql.prepare("DELETE FROM recipe_inputs WHERE id=? AND url='*'").run(id)
    const insert=this.sql.prepare('INSERT OR IGNORE INTO recipe_inputs VALUES (?,?)')
    for(const url of refs(recipe))insert.run(id,url)
    // Mark even recipes without inputs as complete, after all their references are durable.
    insert.run(id,'')
  }
  recipeDay(id,create){
    let day=this.sql.prepare('SELECT day FROM recipes WHERE id=?').get(id)?.day
    if(!day&&create){
      day=dateParts().join('/')
      this.sql.prepare('INSERT INTO recipes VALUES (?,?)').run(id,day)
    }
    if(day&&!/^\d{4}\/\d\d\/\d\d$/.test(day))throw Error('无效任务日期')
    return day
  }
  insert({name,hash,bytes,ext}){
    if(!managedName(name)||!validHash.test(hash)||!Number.isSafeInteger(bytes)||bytes<=0||!managedName('a'+ext)||!(/^\.[a-z0-9]+$/).test(ext))throw Error('媒体索引异常')
    const old=this.find.get(name)
    if(old&&old.hash!==hash)throw Error('同名媒体内容冲突 '+name)
    this.registerObject.run(hash,ext,bytes)
    this.registerAlias.run(name,hash)
  }
  address(name){
    const key=hashText(name)
    return bucketFile(path.join(this.base,'addresses'),key,key+'.json',{write:true})
  }
  resolve(name){
    if(!managedName(name))return
    const row=this.find.get(name)
    if(row)return contentPath(this.store.mediaDir,row.hash,row.ext)
    const hash=/^film-([a-f0-9]{64})\./.exec(name)?.[1]
    if(hash){
      const existing=this.object.get(hash)
      if(existing&&extOf(name)===extOf('a'+existing.ext))return contentPath(this.store.mediaDir,hash,existing.ext)
    }
  }
  // The caller owns the staging file. The source is never unlinked until a durable mapping exists.
  async adopt(file,name=path.basename(file),{retain=false,expected}={}){
    if(!managedName(name))throw Error('无法识别的文件名 '+name)
    const dir=this.store.mediaDir
    if(path.dirname(file)!==dir)throw Error('仅接收仓库暂存文件')
    const st=regular(file)
    const hash=await fingerprint(file)
    if(dir!==this.store.mediaDir||expected&&hash!==expected)throw Error('素材目录或文件已变化')
    const result=this.publish(file,name,hash,st.size)
    if(!retain&&file!==result)fs.unlinkSync(file)
    return result
  }
  publish(file,name,hash,bytes){
    if(!managedName(name)||!validHash.test(hash)||!bytes)throw Error('无效文件')
    if(path.dirname(file)!==this.store.mediaDir||regular(file).size!==bytes)throw Error('暂存文件位置或内容已变化')
    if(name.startsWith('film-')&&/^film-[a-f0-9]{64}\./.test(name)&&hash!==name.slice(5,69))throw Error('原件哈希与文件名不匹配')
    const prior=this.find.get(name)
    if(prior&&prior.hash!==hash)throw Error('已存在同名不同内容的媒体 '+name)
    const obj=this.object.get(hash)
    const ext=obj?.ext||extOf(name)
    const dest=contentPath(this.store.mediaDir,hash,ext,true)
    fs.mkdirSync(path.dirname(dest),{recursive:true})
    if(path.relative(path.dirname(dest),fs.realpathSync.native(path.dirname(dest))))throw Error('文件仓库不允许目录重定向')
    let linked=false
    if(!fs.existsSync(dest)){
      try{fs.linkSync(file,dest);linked=true}catch(err){
        if(!['ENOSYS','EPERM','EXDEV','EACCES','ENOTSUP'].includes(err.code))throw err
        fs.copyFileSync(file,dest,fs.constants.COPYFILE_EXCL)
      }
    }
    if(regular(dest).size!==bytes||(!linked&&syncHash(dest)!==hash))throw Error('文件内容校验失败 '+name)
    const row={name,hash,bytes,ext}
    if(!prior){
      const address=this.address(name)
      if(fs.existsSync(address)&&readJson(address).hash!==hash)throw Error('历史地址已存在')
      this.sql.exec('PRAGMA user_version=0')
      atomicWrite(address,JSON.stringify(row))
      this.transaction(()=>{
        this.insert(row)
        this.sql.exec('PRAGMA user_version=1')
      })
    }
    return dest
  }
  protected(url){
    const name=path.basename(url)
    const row=this.find.get(name)
    if(!row)return false
    if(this.sql.prepare('SELECT 1 FROM aliases WHERE hash=? AND name<>? LIMIT 1').get(row.hash,name))return true
    const canonical='/media/film-'+row.hash+row.ext
    if(this.sql.prepare('SELECT 1 FROM links WHERE url IN (?,?) LIMIT 1').get(url,canonical))return true
    if(this.sql.prepare('SELECT 1 FROM assets WHERE url=? LIMIT 1').get(canonical))return true
    if(this.sql.prepare("SELECT 1 FROM recipe_inputs WHERE url IN (?,?,'*') LIMIT 1").get(url,canonical))return true
    const history=this.snapshotRefs()
    return history.has(url)||history.has(canonical)
  }
  snapshotRefs(){
    const files=this.store._listAutosaveFilesAsc()
    const stamp=JSON.stringify(files)
    if(this.history?.stamp===stamp)return this.history.links
    const links=new Set()
    for(const f of files){
      try{refs(readJson(f.abs),links)}catch{return {has:()=>true}}
    }
    this.history={stamp,links}
    return links
  }
  sync(manifest){
    const db=this.store.db
    const all=d=>[d.project,...d.otherProjects||[],...d.projectTrash||[]].filter(Boolean)
    const projects=all(db)
    const revisions=manifest?all(manifest):[]
    const str=x=>typeof x==='string'?x:''
    const changed=new Set()
    const current=new Map()
    for(const [i,p] of projects.entries()){
      const id=p.projectId||'legacy'
      const revision=revisions[i]?.path||hashText(JSON.stringify(p))
      current.set(id,(current.get(id)||'')+revision)
    }
    for(const [id,rev] of current)if(this.revisions?.get(id)!==rev)changed.add(id)
    for(const id of this.revisions?.keys()||[])if(!current.has(id))changed.add(id)
    const rows=new Map()
    for(const a of db.assets||[]){
      const row=[str(a.id),str(a.url),str(a.name),str(a.source),str(a.type),str(a.createdAt),str(a.projectId),a.saved?1:0]
      rows.set(row[0],row)
    }
    const removed=[...this.assetRows?.keys()||[]].filter(id=>!rows.has(id))
    const updated=[...rows.values()].filter(row=>{
      const old=this.assetRows?.get(row[0])
      return !old||row.some((v,i)=>v!==old[i])
    })
    if(this.revisions&&!changed.size&&!removed.length&&!updated.length)return
    const asset=this.sql.prepare('INSERT OR REPLACE INTO assets VALUES (?,?,?,?,?,?,?,?)')
    const link=this.sql.prepare('INSERT OR IGNORE INTO links VALUES (?,?,?,?)')
    const dropLinks=this.sql.prepare('DELETE FROM links WHERE project=?')
    const dropAsset=this.sql.prepare('DELETE FROM assets WHERE id=?')
    this.transaction(()=>{
      // The manifest owns the project state. Only rebuild the whole search index on recovery/startup.
      if(!this.revisions)this.sql.exec('DELETE FROM assets; DELETE FROM links')
      else{
        for(const pid of changed)dropLinks.run(pid)
        for(const id of removed)dropAsset.run(id)
      }
      for(const row of updated)asset.run(...row)
      for(const p of projects){
        const pid=p.projectId||'legacy'
        if(!changed.has(pid))continue
        const pages=p.canvases?.length?p.canvases:[{id:p.activeCanvasId||'',nodes:p.nodes}]
        for(const page of pages)for(const n of page.nodes||[])for(const url of refs(n))link.run(pid,str(page.id),str(n.id),url)
        for(const f of p.production?.files||[])if(f.url)link.run(pid,str(f.canvasId),str(f.nodeId),str(f.url))
        for(const url of refs(p))link.run(pid,'','',url)
      }
    })
    this.revisions=current
    this.assetRows=rows
  }
  scopes(){
    const projects=[this.store.db.project,...this.store.db.otherProjects||[]].filter(Boolean)
    return {
      projects:projects.map(p=>({id:p.projectId||'legacy',name:p.projectName||'未命名项目',canvases:(p.canvases||[]).map(c=>({id:c.id,name:c.name}))})),
      links:this.sql.prepare("SELECT DISTINCT project,canvas,url FROM links WHERE canvas<>''").all()
    }
  }
}
