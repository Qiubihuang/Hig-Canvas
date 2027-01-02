import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import sharp from 'sharp'
import {Higgsfield} from './src/higgsfield.js'
import {QueueManager} from './src/queueManager.js'
import {AssetStore} from './src/assetStore.js'
test('offline cloud queue, save, resume and reference validation',async t=>{
 const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'hf-test-'))
 const store=new AssetStore(dataDir,{indexed:true})
 const assets=store.db.assets,calls=[]
 const hf=new Higgsfield(store)
 const png=await sharp({create:{width:28,height:30,channels:3,background:'red'}}).png().toBuffer()
 const old=global.fetch
 t.after(()=>{global.fetch=old;store.vault.close();fs.rmSync(dataDir,{recursive:true,force:true})})
 global.fetch=async url=>{assert.equal(url,'https://example.invalid/test');return new Response(png,{headers:{'content-type':'image/png'}})}
 hf.run=async args=>{if(args[0]==='model')return JSON.parse(fs.readFileSync(new URL('../config/'+args[2]+'.json',import.meta.url)));calls.push(args);return args[1]==='create'?['job-123']:{result_url:'https://example.invalid/test'}}
 const spec={nodeId:'node-test',kind:'image',title:'test',prompt:'测试 "a" & b',modelPreset:'nano_banana_pro',aspect:'1:1',resolution:'1K'}
 const q=new QueueManager({assetStore:store,comfyBridge:hf,broadcast:()=>{}})
 q.enqueue(spec)
 for(let n=0;n<100&&q.running;n++)await new Promise(r=>setTimeout(r,10))
 assert.equal(q.jobs[0].status,'completed',q.jobs[0].error)
 assert.equal(assets[0].resolution,'28×30')
 assert.equal(calls[0][calls[0].indexOf('--prompt')+1],spec.prompt)
 assert.equal(q.jobs[0].result.url,assets[0].url)
 const original=store.resolveMediaPath(assets[0].url)
 assert.equal(path.relative(store.mediaDir,original).split(path.sep)[0],'managed')
 assert.deepEqual(fs.readFileSync(original),png)
 await hf.queueAndWait(hf.compile(spec).prompt,{resumeId:'job-123'})
 assert.equal(calls.filter(c=>c[1]==='create').length,1)
 assert.throws(()=>hf.compile({...spec,refImageUrls:['C:/file.jpg']}))
 assert.throws(()=>hf.compile({...spec,mode:'upscale_seedvr2'}))
 const video=hf.compile({kind:'video',modelPreset:'kling3_0',firstFrameUrl:assets[0].url,prompt:'pan',duration:5})
 assert.ok((await hf.parameters(video.prompt)).includes(store.resolveMediaPath(assets[0].url)))
})
