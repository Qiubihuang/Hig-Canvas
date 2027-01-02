import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import sharp from 'sharp'
import {AssetStore} from './src/assetStore.js'
import {archiveProject, listProductions} from './src/filmArchive.js'

async function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hig-archive-test-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const store=new AssetStore(dir)
  store.commitProject(store.emptyProject('working'))
  const paths=['red','blue'].map(name=>path.join(dir,name+'.png'))
  for(const [i,file] of paths.entries())await sharp({create:{width:16,height:16,channels:3,background:i?'blue':'red'}}).png().toFile(file)
  const versions=paths.map((file,i)=>({path:file,tool:'Renderer',prompt:'Prompt '+i}))
  const input={projectKey:'film-a',projectName:'A',batchId:'b01',assets:[
    {key:'brief',title:'Brief',folder:'Script',text:'Plan'},
    {key:'s1',title:'Shot 1',folder:'Shots',versions,finalVersion:1,inputs:['brief']},
    {key:'s2',title:'Shot 2',folder:'Shots',versions,x:900,y:600}
  ],notes:[{role:'codex',text:'Use the red frame',assetKeys:['s1'],pinned:true}]}
  return {store,input,dir,paths}
}

test('an old browser cannot save the old canvas layout after learning the new archive batches',async t=>{
  const {store,input,dir}=await fixture(t)
  const projectId=store.currentProjectId()
  await archiveProject(store,{...input,projectId})
  const stale=structuredClone(store.getProject())
  const page=stale.canvases[1]
  const merged=store.saveProject({...stale,canvases:[page],activeCanvasId:page.id,
    nodes:page.nodes,edges:page.edges,groups:page.groups},true)
  assert.ok(merged.restoreId)
  await archiveProject(store,{...input,projectId,batchId:'review',assets:[],notes:[],
    documents:[{key:'guide',category:'plan',title:'Plan',text:'Review'}]})
  stale.production.archive=structuredClone(store.getProject().production.archive)
  assert.throws(()=>store.saveProject(stale),/旧页面/)
  assert.throws(()=>store.createAutosaveSnapshot(stale,'auto'),/旧页面/)
  assert.equal(new AssetStore(dir).getProject().canvases.length,1)
  const fresh=store.saveProject({...store.getProject(),projectName:'Renamed'})
  assert.equal(fresh.restoreId,merged.restoreId)
  assert.equal(fresh.production.documents.length,1)
  const restored=store.saveProject(fresh,true)
  assert.notEqual(restored.restoreId,fresh.restoreId)
  assert.throws(()=>store.saveProject(fresh),/旧页面/)
})

test('headless archive creates a background project, copies media once and preserves version history',async t=>{
  const {store,input,paths,dir}=await fixture(t)
  Object.assign(input.assets[1].versions[1],{modelPreset:'soul_cinematic',aspect:'3:4',resolutionTier:'2K'})
  const initial=structuredClone(store.db.project)
  const first=await archiveProject(store,input)
  assert.deepEqual(store.db.project,initial)
  assert.equal(first.finalCount,1)
  assert.equal((await archiveProject(store,input)).duplicate,true)
  assert.equal(store.db.otherProjects.length,1)
  const p=store.db.otherProjects[0]
  assert.equal(p.nodes.length,3)
  assert.ok(p.nodes[1].x>p.nodes[0].x)
  assert.equal(p.nodes[1].modelPreset,'soul_cinematic')
  assert.equal(p.nodes[1].resolutionTier,'2K')
  assert.equal(p.nodes[1].aspect,'3:4')
  assert.equal(p.nodes[2].x,900)
  assert.equal(p.edges[0].targetId,p.nodes[1].id)
  assert.equal(p.groups.length,2)
  assert.equal(p.production.entries[0].links[0].nodeId,p.nodes[1].id)
  assert.equal(p.production.files[0].url,p.nodes[1].versions[0].url)
  assert.equal(p.nodes[1].mediaUrl,p.nodes[1].versions[1].url)
  assert.equal(p.nodes[1].versions[1].prompt,'Prompt 1')
  assert.equal(p.nodes[1].versions[0].tool,'Renderer')
  assert.ok(!JSON.stringify(p).includes(JSON.stringify(paths[0])))
  fs.unlinkSync(paths[0])
  assert.ok(fs.existsSync(store.resolveMediaPath(p.production.files[0].url)))
  const managed=fs.readdirSync(path.join(store.mediaDir,'managed'),{recursive:true}).filter(f=>/\.[a-z0-9]+$/.test(f))
  assert.equal(managed.length,2)
  for(const f of managed){
    const [a,name]=f.split(path.sep)
    assert.match(name,/^[0-9a-f]{64}\.[a-z0-9]+$/)
    assert.equal(name[0],a)
    assert.equal(store.resolveMediaPath('/media/film-'+name),path.join(store.mediaDir,'managed',f))
  }
  assert.equal(listProductions(new AssetStore(dir),{projectId:first.projectId})[0].files[0].version,1)
})

test('append to an existing project, keep previous finals until replaced, and reject stale saves',async t=>{
  const {store,input}=await fixture(t)
  const original=store.db.project
  const first={...input,projectId:original.projectId}
  await archiveProject(store,first)
  const before=store.db.project
  await archiveProject(store,{...input,batchId:'b02',assets:input.assets.map(a=>({...a,finalVersion:undefined}))})
  assert.equal(store.db.project.production.files[0].canvasId,before.canvases[1].id)
  await archiveProject(store,{...input,batchId:'b03',assets:input.assets.map(a=>a.key==='s1'?{...a,finalVersion:2}:a)})
  assert.equal(store.db.project.production.files.length,1)
  assert.equal(store.db.project.production.files[0].version,2)
  assert.equal(store.db.project.production.files[0].canvasId,store.db.project.canvases[3].id)
  assert.deepEqual(store.db.project.canvases[1],before.canvases[1])
  assert.throws(()=>store.saveProject(before),/追加/)
  assert.throws(()=>store.saveProject(original),/追加/)
  const note={...input,batchId:'notes',assets:[],notes:[{role:'user',text:'Approved'}]}
  await archiveProject(store,note)
  assert.equal(store.db.project.canvases.length,4)
  assert.equal(store.db.project.production.entries.at(-1).text,'Approved')
})

test('post-production prompts exclude approval text and have a single prefix',async t=>{
  const {store,input}=await fixture(t)
  const asset=input.assets[1]
  asset.folder='后期合成'
  asset.description='测试定稿，非正式交付。校正反光。'
  asset.versions[0].prompt='后期处理：测试定稿，非正式交付。调整亮度。'
  delete asset.versions[1].prompt
  await archiveProject(store,input)
  const p=store.db.otherProjects[0]
  assert.equal(p.nodes[1].prompt,'后期处理：校正反光。')
  assert.equal(p.nodes[1].modelPreset,'')
  assert.equal(p.production.files[0].prompt,'后期处理：调整亮度。')
  assert.equal(p.production.files[0].description,'校正反光。')
})

test('documents can be delivered separately, linked across batches and revised without changing the film',async t=>{
  const {store,input,dir}=await fixture(t)
  const script={key:'script',title:'序幕',category:'script',text:'第一场\n海边。',assetKeys:['s1']}
  const first=await archiveProject(store,{...input,documents:[script]})
  const projectId=first.projectId
  const before=new AssetStore(dir).db.otherProjects[0]
  assert.equal(first.documentCount,1)
  assert.equal(before.production.documents[0].links[0].nodeId,before.nodes[1].id)
  const feedback={key:'review-1',category:'feedback',title:'开场镜头',text:'保留倒影',source:'美术组',assetKeys:['s2']}
  const batch={projectId,projectKey:'film-a',projectName:'A',batchId:'notes-1',documents:[feedback]}
  assert.equal((await archiveProject(store,batch)).documentCount,2)
  assert.equal((await archiveProject(store,batch)).duplicate,true)
  const query={projectId,documentKey:feedback.key}
  const pending=listProductions(store,query)[0].document
  assert.equal(pending.status,'pending')
  assert.equal(pending.links[0].nodeId,before.nodes[2].id)
  await archiveProject(store,{...batch,batchId:'notes-2',documents:[{...feedback,status:'resolved',assetKeys:undefined,source:undefined,text:'已保留倒影'}]})
  const reloaded=new AssetStore(dir)
  const data=listProductions(reloaded,query)[0]
  assert.equal(data.document.version,2)
  assert.equal(data.document.text,'已保留倒影')
  assert.equal(data.document.source,'美术组')
  assert.deepEqual(data.document.links,pending.links)
  assert.equal(data.documents.length,2)
  assert.equal(data.documents[0].text,undefined)
  assert.equal(data.documents[0].status,'draft')
  const project=reloaded.db.otherProjects[0]
  assert.equal(project.production.documents.length,3)
  assert.deepEqual(project.canvases,before.canvases)
  assert.deepEqual(project.production.entries,before.production.entries)
  assert.deepEqual(project.production.files,before.production.files)
  assert.throws(()=>listProductions(store,{documentKey:'script'}))
  assert.throws(()=>listProductions(store,{projectId:store.currentProjectId(),documentKey:'script'}))
})

test('document validation rolls back the batch, and older clients cannot erase archived documents',async t=>{
  const {store}=await fixture(t)
  const doc={key:'rules',title:'制作说明',category:'standard',text:'保留环境光。'}
  const args={projectKey:'rules',projectName:'working',projectId:store.currentProjectId(),batchId:'docs'}
  const before=structuredClone(store.db)
  for(const documents of [[doc,doc],[{...doc,status:'resolved'}],[{...doc,assetKeys:['missing']}],[{...doc,text:' '}]]){
    await assert.rejects(archiveProject(store,{...args,documents}))
    assert.deepEqual(store.db,before)
  }
  await archiveProject(store,{...args,documents:[doc]})
  const legacy=structuredClone(store.db.project)
  delete legacy.production.documents
  store.saveProject(legacy)
  assert.equal(store.db.project.production.documents[0].text,doc.text)
  await assert.rejects(archiveProject(store,{...args,batchId:'docs2',documents:[{...doc,category:'design'}]}))
})

test('bad file, mismatched node or invalid final rolls back the whole delivery',async t=>{
  const {store,input,dir}=await fixture(t)
  const invalid=path.join(dir,'invalid.png')
  fs.writeFileSync(invalid,'not an image')
  const old=structuredClone(store.db)
  for(const patch of [{versions:[{path:invalid}]},{inputs:['missing']},{finalVersion:3},{versions:[{path:'https://invalid/image.png'}]}]){
    const payload=structuredClone(input)
    Object.assign(payload.assets[2],patch)
    await assert.rejects(archiveProject(store,payload))
    assert.deepEqual(store.db,old)
    assert.equal(fs.readdirSync(store.mediaDir,{recursive:true}).filter(f=>/film-|[a-f0-9]{64}\./.test(f)).length,0)
  }
  await assert.rejects(archiveProject(store,{...input,projectId:'missing'}),/项目不存在/)
  await assert.rejects(archiveProject(store,{...input,projectName:'working'}),/同名/)
})
