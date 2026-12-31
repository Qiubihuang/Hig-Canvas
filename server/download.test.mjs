import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import express from 'express'
import sharp from 'sharp'
import {CloudAssets} from './src/cloudAssets.js'
import {studioTools} from './src/studioTools.js'

for(const custom of [false,true])test('Original download: '+(custom?'custom directory':'browser')+' reuses originals and caches misses',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'hig-download-'))
 const app=express()
 app.use(express.json())
 const bytes=await sharp({create:{width:32,height:16,channels:3,background:'red'}}).png().toBuffer()
 const id=randomUUID(),videoId=randomUUID()
 const assets=[{type:'video',hfJobId:videoId,url:'/media/test.mp4'}]
 const store={dataDir:root,mediaDir:path.join(root,'media'),listAssets:()=>assets,currentProjectId:()=>1,
   resolveMediaPath:url=>path.join(root,url),addAsset:a=>{assets.push(a);return a}}
 if(custom)await fs.writeFile(path.join(root,'locations.json'),JSON.stringify({downloads:root}))
 let downloads=0,online=true
 const bridge={mediaReuse:{active:0,scope(){if(!online)throw Error('offline');return 'workspace'}}}
 bridge.cloudAssets=new CloudAssets(bridge,store,{jobs:[]},async()=>{downloads++;return new Response(bytes)})
 bridge.cloudAssets.cache.set('workspaceimage',{items:[{type:'image',id,url:'https://test.cloudfront.net/file.png'}]})
 studioTools(app,store,bridge,{})
 await fs.writeFile(path.join(store.mediaDir,'test.mp4'),'local video')
 const server=app.listen(0,'127.0.0.1')
 await new Promise(r=>server.once('listening',r))
 t.after(async()=>{server.close();await fs.rm(root,{recursive:true,force:true})})
 const base='http://127.0.0.1:'+server.address().port
 async function download(url,name){
   const r=await fetch(base+'/api/local-download',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url,name})})
   const data=await r.json()
   assert.equal(r.status,200,data.error)
   return custom?fs.readFile(data.dest):Buffer.from(await (await fetch(base+data.url)).arrayBuffer())
 }
 const ref='/media/hf-job-'+id+'.webp'
 assert.deepEqual(await download(ref,'test.webp'),bytes)
 online=false
 assert.deepEqual(await download(ref,'test.webp'),bytes)
 assert.deepEqual(await download(assets[1].url,'test.png'),bytes)
 assert.equal((await download('/media/hf-job-'+videoId+'.mp4','video.mp4')).toString(),'local video')
 assert.equal(downloads,1)
 if(custom)assert.deepEqual(await fs.readFile(path.join(root,'test (2).png')),bytes)
})
