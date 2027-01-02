import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import express from 'express'
import sharp from 'sharp'
import {AssetStore} from './src/assetStore.js'
import {archiveProject,listProductions} from './src/filmArchive.js'
import {binding,catalog,digest,resolveRef,sameProjectPath} from './src/filmStorage.js'
import {collect} from './src/filmReturn.js'
import {syncFolders,projectMedia} from './src/projectFolders.js'
import {importOnce} from './src/mediaReuse.js'
import {backup,restoreBackup} from './src/storageBackup.js'

function fixture(t){
  const d=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'hig-studio-'))
  const store=new AssetStore(path.join(d,'data'),{indexed:true})
  store.commitProject(store.emptyProject('原画布'))
  t.after(()=>{store.vault.close();fs.rmSync(d,{recursive:true,force:true})})
  const root=path.join(d,'制片 案例')
  return {d,root,store,arc:path.join(root,'90_制片档案')}
}
const png=color=>sharp({create:{width:8,height:8,channels:3,background:color}}).png().toBuffer()
const write=(file,obj)=>fs.writeFileSync(file,JSON.stringify(obj))

test('Mac external-drive sidecars do not become receipts or hide malformed JSON',t=>{
  const {root,arc}=fixture(t)
  const receipts=path.join(arc,'接收记录')
  fs.mkdirSync(receipts,{recursive:true})
  fs.writeFileSync(path.join(receipts,'._图.json'),Buffer.from('0005160700020000','hex'))
  write(path.join(receipts,'图.json'),{key:'图',version:'v001',sha256:'a'.repeat(64)})
  assert.equal(catalog(root).byId.size,1)
  assert.ok(sameProjectPath(root,path.resolve(root,'.')))
  assert.ok(!sameProjectPath(root,arc))
  fs.writeFileSync(path.join(receipts,'._broken.json'),'{')
  assert.throws(()=>catalog(root),SyntaxError)
})

test('linked 2.2 starts empty, reuses original uploads, and returns Hig output to the same film',async t=>{
  const {store,root,arc}=fixture(t)
  const dir=path.join(root,'03_素材库','Codex生成')
  fs.mkdirSync(dir,{recursive:true})
  fs.mkdirSync(path.join(arc,'接收记录'),{recursive:true})
  const localId=randomUUID()
  write(path.join(arc,'项目.json'),{schema:2,localId,layout:'flat-2.2'})
  const a={projectKey:localId,projectName:'制片 案例',batchId:'setup',exchange:{localId,root,mode:'linked',bind:true,items:[]}}
  const preview=await archiveProject(store,{...a,exchange:{...a.exchange,dryRun:true}})
  assert.equal(preview.addedBytes,0)
  assert.equal(listProductions(store).length,1)
  const {projectId}=await archiveProject(store,a)
  assert.equal((await archiveProject(store,a)).duplicate,true)
  const current=()=>listProductions(store,{projectId,verifyRoot:root})[0]
  assert.equal(current().canvases[0].assets.length,0)
  assert.throws(()=>listProductions(store,{projectId,verifyRoot:dir}),/重连/)
  const bytes=await png('blue'),sha256=digest(bytes)
  const file='03_素材库/Codex生成/office__v001.png'
  fs.writeFileSync(path.join(root,file),bytes)
  const row={key:'office',version:'v001',file,bytes:bytes.length,sha256,group:'场景',metadata:{tool:'fixture',prompt:'会议室'}}
  write(path.join(arc,'接收记录','office__v001.json'),row)
  const item={key:row.key,version:row.version,sha256,status:'review'}
  await archiveProject(store,{...a,projectId,batchId:'select',exchange:{localId,root,items:[item]}})
  assert.equal(current().canvasCount,1)
  const lib=binding(store,projectId),url=Object.keys(lib.refs)[0]
  const upload=path.join(store.mediaDir,'upload_'+randomUUID()+'.png')
  fs.writeFileSync(upload,bytes)
  const saved=await importOnce(store,{path:upload,size:bytes.length},{url:'/media/'+path.basename(upload),source:'upload',type:'image',projectId})
  assert.equal(saved.url,url)
  assert.equal(fs.existsSync(upload),false)
  const fullPath=path.join(store.mediaDir,'hf-12345678.png')
  fs.writeFileSync(fullPath,await png('red'))
  const result=await collect(store,projectId,{url:'/media/hf-12345678.png',fullPath,mediaType:'image'},
    {job:'fixture',engine:'fixture',prompt:'开灯',refImageUrls:[url]})
  assert.ifError(result.error)
  assert.equal(path.dirname(resolveRef(store,result.url,projectId)),path.join(root,'03_素材库','Hig生成'))
  const output=lib.refs[result.url]
  const record=JSON.parse(fs.readFileSync(path.join(arc,'接收记录',output.key+'__'+output.version+'.json')))
  assert.equal(record.metadata.inputs[0].sha256,sha256)
  assert.equal(record.metadata.prompt,'开灯')
  assert.equal(fs.existsSync(fullPath),false)
  assert.equal(projectMedia(store).length,0)
  const rows=syncFolders(store)
  if(!rows.length){
    try{fs.linkSync(path.join(root,file),path.join(root,'probe'))}
    catch(e){if(['EPERM','ENOTSUP','EACCES'].includes(e.code))return t.diagnostic('native links unavailable');throw e}
  }
  assert.equal(rows.length,1)
  const stat=p=>fs.statSync(p,{bigint:true})
  assert.equal(stat(rows[0].dest).ino,stat(path.join(root,file)).ino)
  assert.equal(stat(rows[0].dest).dev,stat(path.join(root,file)).dev)
  assert.deepEqual(syncFolders(store),rows)
})

// Point HIG_FILM_KIT at the companion kit for cross-repository checks.
const kit=process.env.HIG_FILM_KIT
test('Codex CLI and Hig MCP bind, review, read back and retry without duplicate canvases',{skip:!kit},async t=>{
  const {d,root,store}=fixture(t)
  const app=express(),calls=[]
  app.post('/api/mcp/endpoint',express.json(),async(req,res)=>{
    const {name,arguments:args}=req.body.params
    try{
      let text
      if(name==='hig_archive_guide')text=fs.readFileSync(new URL('../docs/影片项目归档.md',import.meta.url),'utf8')
      else if(name==='hig_list_productions')text=JSON.stringify(listProductions(store,args))
      else{
        assert.equal(name,'hig_archive_project')
        calls.push(args.exchange.dryRun)
        text=JSON.stringify(await archiveProject(store,args))
      }
      res.json({result:{content:[{type:'text',text}]}})
    }catch(e){res.json({error:{message:e.message}})}
  })
  const server=app.listen(0,'127.0.0.1')
  await new Promise(resolve=>server.once('listening',resolve))
  t.after(()=>server.close())
  // Redirect only this child process to the isolated test endpoint, never the user's service.
  const script=`import runpy,sys,http.client
port=int(sys.argv.pop(1))
sys.argv.pop(0)
original=http.client.HTTPConnection
http.client.HTTPConnection=lambda host,num,**kw:original('127.0.0.1',port,**kw)
runpy.run_path(sys.argv[0],run_name='__main__')`
  const run=(cmd,...args)=>promisify(execFile)(process.platform==='win32'?'python':'python3',
    ['-X','utf8','-B','-c',script,String(server.address().port),path.resolve(kit,'制片工具.py'),cmd,root,...args],{windowsHide:true})
  await run('init','--hig')
  await run('hig-sync')
  const source=path.join(d,'image.png'),record=path.join(d,'record.json')
  fs.writeFileSync(source,await png('yellow'))
  write(record,{tool:'sample',prompt:'会议室'})
  await run('ingest',source,'--group','Codex生成','--key','会议室','--version','v001','--record',record,'--review')
  await run('hig-sync','--review','会议室@v001')
  await run('audit')
  assert.deepEqual(calls,[true,false,true,false])
  const films=listProductions(store).filter(p=>p.storage)
  assert.equal(films.length,1)
  assert.equal(films[0].canvasCount,1)
  assert.equal(films[0].storage.unique,1)
  assert.equal(films[0].finalCount,0)
  const id=films[0].projectId
  const fullPath=path.join(store.mediaDir,'hf-12345678.png')
  fs.writeFileSync(fullPath,await png('green'))
  const result=await collect(store,id,{url:'/media/hf-12345678.png',fullPath,mediaType:'image'},
    {engine:'fixture',prompt:'灯光',job:'two',refImageUrls:Object.keys(binding(store,id).refs)})
  assert.ifError(result.error)
  await run('verify')
  assert.ok(fs.readdirSync(path.join(root,'01_素材库','Hig生成')).some(name=>name.endsWith('.png')))
  assert.ok(!fs.existsSync(path.join(root,'03_素材库')))
  await run('audit')
  await run('index')
  const catalog=fs.readFileSync(path.join(root,'90_制片档案','资产目录.html'),'utf8')
  assert.equal(catalog.match(/<article /g)?.length,2)

  // Transfer only the production directory. Restore canvas state separately
  // into a fresh data directory, as on another machine with a new base path.
  const moved=path.join(d,'另一台电脑','拍摄 场景'),repo=path.join(d,'backups')
  fs.mkdirSync(path.dirname(moved))
  await run('transfer',moved)
  const old=binding(store,id),refs=Object.entries(old.refs)
  assert.equal(refs.length,2)
  backup(store.dataDir,repo)
  const newData=path.join(d,'restored')
  restoreBackup(repo,newData)
  const restored=new AssetStore(newData,{indexed:true})
  try{
    const request={projectId:id,projectKey:films[0].projectKey,projectName:films[0].projectName,
      batchId:'move-machine',exchange:{root:moved,localId:old.localId,rebind:true,bind:true}}
    const result=await archiveProject(restored,{...request,exchange:{...request.exchange,dryRun:true}})
    assert.equal(result.addedBytes,0)
    assert.equal(binding(restored,id).root,root)
    await archiveProject(restored,request)
    const detail=listProductions(restored,{projectId:id,verifyRoot:moved})[0]
    assert.equal(detail.storage.unique,2)
    assert.equal(detail.canvasCount,1)
    for(const [url,ref] of refs){
      assert.equal(binding(restored,id).refs[url].sha256,ref.sha256)
      assert.equal(resolveRef(restored,url,id),path.join(moved,ref.file))
    }
  }finally{restored.vault.close()}
})
