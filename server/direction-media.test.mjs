import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import sharp from 'sharp'
import {directionMedia} from './src/directionMedia.js'

test('preview and cover share one download and survive restart offline',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'hig-preview-'))
  t.after(()=>fs.rm(root,{recursive:true,force:true}))
  const bytes=await sharp({create:{width:2,height:2,channels:3,background:'#222'}}).webp().toBuffer()
  const request=t.mock.method(globalThis,'fetch',async()=>new Response(bytes))
  const read=(handler,file)=>handler({params:{file}},{sendFile:p=>fs.readFile(p),set(){}},()=>null)
  const handler=directionMedia(root)
  const [image,cover]=await Promise.all(['style0.webp','still-style0.webp'].map(k=>read(handler,k)))
  assert.deepEqual(image,bytes)
  assert.equal((await sharp(cover).metadata()).format,'webp')
  assert.equal(request.mock.callCount(),1)
  request.mock.mockImplementation(async()=>{throw Error('offline')})
  const again=directionMedia(root)
  assert.deepEqual(await read(again,'still-style0.webp'),cover)
  assert.equal(await read(again,'unknown.webp'),null)
  assert.equal(request.mock.callCount(),1)
  assert.equal(await read(again,'rhythm0.webp'),null)
  assert.equal(await read(again,'rhythm0.webp'),null)
  assert.equal(request.mock.callCount(),2)
})
