import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {execFile} from 'node:child_process'
import {atomicWrite,hashText,readJson,readState} from './studioState.js'
import {regular,syncHash} from './mediaVault.js'
import {bucketFile} from './storageLayout.js'

// Only application data is included. Do not follow project links into an external production.
const groups=['projects','generations','recipes','exports','storage-upgrade','film-releases','film-backups','database/addresses']
const idPattern=/^\d{13}-[a-f0-9]{64}$/
const hashPattern=/^[a-f0-9]{64}$/
const safeRelative=s=>typeof s==='string'&&s.split('/').every(p=>p&&p!=='.'&&p!=='..'&&!/[\\:\x00-\x1f]|[. ]$/.test(p))
const stamp=s=>[s.size,s.mtimeMs,s.ctimeMs,s.ino].join('/')
const configFile=root=>path.join(root,'backup-settings.json')
export function destination(root){
  const home=process.platform==='win32'?path.join(os.homedir(),'AppData','Local'):path.join(os.homedir(),'.local','share')
  return path.join(home,'HigCanvas','Backups',hashText(path.resolve(root)).slice(0,16))
}
function ensure(dir){
  fs.mkdirSync(dir,{recursive:true})
  if(path.relative(dir,fs.realpathSync.native(dir)))throw Error('备份目录不能使用链接')
}
function payload(repo,hash,write=false){
  if(!hashPattern.test(hash))throw Error('备份内容编号不合法')
  return bucketFile(path.join(repo,'objects'),hash,hash+'.bin',{write,legacy:false})
}
function latest(repo){
  const dir=path.join(repo,'snapshots')
  return fs.existsSync(dir)?fs.readdirSync(dir).map(s=>s.replace(/\.json$/,'')).filter(id=>idPattern.test(id)).sort().at(-1):undefined
}
function manifest(repo,id=latest(repo)){
  if(!idPattern.test(id))throw Error('没有可用的备份')
  const file=path.join(repo,'snapshots',id+'.json')
  regular(file)
  const text=fs.readFileSync(file,'utf8')
  if(hashText(text)!==id.slice(14))throw Error('备份清单校验失败')
  const m=JSON.parse(text)
  if(m.schema!==1||!Array.isArray(m.rows)||!m.rows.some(r=>r.name==='db.json'))throw Error('备份清单不完整')
  for(const row of m.rows)if(!safeRelative(row.name)||!hashPattern.test(row.hash)||!Number.isSafeInteger(row.bytes)||row.bytes<0)throw Error('备份文件标识无效')
  return m
}
function inventory(root,db){
  const files=new Map()
  const add=(name,file)=>{
    if(!safeRelative(name))throw Error('无效备份路径')
    if(files.has(name))throw Error('备份重名 '+name)
    files.set(name,{file,stamp:stamp(regular(file))})
  }
  for(const n of ['db.json','database/previous.json']){
    const file=path.join(root,n)
    if(fs.existsSync(file))add(n,file)
  }
  const locations=path.join(root,'locations.json')
  const dir=fs.existsSync(locations)&&readJson(locations).library
  const media=dir?path.join(dir,'Qiyu-Media'):path.join(root,'media')
  const snapshots=db.autosaveSettings?.customDir||path.join(root,'autosaves')
  function walk(folder,rel,kind){
    if(path.relative(folder,fs.realpathSync.native(folder)))throw Error('备份拒绝链接 '+rel)
    for(const f of fs.readdirSync(folder,{withFileTypes:true})){
      const name=rel+'/'+f.name,full=path.join(folder,f.name)
      if(f.isSymbolicLink())throw Error('备份拒绝链接 '+name)
      if(f.isDirectory()){
        if(kind==='autosaves'&&!/^autosaves\/\d{4}(?:\/\d\d)?$/.test(name))continue
        if(kind==='media'&&rel==='media'&&f.name!=='managed')continue
        walk(full,name,kind)
      }else if(f.isFile()){
        if(kind==='autosaves'&&!/^autosave_[\w.-]+\.json$/.test(f.name))continue
        if(kind==='exports'&&!f.name.toLowerCase().endsWith('.mp4'))continue
        if(/\.(part|tmp)$/.test(f.name))continue
        add(name,full)
      }
    }
  }
  for(const group of groups)if(fs.existsSync(path.join(root,group)))walk(path.join(root,group),group,group)
  walk(media,'media','media')
  if(!fs.existsSync(snapshots)&&db.autosaveSettings?.customDir)throw Error('自动保存磁盘不可用')
  if(fs.existsSync(snapshots))walk(snapshots,'autosaves','autosaves')
  return files
}
const summary=(id,m)=>({id,at:m.at,files:m.rows.length,bytes:m.rows.reduce((n,r)=>n+r.bytes,0)})
export function checkBackup(repo,id=latest(repo)){
  const m=manifest(repo,id)
  const checked=new Set()
  for(const {name,hash,bytes} of m.rows){
    const file=payload(repo,hash)
    if(regular(file).size!==bytes||(!checked.has(hash)&&syncHash(file)!==hash))throw Error('备份校验失败 '+name)
    checked.add(hash)
  }
  return summary(id,m)
}
export function backup(root,repo=destination(root)){
  if(!path.relative(root,repo).startsWith('..')&&!path.isAbsolute(path.relative(root,repo)))throw Error('备份目录不能放在原库内')
  ensure(repo)
  const prior=latest(repo)
  const old=prior?manifest(repo,prior):null
  const byName=new Map(old?.rows.map(r=>[r.name,r]))
  const before=syncHash(path.join(root,'db.json'))
  const db=readState(root)
  const source=inventory(root,db)
  const rows=[]
  let added=0,addedBytes=0
  for(const [name,{file,stamp:version}] of source){
    const bytes=regular(file).size
    const last=byName.get(name)
    const hash=last?.version===version?last.hash:syncHash(file)
    if(/^media\/managed\//.test(name)&&path.parse(name).name!==hash)throw Error('原件内容异常 '+name)
    const out=payload(repo,hash,true)
    if(!fs.existsSync(out)){
      const disk=fs.statfsSync(repo)
      if(disk.bavail*disk.bsize<bytes+Math.min(20*1024**3,0.05*disk.blocks*disk.bsize))throw Error('备份盘空间不足，已保留上次备份')
      ensure(path.dirname(out))
      const tmp=out+'.'+randomUUID()+'.part'
      try{
        fs.copyFileSync(file,tmp,fs.constants.COPYFILE_EXCL)
        if(syncHash(tmp)!==hash)throw Error('写入校验失败 '+name)
        try{fs.linkSync(tmp,out)}catch(e){
          if(!['ENOTSUP','EPERM','EACCES','ENOSYS'].includes(e.code))throw e
          fs.copyFileSync(tmp,out,fs.constants.COPYFILE_EXCL)
        }
      }finally{fs.rmSync(tmp,{force:true})}
      added++
      addedBytes+=bytes
    }
    const info=regular(out)
    if(info.size!==bytes||last?.stored!==stamp(info)&&syncHash(out)!==hash)throw Error('已有备份内容异常 '+name)
    rows.push({name,bytes,hash,version,stored:stamp(info)})
  }
  const present=new Set(rows.filter(r=>r.name.startsWith('media/')).map(r=>r.hash))
  const evicted=new Set((db.assets||[]).filter(a=>a.hfEvicted).map(a=>a.url))
  for(const [name,{file}] of source)if(name.startsWith('database/addresses/')&&name.endsWith('.json')){
    const item=readJson(file)
    const job=/^hf-([a-f0-9-]{36})\./i.exec(item.name)?.[1]
    if(!present.has(item.hash)&&!evicted.has('/media/'+item.name)&&!(job&&db.hfTrash?.[job]&&!db.assets.some(a=>a.url==='/media/'+item.name)))throw Error('备份缺少原件 '+item.name)
  }
  if(before!==syncHash(path.join(root,'db.json'))||[...source.values()].some(s=>stamp(regular(s.file))!==s.stamp))throw Error('备份期间文件发生变化，请稍后重试')
  const now=Date.now()
  const m={schema:1,at:new Date(now).toISOString(),rows}
  const body=JSON.stringify(m),id=now+'-'+hashText(body)
  ensure(path.join(repo,'snapshots'))
  atomicWrite(path.join(repo,'snapshots',id+'.json'),body)
  return {...summary(id,m),added,addedBytes}
}
export function restoreBackup(repo,target,id=latest(repo)){
  if(!path.isAbsolute(target)||fs.existsSync(target))throw Error('请选择一个不存在的新目录')
  const m=manifest(repo,id)
  const parent=path.dirname(target)
  if(!fs.existsSync(parent)||path.relative(parent,fs.realpathSync.native(parent)))throw Error('恢复位置不可用')
  const temp=fs.mkdtempSync(path.join(parent,'.hig-restore-'))
  try{
    for(const {name,hash,bytes} of m.rows){
      const source=payload(repo,hash),out=path.join(temp,name)
      if(regular(source).size!==bytes)throw Error('备份长度不符 '+name)
      ensure(path.dirname(out))
      fs.copyFileSync(source,out,fs.constants.COPYFILE_EXCL)
      if(syncHash(out)!==hash)throw Error('恢复内容校验失败 '+name)
    }
    const db=readState(temp)
    // Keep restored copies self-contained. Never redirect a drill to live custom folders.
    if(db.autosaveSettings?.customDir){
      const raw=readJson(path.join(temp,'db.json'))
      raw.autosaveSettings.customDir=''
      atomicWrite(path.join(temp,'db.json'),JSON.stringify(raw))
    }
    if(fs.existsSync(target))throw Error('恢复目录已存在')
    fs.renameSync(temp,target)
    return summary(id,m)
  }finally{
    if(path.dirname(temp)===parent&&path.basename(temp).startsWith('.hig-restore-')&&fs.existsSync(temp))fs.rmSync(temp,{recursive:true,force:true})
  }
}

export function backupRoutes(app,store){
  const root=store.dataDir,repo=destination(root),file=configFile(root)
  let busy=false,error='',verified
  function info(){
    const id=latest(repo)
    return {directory:repo,daily:fs.existsSync(file)&&readJson(file).daily===true,busy,error,verified,
      latest:id?summary(id,manifest(repo,id)):null}
  }
  function start(action){
    if(busy)return
    busy=true
    error=''
    const cli=fileURLToPath(new URL('../../tools/storage-backup.mjs',import.meta.url))
    execFile(process.execPath,[cli,action],{windowsHide:true,env:{...process.env,HIG_DATA_DIR:root}},(err,stdout,stderr)=>{
      busy=false
      if(err)error=stderr.trim().slice(0,200)||'备份任务未完成'
      else if(action==='verify')verified=JSON.parse(stdout).id
    })
  }
  app.get('/api/storage/backup',(_,res)=>{
    try{res.set('Cache-Control','no-store').json(info())}catch(err){res.status(400).json({error:err.message})}
  })
  app.post('/api/storage/backup',(req,res)=>{
    try{
      const {action}=req.body||{}
      if(!req.is('application/json')||!['backup','verify','enable','disable'].includes(action))return res.sendStatus(400)
      if(action==='enable'||action==='disable')atomicWrite(file,JSON.stringify({daily:action==='enable'}))
      else start(action)
      res.status(202).json(info())
    }catch(err){res.status(400).json({error:err.message})}
  })
  const tick=()=>{
    try{
      if(busy||!fs.existsSync(file)||!readJson(file).daily)return
      const last=latest(repo)
      if(!last||Date.now()-Number(last.slice(0,13))>=86400000)start('backup')
    }catch(err){error=err.message}
  }
  setTimeout(tick,30000).unref()
  setInterval(tick,3600000).unref()
}
