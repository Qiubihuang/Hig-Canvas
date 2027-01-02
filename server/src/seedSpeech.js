import {randomUUID} from 'node:crypto'
import {createWriteStream} from 'node:fs'
import {unlink,open} from 'node:fs/promises'
import {pipeline} from 'node:stream/promises'
import path from 'node:path'
import {extractAudio32kHz} from './ffmpegService.js'

export async function seedSpeech(hf,text,dir,quote,tone){
 if(typeof text!=='string'||!text.trim()||text.length>5000)throw Error('请输入 1–5000 字配音文本')
 const args=['generate',quote?'cost':'create','seed_audio_1_5','--mode','generate','--prompt',text.trim(),'--format','wav','--sample-rate','32000','--json']
 if(tone){
   const voices=new Map([['Grady','e2a2d2e6-9ed2-59cd-82af-feaa27f8a678'],['Ainsley','731b4ffe-e95e-59f4-8c00-81608936091f']])
   if(!voices.has(tone.voice)||typeof tone.style!=='string'||!tone.style.trim()||tone.style.length>500)throw Error('请选择基础声音并输入 1–500 字的音色描述')
   args.push('--voice-type','preset','--voice-id',voices.get(tone.voice),'--voice-style',tone.style.trim())
 }
 const result=await hf.run(args,quote?30000:120000)
 if(quote){
   if(typeof result?.credits!=='number')throw Error('未获取到报价')
   return {credits:result.credits}
 }
 const id=Array.isArray(result)?result[0]:result?.job_id
 if(typeof id!=='string'||!/^[-\w]+$/.test(id))throw Error('未取得任务编号，请先核对 Hig 历史，避免重复扣费')
 const temp=path.join(dir,randomUUID()+'.wav')
 try{
   const job=await hf.run(['generate','wait',id,'--timeout','8m','--interval','2s','--quiet','--json'],500000)
   const url=new URL(job.result_url)
   if(url.protocol!=='https:'||!/(?:\.cloudfront\.net|\.higgsfield\.ai|\.higgsfield\.me)$/.test(url.hostname))throw Error()
   const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(90000)})
   if(!r.ok)throw Error()
   await pipeline(r.body,createWriteStream(temp,{flags:'wx'}))
   const f=await open(temp,'r')
   const head=Buffer.alloc(12)
   try{await f.read(head,0,12,0)}finally{await f.close()}
   if(head.toString('ascii',0,4)!=='RIFF'||head.toString('ascii',8)!=='WAVE')throw Error()
   return {...await extractAudio32kHz(temp,dir),provider:'Seed Audio 1.5'}
 }catch{throw Error('Hig 已提交任务 '+id+'，未取回音频，请先查看官网历史')}
 finally{await unlink(temp).catch(()=>{})}
}
