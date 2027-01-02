import express from 'express'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'

export function eraseHelper(os=process.platform,arch=process.arch){
  const base=new URL('../native/patchmatch/',import.meta.url)
  if(os==='win32'&&arch==='x64')return fileURLToPath(new URL('Erase.exe',base))
  if(os==='darwin'&&(arch==='arm64'||arch==='x64'))
    return fileURLToPath(new URL('darwin-'+arch+'/erase',base))
  return null
}
const helper=eraseHelper()
const maxPixels=9*1024*1024
const readFrame=express.raw({type:'application/octet-stream',limit:8+maxPixels*4,inflate:false})

export function registerSmartErase(app){
  let processing=false
  app.post('/api/local-edit/erase',(req,res)=>{
    res.set('Cache-Control','no-store')
    const fail=(code,error)=>res.status(code).json({error})
    if(!helper)return fail(501,'智能消除支持 Windows x64 和 macOS（Apple 芯片或 Intel）')
    if(!req.is('application/octet-stream'))return fail(415,'需要原图像素和选区')
    if(processing)return fail(429,'正在处理另一张图片，请稍后重试')
    readFrame(req,res,err=>{
      if(res.destroyed)return
      if(err)return fail(err.status||400,'图片数据过大或不完整，请缩小选区')
      const frame=req.body
      if(!Buffer.isBuffer(frame)||frame.length<8)return fail(400,'缺少图片数据')
      const w=frame.readUInt32LE(0),h=frame.readUInt32LE(4)
      if(w<32||h<32||w>16384||h>16384||w*h>maxPixels||frame.length!==8+w*h*4)
        return fail(400,'无效的图片尺寸或像素数据')
      if(processing)return fail(429,'正在处理另一张图片，请稍后重试')
      // One isolated process per request. Never write user pixels to disk.
      const child=spawn(helper,[],{windowsHide:true,stdio:['pipe','pipe','ignore']})
      processing=true
      let timedOut=false,missing=false
      const timer=setTimeout(()=>{timedOut=true;child.kill()},120000)
      const chunks=[]
      let size=0
      const cancel=()=>child.kill()
      res.once('close',cancel)
      child.on('error',()=>{missing=true})
      child.stdin.on('error',()=>{}) // early exit is reported by close
      child.stdout.on('data',buf=>{
        size+=buf.length
        if(size>w*h*3)child.kill()
        else chunks.push(buf)
      })
      child.once('close',code=>{
        clearTimeout(timer)
        processing=false
        res.off('close',cancel)
        if(res.destroyed)return
        if(timedOut)return fail(504,'消除超时，请分成较小的区域重试')
        if(missing||code===5||code===null)return fail(500,process.platform==='darwin'
          ?'智能消除启动失败，请确认安装目录完整，并重新运行「安装画布.command」'
          :'无法运行智能消除，请检查 Erase.exe 和 patchmatch.dll')
        if(code===3)return fail(422,'请选中待消除的部分，并留出足够的周围背景')
        if(code!==0||size!==w*h*3)return fail(500,'修复未完成，请缩小选区重试')
        res.type('application/octet-stream').end(Buffer.concat(chunks))
      })
      child.stdin.end(frame)
    })
  })
}
