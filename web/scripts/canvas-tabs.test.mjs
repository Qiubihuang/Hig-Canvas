import assert from 'node:assert/strict'
import test from 'node:test'
import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'

const {outputFiles}=await build({
  entryPoints:[fileURLToPath(new URL('../src/components/canvasTabOrder.ts',import.meta.url))],
  bundle:true,write:false,platform:'node',format:'esm'
})
const {moveCanvas,dropIndex}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))

test('tab moves reorder one project array without losing closed canvases, nodes or later deliveries',()=>{
  const pages=['a','hidden','b','c','d'].map(id=>({id,nodes:[{id:'n'+id}]}))
  const ids=items=>items.map(p=>p.id)
  const moved=moveCanvas(pages,'a','c')
  assert.deepEqual(ids(moved),['hidden','b','c','a','d'])
  assert.deepEqual(ids(moved.filter(p=>p.id!=='hidden')),['b','c','a','d'])
  assert.deepEqual(ids(pages),['a','hidden','b','c','d'])
  assert.equal(moved[3],pages[0])
  assert.equal(moved[4],pages[4])
  assert.deepEqual(ids(moveCanvas(moved,'a','hidden')),ids(pages))
  assert.equal(moveCanvas(pages,'a','a'),pages)
  assert.equal(moveCanvas(pages,'a','removed'),pages)
  assert.equal(moveCanvas(pages,'removed','b'),pages)
})

test('drag threshold uses the midpoint of each actual tab or list row',()=>{
  const tabs=[{start:30,size:68},{start:101,size:152},{start:256,size:80}]
  assert.equal(dropIndex(tabs,0,176),0)
  assert.equal(dropIndex(tabs,0,178),1)
  assert.equal(dropIndex(tabs,0,340),2)
  assert.equal(dropIndex(tabs,2,168),1)
  assert.equal(dropIndex(tabs,2,5),0)
  assert.equal(dropIndex(tabs,1,105),1)
  const rows=[0,1,2,3].map(i=>({start:42+i*34,size:32}))
  assert.equal(dropIndex(rows,3,50),0)
  assert.equal(dropIndex(rows,0,118),1)
})
