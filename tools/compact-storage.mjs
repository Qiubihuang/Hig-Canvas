// Offline, idempotent re-layout. Verify the independent backup and all destinations before retiring any old names.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
import {readState,readJson,atomicWrite,hashText} from '../server/src/studioState.js'
import {regular,syncHash} from '../server/src/mediaVault.js'
import {bucketFile} from '../server/src/storageLayout.js'
import {checkBackup,destination} from '../server/src/storageBackup.js'

const root=path.resolve(process.env.HIG_DATA_DIR||fileURLToPath(new URL('../server/data/',import.meta.url)))
const apply=process.argv[2]==='apply'
assert.ok(apply||process.argv[2]==='plan','请选择 plan 或 apply')
const config=path.join(root,'locations.json')
const library=fs.existsSync(config)&&readJson(config).library
const media=library?path.join(library,'Qiyu-Media'):path.join(root,'media')
const dbFile=path.join(root,'db.json')
const before=syncHash(dbFile)
const state=readState(root)
const spec=[
  ['media/managed',path.join(media,'managed'),/^([a-f0-9]{64})\.[a-z0-9]+$/,true],
  ['database/addresses',null,/^([a-f0-9]{64})\.json$/,true],
  ['previews-v1',null,/^([a-f0-9]{64})\.preview$/],
  ['hf-previews',null,/^([a-f0-9-]{36})-(?:thumb|hd|video)\.(?:webp|mp4)$/i],
  ['film-cache/thumbnails',null,/^([a-f0-9]{64})\.preview$/],
  ['film-cache/proxies',null,/^([a-f0-9]{64})\.mp4$/]
]
let backup
if(apply){
  const repo=destination(root)
  const m=checkBackup(repo)
  backup=new Map(readJson(path.join(repo,'snapshots',m.id+'.json')).rows.map(r=>[r.name,r.hash]))
  assert.equal(backup.get('db.json'),before,'最近备份与当前清单不一致，请先重新备份')
}
const counts={},moves=[],dirs=new Set()
for(const [group,source,pattern,critical] of spec){
  const folder=source||path.join(root,group)
  if(!fs.existsSync(folder))continue
  assert.equal(path.relative(folder,fs.realpathSync.native(folder)),'')
  for(const f of fs.readdirSync(folder,{recursive:true,withFileTypes:true})){
    if(!f.isFile())continue
    const key=pattern.exec(f.name)?.[1]
    if(!key)continue
    const file=path.join(f.parentPath,f.name)
    const rel=path.relative(folder,file).replaceAll('\\','/')
    if(rel!==f.name&&rel!==key.slice(0,2)+'/'+key.slice(2,4)+'/'+f.name)continue
    assert.ok(!critical||rel!==f.name)
    const target=bucketFile(folder,key,f.name,{legacy:false,write:true})
    const next=path.relative(folder,target).replaceAll('\\','/')
    const bytes=regular(file).size,hash=syncHash(file)
    if(group==='media/managed')assert.equal(hash,key)
    if(group==='database/addresses')assert.equal(hashText(readJson(file).name),key)
    if(critical&&apply)assert.equal(backup.get(group+'/'+rel),hash)
    if(fs.existsSync(target))assert.equal(syncHash(target),hash)
    moves.push({group,rel,next,bytes,hash,file,target})
    counts[group]=(counts[group]||0)+1
    if(rel!==f.name){
      dirs.add(path.dirname(file))
      dirs.add(path.dirname(path.dirname(file)))
    }
  }
}
if(apply&&moves.length){
  const token=randomUUID()
  const log=path.join(root,'storage-upgrade',token)
  atomicWrite(path.join(log,'compact.json'),JSON.stringify({before,counts,moves:moves.map(({file,target,...m})=>m)}))
  for(const {target,file,hash,bytes} of moves){
    fs.mkdirSync(path.dirname(target),{recursive:true})
    assert.equal(path.relative(path.dirname(target),fs.realpathSync.native(path.dirname(target))),'')
    if(!fs.existsSync(target))fs.linkSync(file,target)
    assert.equal(regular(target).size,bytes)
    assert.equal(syncHash(target),hash)
  }
  assert.equal(syncHash(dbFile),before,'项目有变更，保留全部旧路径')
  assert.deepEqual(readState(root),state)
  for(const {file,target,hash,bytes} of moves){
    assert.notEqual(file,target)
    const a=regular(file),b=regular(target)
    assert.equal(a.size,bytes);assert.equal(b.size,bytes)
    if(a.ino!==b.ino||a.dev!==b.dev)assert.equal(syncHash(file),hash)
    assert.equal(syncHash(target),hash)
    fs.unlinkSync(file)
  }
  for(const dir of [...dirs].sort((a,b)=>b.length-a.length)){
    if(/^[0-9a-f]{2}$/i.test(path.basename(dir))&&fs.existsSync(dir)&&!fs.readdirSync(dir).length)fs.rmdirSync(dir)
  }
  atomicWrite(path.join(log,'completed.json'),JSON.stringify({at:new Date().toISOString(),token,counts}))
  console.log('manifest',token)
}
console.log(JSON.stringify({apply,counts,total:moves.length}))
