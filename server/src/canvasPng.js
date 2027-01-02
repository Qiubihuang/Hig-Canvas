import sharp from 'sharp'
import {randomUUID} from 'node:crypto'
import {rename,unlink,writeFile} from 'node:fs/promises'

// Only optimize a new Canvas PNG before the media store computes its content hash.
// Bound decoded memory and leave profiled, animated or non-8-bit files alone.
const limits={limitInputPixels:36_000_000}
export async function smallerCanvasPng(input,size){
  const image=sharp(input,limits)
  const meta=await image.metadata()
  if(meta.format!=='png'||meta.space!=='srgb'||meta.depth!=='uchar'||meta.isPalette||
     meta.hasProfile||meta.exif||meta.xmp||meta.comments?.length||meta.pages>1)return
  const pixels=await image.ensureAlpha().raw().toBuffer()
  const raw={width:meta.width,height:meta.height,channels:4}
  const output=sharp(pixels,{raw})
  let opaque=true
  for(let i=3;i<pixels.length;i+=4){
    if(pixels[i]!==255){opaque=false;break}
  }
  if(opaque)output.removeAlpha()
  const encoded=await output.png({adaptiveFiltering:true,compressionLevel:6,palette:false}).toBuffer()
  if(encoded.length>=size)return
  const decoded=await sharp(encoded,limits).ensureAlpha().raw().toBuffer()
  if(decoded.equals(pixels))return encoded
}

export async function optimizeCanvasUpload(file){
  const temp=file.path+'.'+randomUUID()+'.part'
  try{
    const encoded=await smallerCanvasPng(file.path,file.size)
    if(!encoded)return
    await writeFile(temp,encoded,{flag:'wx'})
    await rename(temp,file.path)
    file.size=encoded.length
  }catch{
    // A failed optimization must never prevent saving the original browser export.
    await unlink(temp).catch(()=>{})
  }
}
