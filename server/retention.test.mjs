import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import express from 'express'
import sharp from 'sharp'
import {installCloudAssets} from './src/cloudAssets.js'

test('expire only verified idle Hig originals, preserve previews and restore exact bytes',async t=>{
 const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'hf-retention-'))
 const app=express()
 app.use(express.json())
 const bytes=await sharp({create:{width:40,height:20,channels:3,background:'white'}}).png().toBuffer()
 const a={id:randomUUID(),source:'higgsfield',hfJobId:randomUUID(),url:'/media/hf-'+randomUUID()+'.png',byteSize:bytes.length,type:'image'}
 const db={assets:[a],project:{nodes:[]}}
 const store={dataDir,mediaDir:dataDir,db,save(){},currentProjectId:()=>1,listAssets:()=>db.assets,resolveMediaPath:u=>path.join(dataDir,path.basename(u))}
 const file=store.resolveMediaPath(a.url)
 await fs.writeFile(file,bytes)
 const job={id:a.hfJobId,status:'completed',result_url:'https://example.cloudfront.net/test.png'}
 const cloud=installCloudAssets(app,{mediaReuse:{active:0,scope:()=> 'test'},run:async()=>job},store,{jobs:[]})
 let verify=false
 cloud.request=async(url,opt)=>opt.method==='HEAD'?new Response(null,{headers:{etag:verify?'"'+createHash('md5').update(bytes).digest('hex')+'"':'invalid','content-length':String(bytes.length)}}):new Response(bytes)
 const server=app.listen(0,'127.0.0.1')
 await new Promise(r=>server.once('listening',r))
 t.after(async()=>{server.close();await fs.rm(dataDir,{recursive:true,force:true})})
 const base='http://127.0.0.1:'+server.address().port+'/api/higgsfield/'
 const post=async(action,days)=>(await fetch(base+'cache',{method:'POST',headers:{'Content-Type':'application/json','X-Hig-Assets':'1'},body:JSON.stringify({action,days})})).json()
 assert.equal((await post('clean')).days,60)
 a.hfLastUsed=Date.now()-61*86400000
 await post('set',0)
 assert.equal((await post('clean')).removed,0)
 await post('set',60)
 assert.equal((await post('clean')).removed,0)
 verify=true
 db.project.nodes=[{mediaUrl:a.url}]
 assert.equal((await post('clean')).removed,0)
 db.project.nodes=[]
 assert.equal((await post('clean')).removed,bytes.length)
 await assert.rejects(fs.stat(file))
 for(const kind of ['thumb','hd'])assert.equal((await fetch(base+'cached/'+a.hfJobId+'/'+kind)).status,200)
 await cloud.import('image',a.hfJobId)
 assert.deepEqual(await fs.readFile(file),bytes)
 assert.equal(db.assets.length,1)

 const trash=async body=>(await fetch(base+'trash',{method:'POST',headers:{'Content-Type':'application/json','X-Hig-Assets':'1'},body:JSON.stringify(body)})).json()
 const id=a.hfJobId
 await post('set',0)
 await trash({add:[id]})
 db.hfTrash[id]-=9*86400000
 await post('clean')
 assert.deepEqual(await fs.readFile(file),bytes)
 assert.deepEqual((await trash({restore:[id]})).trash,[])
 await trash({add:[id]})
 db.hfTrash[id]-=11*86400000
 db.project.nodes=[{mediaUrl:a.url}]
 assert.deepEqual((await trash({})).expired,[id])
 assert.equal((await post('clean')).removed,0)
 db.project.nodes=[]
 assert.equal((await post('clean')).removed,bytes.length)
 await assert.rejects(fs.stat(file))
 assert.equal(db.assets.length,0)
 await assert.rejects(fs.stat(path.join(dataDir,'hf-previews',id+'-thumb.webp')))
})
