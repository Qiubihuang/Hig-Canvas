import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import {once} from 'node:events'
import {eraseHelper,registerSmartErase} from './src/smartErase.js'
import {readFileSync} from 'node:fs'
import {dirname,join} from 'node:path'

const supported=Boolean(eraseHelper())
test('each Mac host and library use matching Mach-O CPU types and a local loader path',()=>{
  for(const [arch,cpu] of [['arm64',0x0100000c],['x64',0x01000007]]){
    const host=eraseHelper('darwin',arch)
    for(const [file,kind] of [[host,2],[join(dirname(host),'libpatchmatch.dylib'),6]]){
      const bin=readFileSync(file)
      assert.equal(bin.readUInt32LE(0),0xfeedfacf)
      assert.equal(bin.readUInt32LE(4),cpu)
      assert.equal(bin.readUInt32LE(12),kind)
      assert.ok(bin.includes('@rpath/libpatchmatch.dylib'))
      if(kind===2)assert.ok(bin.includes('@executable_path'))
    }
  }
  assert.equal(eraseHelper('linux','x64'),null)
})
async function fixture(t){
  const app=express()
  registerSmartErase(app)
  const server=app.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.close();server.closeAllConnections()})
  return (body,type='application/octet-stream')=>fetch('http://127.0.0.1:'+server.address().port+'/api/local-edit/erase',{
    method:'POST',body,headers:{'Content-Type':type}
  })
}

test('rejects malformed frames and empty or excessive selections',async t=>{
  const send=await fixture(t)
  if(!supported)return assert.equal((await send('')).status,501)
  assert.equal((await send('','text/plain')).status,415)
  const frame=Buffer.alloc(8+64*64*4)
  frame.writeUInt32LE(64);frame.writeUInt32LE(64,4)
  assert.equal((await send(frame.subarray(0,7))).status,400)
  assert.equal((await send(frame.subarray(0,-1))).status,400)
  assert.equal((await send(frame)).status,422)
  frame.fill(255,8)
  assert.equal((await send(frame)).status,422)
  frame.writeUInt32LE(65536)
  assert.equal((await send(frame)).status,400)
})

test('native PatchMatch restores RGB under two separate selections', {skip:!supported},async t=>{
  const send=await fixture(t)
  const frame=Buffer.alloc(8+256*128*4)
  frame.writeUInt32LE(256);frame.writeUInt32LE(128,4)
  for(let i=0;i<256*128;i++){
    const x=i%256,y=Math.floor(i/256)
    const marked=Math.abs(y-64)<12&&(Math.abs(x-60)<15||Math.abs(x-180)<12)
    frame.writeUInt32LE(marked?0xffffffff:0x583819,8+i*4)
  }
  const res=await send(frame)
  assert.equal(res.status,200)
  assert.equal(res.headers.get('content-type'),'application/octet-stream')
  const rgb=Buffer.from(await res.arrayBuffer())
  assert.equal(rgb.length,256*128*3)
  for(const x of [0,60,180,255]){
    const pos=(256*64+x)*3
    assert.deepEqual([...rgb.subarray(pos,pos+3)],[25,56,88])
  }
  frame.writeUInt32LE(0x01000000,8)
  const excluded=await send(frame)
  assert.equal(excluded.status,200)
  const filtered=Buffer.from(await excluded.arrayBuffer())
  assert.deepEqual([...filtered.subarray(0,3)],[0,0,0])
  assert.deepEqual([...filtered.subarray((64*256+60)*3,(64*256+61)*3)],[25,56,88])
})
