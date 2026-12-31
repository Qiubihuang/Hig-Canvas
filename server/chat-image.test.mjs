import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import {randomUUID} from 'node:crypto'
import {saveThreadImage} from './src/chatImage.js'

test('ChatGPT imports one image from the current thread only',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'hig-thread-test-'))
 t.after(()=>fs.rm(root,{recursive:true,force:true}))
 const id=randomUUID()
 const dir=path.join(root,'generated_images',id)
 await fs.mkdir(dir,{recursive:true})
 await assert.rejects(saveThreadImage('../'+id,root,root))
 await assert.rejects(saveThreadImage(id,root,root))
 const file=path.join(dir,'test.png')
 await sharp({create:{width:23,height:12,channels:3,background:'white'}}).png().toFile(file)
 const {files:[image]}=await saveThreadImage(id,root,root)
 assert.equal(image.width,23)
 assert.equal(image.height,12)
 assert.match(image.url,/^\/media\/chatgpt-/)
 await fs.copyFile(file,path.join(dir,'other.png'))
 await assert.rejects(saveThreadImage(id,root,root))
})

// Replay CLI events without making any network requests or consuming quota.
test('queue passes reference images to Codex and records a ChatGPT asset without Hig',async t=>{
 const {QueueManager}=await import('./src/queueManager.js')
 const {default:cp}=await import('node:child_process')
 const {syncBuiltinESMExports}=await import('node:module')
 const {PassThrough}=await import('node:stream')
 const {EventEmitter}=await import('node:events')
 const {resolveCli}=await import('./src/agentClients.js')
 if(!resolveCli('codex'))return t.skip('requires CLI discovery')
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'hig-queue-test-'))
 const oldHome=process.env.CODEX_HOME
 const oldSpawn=cp.spawn
 const oldExec=cp.execFile
 t.after(async()=>{
   cp.spawn=oldSpawn
   cp.execFile=oldExec
   syncBuiltinESMExports()
   if(oldHome===undefined)delete process.env.CODEX_HOME
   else process.env.CODEX_HOME=oldHome
   await fs.rm(root,{recursive:true,force:true})
 })
 process.env.CODEX_HOME=root
 const id=randomUUID()
 const dir=path.join(root,'generated_images',id)
 await fs.mkdir(dir,{recursive:true})
 const file=path.join(dir,'result.png')
 await sharp({create:{width:12,height:13,channels:3,background:'black'}}).png().toFile(file)
 cp.execFile=Object.assign(()=>{throw Error('unexpected CLI call')},{
   [Symbol.for('nodejs.util.promisify.custom')]:async()=>({stdout:'Logged in using ChatGPT',stderr:''})
 })
 let calls=0
 cp.spawn=(_exe,args,options)=>{
   calls++
   assert.ok(args.includes('--image'))
   assert.equal(options.env.OPENAI_API_KEY,undefined)
   const child=Object.assign(new EventEmitter(),{stdout:new PassThrough(),stdin:new PassThrough()})
   child.stdin.on('data',data=>{
     assert.match(String(data),/reference test/)
     child.stdout.end([{type:'thread.started',thread_id:id},{type:'item.completed',item:{tool:'image_generation'}}].map(e=>JSON.stringify(e)).join('\n')+'\n')
     setImmediate(()=>child.emit('close',0))
   })
   return child
 }
 syncBuiltinESMExports()
 const store={dataDir:root,mediaDir:root,addAsset:a=>a}
 const q=new QueueManager({assetStore:store,comfyBridge:{media:()=>file},broadcast:()=>{}})
 q.paused=true
 q.enqueue({imageProvider:'chatgpt',kind:'image',refImageUrls:['/media/test.png'],prompt:'reference test'})
 q.paused=false
 await q.pump()
 assert.equal(q.jobs[0].status,'completed',q.jobs[0].error)
 assert.equal(q.jobs[0].result.asset.source,'ChatGPT')
 assert.equal(calls,1)
})
