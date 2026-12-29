import {build} from '../web/node_modules/esbuild/lib/main.js'
import assert from 'node:assert/strict'
const {outputFiles}=await build({entryPoints:['web/src/store/studioStore.ts','web/src/store/liveEdit.ts'],bundle:true,write:false,platform:'node',format:'cjs',outdir:'runtime/test-mods'})
globalThis.localStorage=globalThis.sessionStorage={getItem:()=>null,setItem(){}}
globalThis.window={localStorage,sessionStorage,addEventListener(){},location:{},setTimeout:()=>0}
globalThis.document={addEventListener(){}}
const modules=outputFiles.map(f=>{const m={exports:{}};new Function('module',f.text)(m);return m.exports})
const store=modules[0].useStudioStore
const get=store.getState
const input={projectId:get().projectId,canvasId:get().activeCanvasId,revision:'test'}
const edit=operations=>modules[1].editLive(get,{...input,operations},'test')
const before=get()
const out=edit([{op:'create',kind:'text',x:10,y:20,alias:'a',text:'first'},{op:'create',kind:'image',x:480,y:20,alias:'b'},{op:'update',id:'a',text:'updated'},{op:'connect',source:'a',target:'b'}])
assert.equal(get().nodes.find(n=>n.id===out.aliases.a).text,'updated')
assert.equal(get().edges.length,before.edges.length+1)
assert.throws(()=>edit([{op:'update',id:out.aliases.a,text:'fail'},{op:'connect',source:'missing',target:'b'}]))
assert.equal(get().nodes.find(n=>n.id===out.aliases.a).text,'updated')
assert.throws(()=>modules[1].editLive(get,input,'new'))
get().undo()
assert.deepEqual(get().nodes,before.nodes)
assert.deepEqual(get().edges,before.edges)
// A -> B -> C -> D. Alt-drag keeps boundary edges, paste isolates the selection.
const chain = ['a','b','c','d'].map(id=>({id,kind:'image',title:id,x:0,y:0}))
chain[1].fixedInputs={a:{url:'pinned'}}
const wires = ['a','b','c'].map((id,i)=>({id,sourceId:id,targetId:chain[i+1].id,role:'ref_image'}))
store.setState({nodes:chain,edges:wires})
const pairs=()=>get().edges.slice(3).map(e=>[e.sourceId,e.targetId])
const [single]=get().duplicateNodes(['b'],{drag:true})
assert.deepEqual(pairs(),[['a',single],[single,'c']])
assert.equal(get().nodes.at(-1).fixedInputs.a.url,'pinned')
get().undo()
assert.deepEqual(get().edges,wires)
assert.deepEqual(get().nodes,chain)
const [b,c]=get().duplicateNodes(['b','c'],{drag:true})
assert.deepEqual(pairs(),[['a',b],[b,c],[c,'d']])
assert.equal(new Set(get().edges.map(e=>e.id)).size,6)
get().undo()
const [pb,pc]=get().duplicateNodes(['b','c'],{source:{nodes:chain,edges:wires}})
assert.deepEqual(pairs(),[[pb,pc]])
assert.deepEqual(get().nodes.at(-2).fixedInputs,{})
get().undo()
get().duplicateNodes(['b'],{source:{nodes:chain,edges:wires}})
assert.deepEqual(pairs(),[])
get().undo()
store.setState(before)
console.log('PASS')

import {liveBridge} from '../server/src/liveCanvas.js'
import {WebSocket,WebSocketServer} from '../server/node_modules/ws/wrapper.mjs'
import {once} from 'node:events'
const wss=new WebSocketServer({host:'127.0.0.1',port:0})
const request=liveBridge(wss)
await once(wss,'listening')
const url='127.0.0.1:'+wss.address().port
const client=new WebSocket('ws://'+url,{origin:'http://'+url})
await once(client,'open')
const peer=[...wss.clients][0]
async function allow(value){
  const sent=once(peer,'message')
  client.send(JSON.stringify({type:'mcp-permission',allow:value}))
  await sent
}
try{
  assert.throws(()=>request('hig_live_canvas',{}))
  await allow(true)
  client.on('message',raw=>{
    const msg=JSON.parse(raw)
    const data=msg.name==='hig_live_canvas'?input:modules[1].editLive(get,msg.args,'test')
    client.send(JSON.stringify({request:msg.request,type:'mcp-result',data}))
  })
  const version=await request('hig_live_canvas',{})
  const result=await request('hig_edit_canvas',{...version,operations:[{op:'create',kind:'image',x:0,y:0,title:'demo'}]})
  assert.equal(get().nodes.find(n=>n.id===result.created[0]).title,'demo')
  await allow(false)
  assert.throws(()=>request('hig_live_canvas',{}))
  console.log('WebSocket permissions + round trip PASS')
}finally{client.close();wss.close()}
