// Run with node web/scripts/history.test.mjs after installing the web dependencies.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const result = await build({
  stdin:{contents:"export * from './store/studioStore'; export {groupDragIds} from './groupLayout'; export {api} from './services/api'",
    resolveDir:fileURLToPath(new URL('../src/',import.meta.url))},
  bundle:true,write:false,platform:'node',format:'cjs'
})
const mod={exports:{}}
new Function('module','exports','require','localStorage',result.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url),{getItem:()=>null})
const store=mod.exports.useStudioStore
const state=store.getState
store.setState({nodes:[{id:'n',kind:'text',text:''}],edges:[],groups:[],historyPast:[],historyFuture:[]})
const node=()=>state().nodes[0]
const edit=patch=>state().updateNode('n',patch)
edit({text:'a'})
edit({text:'ab'})
edit({text:'abc'})
assert.equal(state().historyPast.length,1)
edit({title:'new'})
edit({status:'completed',mediaUrl:'result'})
state().undo()
assert.equal(node().title,undefined)
state().undo()
assert.equal(node().text,'')
assert.equal(node().mediaUrl,'result')
state().redo()
assert.equal(node().text,'abc')
edit({text:'changed'})
assert.equal(state().historyFuture.length,0)
state().batchEdit(()=>{edit({title:'one'});edit({prompt:'two'})})
state().undo()
assert.equal(node().title,undefined)
assert.equal(node().prompt,undefined)
state().redo()
assert.equal(node().title,'one')
assert.equal(node().prompt,'two')

store.setState({nodes:[
  {id:'s',kind:'script',scriptData:{shots:[{id:'a',h3Prompt:'before'}]}},
  {id:'n',kind:'video',prompt:'before',shotLink:{script:'s',shot:'a'}}
],historyPast:[],historyFuture:[]})
edit({prompt:'after'})
for(const [action,expected] of [['undo','before'],['redo','after']]){
  state()[action]()
  assert.equal(node().scriptData.shots[0].h3Prompt,expected)
  assert.equal(state().nodes[1].prompt,expected)
}
const cards=['a','b','c','d','e'].map((id,i)=>({id,x:i*700,y:80,width:320,height:180,kind:'image'}))
const frames=[{id:'one',nodeIds:['a','b'],padding:[10,20,10,10]},{id:'two',nodeIds:['c','d']}]
const selection=['a','b','c','d']
store.setState({nodes:cards,groups:frames,edges:[],selectedNodeIds:selection,historyPast:[],historyFuture:[]})
const drag=mod.exports.groupDragIds
const ids=drag(cards.slice(2,4),new Set(selection),selection)
assert.deepEqual(drag(cards.slice(2,4),new Set(['a','c']),['a','c']),['c','d'])
state().pushHistory()
state().moveNodes(ids,18,-9)
assert.deepEqual(state().nodes.map(n=>[n.x,n.y]),cards.map((n,i)=>i<4?[n.x+18,71]:[n.x,80]))
state().undo()
assert.deepEqual(state().nodes,cards)
const beforeView={zoom:.65,panX:-404,panY:33}
const fittedView={zoom:.3,panX:82,panY:140}
const view=()=>({zoom:state().zoom,panX:state().panX,panY:state().panY})
store.setState(beforeView)
state().autoLayout()
store.setState(fittedView)
assert.equal(state().groups[0].layout,'grid')
assert.equal(state().groups[0].padding,undefined)
assert.deepEqual(state().selectedNodeIds,selection)
state().undo()
assert.deepEqual(state().nodes,cards)
assert.deepEqual(state().groups,frames)
assert.deepEqual(view(),beforeView)
state().redo()
assert.deepEqual(view(),fittedView)
assert.equal(state().groups[0].layout,'grid')
const images=[[260,305],[260,0],[0,300],[0,10]].map(([x,y],i)=>({
  id:'img'+i,kind:'image',width:200,height:230,x,y,groupId:'g',mediaUrl:'/media/'+i+'.png'
}))
const imageIds=images.map(n=>n.id)
for(const kind of ['image','video']){
  store.setState({nodes:images,edges:[],groups:[{id:'g',nodeIds:imageIds,collapsed:kind==='video'}],selectedNodeIds:imageIds,historyPast:[],historyFuture:[]})
  const output=state().addDownstream(kind,600,90,[...imageIds,'img1','gone'])
  assert.equal(state().nodes.length,5)
  assert.deepEqual(state().edges.map(e=>e.sourceId),['img3','img1','img2','img0'])
  assert.ok(state().edges.every((e,i)=>e.targetId===output.id&&e.role==='ref_image'&&e.label==='<Picture '+(i+1)+'>'))
  assert.equal(state().historyPast.length,1)
  state().undo()
  assert.equal(state().nodes.length,4)
  assert.equal(state().edges.length,0)
  state().redo()
  assert.equal(state().edges.length,4)
  let payload
  store.setState({ensureComfyConnected:async()=>true})
  mod.exports.api.generateChain=async steps=>{payload=steps;return {jobs:[]}}
  await state().runSelectedChain([output.id])
  assert.deepEqual(payload[0].refImageUrls,[3,1,2,0].map(i=>'/media/'+i+'.png'))
}
store.setState({nodes:[...images,{id:'sound',kind:'audio'}],edges:[]})
assert.equal(state().addDownstream('image',600,0,['sound']),undefined)
state().addDownstream('image',600,0,['sound','img0','img1'])
assert.equal(state().edges.length,2)
const oldImage={...images[3],groupId:null,title:'A',prompt:'original',modelPreset:'first',status:'completed'}
const oldVideo={...images[1],groupId:null,title:'B',kind:'video',prompt:'film',status:'completed'}
const wires=[{id:'in',sourceId:'img2',targetId:oldImage.id,role:'ref_image'},
  {id:'out',sourceId:oldImage.id,targetId:oldVideo.id,role:'first_frame'}]
const find=id=>state().nodes.find(n=>n.id===id)
store.setState({nodes:[oldImage,oldVideo,images[2]],edges:wires,groups:[],historyPast:[],historyFuture:[]})
state().updateNode(oldImage.id,{prompt:'draft',modelPreset:'next',aspect:'9:16'})
let chain
mod.exports.api.generateChain=async steps=>{chain=steps;return {jobs:[]}}
await state().runSelectedChain([oldImage.id,oldVideo.id])
assert.equal(state().nodes.length,5)
const [photo,movie]=chain.map(step=>find(step.nodeId))
assert.equal(photo.prompt,'draft')
assert.equal(photo.modelPreset,'next')
assert.equal(photo.mediaUrl,undefined)
assert.equal(photo.x,oldImage.x)
assert.ok(photo.y>images[2].y+images[2].height)
assert.ok(movie.x>oldVideo.x+oldVideo.width)
assert.deepEqual(chain[1].dependsOnNodeIds,[photo.id])
assert.equal(chain[1].chainInputs[0].id,photo.id)
assert.equal(find(oldImage.id).prompt,'original')
assert.equal(find(oldImage.id).modelPreset,'first')
assert.equal(find(oldImage.id).aspect,undefined)
assert.equal(find(oldVideo.id).mediaUrl,oldVideo.mediaUrl)
assert.deepEqual(state().edges.filter(e=>e.id==='in'||e.id==='out'),wires)
assert.ok(state().edges.some(e=>e.sourceId===photo.id&&e.targetId===movie.id))
assert.ok(state().edges.some(e=>e.sourceId==='img2'&&e.targetId===photo.id))
state().undo()
assert.equal(state().nodes.length,3)
const batch=state().prepareGeneration([{...chain[0],nodeId:oldImage.id}],3)
assert.equal(new Set(batch.map(t=>t.nodeId)).size,3)
assert.ok(batch.every(t=>t.nodeId!==oldImage.id&&find(t.nodeId).generation.request.seed===t.seed))
assert.equal(state().edges.filter(e=>e.sourceId==='img2').length,4)
store.setState({nodes:[oldImage],edges:[],assets:[],groups:[]})
const work='/media/ps-'+'a'.repeat(32)+'-'+'0'.repeat(16)+'.png'
state().openImageEdit(oldImage.id,oldImage.mediaUrl,work)
assert.equal(state().nodes.length,2)
const post=state().nodes[1]
assert.equal(post.modelPreset,'')
assert.equal(post.sourceMediaUrl,oldImage.mediaUrl)
assert.deepEqual(find(oldImage.id),oldImage)
state().openImageEdit(oldImage.id,oldImage.mediaUrl,work)
state().openImageEdit(post.id,work,work)
assert.equal(state().nodes.length,2)
store.setState({nodes:[{...oldImage,modelPreset:''}]})
state().openImageEdit(oldImage.id,oldImage.mediaUrl,work)
assert.equal(state().nodes.length,1)
assert.equal(find(oldImage.id).mediaUrl,work)
const local=state().addNode('image',0,0,{title:'标注',mediaUrl:'/media/mark.png'})
assert.equal(local.modelPreset,'')
store.setState({assets:[{url:local.mediaUrl,source:'upload'}]})
state().updateNode(local.id,{modelPreset:'explicit'})
const priorSize=state().nodes.length
state().openImageEdit(local.id,local.mediaUrl,work.replace('aaaa','bbbb'))
assert.equal(state().nodes.length,priorSize+1)
assert.equal(state().nodes.at(-1).modelPreset,'')
console.log('Canvas edit history passed')
