import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'

const {outputFiles}=await build({
  stdin:{contents:"export * from './production'; export * from './filmDocuments'",
    resolveDir:fileURLToPath(new URL('../src/store/',import.meta.url))},
  bundle:true,write:false,platform:'node',format:'esm'
})
const {takePatch,approve,projectItems,canvasLibrary,liveRecord,mergeArchive,readProduction,gridFiles,canvasDocuments,documentIndex,matchesDocument}=await import(
  'data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64')
)

test('switching a working version keeps history, clears stale media and changes the active audio',()=>{
  const node={mediaUrl:'old',audioData:{url:'old',peaks:[2]},duration:7,cloudImport:{id:'job'}}
  const changed=takePatch(node,{url:'new',duration:3})
  assert.equal(changed.audioData.url,'new')
  assert.deepEqual(changed.audioData.peaks,[])
  assert.equal(changed.cloudImport,undefined)
  const prior=takePatch(changed,changed.versions[0])
  assert.equal(prior.audioData.duration,7)
  assert.equal(prior.audioData.url,'old')
  assert.deepEqual(prior.versions.map(v=>v.url),['old','new'])
})
test('project reading uses live script and style, original linked nodes and only labelled text',()=>{
  const script={kind:'script',id:'a',title:'第一幕',scriptData:{story:'街道',shots:[
    {shotNumber:1,location:'屋顶',duration:5,visual:'风吹树叶',dialogueAudio:'脚步声'}],
    bible:{visualStyle:'自然光',characters:[{name:'行人',appearanceLock:'白衣'}]}}}
  const nodes=[script,{kind:'text',title:'调整',text:'稍暗',archiveFolder:'下一轮方案',id:'b'},
    {kind:'text',id:'ignore',text:'random'}]
  const pages=[{id:'here',name:'新',nodes:[{...script,scriptData:{story:'旧内容'}}]},
    {id:'there',name:'旧',nodes:[{kind:'script_legacy',title:'序章',id:'c',text:'海边'}]}]
  const docs=canvasDocuments(pages,'here',nodes)
  assert.deepEqual(docs.map(d=>d.category),['script','design','plan','script'])
  assert.match(docs[0].text,/街道[\s\S]*01  屋顶 · 5 秒[\s\S]*风吹树叶\n脚步声/)
  assert.match(docs[1].text,/自然光[\s\S]*白衣/)
  assert.equal(docs[3].links[0].canvasId,'there')
  assert.equal(docs[3].text,'海边')
})

test('a document-only sync retains feedback history, current status, links and unsaved pages',()=>{
  const {page}=scene()
  const d={key:'f',category:'feedback',title:'节奏',source:'导演',status:'pending',text:'停一秒',
    links:[{canvasId:'p1',nodeId:'shot',title:'Boat'}],at:'2027-01-01',batchId:'one',version:1}
  const local=readProduction({archive:{key:'film',batches:['one']},documents:[d]})
  const update={...d,status:'resolved',version:2,batchId:'two',text:'已延长'}
  const remote=readProduction({archive:{key:'film',batches:['one','two']},documents:[d,update]})
  const merged=mergeArchive(local,[page],remote,[])
  assert.deepEqual(merged.canvases,[page])
  const rows=documentIndex(merged.production.documents,[])
  assert.equal(rows.length,1)
  assert.deepEqual(rows[0].revisions,[d,update])
  for(const query of ['boat','导演','已处理','已延长'])assert.equal(matchesDocument(rows[0].current,query),true)
  assert.equal(mergeArchive(merged.production,[page],remote,[]),null)
})

test('grid groups images before videos, orders by take time and preserves the directory order',()=>{
  const files=[
    {kind:'video',at:'2026-02-01'},{kind:'image',at:'2026-05-01'},
    {kind:'image'},{kind:'video',at:'2026-01-01'},
    {kind:'audio',at:'2026-01-01'},{kind:'image',at:'2026-04-01'},
    {kind:'image',at:'invalid'}
  ]
  const original=files.slice()
  assert.deepEqual(gridFiles(files),[5,1,2,6,4,3,0].map(i=>original[i]))
  assert.deepEqual(files,original)
})

function scene(){
  const versions=[{url:'/media/a.mp4',tool:'Hig'},{url:'/media/b.mp4',tool:'Editor'}]
  const node={id:'shot',kind:'video',archiveKey:'s1',title:'Boat',versions,mediaUrl:versions[1].url}
  const page={id:'p1',name:'v1',nodes:[node],archiveBatch:'one'}
  const data=readProduction({archive:{key:'film',batches:['one']}})
  return {node,versions,page,data}
}

test('file views isolate live takes and approvals even for identical keys on different canvases',()=>{
  const {page,node}=scene()
  const pages=[page,{...page,id:'p2',name:'测试',testOnly:true},{id:'empty',nodes:[]}]
  const files=[{canvasId:'p1',nodeId:node.id,url:'/media/a.mp4'},{canvasId:'p2',nodeId:node.id,url:'/media/b.mp4'}]
  const live={...node,versions:[],mediaUrl:'/media/live.mp4'}
  const first=canvasLibrary(pages,'p1',[live],files)
  assert.deepEqual(first.items.map(i=>i.takes.map(t=>t.url)),[['/media/live.mp4']])
  assert.deepEqual(first.finals,[files[0]])
  const second=canvasLibrary(pages,'p2',[node],files)
  assert.equal(second.test,true)
  assert.deepEqual(second.items.map(i=>i.canvasId),['p2'])
  assert.deepEqual(second.finals,[files[1]])
  assert.deepEqual(canvasLibrary(pages,'empty',[],files),{items:[],finals:[],test:false})
  assert.equal(files.length,2)
})

test('approved version is independent of the active canvas take and a newer delivery',()=>{
  const {page,node,versions,data}=scene()
  const newer={...page,id:'p2',name:'v2',archiveBatch:'two'}
  const [a,b]=projectItems([page,newer],page.id,[node])
  const approved=approve(data,a,versions[0].url)
  assert.equal(approved.files[0].url,'/media/a.mp4')
  assert.equal(approved.files[0].tool,'Hig')
  assert.equal(node.mediaUrl,'/media/b.mp4')
  const replaced=approve(approved,b,versions[1].url)
  assert.equal(replaced.files.length,1)
  assert.equal(replaced.files[0].canvasId,'p2')
  assert.equal(replaced.files[0].version,2)
  assert.equal(approved.files[0].canvasId,'p1')
  assert.throws(()=>approve(approved,b,'/media/missing.mp4'))
})

test('reconnecting appends new pages and notes once, preserving unsaved edits and unrelated finals',()=>{
  const {page,node,versions,data}=scene()
  const item=projectItems([page],page.id,[node])[0]
  const notes=liveRecord(data,page.id,[node],{nodeIds:['shot'],userText:'Keep this one',reply:'Done'})
  const local=approve(notes,item,versions[0].url)
  local.files.push({...local.files[0],assetKey:'other',nodeId:'x'})
  const next={...page,id:'p2',archiveBatch:'two'}
  const delivery={...local.files[0],canvasId:'p2',url:'/media/c.mp4',batchId:'two'}
  const remote=readProduction({archive:{key:'film',batches:['one','two']},files:[delivery],
    entries:[{...notes.entries[0],id:'new',batchId:'two',text:'New delivery'}]})
  const edited={...page,name:'Unsaved title'}
  const merged=mergeArchive(local,[edited],remote,[page,next])
  assert.deepEqual(merged.canvases,[edited,next])
  assert.deepEqual(merged.production.entries.map(e=>e.text),['Keep this one','Done','New delivery'])
  assert.deepEqual(merged.production.files,[local.files[1],delivery])
  assert.equal(mergeArchive(merged.production,merged.canvases,remote,[page,next]),null)
  assert.throws(()=>liveRecord(data,page.id,[node],{nodeIds:['bad'],reply:'Unlinked'}))
})
