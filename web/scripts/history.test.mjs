// Run with node web/scripts/history.test.mjs after installing the web dependencies.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const result = await build({
  entryPoints:[fileURLToPath(new URL('../src/store/studioStore.ts',import.meta.url))],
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
console.log('Canvas edit history passed')
