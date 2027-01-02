import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import express from 'express'
import {AssetStore} from './src/assetStore.js'
import {studioTools} from './src/studioTools.js'
import {filmRoutes} from './src/filmRoutes.js'
import {collect,managedOutput} from './src/filmReturn.js'
import {importOnce} from './src/mediaReuse.js'
import {recipePath,readState} from './src/studioState.js'
import {storageReport,cleanAbandoned,storageRoutes} from './src/storageRoutes.js'

function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'hig-storage-'))
 const store=new AssetStore(root,{indexed:true})
 store.commitProject(store.emptyProject('画布'))
 t.after(()=>{store.vault.close();fs.rmSync(root,{recursive:true,force:true})})
 return store
}
function create(store,name,content='sample'){
 const file=path.join(store.mediaDir,name)
 fs.writeFileSync(file,content)
 return file
}
test('shared content resolves across names, sharded aliases rebuild, conflicts leave original unchanged',async t=>{
 const s=fixture(t)
 const a=await s.vault.adopt(create(s,'hf-1.png'))
 const b=await s.vault.adopt(create(s,'upload_2.png'))
 assert.equal(a,b)
 assert.equal(s.resolveMediaPath('/media/hf-1.png'),a)
 assert.equal(s.vault.protected('/media/hf-1.png'),true)
 assert.match(a.replaceAll('\\','/'),/managed\/[a-f0-9]\/[a-f0-9]{64}\.png$/)
 const c=await managedOutput(s,create(s,'out.png'))
 assert.equal(s.resolveMediaPath(c),a)
 await assert.rejects(()=>s.vault.adopt(create(s,'hf-1.png','different')),/同名不同内容/)
 assert.equal(fs.readFileSync(a,'utf8'),'sample')
 s.vault.sql.exec('DELETE FROM aliases;DELETE FROM objects')
 s.vault.rebuild()
 assert.equal(s.vault.resolve('upload_2.png'),b)
})
test('project revisions, test canvases, trash, library links and dated backups round-trip',async t=>{
 const s=fixture(t)
 const first=s.db.project
 const page=first.canvases[0]
 const node={id:'n',kind:'image',mediaUrl:'/media/first.png',versions:[{url:'/media/old.png'}]}
 page.nodes=[node];first.nodes=page.nodes
 s.db.projectTrash=[s.emptyProject('回收')]
 s.db.otherProjects=[s.emptyProject('其他')]
 s.save()
 for(let i=1;i<=5;i++){node.x=i;s.save();assert.deepEqual(readState(s.dataDir),JSON.parse(JSON.stringify(s.db)))}
 assert.equal(s.vault.scopes().links.length,2)
 assert.equal(s.vault.protected('/media/missing.png'),false)
 assert.equal(JSON.parse(fs.readFileSync(s.dbPath)).project.nodes,undefined)
 s.createAutosaveSnapshot(s.db.project,'manual')
 const backup=s._listAutosaveFilesAsc()[0]
 assert.equal(path.relative(s.autosavesDir,backup.abs).split(path.sep).length,3)
 assert.equal(s.listAutosaveSnapshots().length,1)
 s.restoreAutosaveSnapshot(backup.filename)
 const recipe=recipePath(s,'job-test',true)
 fs.writeFileSync(recipe,'{}')
 const other=new AssetStore(s.dataDir)
 try{
   assert.equal(recipePath(other,'job-test'),recipe)
   assert.deepEqual(other.db,JSON.parse(JSON.stringify(s.db)))
 }finally{other.vault.close()}
})
test('switch library, playback with ranges and cache-only cleanup',async t=>{
 const s=fixture(t)
 const app=express()
 app.use(express.json())
 filmRoutes(app,s,()=>{})
 studioTools(app,s,{}, {})
 storageRoutes(app,s)
 const server=app.listen(0,'127.0.0.1')
 await new Promise(ok=>server.once('listening',ok))
 t.after(()=>server.close())
 const base='http://127.0.0.1:'+server.address().port
 const post=(url,data)=>fetch(base+url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)})
 const file=await s.vault.adopt(create(s,'clip.mp4','video'))
 assert.equal((await post('/api/locations',{library:s.mediaDir,downloads:''})).status,400)
 const r=await post('/api/locations',{library:path.join(s.dataDir,'external'),downloads:''})
 assert.equal(r.status,200)
 assert.notEqual(s.resolveMediaPath('/media/clip.mp4'),file)
 assert.equal(fs.existsSync(file),true)
 const res=await fetch(base+'/media/clip.mp4',{headers:{Range:'bytes=1-2'}})
 assert.equal(res.status,206);assert.equal(await res.text(),'id')
 assert.equal((await fetch(base+'/media/managed/path')).status,404)
 const url=path.relative(s.mediaDir,s.resolveMediaPath('/media/clip.mp4')).replaceAll('\\','/')
 assert.equal((await fetch(base+'/media/'+encodeURIComponent(url))).status,404)
 assert.equal((await fetch(base+'/media/'+encodeURIComponent(url.replaceAll('/','\\')))).status,404)
 const name='走廊 V1.png'
 await s.vault.adopt(create(s,name,'still'))
 assert.equal(await (await fetch(base+'/media/'+encodeURIComponent(name))).text(),'still')
 const dir=path.join(s.dataDir,'previews-v1')
 fs.mkdirSync(dir)
 fs.writeFileSync(path.join(dir,'b'.repeat(64)+'.preview'),'temp')
 const stats=await (await post('/api/storage/report',{action:'trim'})).json()
 assert.equal(stats.removed,4);assert.equal(stats.files,2)
 assert.equal((await storageReport(s,'verify')).checked,2)
 const tmp=create(s,'hf-'+'a'.repeat(36)+'.mp4.part')
 fs.utimesSync(tmp,new Date(0),new Date(0))
 await cleanAbandoned(s)
 assert.equal(fs.existsSync(tmp),false)
 assert.equal(fs.existsSync(s.resolveMediaPath('/media/clip.mp4')),true)
})

test('warm start, index loss and recipe-only references protect content, verify detects changed and missing bytes',async t=>{
 const s=fixture(t)
 const url='/media/hf-only.png'
 const dest=await s.vault.adopt(create(s,'hf-only.png'))
 const recipe=recipePath(s,'job-input',true)
 const data={spec:{refImageUrls:[url]}}
 fs.writeFileSync(recipe,JSON.stringify(data))
 s.vault.indexRecipe('job-input',data)
 s.save()
 for(const rebuild of [false,true]){
   if(rebuild)s.vault.sql.exec('PRAGMA user_version=0;DELETE FROM aliases;DELETE FROM recipe_inputs')
   const next=new AssetStore(s.dataDir)
   try{
     assert.equal(next.resolveMediaPath(url),dest)
     assert.equal(next.vault.protected(url),true)
     assert.equal((await storageReport(next,'verify')).errorCount,0)
   }finally{next.vault.close()}
 }
 fs.writeFileSync(dest,'broken')
 assert.ok((await storageReport(s,'verify')).errorCount)
 fs.unlinkSync(dest)
 assert.deepEqual((await storageReport(s,'verify')).errors,['hf-only.png'])
})

test('editing one canvas preserves other project links, removed rows leave the index',async t=>{
 const s=fixture(t)
 const first=s.db.project
 const other=s.emptyProject('另一个')
 s.db.otherProjects=[other]
 for(const [p,n] of [[first,'a'],[other,'b']]){
   p.nodes=p.canvases[0].nodes=[{id:n,url:'/media/'+n+'.png'}]
 }
 s.db.assets=[{id:'a',url:'/media/a.png'}]
 s.save()
 const unchanged=s.vault.sql.prepare("SELECT rowid FROM links WHERE node='b'").get().rowid
 first.nodes[0].url='/media/new.png'
 s.db.assets=[]
 s.save()
 assert.deepEqual(s.vault.scopes().links.map(i=>i.url).sort(),['/media/b.png','/media/new.png'])
 assert.equal(s.vault.sql.prepare("SELECT rowid FROM links WHERE node='b'").get().rowid,unchanged)
 assert.equal(s.vault.sql.prepare('SELECT COUNT(*) n FROM assets').get().n,0)
 s.db.otherProjects=[]
 s.save()
 assert.deepEqual(s.vault.scopes().links.map(i=>i.url),['/media/new.png'])
})

test('ordinary uploads and generated media reuse identical originals without a film binding',async t=>{
 const store=fixture(t)
 const file=create(store,'upload_'+'a'.repeat(36)+'.png')
 const asset=await importOnce(store,{path:file,size:6},{name:'参考图',source:'upload',type:'image',url:'/media/'+path.basename(file)})
 const generated=create(store,'hf-'+'b'.repeat(36)+'.png')
 const result={fullPath:generated,url:'/media/'+path.basename(generated),mediaType:'image'}
 await collect(store,store.currentProjectId(),result)
 assert.equal(result.fullPath,store.resolveMediaPath(asset.url))
 assert.equal(fs.readFileSync(result.fullPath,'utf8'),'sample')
 const extra=create(store,'upload_'+'c'.repeat(36)+'.tiff','test2')
 const second=await importOnce(store,{path:extra,size:5},{type:'image',name:'TIFF',source:'upload',url:'/media/'+path.basename(extra)})
 assert.ok(fs.existsSync(store.resolveMediaPath(second.url)))
 assert.deepEqual(fs.readdirSync(store.mediaDir),['managed'])
 const report=await storageReport(store,'verify')
 assert.equal(report.files,2)
 assert.equal(report.errorCount,0)
})
