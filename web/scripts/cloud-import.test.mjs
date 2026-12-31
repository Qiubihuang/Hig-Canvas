import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
import {setImmediate} from 'node:timers/promises'

const code=await build({
  stdin:{contents:"export {useStudioStore} from './store/studioStore'; export {placeCloudAsset,favoriteState,cacheCloudAsset,loadHdPreview} from './components/CloudAssets'",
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
assert.match(favoriteState({local:true,webLiked:true}).action,/保留官网/)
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
insert({...row,saved:true,preview:'/media/local.png'})
assert.equal(pending.length,0)
assert.equal(get().nodes.at(-1).mediaUrl,'/media/local.png')
console.log('Cloud node import lifecycle passed')
