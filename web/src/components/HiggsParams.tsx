import {backgroundHints,useChatImageOptions} from '../store/imageProvider'
import React,{useState,useEffect} from 'react'
import type {CanvasNode} from '../types/canvas'

type Field={name:string,type:string,enum?:string[],default?:any,advanced:boolean}
const labels:Record<string,string>={quality:'画质',background:'背景',variant:'版本',draft:'草稿模式',bitrate_mode:'码率',extension_mode:'延长方向',prompt_mode:'提示词模式',mode:'视频任务'}
const values:Record<string,string>={auto:'自动',transparent:'透明背景',opaque:'保留背景',low:'低画质',medium:'标准画质',high:'高画质',xhigh:'超高画质',max:'极致画质',standard:'标准',forward:'向后续写',backward:'向前扩展',video_edit:'视频编辑','video-edit':'视频编辑',video_extension:'视频延长'}
export function qualityName(value:string){return values[value]||value}
export function AspectGlyph({ratio}:{ratio:string}){
 const [a,b]=ratio.split(':').map(Number)
 const w=a?Math.max(5,12*a/Math.max(a,b)):11,h=b?Math.max(5,12*b/Math.max(a,b)):10
 return <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor"><rect x={(14-w)/2} y={(14-h)/2} width={w} height={h} rx="1.6"/>{!a&&<path d="M2 5h6v7M5 8h6"/>}</svg>
}
type Catalog={id:string,label:string,kind:string}[]
const schemas=new Map<string,Promise<Field[]>>()
let catalog:Promise<Catalog>|undefined
let expires=0
export function readCatalog(sync=false){
 if(!sync&&catalog&&Date.now()<expires)return catalog
 expires=Date.now()+300000
 schemas.clear()
 const pending:Promise<Catalog>=fetch('/api/higgsfield/models',{method:sync?'POST':'GET'}).then(async r=>{
   const data=await r.json()
   if(!r.ok||!Array.isArray(data))throw Error()
   return data
 }).catch(e=>{if(catalog===pending)catalog=undefined;throw e})
 return catalog=pending
}
export function useHiggsFields(model:string,revision:unknown){
 const [state,set]=useState<{model:string,fields?:Field[],error?:string}>({model:''})
 const [retry,setRetry]=useState(0)
 useEffect(()=>{
   if(!model)return
   let live=true
   let pending=schemas.get(model)
   if(!pending){
     pending=fetch('/api/higgsfield/schema/'+encodeURIComponent(model),{signal:AbortSignal.timeout(15000)})
       .then(async r=>{
         const data=await r.json()
         if(!r.ok||!Array.isArray(data))throw Error(data.error||'参数读取失败')
         return data as Field[]
       })
     schemas.set(model,pending)
   }
   pending.then(fields=>{if(live)set({model,fields})},()=>{
     if(schemas.get(model)===pending)schemas.delete(model)
     if(live)set({model,error:'参数读取失败'})
   })
   return ()=>{live=false}
 },[model,revision,retry])
 return {fields:state.model===model?state.fields:undefined,error:state.model===model?state.error:'',retry:()=>{set({model});setRetry(n=>n+1)}}
}
export function HiggsParams({doubao,chatImage,node,model,info,update}:{doubao?:boolean,chatImage?:boolean,node:CanvasNode,model:string,info:ReturnType<typeof useHiggsFields>,update:(patch:Partial<CanvasNode>)=>void}){
 const guidance=useChatImageOptions()
 const [more,setMore]=useState(false)
 if(!chatImage&&!info.fields)return info.error?<button onClick={info.retry}>{info.error} · 点击重试</button>:<div>读取模型参数…</div>
 const list=info.fields||[]
 const field=(name:string)=>list.find(f=>f.name===name)
 const options=node.hfOptions?.[model]||{}
 const change=(key:string,v:any)=>{
   const next={...options}
   if(v==='')delete next[key];else next[key]=v
   if(key==='mode')delete next.extension_mode
   update({hfOptions:{...node.hfOptions,[model]:next}})
 }
 const modes=field('mode')?.enum||[]
 const tasks=modes.filter(x=>['video_edit','video-edit','video_extension'].includes(x))
 const res=model==='minimax_hailuo'?[...(String(options.variant??'minimax-2.3').includes('2.3')?[]:['512P']),'768P',...(node.clipDuration===10?[]:['1080P'])]:model==='seedance_2_0'&&options.modelMode==='fast'?['480P','720P']:field('resolution')?.enum?.map(x=>x.toUpperCase())||(modes.includes('std')?['720P','1080P',...(modes.includes('4k')?['4K']:[])]:[])
 const ratios=field('aspect_ratio')?.enum?.map(x=>x==='auto'?'Auto':x)||[]
 function row(label:string,control:React.ReactNode){
   return <label key={label} className="flex items-center justify-between gap-2 py-1 text-zinc-300"><span>{label}</span>{control}</label>
 }
 function select(label:string,items:string[],value:any,onChange:(v:any)=>void){
   if(!items.length)return null
   const ratio=label==='比例'
   const preferred=['Auto','1:1','16:9','9:16','3:4','4:3','3:2','2:3','5:4']
   const sorted=ratio?[...preferred.filter(x=>items.includes(x)),...items.filter(x=>!preferred.includes(x))]:items
   const fold=!chatImage&&ratio&&sorted.length>10
   if(fold&&!more&&sorted.indexOf(value)>8)sorted.splice(8,0,...sorted.splice(sorted.indexOf(value),1))
   return <section key={label} className="hf-section">
     <h4>{label}</h4>
     <div className={ratio?'hf-grid hf-ratios':'hf-grid'} style={{gridTemplateColumns:'repeat('+(ratio?5:items.length===4?4:Math.min(3,items.length))+',minmax(0,1fr))'}}>
       {(fold&&!more?sorted.slice(0,9):sorted).map(x=><button type="button" key={x} aria-pressed={String(value)===String(x)} onClick={()=>onChange(x)}>
         {ratio&&<AspectGlyph ratio={x}/>}
         {label==='生成数量'?x+(node.kind==='video'?'个':'张'):label==='码率'&&x==='high'?'高码率':x===''?'模型默认':label==='画质'?qualityName(x):['low','medium','high'].includes(x)?x:values[x]||x}
       </button>)}
       {fold&&<button type="button" onClick={()=>setMore(!more)} aria-expanded={more}><span style={{lineHeight:'14px',letterSpacing:2}}>···</span>{more?'收起':'更多'}</button>}
     </div>
   </section>
 }
 function toggle(label:string,on:boolean,fn:(v:boolean)=>void){
   return row(label,<button type="button" role="switch" aria-checked={on} onClick={()=>fn(!on)} className={'rounded-full p-0.5 w-9 '+(on?'bg-ui-500':'bg-zinc-600')}><span className={'block w-4 h-4 rounded-full bg-white transition-transform '+(on?'translate-x-4':'')}/></button>)
 }
 const duration=field('duration')
 const audio=field('generate_audio')||field('sound')
 const advanced=list.filter(f=>f.advanced&&!['quality','background'].includes(f.name)&&!(f.name==='variant'&&['minimax_hailuo','veo3_1','gpt_image_2_5','flux_2'].includes(model)))
 function group(key:string){
   const f=field(key)
   if(!f?.enum?.length)return null
   const value=options[key]??f.default??(f.enum.includes('auto')?'auto':'')
   return select(labels[key],f.enum,value,v=>change(key,v))
 }
 if(doubao)return <>
   {select('模型提示',['跟随网页','Seedream 5.5'],options.followWeb?'跟随网页':'Seedream 5.5',v=>change('followWeb',v==='跟随网页'))}
   {select('比例',['Auto','1:1','16:9','9:16','3:4','4:3','3:2','2:3','4:5','5:4','21:9'],node.aspect||'16:9',aspect=>update({aspect}))}
   {select('生成数量',['1','2','3','4'],node.batchCount||1,v=>update({batchCount:Number(v)}))}
   <p className="text-[11px] text-zinc-400">模型提示仅写入提示词，实际模型以豆包网页为准。</p>
 </>
 if(chatImage)return <>
   {select('目标分辨率',['1K','2K'],guidance.resolution,guidance.select)}
   <p className="text-[11px] leading-5 text-zinc-400">实际尺寸由 ChatGPT 决定</p>
   {select('比例',['Auto','1:1','16:9','9:16','3:4','4:3','3:2','2:3','5:4','21:9','27:16','16:27','9:8','8:9','4:5','9:21','2:1','1:2','3:1','1:3'],node.aspect||'16:9',aspect=>update({aspect}))}
   {select('背景',Object.keys(backgroundHints),guidance.background,guidance.setBackground)}
   {backgroundHints[guidance.background]&&<p className="text-[11px] leading-5 text-zinc-400">{backgroundHints[guidance.background]}</p>}
   {select('生成数量',['1','2','3','4'],node.batchCount||1,v=>update({batchCount:Number(v)}))}
 </>
 return <>
   {model==='minimax_hailuo'&&options.variant&&options.variant!=='minimax-2.3'&&<p className="text-xs text-zinc-400">此版本需要参考图，请连接图片节点。</p>}
   {!!tasks.length&&select('视频任务',['auto',...tasks],options.mode||'auto',v=>change('mode',v==='auto'?'':v))}
   {options.mode&&<p className="text-xs text-ui-300">请连入一个源视频节点</p>}
   {options.mode==='video_extension'&&select('延长方向',field('extension_mode')?.enum||[],options.extension_mode||'forward',v=>change('extension_mode',v))}
   {select('比例',ratios,node.aspect||'16:9',aspect=>update({aspect}))}
   {group('quality')}
   {select('清晰度',res,node.resolutionTier||(node.kind==='video'?'720P':'1K'),resolutionTier=>update({resolutionTier}))}
   {duration&&(duration.enum?.length?select('时长（秒）',duration.enum,node.clipDuration||5,v=>update({clipDuration:Number(v),...(model==='minimax_hailuo'&&v==='10'&&node.resolutionTier==='1080P'?{resolutionTier:'768P'}:{})})):row('时长（秒）',<input className="rounded-lg bg-white/10 p-1.5 w-20 text-center" type="number" min="1" value={node.clipDuration??5} onChange={e=>update({clipDuration:Math.max(1,Math.round(+e.target.value))})}/>))}
   {select('生成数量',['1','2','3','4'],node.batchCount||1,v=>update({batchCount:Number(v)}))}
   {group('background')}
   {audio&&toggle('生成音频',node.nativeAudio!==false,nativeAudio=>update({nativeAudio}))}
   {advanced.map(f=>{
     const label=labels[f.name]||f.name.replace(/_/g,' ')
     const value=options[f.name]??f.default
     return f.type==='boolean'?toggle(label,!!value,v=>change(f.name,v)):select(label,[...(f.default==null?['']:[]),...(f.enum||[])],value??'',v=>change(f.name,v))
   })}
 </>
}

