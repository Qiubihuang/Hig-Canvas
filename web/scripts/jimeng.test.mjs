import test from 'node:test'
import assert from 'node:assert/strict'
import {convert,matchFiles,batchKey} from '../src/jimeng-map.js'
const data={format:'dreamina-octo-canvas',formatVersion:4,source:{projectId:'demo'},objects:[
  {kind:'group',sourceObjectId:'group',fields:{name:'首帧分镜图'},relativeGeometry:{x:80,y:100}},
  {kind:'image',sourceObjectId:'img',sourceParentObjectId:'group',fields:{title:'01 首帧'},relativeGeometry:{x:10,y:15}},
  {kind:'video',sourceObjectId:'vid',fields:{title:'镜头',generationDraft:{parts:[{text:'草稿'}],contentSettings:{modelName:'sample'}}},relativeGeometry:{x:800,y:130}}
],edges:[{kind:'reference',sourceObjectId:'img',targetObjectId:'vid'}]}
test('group offsets, actual edges and unverified draft fields',()=>{
  const [img,vid]=convert(data)
  assert.deepEqual([img.folder,img.x,img.y],['首帧分镜图',190,215])
  assert.deepEqual(vid.inputs,['img'])
  assert.equal(vid.prompt,'草稿')
  assert.match(vid.description,/sample/)
  assert.equal(vid.modelPreset,undefined)
  assert.equal(vid.finalVersion,undefined)
  assert.throws(()=>convert({...data,objects:data.objects.slice(0,2)}),/连线/)
})
test('ambiguous matches and incompatible kinds require manual mapping',()=>{
  const nodes=convert(data),file={name:'01 首帧.png',kind:'image'}
  assert.deepEqual(matchFiles(nodes,[file,{name:'镜头.png',kind:'image'}]),[file,null])
  assert.deepEqual(matchFiles(nodes,[file,{...file}]),[null,null])
})
test('same batch under reordering, new batch on replacement',async()=>{
  const nodes=convert(data),id=await batchKey(nodes,['a','b'])
  assert.equal(id,await batchKey([...nodes].reverse(),['b','a']))
  assert.notEqual(id,await batchKey(nodes,['a','c']))
  assert.notEqual(id,await batchKey(nodes,[]))
})
