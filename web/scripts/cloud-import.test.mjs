import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
import {setImmediate} from 'node:timers/promises'

const code=await build({
  stdin:{contents:"export {useStudioStore} from './store/studioStore'; export {placeCloudAsset,placeCloudBatch,CloudSelection,favoriteState,cacheCloudAsset,loadHdPreview} from './components/CloudAssets'",
    resolveDir:fileURLToPath(new URL('../src/',import.meta.url))},
  bundle:true,write:false,platform:'node',format:'cjs'
})
const mod={exports:{}}
const pending=[]
const fetch=()=>new Promise(resolve=>pending.push(resolve))
const storage={getItem:key=>({'hig.sidebarPinned':'1','hig.pinnedTab':'assets'})[key]??null,setItem(){}}
const fakeWindow={innerWidth:1200,innerHeight:800,dispatchEvent(){},addEventListener(){}}
new Function('module','exports','require','localStorage','window','fetch','sessionStorage',code.outputFiles[0].text)(
  mod,mod.exports,createRequire(import.meta.url),storage,fakeWindow,fetch,storage)
const {useStudioStore:store,placeCloudAsset,favoriteState}=mod.exports
assert.equal(favoriteState().filled,false)
assert.equal(favoriteState({local:false,webLiked:false,remote:false}).filled,false)
for(const flags of [{local:true},{remote:true},{webLiked:true,local:false},{local:true,webLiked:true}]){
  assert.equal(favoriteState(flags).filled,true)
}
assert.match(favoriteState({local:true,webLiked:true}).action,/取消喜爱/)
const get=store.getState
assert.equal(get().activeSidebarTab,'assets')
store.setState({nodes:[],edges:[],groups:[],refreshAssets:async()=>{}})
const row={id:'one',type:'image',name:'Test',model:'gpt_image_2_6',prompt:'before',aspect:'16:9'}
const previews=new Map()
fakeWindow.caches={open:async()=>({
  match:async key=>previews.get(key)?.clone(),keys:()=>[...previews.keys()],
  put:(key,value)=>previews.set(key,value),delete:key=>previews.delete(key)
})}
const hd=()=>mod.exports.loadHdPreview('https://images.higgs.ai/?test')
const firstPreview=hd()
assert.equal(hd(),firstPreview)
await setImmediate()
pending.shift()(new Response('preview',{headers:{'content-type':'image/webp'}}))
assert.equal((await firstPreview).size,7)
assert.equal((await hd()).size,7)
const thumb=()=>mod.exports.loadHdPreview('https://cdn.higgsfield.ai/min.webp',true)
const firstThumb=thumb()
assert.equal(firstThumb,thumb())
await setImmediate()
pending.shift()(new Response('thumb',{headers:{'content-type':'image/webp'}}))
assert.equal((await firstThumb).size,5)
await setImmediate()
assert.equal((await thumb()).size,5)
assert.equal(pending.length,0)
assert.equal(get().nodes.length,0)
const insert=(data=row)=>placeCloudAsset(data.type,data.id,undefined,data)
for(const type of ['image','video']){
  const reference='/media/hf-job-12345678-1234-1234-1234-123456789abc.'+(type==='image'?'webp':'mp4')
  insert({...row,type,reference})
  assert.equal(get().nodes.at(-1).mediaUrl,reference)
  assert.equal(get().nodes.at(-1).cloudImport,undefined)
  assert.equal(get().nodes.at(-1).status,'completed')
  assert.equal(pending.length,1)
  const node=get().nodes.at(-1)
  get().updateNode(node.id,{prompt:'edited during download'})
  const url='/media/offline.'+(type==='image'?'png':'mp4')
  pending.shift()(Response.json({url}))
  await setImmediate()
  assert.equal(get().nodes.at(-1).mediaUrl,url)
  assert.equal(get().nodes.at(-1).prompt,'edited during download')
}
store.setState({nodes:[]})
async function finish(ok=true){
  assert.equal(pending.length,1)
  pending.shift()(Response.json(ok?{url:'/media/one.png',resolution:'640×360',prompt:'before'}:{error:'失败'},{status:ok?200:400}))
  await setImmediate()
}

const preview=mod.exports.cacheCloudAsset('image',row.id)
assert.equal(get().nodes.length,0)
assert.equal(preview,mod.exports.cacheCloudAsset('image',row.id))
insert()
const first=get().nodes[0]
assert.equal(first.prompt,'before')
assert.equal(first.cloudImport.id,'one')
get().updateNode(first.id,{prompt:'edited',x:999})
await finish()
assert.equal((await preview).url,'/media/one.png')
assert.equal(get().nodes[0].prompt,'edited')
assert.equal(get().nodes[0].x,999)
assert.equal(get().nodes[0].mediaUrl,'/media/one.png')
assert.equal(get().nodes[0].cloudImport,undefined)
insert()
store.setState({nodes:[]})
await finish()
assert.equal(get().nodes.length,0)
insert({...row,type:'video'})
const old=get().activeCanvasId
store.setState({canvases:[{id:old,nodes:get().nodes}],activeCanvasId:'other',nodes:[]})
await finish()
assert.equal(get().nodes.length,0)
assert.equal(get().canvases[0].nodes[0].status,'completed')
insert()
await finish(false)
assert.ok(get().nodes[0].cloudImport.error)
const pins=[{label:'参考图 1',url:'/media/a.png',role:'ref'}]
insert({...row,saved:true,preview:'/media/local.png',pins})
assert.deepEqual(get().nodes.at(-1).pinnedRefUrls,pins)
assert.equal(get().nodes.at(-1).imageMode,'edit')
assert.equal(pending.length,0)
assert.equal(get().nodes.at(-1).mediaUrl,'/media/local.png')
const {placeCloudBatch,CloudSelection}=mod.exports
const batch=[1,2,3,4].map(i=>({...row,id:'asset'+i,reference:'/media/hf-job-12345678-1234-1234-1234-123456789ab'+i+'.webp'}))
const selected=new CloudSelection()
const changes=[]
batch.forEach(row=>selected.subscribe(row.id,()=>changes.push(row.id)))
selected.change('asset3',true)
selected.change('asset1',true)
selected.change('asset1',true)
selected.change('asset2',false)
assert.deepEqual(selected.items(batch),[batch[0],batch[2]])
assert.deepEqual(changes,['asset3','asset1'])
selected.change('asset1',false)
assert.deepEqual(selected.items(batch),[batch[2]])
selected.retain([batch[1]])
assert.equal(selected.count(),0)
selected.change('asset2',true)
selected.clear()
assert.equal(selected.count(),0)
selected.select(batch,'asset4',true,false,'asset2')
assert.deepEqual(selected.items(batch),batch.slice(1))
changes.length=0
selected.select(batch,'asset3',true,false)
assert.deepEqual(changes,['asset4'])
selected.select(batch,'asset1',true,false)
assert.deepEqual(selected.items(batch),batch.slice(0,2))
selected.select(batch,'asset2',false,true)
assert.deepEqual(selected.items(batch),[batch[0]])
selected.select(batch,'asset4',false,true)
assert.deepEqual(selected.items(batch),[batch[0],batch[3]])
selected.select(batch,'asset3',true,true)
assert.deepEqual(selected.items(batch),[batch[0],batch[2],batch[3]])
selected.clear()
selected.select(batch,'asset3',false,true,'asset1')
assert.deepEqual(selected.items(batch),[batch[0],batch[2]])
let refreshes=0
store.setState({nodes:[],historyPast:[],historyFuture:[],refreshAssets:async()=>{refreshes++}})
let nodeUpdates=0
const stop=store.subscribe((state,prev)=>{if(state.nodes!==prev.nodes)nodeUpdates++})
placeCloudBatch(batch,{x:140,y:110})
stop()
assert.equal(nodeUpdates,1)
assert.equal(get().nodes.length,4)
assert.equal(get().selectedNodeIds.length,4)
assert.equal(get().historyPast.length,1)
assert.ok(get().nodes[1].x>=get().nodes[0].width)
assert.ok(get().nodes[2].y>=get().nodes[0].height)
for(let i=0;i<4;i++){
  assert.equal(pending.length,1)
  pending.shift()(i===1?Response.json({error:'offline'},{status:503}):Response.json({url:'/media/'+i+'.png'}))
  await setImmediate()
  assert.equal(get().nodes[i].mediaUrl,i===1?batch[i].reference:'/media/'+i+'.png')
}
assert.equal(pending.length,0)
assert.equal(refreshes,1)
get().undo()
assert.equal(get().nodes.length,0)
get().redo()
assert.equal(get().nodes.length,4)
console.log('Cloud node import lifecycle passed')
const localRows=['image','video','audio'].map(type=>{
  const asset={id:'local-'+type,type,name:type,url:'/media/'+type,duration:8,prompt:'test'}
  return {...asset,asset,preview:asset.url,saved:true}
})
const localNodes=placeCloudBatch(localRows,{x:500,y:500})
assert.equal(localNodes[0].mediaUrl,'/media/image')
assert.equal(localNodes[1].mediaUrl,'/media/video')
assert.equal(localNodes[2].audioData.url,'/media/audio')
assert.equal(localNodes[2].audioData.duration,8)
assert.equal(pending.length,0)
get().undo()
assert.equal(get().nodes.length,4)
console.log('Local mixed media insertion and undo passed')
