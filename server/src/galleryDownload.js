import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {pipeline} from 'node:stream/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

const url='https://github.com/qiyu2040-glitch/qiyu-studio/releases/download/v2.1.0/Qiyu-Gallery.zip'
const size=1192560173
const digest='c4b358213ccad1fd5aaa7dfdbe4832179b04f326ef0143903534fc2a00949821'

export async function installGallery(root,report){
  const dest=path.join(root,'assets/gallery')
  const work=path.join(root,'.qiyu-maintenance')
  await fs.promises.mkdir(work,{recursive:true})
  const zip=path.join(work,'gallery-v2.1.0.part')
  let bytes=fs.statSync(zip,{throwIfNoEntry:false})?.size||0
  if(bytes>size)bytes=0
  if(bytes<size){
    report('正在连接 GitHub…')
    const response=await fetch(url,{headers:bytes?{Range:'bytes='+bytes+'-'}:{},signal:AbortSignal.timeout(3600000)})
    if(response.status===200)bytes=0
    else if(response.status!==206||response.headers.get('content-range')!=='bytes '+bytes+'-'+(size-1)+'/'+size)
      throw Error('GitHub HTTP '+response.status)
    await pipeline(response.body,async function* (chunks){
      for await(const chunk of chunks){
        bytes+=chunk.length
        if(bytes>size)throw Error('文件大小异常')
        report('正在从 GitHub 下载图库 '+Math.floor(bytes*100/size)+'%')
        yield chunk
      }
    },fs.createWriteStream(zip,{flags:bytes?'a':'w'}))
    if(bytes!==size)throw Error('下载中断')
  }
  report('正在校验图库…')
  const hash=createHash('sha256')
  for await(const chunk of fs.createReadStream(zip))hash.update(chunk)
  if(hash.digest('hex')!==digest){
    await fs.promises.unlink(zip)
    throw Error('校验失败，请重新下载')
  }
  report('正在解压图库…')
  const stage=await fs.promises.mkdtemp(path.join(work,'gallery-'))
  try{
    if(process.platform==='darwin')await promisify(execFile)('/usr/bin/ditto',['-x','-k',zip,stage])
    else await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory($env:HIG_ZIP,$env:HIG_STAGE)"],
      {windowsHide:true,env:{...process.env,HIG_ZIP:zip,HIG_STAGE:stage}})
    const index=JSON.parse(await fs.promises.readFile(path.join(stage,'index.json'),'utf8'))
    if(!index.entries?.length)throw Error('图库索引缺失')
    await fs.promises.mkdir(path.dirname(dest),{recursive:true})
    await fs.promises.rename(stage,dest)
    await fs.promises.unlink(zip).catch(()=>{})
  }finally{
    await fs.promises.rm(stage,{recursive:true,force:true})
  }
}
