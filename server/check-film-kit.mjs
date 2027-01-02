import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {AssetStore} from './src/assetStore.js'
import {archiveProject,listProductions} from './src/filmArchive.js'
import {collect,drain} from './src/filmReturn.js'
import {binding,resolveRef} from './src/filmStorage.js'
// Optional local integration check. Pass the production kit CLI as the only argument.
const cli=path.resolve(process.argv[2]||'../Ai_视频制片/制片工具.py')
if(!fs.existsSync(cli)||!fs.statSync(cli).isFile())throw Error('请提供制片工具.py 的路径')
const d=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'Hig-bridge-integration-'))
const root=path.join(d,'film'), store=new AssetStore(path.join(d,'hig'))
const tool=(...args)=>execFileSync(process.platform==='win32'?'python':'python3',['-B','-X','utf8',cli,...args],{encoding:'utf8',windowsHide:true})
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
const json=(name,value)=>{const f=path.join(d,name+'.json');fs.writeFileSync(f,JSON.stringify(value));return f}
try{
 tool('init',root)
 const archive=path.join(root,'90_制片档案')
 const {localId}=read(path.join(archive,'项目.json'))
 store.commitProject(store.emptyProject('Demo'))
 const projectId=store.currentProjectId()
 const base={projectId,projectName:'Demo',projectKey:localId}
 await archiveProject(store,{...base,batchId:'start',exchange:{root,localId,bind:true}})
 const pic=async (n,color)=>{const fullPath=path.join(store.mediaDir,n);await sharp({create:{width:12,height:12,channels:3,background:color}}).png().toFile(fullPath);return {fullPath,url:'/media/'+n,mediaType:'image'}}
 const a=await collect(store,projectId,await pic('hf-12345678.png','red'),{nodeId:'a',job:'job1',engine:'fixture',prompt:'sample'})
 const b=await collect(store,projectId,await pic('hf-12345679.png','green'),{nodeId:'b',job:'job2',engine:'fixture',firstFrameUrl:a.url,prompt:'sample2'})
 const {key,version}=binding(store).refs[b.url]
 // Simulate the live result already attached to the user's node, then hand it back via MCP.
 const page=store.db.project.canvases[0]
 page.nodes.push({id:'b',kind:'image',title:'original result',mediaUrl:b.url,x:711,y:200})
 page.name='制作'
 for(const cmd of ['verify','audit','index'])console.log(cmd,tool(cmd,root).trim().slice(-70))
 const before=json('before',listProductions(store,{projectId}))
 const selection=json('selection',{...base,batchId:'bridge',items:[{key,version,status:'review'}]})
 for(const dry of [true,false]){
  const out=path.join(d,dry?'plan.json':'commit.json')
  tool('hig-plan',root,selection,'--output',out,...(dry?[]:['--commit']))
  console.log(tool('check-hig',out,'--before',before).trim())
  const result=await archiveProject(store,read(out))
  assert.equal(result.selected,2)
  assert.equal(result.addedBytes,0)
  console.log('Hig',result.selected,result.reused,result.canvasCount)
 }
 const p=store.db.project
 assert.equal(p.nodes.length,2)
 assert.equal(p.edges.length,1)
 assert.equal(p.nodes.find(n=>n.id==='b').x,711)
 const rel=path.relative(root,resolveRef(store,b.url));console.log('relative',rel);assert.ok(!rel.startsWith('..')&&!path.isAbsolute(rel))
 const n=p.nodes.find(v=>v.mediaUrl===b.url)
 store.saveProject({...p,production:{...p.production,files:[{url:b.url,canvasId:p.activeCanvasId,nodeId:n.id,folder:'demo'}]}})
 await drain(store,projectId)
 assert.equal(fs.readdirSync(path.join(archive,'审批记录')).length,1)
 console.log('roundtrip OK',binding(store).pending.length)
}finally{if(path.dirname(d)===os.tmpdir()&&path.basename(d).startsWith('Hig-bridge-integration-'))fs.rmSync(d,{force:true,recursive:true})}
