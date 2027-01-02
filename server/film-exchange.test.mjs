import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import sharp from 'sharp'
import express from 'express'
import {AssetStore} from './src/assetStore.js'
import {archiveProject,listProductions} from './src/filmArchive.js'
import {filmRoutes} from './src/filmRoutes.js'
import {collect,drain,managedOutput} from './src/filmReturn.js'
import {editScanner,prepareEdit,prepareImageEdit} from './src/filmEdits.js'
import {digest,binding,resolveRef,status} from './src/filmStorage.js'
for(const linked of [false,true])test('本地截图独立编辑、重启后连续保存 '+(linked?'关联项目':'普通项目'),async t=>{
  const {store,projectId,a}=await fixture(t)
  if(linked)await archiveProject(store,a)
  const render=(file,width)=>sharp({create:{width,height:10,channels:3,background:'red'}}).png().toFile(file)
  const file=path.join(store.mediaDir,'image.png')
  await render(file,10)
  const url=await managedOutput(store,file)
  const p=store.db.project,page=p.canvases.find(c=>c.id===p.activeCanvasId)
  page.nodes=['one','two'].map(id=>({id,kind:'image',mediaUrl:url}))
  p.nodes=page.nodes
  store.commitProject(p)
  const {file:work,url:working}=await prepareImageEdit(store,projectId,url,'one',page.id)
  page.nodes[0].mediaUrl=working
  store.commitProject(p)
  const assetCount=store.db.assets.length
  const live=new AssetStore(store.dataDir),events=[],scan=editScanner(live,e=>events.push(e))
  for(let width=22;width<42;width++){
    await render(work,width)
    await scan(width*1000)
    await scan(width*1000+2000)
    const [edited,untouched]=live.db.project.nodes
    assert.equal(events.at(-1)?.type,'ps-save',JSON.stringify(events))
    assert.notEqual(edited.mediaUrl,url)
    assert.equal(untouched.mediaUrl,url)
    assert.equal((await sharp(live.resolveMediaPath(url)).metadata()).width,10)
    assert.equal((await sharp(live.resolveMediaPath(edited.mediaUrl)).metadata()).width,width)
    assert.equal(live.resolveMediaPath(edited.mediaUrl),work)
    assert.equal((await prepareImageEdit(live,projectId,edited.mediaUrl,'post',page.id)).file,work)
    assert.equal((await prepareImageEdit(live,projectId,url,'one',page.id)).file,work)
  }
  assert.equal(live.db.project.nodes[0].versions,undefined)
  assert.equal(live.db.assets.length,assetCount)
  assert.equal(live.db.localEdits.length,1)
  assert.equal(fs.readdirSync(path.dirname(work)).length,1)
})
async function fixture(t){
  const d=fs.mkdtempSync(path.join(os.tmpdir(),'film-link-'))
  t.after(()=>fs.rmSync(d,{recursive:true,force:true}))
  const store=new AssetStore(path.join(d,'hig'))
  store.commitProject(store.emptyProject('片子'))
  const projectId=store.currentProjectId(),root=path.join(d,'制片 项目'),archive=path.join(root,'90_制片档案')
  fs.mkdirSync(path.join(archive,'接收记录'),{recursive:true})
  fs.mkdirSync(path.join(archive,'资产登记'))
  const localId='film-42'
  fs.writeFileSync(path.join(archive,'项目.json'),JSON.stringify({schema:2,localId,projectId}))
  const rows=[]
  for(const [index,key] of ['seed','office','office','trial','other'].entries()){
    const file=index+'.png',version='v00'+(index===2?2:1)
    const bytes=await sharp({create:{width:16,height:16,channels:3,background:{r:45*index,g:40,b:30}}}).png().toBuffer()
    fs.writeFileSync(path.join(root,file),bytes)
    rows.push({key,version,file,group:'场景',bytes:bytes.length,sha256:digest(bytes),metadata:{prompt:'灯带'+index}})
  }
  rows[2].metadata.inputs=[{file:rows[0].file,sha256:rows[0].sha256}]
  fs.writeFileSync(path.join(archive,'资产登记/历史资产.json'),JSON.stringify({assets:rows}))
  const items=rows.map(({key,version,sha256},i)=>({key,version,sha256,status:['test','candidate','approved','test','failed'][i]}))
  Object.assign(items[2],{evidence:'确认第 2 版',scope:'仅场景'})
  const a={projectId,projectName:'片子',projectKey:'p',batchId:'b1',exchange:{localId,root,items}}
  return {store,a,rows,root,archive,projectId,d}
}
test('PS reuses a linked legacy working file across saves without publishing new takes',async t=>{
  const {store,a,projectId}=await fixture(t)
  await archiveProject(store,a)
  const p=store.db.project,source=p.production.files[0].url
  const original=fs.readFileSync(resolveRef(store,source))
  const file=await prepareEdit(store,projectId,source)
  const work=await prepareImageEdit(store,projectId,source,'original',p.activeCanvasId)
  assert.equal(file,work.file)
  assert.equal(binding(store).edits.length,0)
  const count=Object.keys(binding(store).refs).length
  const app=express()
  filmRoutes(app,store,()=>{})
  const server=app.listen(0,'127.0.0.1')
  await new Promise(ok=>server.once('listening',ok))
  t.after(()=>server.close())
  const scan=editScanner(store,()=>{})
  for(const width of [17,23]){
    const bytes=await sharp({create:{width,height:10,channels:3,background:'green'}}).png().toBuffer()
    fs.writeFileSync(file+'.part',bytes)
    fs.renameSync(file+'.part',file)
    await scan(width*10000);await scan(width*10000+2000)
    const next=await prepareImageEdit(store,projectId,source,'original',p.activeCanvasId)
    assert.equal(next.file,file)
    const response=await fetch('http://127.0.0.1:'+server.address().port+next.url)
    assert.equal(response.status,200)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes)
    assert.equal(Object.keys(binding(store).refs).length,count)
    assert.deepEqual(fs.readFileSync(resolveRef(store,source)),original)
  }
})
test('working edits survive restart, settle after replacement, keep approval, and reuse previous bytes',async t=>{
  const {store,a,root,archive,projectId}=await fixture(t)
  await archiveProject(store,a)
  const original=store.db.project.production.files[0].url
  const getNode=s=>s.db.project.nodes.find(n=>n.archiveKey==='office')
  const node=getNode(store)
  store.db.project.nodes.push({...structuredClone(node),id:'second'}, {...structuredClone(node),id:'pinned',lockedContent:true})
  const source=resolveRef(store,original)
  const work=await prepareEdit(store,projectId,original)
  assert.notEqual(fs.statSync(work).ino,fs.statSync(source).ino)
  const live=new AssetStore(store.dataDir),events=[],scan=editScanner(live,e=>events.push(e))
  fs.writeFileSync(work,'not finished')
  await scan(0)
  await scan(1800)
  assert.equal(events.pop().type,'film-edit-error')
  const png=await sharp({create:{width:55,height:22,channels:3,background:'red'}}).png().toBuffer()
  fs.writeFileSync(work+'.part',png)
  fs.renameSync(work+'.part',work)
  await scan(1900);await scan(2200)
  assert.equal(events.length,0)
  await scan(4200)
  assert.equal(events[0]?.type,'film-edit')
  const updated=getNode(live).mediaUrl
  assert.notEqual(updated,original)
  assert.deepEqual(fs.readFileSync(resolveRef(live,updated)),png)
  assert.equal(getNode(live).versions.length,3)
  assert.equal(live.db.project.production.files[0].url,original)
  assert.equal(live.db.project.nodes.find(n=>n.id==='second').mediaUrl,updated)
  assert.equal(live.db.project.nodes.find(n=>n.id==='pinned').mediaUrl,original)
  assert.equal(await prepareEdit(live,projectId,updated),work)
  const dir=path.join(archive,'接收记录')
  const receipt=JSON.parse(fs.readFileSync(path.join(dir,fs.readdirSync(dir)[0])))
  assert.equal(receipt.metadata.inputs[0].relation,'edit')
  assert.equal(receipt.metadata.inputs[0].sha256,digest(fs.readFileSync(source)))
  assert.equal(receipt.file.startsWith('03_素材库/AI生成资料/'),true)
  fs.writeFileSync(work,png)
  await scan(5000);await scan(7100)
  assert.equal(events.length,1)
  fs.copyFileSync(source,work)
  await scan(8000);await scan(10000)
  assert.equal(getNode(live).mediaUrl,original)
  assert.equal(getNode(live).versions.length,3)
  assert.equal(fs.readdirSync(dir).length,1)
})
test('a registered edit follows only working nodes, keeps the approved take and pinned references',async t=>{
  const {store,a,root,archive,rows}=await fixture(t)
  await archiveProject(store,a)
  const parent=store.db.project.production.files[0]
  const original=store.db.project.nodes.find(n=>n.archiveKey==='office')
  const copy={...structuredClone(original),id:'other',fixedInputs:{a:{url:parent.url}}}
  store.db.project.nodes.push(copy)
  const edit={...rows[4],key:'office',version:'v003',metadata:{inputs:[{file:rows[2].file,sha256:rows[2].sha256,relation:'edit'}]}}
  fs.writeFileSync(path.join(archive,'接收记录/office__v003.json'),JSON.stringify(edit))
  const items=[{key:edit.key,version:edit.version,sha256:edit.sha256,status:'review'}]
  await archiveProject(store,{...a,batchId:'edit',exchange:{...a.exchange,items}})
  const nodes=store.db.project.nodes.filter(n=>n.archiveKey==='office')
  assert.equal(nodes.length,2)
  assert.equal(nodes[1].fixedInputs.a.url,parent.url)
  for(const n of nodes){
    assert.equal(resolveRef(store,n.mediaUrl),path.join(root,'4.png'))
    assert.equal(n.versions.find(t=>t.url===parent.url).status,'approved')
  }
  assert.deepEqual(store.db.project.production.files[0],parent)
})
test('project search reuses verified plates and avoids temporary and unrelated copies',async t=>{
  const {store,a,root,archive,projectId}=await fixture(t)
  await archiveProject(store,a)
  const bytes=await sharp({create:{width:24,height:24,channels:3,background:'blue'}}).png().toBuffer()
  for(const d of ['05_镜头制作/a/plates','05_镜头制作/a/cache/refs','99_可重建缓存','04_三维预演/render']){
    fs.mkdirSync(path.join(root,d),{recursive:true})
    fs.writeFileSync(path.join(root,d,'same.png'),bytes)
  }
  const fullPath=path.join(store.mediaDir,'hf-12345678.png')
  fs.writeFileSync(fullPath,bytes)
  const out=await collect(store,projectId,{fullPath,url:'/media/hf-12345678.png',mediaType:'image'},{job:'new'})
  assert.ifError(out.error)
  assert.equal(resolveRef(store,out.url),path.join(root,'05_镜头制作/a/plates/same.png'))
  assert.equal(fs.readdirSync(path.join(archive,'接收记录')).length,1)
  assert.equal(fs.existsSync(path.join(root,'03_素材库')),false)
})
test('dry run, scope, real inputs, metadata only history, no copies, repeat and stale protection',async t=>{
  const {store,a,root,archive}=await fixture(t)
  const original=structuredClone(store.db.project)
  const plan=await archiveProject(store,{...a,exchange:{...a.exchange,dryRun:true}})
  assert.equal(plan.selected,3);assert.equal(plan.addedBytes,0)
  assert.deepEqual(store.db.project,original);assert.equal(fs.existsSync(path.join(archive,'Hig')),false)
  const result=await archiveProject(store,a)
  assert.equal(result.finalCount,1)
  assert.deepEqual(result.excluded,['trial@v001','other@v001'])
  const p=store.db.project
  assert.equal(p.nodes.length,2);assert.equal(p.edges.length,1)
  const office=p.nodes.find(n=>n.archiveKey==='office')
  assert.deepEqual(office.versions.map(v=>v.filmVersion),['v001','v002'])
  assert.equal(p.production.files[0].version,2)
  assert.equal(p.production.files[0].url,office.mediaUrl)
  assert.equal(store.resolveMediaPath(p.production.files[0].url),path.join(root,'2.png'))
  assert.equal(fs.readdirSync(store.mediaDir).length,0)
  assert.equal((await archiveProject(store,a)).duplicate,true)
  await assert.rejects(()=>archiveProject(store,{...a,notes:[{text:'changed'}]}),/批次/)
  assert.throws(()=>store.saveProject(original),/旧页面/)
  const xy=p.nodes.map(n=>[n.id,n.x,n.y])
  await archiveProject(store,{...a,batchId:'b2'})
  assert.deepEqual(store.db.project.nodes.map(n=>[n.id,n.x,n.y]),xy)
  assert.equal(store.db.project.edges.length,1)
  assert.equal(store.db.project.canvases.length,1)
  assert.equal(listProductions(store,{projectId:a.projectId})[0].storage.unique,3)
})
test('older versions appended later do not change the approved file or disconnect its inputs',async t=>{
  const {store,a}=await fixture(t)
  await archiveProject(store,{...a,exchange:{...a.exchange,items:[a.exchange.items[2]]}})
  const url=store.db.project.production.files[0].url
  await archiveProject(store,{...a,batchId:'history'})
  const p=store.db.project
  assert.equal(p.production.files[0].url,url)
  assert.equal(p.production.files[0].version,2)
  assert.equal(p.edges.length,1)
  const archive=p.production.archive
  await archiveProject(store,{projectName:a.projectName,projectId:a.projectId,projectKey:'p',batchId:'notes',notes:[{role:'user',text:'只确认场景'}]})
  assert.equal(store.db.project.production.archive.mainCanvasId,archive.mainCanvasId)
  assert.deepEqual(store.db.project.production.archive.storage,archive.storage)
})
test('failed input, missing approval evidence, cycle, empty test batch',async t=>{
  const {store,a}=await fixture(t)
  const items=a.exchange.items
  items[0].status='failed'
  await assert.rejects(()=>archiveProject(store,a),/失败/)
  items[0].status='test';items[0].links=[{id:'office@v002',relation:'input'}]
  await assert.rejects(()=>archiveProject(store,a),/成环/)
  delete items[2].scope
  await assert.rejects(()=>archiveProject(store,a),/审批/)
  items[2].status='test'
  assert.equal((await archiveProject(store,a)).skipped,true)
  assert.equal(binding(store),undefined)
})
test('relink after moving project, reject altered files and wrong project',async t=>{
  const {store,a,root}=await fixture(t)
  await archiveProject(store,a)
  const url=store.db.project.production.files[0].url
  const moved=root+'-moved'
  fs.renameSync(root,moved)
  assert.equal((await status(store,url)).state,'offline')
  assert.equal(store.resolveMediaPath(url),null)
  await archiveProject(store,{...a,batchId:'b2',exchange:{root:moved,rebind:true,localId:a.exchange.localId}})
  assert.equal(resolveRef(store,url),path.join(moved,'2.png'))
  fs.copyFileSync(path.join(moved,'1.png'),path.join(moved,'2.png'))
  assert.equal((await status(store,url)).state,'changed')
  assert.equal(store.resolveMediaPath(url),null)
  await assert.rejects(()=>archiveProject(store,{...a,batchId:'bad',exchange:{root:moved,rebind:true,localId:'wrong'}}),/身份/)
})
test('flat 2.1: follow registered moves for preview, reveal, inputs and first receipt',async t=>{
  const {store,a,root,archive,rows}=await fixture(t)
  await archiveProject(store,a)
  const fileUrl=store.db.project.production.files[0].url
  fs.rmdirSync(path.join(archive,'接收记录'))
  fs.writeFileSync(path.join(archive,'项目.json'),JSON.stringify({schema:2,...a.exchange,layout:'flat-2.1'}))
  const folder=path.join(root,'03_素材库','AI生成资料')
  fs.mkdirSync(folder,{recursive:true})
  const target=path.join(folder,'会议室_开灯.png')
  fs.renameSync(path.join(root,'2.png'),target)
  const saveCatalog=()=>fs.writeFileSync(path.join(archive,'资产登记/历史资产.json'),JSON.stringify({assets:rows}))
  rows[2].file='03_素材库/AI生成资料/会议室_开灯.png'
  const hash=rows[2].sha256
  rows[2].sha256=rows[1].sha256
  saveCatalog()
  assert.throws(()=>resolveRef(store,fileUrl),/项目文件缺失/)
  rows[2].sha256=hash
  rows[2].file='1.png'
  saveCatalog()
  assert.equal((await status(store,fileUrl)).state,'changed')
  assert.equal(binding(store).refs[fileUrl].file,'2.png')
  rows[2].file='03_素材库/AI生成资料/会议室_开灯.png'
  saveCatalog()
  assert.equal(store.resolveMediaPath(fileUrl),target)
  assert.equal(resolveRef(store,fileUrl),target)
  assert.equal((await status(store,fileUrl)).state,'online')
  const fullPath=path.join(store.mediaDir,'hf-12345678.png')
  fs.writeFileSync(fullPath,await sharp({create:{width:32,height:32,channels:3,background:'blue'}}).png().toBuffer())
  const result=await collect(store,a.projectId,{url:'/media/hf-12345678.png',fullPath,mediaType:'image'},{refImageUrls:[fileUrl],job:'flat'})
  assert.equal(path.dirname(resolveRef(store,result.url)),folder)
  const dir=path.join(archive,'接收记录')
  const receipt=JSON.parse(fs.readFileSync(path.join(dir,fs.readdirSync(dir)[0])))
  assert.equal(receipt.metadata.inputs[0].file,rows[2].file)
})
test('new output enters project once, exact receipt and explicit approval event survive',async t=>{
  const {store,a,root,archive}=await fixture(t)
  await archiveProject(store,a)
  const name='hf-12345678.png'
  const fullPath=path.join(store.mediaDir,name)
  fs.copyFileSync(path.join(root,'3.png'),fullPath)
  const file={fullPath,url:'/media/'+name,mediaType:'image'}
  const p=store.db.project
  const out=await collect(store,a.projectId,file,{job:'job-a',nodeId:'node',engine:'demo',firstFrameUrl:p.production.files[0].url})
  assert.ok(out.url.startsWith('/media/ref-'))
  assert.equal(resolveRef(store,out.url),path.join(root,'3.png'))
  const dir=path.join(archive,'接收记录')
  const receipt=JSON.parse(fs.readFileSync(path.join(dir,fs.readdirSync(dir)[0])))
  assert.equal(receipt.metadata.inputs[0].file,'2.png')
  store.saveProject({...p,production:{...p.production,files:[]}})
  await drain(store,a.projectId)
  assert.equal(fs.readdirSync(path.join(archive,'审批记录')).length,1)
  assert.ok(fs.existsSync(path.join(root,'2.png')))
})
test('receipt retries collect a used local upload even if unused uploads exist',async t=>{
  const {store,a,root,archive}=await fixture(t)
  await archiveProject(store,a)
  const {managedOutput}=await import('./src/filmReturn.js')
  const data=await sharp({create:{width:30,height:20,channels:3,background:'red'}}).png().toBuffer()
  const file=path.join(store.mediaDir,'upload.png')
  fs.writeFileSync(file,data)
  const url=await managedOutput(store,file)
  store.addAsset({url,type:'image',source:'upload'})
  store.addAsset({url:'/media/unrelated.png',type:'image',source:'upload'})
  const fullPath=path.join(store.mediaDir,'hf-00000001.png')
  fs.copyFileSync(path.join(root,'3.png'),fullPath)
  const output={fullPath,url:'/media/hf-00000001.png',mediaType:'image'}
  fs.renameSync(root,root+'-moved')
  const result=await collect(store,a.projectId,output,{job:'test',refImageUrls:[url]})
  assert.ok(result.error)
  assert.equal(binding(store).pending.length,1)
  fs.renameSync(root+'-moved',root)
  await drain(store,a.projectId)
  assert.equal(binding(store).pending.length,0)
  const dir=path.join(archive,'接收记录')
  const rows=fs.readdirSync(dir).map(f=>JSON.parse(fs.readFileSync(path.join(dir,f))))
  assert.equal(rows.length,2)
  const source=rows.find(r=>r.group==='参考'),made=rows.find(r=>r.group==='元素')
  assert.equal(made.metadata.inputs[0].key,source.key)
  assert.equal(source.sha256,digest(data))
  assert.equal(resolveRef(store,url),path.join(root,source.file))
  await drain(store,a.projectId)
  assert.equal(fs.readdirSync(dir).length,2)
})
test('preflight migration, durable backup, rollback only for unchanged state',async t=>{
  const {store,a}=await fixture(t)
  const previous=structuredClone(store.db.project)
  a.exchange.migrate=true
  const result=await archiveProject(store,a)
  const replay={...a,exchange:{localId:a.exchange.localId,rollback:result.rollback}}
  assert.equal((await archiveProject(store,{...replay,exchange:{...replay.exchange,dryRun:true}})).dryRun,true)
  store.db.project.projectName='changed'
  await assert.rejects(()=>archiveProject(store,replay),/已经变化/)
  store.db.project.projectName=previous.projectName
  const restart=new AssetStore(store.dataDir)
  assert.equal((await archiveProject(restart,replay)).rolledBack,true)
  assert.deepEqual(restart.db.project.canvases,previous.canvases)
  assert.equal(binding(restart),undefined)
})
test('released flat URLs work in other views and cannot be orphaned by migration rollback',async t=>{
  const {store,a,root,rows}=await fixture(t)
  const row=rows[2],name='film-'+row.sha256+'.png',url='/media/'+name
  const flat=path.join(store.mediaDir,name)
  fs.copyFileSync(path.join(root,row.file),flat)
  store.db.project.canvases[0].nodes=[{id:'old',kind:'image',mediaUrl:url}]
  const r=await archiveProject(store,{...a,exchange:{...a.exchange,items:[],migrate:true}})
  assert.equal(r.migrated.matched,1)
  fs.unlinkSync(flat)
  const rb={...a,exchange:{localId:a.exchange.localId,rollback:r.rollback,dryRun:true}}
  await assert.rejects(()=>archiveProject(store,rb),/恢复已释放的旧副本/)
  const original=store.db.project
  store.commitProject(store.emptyProject('another'),[original])
  assert.equal(store.resolveMediaPath(url),path.join(root,row.file))
  assert.equal((await status(store,url)).state,'managed')
  fs.copyFileSync(path.join(root,row.file),flat)
  assert.equal(store.resolveMediaPath(url),flat)
})
test('saved video and audio working files get new URLs and measured durations without replacing originals',async t=>{
  const {execFileSync}=await import('node:child_process')
  const {STUDIO_CONFIG}=await import('./src/config.js')
  const {store,a,root,archive,projectId}=await fixture(t)
  const render=(file,input,duration)=>execFileSync(STUDIO_CONFIG.ffmpegPath,
    ['-v','error','-nostdin','-y','-f','lavfi','-i',input,'-t',String(duration),file],{windowsHide:true})
  a.exchange.items=[]
  const samples={audio:['voice.wav','anullsrc=r=24000:cl=mono'],video:['test.mp4','color=gray:size=32x18:rate=2']}
  for(const [key,[file,input]] of Object.entries(samples)){
    try{render(path.join(root,file),input,1)}catch(e){if(e.code==='ENOENT')return t.skip('ffmpeg unavailable');throw e}
    const row={key,version:'v001',file,group:key==='audio'?'声音':'镜头',sha256:digest(fs.readFileSync(path.join(root,file)))}
    fs.writeFileSync(path.join(archive,'接收记录',key+'__v001.json'),JSON.stringify(row))
    a.exchange.items.push({...row,status:'review'})
  }
  await archiveProject(store,a)
  const events=[],scan=editScanner(store,e=>events.push(e))
  for(const n of store.db.project.nodes){
    const source=n.mediaUrl
    if(n.kind==='audio')n.audioData={url:source,duration:1,peaks:[1]}
    render(await prepareEdit(store,projectId,source),samples[n.kind][1],2)
  }
  await scan(100);await scan(2000)
  assert.deepEqual(events.map(e=>e.type),['film-edit','film-edit'])
  for(const n of store.db.project.nodes){
    assert.equal(n.versions.length,2)
    assert.equal(n.duration,2)
    assert.equal(resolveRef(store,n.versions[0].url),path.join(root,samples[n.kind][0]))
    if(n.kind==='audio'){
      assert.equal(n.audioData.url,n.mediaUrl)
      assert.deepEqual(n.audioData.peaks,[])
    }else assert.equal(n.resolution,'32 × 18')
  }
})
test('offline review proxies and cache cleanup preserve the actual original',async t=>{
  const {execFileSync}=await import('node:child_process')
  const {STUDIO_CONFIG}=await import('./src/config.js')
  const {store,a,root,archive}=await fixture(t)
  const file=path.join(root,'test.mp4')
  try{
    execFileSync(STUDIO_CONFIG.ffmpegPath,['-v','error','-nostdin','-f','lavfi','-i','color=gray:size=32x18:rate=2','-t','1','-c:v','libx264',file],{windowsHide:true})
  }catch(e){if(e.code==='ENOENT')return t.skip('ffmpeg unavailable');throw e}
  const row={key:'clip',version:'v001',group:'镜头',file:'test.mp4',sha256:digest(fs.readFileSync(file))}
  fs.writeFileSync(path.join(archive,'接收记录','clip__v001.json'),JSON.stringify(row))
  a.exchange.items=[{...row,status:'review'}]
  await archiveProject(store,a)
  const url=store.db.project.nodes[0].mediaUrl
  const app=express();app.use(express.json());filmRoutes(app,store,()=>{})
  const s=app.listen(0,'127.0.0.1')
  await new Promise(ok=>s.once('listening',ok))
  t.after(()=>s.close())
  const base='http://127.0.0.1:'+s.address().port
  const post=async name=>(await fetch(base+'/api/film/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url,projectId:a.projectId})})).json()
  assert.deepEqual(await post('proxy'),{ok:true})
  fs.renameSync(root,root+'-offline')
  assert.equal((await post('status')).state,'offline')
  assert.equal((await fetch(base+url)).status,409)
  const r=await fetch(base+url+'?proxy=1',{headers:{Range:'bytes=0-3'}})
  assert.equal(r.status,206);assert.equal((await r.arrayBuffer()).byteLength,4)
  assert.ok((await post('clear-cache')).bytes>0)
  assert.equal((await post('status')).proxy,false)
  assert.equal(digest(fs.readFileSync(path.join(root+'-offline','test.mp4'))),row.sha256)
})
test('linked media playback uses byte ranges and independent managed archive survives offline',async t=>{
  const {store,a,root}=await fixture(t)
  a.exchange.mode='archive'
  await archiveProject(store,a)
  const url=store.db.project.production.files[0].url
  const app=express();app.use(express.json());filmRoutes(app,store,()=>{})
  const s=app.listen(0,'127.0.0.1')
  await new Promise(ok=>s.once('listening',ok))
  t.after(()=>s.close())
  const base='http://127.0.0.1:'+s.address().port
  const r=await fetch(base+url,{headers:{Range:'bytes=0-3'}})
  assert.equal(r.status,206);assert.equal((await r.arrayBuffer()).byteLength,4)
  fs.renameSync(root,root+'-offline')
  assert.equal((await fetch(base+url)).status,200)
  assert.equal((await fetch(base+'/media/managed/xx/test')).status,404)
})
