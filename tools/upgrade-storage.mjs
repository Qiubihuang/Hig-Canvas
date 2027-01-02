// Run "plan", then "prepare <id>" with Hig stopped. Verify before retiring the flat filenames.
// "restore <id>" recreates the old names from verified files without reverting newer canvas edits.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
import {MediaVault,managedName,regular,contentPath} from '../server/src/mediaVault.js'
import {readState,writeState,readJson,dateParts,atomicWrite,hashText} from '../server/src/studioState.js'
import {fingerprint} from '../server/src/mediaReuse.js'

const [action,key]=process.argv.slice(2)
const root=path.resolve(process.env.HIG_DATA_DIR||fileURLToPath(new URL('../server/data/',import.meta.url)))
const dbPath=path.join(root,'db.json')
const db=readState(root)
const settings=path.join(root,'locations.json')
const custom=fs.existsSync(settings)&&readJson(settings).library
const mediaDir=custom?path.join(custom,'Qiyu-Media'):path.join(root,'media')
const token=action==='plan'?randomUUID():key
assert.match(token||'',/^[a-f0-9-]{36}$/)
const dir=path.join(root,'storage-upgrade',token)
const manifest=path.join(dir,'plan.json')
const folders={media:mediaDir,recipes:path.join(root,'recipes'),exports:path.join(root,'exports'),autosaves:path.join(root,'autosaves')}
const real=dir=>assert.equal(path.relative(dir,fs.realpathSync.native(dir)),'')
real(root);real(mediaDir)
function locations(r){
  assert.ok(Object.hasOwn(folders,r.kind))
  assert.equal(path.basename(r.name),r.name)
  assert.ok(!/[:\\/\x00-\x1f]/.test(r.name))
  assert.match(r.day,/^\d{4}\/\d\d\/\d\d$/)
  assert.match(r.hash,/^[a-f0-9]{64}$/)
  const {kind,day,name}=r
  if(kind==='media')assert.ok(managedName(name))
  if(kind==='recipes')assert.match(name,/^job-[\w-]+\.json$/)
  if(kind==='exports')assert.match(name,/\.mp4$/i)
  if(kind==='autosaves')assert.match(name,/^autosave_[\w.-]+\.json$/)
  const old=path.join(folders[kind],name)
  const next=kind==='media'?contentPath(mediaDir,r.hash,r.ext,action==='prepare'):kind==='recipes'?path.join(root,'generations',day,name):
      path.join(folders[kind],kind==='autosaves'?day.slice(0,7):day,name)
  return {old,next}
}
async function verify(file,r){
  assert.equal(regular(file).size,r.bytes)
  assert.equal(await fingerprint(file),r.hash,'文件内容发生变化 '+r.name)
}
function link(src,dst){
  fs.mkdirSync(path.dirname(dst),{recursive:true})
  real(path.dirname(dst))
  if(!fs.existsSync(dst)){
    try{fs.linkSync(src,dst)}
    catch(e){
      if(!['EPERM','EXDEV','ENOTSUP','ENOSYS','EACCES'].includes(e.code))throw e
      fs.copyFileSync(src,dst,fs.constants.COPYFILE_EXCL)
    }
  }
}
const stamp=()=>hashText(fs.readFileSync(dbPath))
const plan=action==='plan'?{token,stamp:stamp(),rows:[],created:new Date().toISOString()}:readJson(manifest)
assert.equal(plan.token,token)
const rows=plan.rows
if(action==='plan'){
  const byHash=new Map()
  for(const [kind,folder] of Object.entries(folders)){
    if(!fs.existsSync(folder))continue
    real(folder)
    for(const item of fs.readdirSync(folder,{withFileTypes:true})){
      if(!item.isFile())continue
      const name=item.name
      if(kind==='media'?!managedName(name):kind==='recipes'?!/^job-[\w-]+\.json$/.test(name):kind==='autosaves'?!/^autosave_[\w.-]+\.json$/.test(name):!name.endsWith('.mp4'))continue
      const file=path.join(folder,name),st=regular(file)
      if(!st.size)throw Error('存在空文件，请先核对 '+name)
      let day=dateParts(st.mtime).join('/')
      if(kind==='autosaves')day=name.slice(9,19).replaceAll('-','/')
      const hash=await fingerprint(file)
      if(!byHash.has(hash))byHash.set(hash,path.extname(name).toLowerCase().replace(/^\.jpeg$/,'.jpg'))
      const r={kind,name,hash,bytes:st.size,day,ext:byHash.get(hash)}
      const {next}=locations(r)
      if(fs.existsSync(next))await verify(next,r)
      if(/^film-[a-f0-9]{64}\./.test(name))assert.equal(hash,name.slice(5,69))
      rows.push(r)
    }
  }
  assert.equal(plan.stamp,stamp(),'画布变更，请重新预检')
  atomicWrite(manifest,JSON.stringify(plan,null,2))
}else{
  real(dir)
  if(action==='prepare'){
    assert.equal(plan.stamp,stamp(),'项目在预检后变更，请重新预检')
    if(!fs.existsSync(path.join(dir,'db.before.json')))fs.copyFileSync(dbPath,path.join(dir,'db.before.json'),fs.constants.COPYFILE_EXCL)
    const store={db,dataDir:root,mediaDir,exportsDir:folders.exports}
    const v=new MediaVault(store)
    try{
      for(const r of rows){
        const {old,next}=locations(r)
        await verify(old,r)
        if(r.kind==='media')assert.equal(v.publish(old,r.name,r.hash,r.bytes),next)
        else link(old,next)
        await verify(next,r)
      }
      v.rebuild()
      assert.equal(v.sql.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
      assert.equal(stamp(),plan.stamp,'项目发生变化，未启用新清单')
      writeState(root,db)
      assert.deepEqual(readState(root),db)
      atomicWrite(path.join(dir,'prepared.json'),JSON.stringify({stamp:stamp(),token}))
    }finally{v.close()}
  }else if(action==='restore'){
    for(const r of rows){
      const {old,next}=locations(r)
      if(!fs.existsSync(old)){
        await verify(next,r)
        fs.copyFileSync(next,old,fs.constants.COPYFILE_EXCL)
      }
      await verify(old,r)
    }
  }else{
    assert.ok(['verify','commit'].includes(action))
    assert.equal(readJson(path.join(dir,'prepared.json')).token,token)
    const v=new MediaVault({db,dataDir:root,mediaDir,exportsDir:folders.exports})
    try{
      for(const r of rows){
        const {old,next}=locations(r)
        await verify(next,r)
        if(r.kind==='media')assert.equal(v.resolve(r.name),next)
        if(r.kind==='recipes')assert.equal(v.recipeDay(r.name.slice(0,-5)),r.day)
        if(r.kind==='exports')assert.equal(v.exports.get(r.name),next)
        if(fs.existsSync(old))await verify(old,r)
      }
      if(action==='commit'){
        assert.equal(stamp(),readJson(path.join(dir,'prepared.json')).stamp,'请在停机维护期间切换')
        for(const r of rows){
          const {old,next}=locations(r)
          if(!fs.existsSync(old))continue
          assert.notEqual(old,next)
          await verify(old,r);await verify(next,r)
          fs.unlinkSync(old)
        }
        atomicWrite(path.join(dir,'committed.json'),JSON.stringify({token,at:new Date().toISOString()}))
      }
    }finally{v.close()}
  }
}
console.log(JSON.stringify({action,token,counts:Object.fromEntries(Object.keys(folders).map(k=>[k,rows.filter(r=>r.kind===k).length])),
  mediaBytes:rows.filter(r=>r.kind==='media').reduce((n,r)=>n+r.bytes,0)}))
