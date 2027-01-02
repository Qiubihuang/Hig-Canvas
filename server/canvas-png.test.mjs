import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import sharp from 'sharp'
import {optimizeCanvasUpload,smallerCanvasPng} from './src/canvasPng.js'

for(const transparent of [false,true]){
  test('editor PNG preserves RGBA, including hidden colors, transparent='+transparent,async t=>{
    const dir=await mkdtemp(join(tmpdir(),'editor-png-'))
    t.after(()=>rm(dir,{recursive:true,force:true}))
    const raw={width:256,height:96,channels:4}
    const pixels=Buffer.alloc(raw.width*raw.height*4)
    for(let i=0;i<pixels.length;i+=4){
      pixels[i]=110
      pixels[i+1]=(i>>2)%256
      pixels[i+2]=i>>10
      pixels[i+3]=transparent?(i>>2)%256:255
    }
    const input=await sharp(pixels,{raw}).png({compressionLevel:0}).toBuffer()
    const file={path:join(dir,'image.png'),size:input.length}
    await writeFile(file.path,input)
    await optimizeCanvasUpload(file)
    const result=await readFile(file.path)
    assert.ok(file.size<input.length)
    assert.equal(file.size,result.length)
    assert.equal((await sharp(result).metadata()).hasAlpha,transparent)
    assert.ok((await sharp(result).ensureAlpha().raw().toBuffer()).equals(pixels))
    assert.equal(await smallerCanvasPng(result,result.length),undefined)
    assert.deepEqual(await readdir(dir),['image.png'])
  })
}

test('does not re-encode profiled files or increase the file size',async()=>{
  const image=sharp({create:{width:128,height:128,channels:4,background:'white'}})
  const png=await image.clone().withIccProfile('srgb').png({compressionLevel:0}).toBuffer()
  assert.equal(await smallerCanvasPng(png,png.length),undefined)
  const tiny=await image.png().toBuffer()
  assert.equal(await smallerCanvasPng(tiny,1),undefined)
})
