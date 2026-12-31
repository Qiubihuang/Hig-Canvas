import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readdir} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import {createPreviewCache} from './src/mediaPreview.js'

test('local previews persist across restarts, coalesce, and invalidate on replacement',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'hig-preview-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const file=path.join(dir,'image.png')
  const write=(width,background)=>sharp({create:{width,height:1000,channels:3,background}}).png().toFile(file)
  await write(2000,'red')
  const read=createPreviewCache(dir)
  const [a,b,c,d]=await Promise.all([320,320,960,1920].map(size=>read(file,size)))
  assert.equal(a,b)
  for(const [data,width] of [[a,320],[c,960],[d,1920]]){
    const info=await sharp(data).metadata()
    assert.equal(info.width,width)
    assert.equal(info.height,width/2)
    assert.equal(info.format,'webp')
  }
  assert.equal((await readdir(path.join(dir,'previews-v1'))).length,3)
  assert.deepEqual(await createPreviewCache(dir)(file,320),a)
  await write(1000,'blue')
  assert.notDeepEqual(await read(file,320),a)
  await rm(file)
  await assert.rejects(read(file,320))
})
