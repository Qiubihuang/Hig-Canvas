import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {AssetStore} from './src/assetStore.js'
import {syncFolders,projectMedia,installFolders} from './src/projectFolders.js'
import {setTimeout as delay} from 'node:timers/promises'

test('Explorer groups ordinary canvas originals by node with safe, non-destructive updates',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'hig-view-'))
  const s=new AssetStore(root,{indexed:true})
  t.after(()=>{s.vault.close();fs.rmSync(root,{recursive:true,force:true})})
  const p=s.emptyProject('电影')
  const c=p.canvases[0]
  const f=path.join(s.mediaDir,'a.png')
  fs.writeFileSync(f,'data')
  const original=await s.vault.adopt(f)
  c.nodes=[{id:'1',mediaUrl:'/media/a.png',title:'01 新婚夜跑路',groupId:'g'},{id:'2',title:'01 新婚夜跑路',mediaUrl:'/media/a.png',groupId:'g'}]
  c.groups=[{id:'g',title:'首帧分镜图'}]
  s.commitProject(p)
  assert.equal(projectMedia(s).length,2)
  let items
  try{items=syncFolders(s)}catch(e){if(e.code==='EPERM'||e.code==='ENOTSUP')return t.skip('native file links unavailable');throw e}
  const [a,shared]=items.map(i=>i.dest)
  assert.equal(a,shared)
  assert.equal(path.basename(path.dirname(a)),'电影')
  assert.equal(fs.statSync(a,{bigint:true}).ino,fs.statSync(original,{bigint:true}).ino)
  assert.deepEqual(syncFolders(s),items)
  t.mock.timers.enable({apis:['setTimeout']})
  installFolders(s)
  s.refreshFolders()
  const refresh=s.refreshFolders
  let scans=0
  s.refreshFolders=()=>{scans++}
  assert.equal(s.folderFor('/media/a.png','1',c.id,p.projectId),a)
  assert.equal(s.folderFor('/media/missing.png','1',c.id,p.projectId),undefined)
  s.db.filmLibraries={linked:{mode:'linked',refs:{}}}
  assert.equal(s.folderFor('/media/a.png','1',c.id,'linked'),undefined)
  assert.equal(scans,0)
  s.refreshFolders=refresh
  fs.writeFileSync(f,'new original')
  await s.vault.adopt(f,'b.png')
  c.nodes[1].mediaUrl='/media/b.png'
  const b=syncFolders(s)[1].dest
  assert.notEqual(a,b)
  fs.unlinkSync(b)
  fs.writeFileSync(b,'my file')
  c.nodes.pop()
  c.groups[0].title='新组'
  assert.equal(syncFolders(s)[0].dest,a)
  c.nodes[0].title='新名字'
  const [fresh]=syncFolders(s)
  assert.equal(path.basename(fresh.dest),'新名字.png')
  assert.equal(fs.existsSync(a),false)
  assert.equal(fs.readFileSync(b,'utf8'),'my file')
  s.db.filmLibraries={[p.projectId]:{refs:{}}}
  assert.deepEqual(syncFolders(s),[])
  assert.equal(fs.readFileSync(original,'utf8'),'data')
})

test('service creates and renames even empty project directories and rebuilds after restart',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'hig-auto-'))
  let s=new AssetStore(root,{indexed:true})
  t.after(()=>{s.vault.close();fs.rmSync(root,{recursive:true,force:true})})
  s.commitProject(s.emptyProject('原项目'))
  installFolders(s)
  s.changeProject({action:'create',currentId:s.currentProjectId(),name:'新片'})
  const old=path.join(root,'按项目查看','新片'),dir=path.join(root,'按项目查看','新片改名')
  await delay(1500)
  assert.deepEqual(fs.readdirSync(old),[])
  s.db.project.projectName='新片改名'
  s.save()
  await delay(1500)
  assert.equal(fs.existsSync(old),false)
  assert.deepEqual(fs.readdirSync(dir),[])
  fs.rmdirSync(dir)
  s.vault.close()
  s=new AssetStore(root,{indexed:true})
  installFolders(s)
  await delay(1500)
  assert.deepEqual(fs.readdirSync(dir),[])
})
