import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {exchange,runDoubao,cancelDoubao,doubaoPreview} from './src/doubao.js'
import {QueueManager} from './src/queueManager.js'

test('Doubao queues a reference, scopes access, saves the selected image without calling Hig',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'hig-doubao-test-'))
 t.after(()=>fs.rm(root,{recursive:true,force:true}))
 const file=path.join(root,'test.png')
 await sharp({create:{width:240,height:300,channels:3,background:'blue'}}).png().toFile(file)
 const store={dataDir:root,mediaDir:root,addAsset:a=>a}
 const q=new QueueManager({assetStore:store,comfyBridge:{media:()=>file},broadcast:()=>{}})
 const client=randomUUID()
 q.paused=true
 q.enqueue({imageProvider:'doubao',doubaoClient:client,kind:'image',refImageUrls:['/media/test.png'],prompt:'reference test',aspect:'4:5'})
 q.paused=false
 const done=q.pump()
 t.after(()=>cancelDoubao(q.jobs[0].id))
 let token
 for(let i=0;i<100&&!token;i++){
   await wait(20)
   token=(await exchange({op:'poll',client})).token
 }
 assert.ok(token,q.jobs[0].error)
 assert.deepEqual(await exchange({op:'poll',client}),{})
 await assert.rejects(exchange({op:'read',client:'other',token}))
 const {prompt,refs}=await exchange({op:'read',client,token})
 assert.match(prompt,/4:5.*\nreference test/)
 assert.equal(refs.length,1)
 assert.equal((await exchange({op:'reserve',client,token})).ok,true)
 await assert.rejects(exchange({op:'reserve',client,token}),/不会重复/)
 assert.equal((await exchange({op:'read',client,token})).sent,true)
 await exchange({op:'stage',client,token,stage:'generating',hidden:true})
 assert.match(q.jobs[0].message,/正在生成图片/)
 await exchange({op:'stage',client,token,stage:'cardReady',hidden:true})
 assert.match(q.jobs[0].message,/加载预览/)
 const thumb='https://p5-flow-imagex-sign.byteimg.com/thumb.png'
 await exchange({op:'stage',client,token,stage:'preview',sourceUrl:thumb})
 assert.equal(doubaoPreview(q.jobs[0].id),thumb)
 assert.equal(q.jobs[0].progress,72)
 assert.equal(doubaoPreview('another-task'),undefined)
 await exchange({op:'stage',client,token,stage:'finished',hidden:true})
 await exchange({op:'stage',client,token,stage:'reply',hidden:true})
 assert.match(q.jobs[0].message,/已完成图片生成/)
 await assert.rejects(exchange({op:'result',client,token,image:'broken'}))
 const original=await sharp(file).withMetadata().png().toBuffer()
 const sourceUrl='https://p5-flow-imagex-sign.byteimg.com/abc.png?x=1'
 await exchange({op:'result',client,token,image:original.toString('base64'),sourceUrl})
 await done
 assert.equal(q.jobs[0].status,'completed',q.jobs[0].error)
 assert.equal(doubaoPreview(q.jobs[0].id),undefined)
 assert.equal(q.jobs[0].result.asset.source,'豆包网页版')
 assert.equal(q.jobs[0].result.asset.doubaoImageUrl,sourceUrl)
 const next=runDoubao('reuse',{doubaoClient:client,prompt:'edit',refImageUrls:[q.jobs[0].result.url]},
   {media:()=>{throw Error('must not open the local image')}},{listAssets:()=>[q.jobs[0].result.asset]}).catch(e=>e)
 const claimed=await exchange({op:'poll',client})
 const data=await exchange({op:'read',client,token:claimed.token,canReuse:true})
 assert.equal(data.referenceUrl,sourceUrl)
 assert.deepEqual(data.refs,[])
 cancelDoubao('reuse')
 await next
 assert.match(q.jobs[0].result.url,/^\/media\/doubao-/)
 assert.deepEqual(await fs.readFile(path.join(root,path.basename(q.jobs[0].result.url))),original)
 await assert.rejects(exchange({op:'read',client,token}))
})

test('a safety refusal fails one job, releases the queue and rejects stale reports',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'hig-doubao-fail-'))
 t.after(()=>fs.rm(root,{recursive:true,force:true}))
 const client=randomUUID()
 const q=new QueueManager({assetStore:{dataDir:root,mediaDir:root},comfyBridge:{},broadcast:()=>{}})
 q.paused=true
 for(const prompt of ['first','second'])q.enqueue({kind:'image',imageProvider:'doubao',doubaoClient:client,prompt})
 q.paused=false
 const done=q.pump()
 t.after(()=>q.jobs.forEach(j=>cancelDoubao(j.id)))
 const claim=async()=>{
   for(let n=0;n<100;n++){
     const {token}=await exchange({op:'poll',client})
     if(token)return token
     await wait(10)
   }
   assert.fail('queue did not advance')
 }
 const token=await claim()
 const refusal={op:'fail',client,token,stage:'safety',reply:'触发内容安全限制。可以调整画面。'}
 await assert.rejects(exchange(refusal),/未发送/)
 await exchange({op:'reserve',client,token})
 await exchange(refusal)
 await done
 assert.equal(q.jobs[0].status,'failed')
 assert.match(q.jobs[0].error,/未出图\s+触发内容安全限制。可以调整画面。/)
 assert.ok(!q.jobs[0].result)
 const next=await claim()
 assert.notEqual(token,next)
 await assert.rejects(exchange(refusal),/任务已结束/)
 assert.equal((await exchange({op:'read',client,token:next})).sent,false)
 await exchange({op:'cancel',client,token:next})
 while(q.running)await wait(5)
})

test('The unified extension owns the bridge, with the original signing key',async t=>{
 const {createHash}=await import('node:crypto')
 const manifest=JSON.parse(await fs.readFile(new URL('../extension/hig-likes/manifest.json',import.meta.url)))
 const id=createHash('sha256').update(Buffer.from(manifest.key,'base64')).digest('hex').slice(0,32).replace(/./g,c=>String.fromCharCode(97+parseInt(c,16)))
 const {registerDoubao}=await import('./src/doubao.js')
 const express=(await import('express')).default
 const app=express()
 registerDoubao(app,express,()=>false)
 const server=app.listen(0,'127.0.0.1')
 await new Promise(resolve=>server.once('listening',resolve))
 t.after(()=>server.close())
 const {request}=await import('node:http')
 const post=origin=>new Promise((resolve,reject)=>{
   const req=request({hostname:'127.0.0.1',port:server.address().port,path:'/api/doubao/bridge',method:'POST',
    headers:{Host:'127.0.0.1:3196',Origin:origin,'Content-Type':'application/json','X-Hig-Bridge':'1'}},r=>{r.resume();resolve(r.statusCode)})
   req.on('error',reject)
   req.end(JSON.stringify({op:'poll',client:randomUUID()}))
 })
 assert.equal(await post('chrome-extension://'+id),200)
 assert.equal(await post('https://www.doubao.com'),403)
})
test('Cancelling a web task invalidates its draft',async()=>{
 const client=randomUUID()
 const done=runDoubao('cancel',{doubaoClient:client,prompt:'test'},{},{})
 const {token}=await exchange({op:'poll',client})
 cancelDoubao('cancel')
 await assert.rejects(done,/停止/)
 await assert.rejects(exchange({op:'read',client,token}))
})

test('elapsed time never requests a foreground switch or reissues a claimed job',async t=>{
 const client=randomUUID()
 let now=1000
 t.mock.method(Date,'now',()=>now)
 const done=runDoubao('frozen',{doubaoClient:client,prompt:'test'},{},{}).catch(e=>e)
 t.after(()=>cancelDoubao('frozen'))
 const poll=()=>exchange({op:'poll',client})
 const {token}=await poll()
 const send=(op,stage)=>exchange({op,client,token,stage})
 await send('reserve')
 await send('stage','submitted')
 now+=4000
 await send('stage','reply')
 now+=24000
 assert.deepEqual(await poll(),{})
 now+=600
 await send('stage','generating')
 now+=8000
 assert.deepEqual(await poll(),{})
 now+=16000
 assert.deepEqual(await poll(),{})
 await assert.rejects(send('reserve'),/不会重复/)
 await send('stage','finished')
 assert.deepEqual(await poll(),{})
 now+=9500
 assert.deepEqual(await poll(),{})
 await send('manual')
 assert.deepEqual(await poll(),{})
 cancelDoubao('frozen')
 assert.match((await done).message,/停止/)
})
