import {RevealFile} from './RevealFile'
import {useEffect,useRef,useState} from 'react'
import {AudioLines,Pause,Play,Download} from 'lucide-react'
import type {CanvasNode} from '../types/canvas'

export function clock(seconds:number){
 const t=Number.isFinite(seconds)?Math.floor(Math.max(seconds,0)):0
 return String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0')
}

export function AudioCard({node,edit}:{node:CanvasNode,edit:()=>void}){
 const data=node.audioData
 const src=data?.url||node.mediaUrl
 const player=useRef<HTMLAudioElement>(null)
 const [duration,setDuration]=useState(data?.duration||node.duration||0)
 const [time,setTime]=useState(0)
 const [playing,setPlaying]=useState(false)
 const [error,setError]=useState('')
 const [decoded,setDecoded]=useState<number[]>([])
 const peaks=data?.peaks?.length?data.peaks:decoded
 const fraction=duration?Math.min(1,time/duration):0
 useEffect(()=>{
   if(!src||data?.peaks?.length)return
   const abort=new AbortController()
   void (async()=>{
     const r=await fetch(src,{signal:abort.signal})
     if(!r.ok||Number(r.headers.get('content-length'))>16*1024**2){await r.body?.cancel();return}
     const bytes=await r.arrayBuffer()
     if(abort.signal.aborted||bytes.byteLength>16*1024**2)return
     const audio=await new OfflineAudioContext(1,1,8000).decodeAudioData(bytes)
     const samples=audio.getChannelData(0),bins=new Array(92).fill(0)
     for(let i=0;i<samples.length;i++){
       const j=Math.floor(i*92/samples.length)
       bins[j]=Math.max(bins[j],Math.abs(samples[i]))
     }
     if(!abort.signal.aborted)setDecoded(bins)
   })().catch(()=>{})
   return ()=>abort.abort()
 },[src,data?.peaks?.length])
 if(!src)return <button className="grid h-full w-full place-content-center justify-items-center gap-3 text-sm text-zinc-400 hover:text-white" onClick={edit}>
    <AudioLines size={28}/>上传音频或生成配音</button>
 function play(){
   const a=player.current!
   setError('')
   void a.play().catch(e=>{if(e.name!=='AbortError'&&e.name!=='NotAllowedError')setError('音频无法播放')})
 }
 const bars=Array.from({length:46},(_,i)=>{
   const start=Math.floor(i*peaks.length/46),end=Math.max(start+1,Math.floor((i+1)*peaks.length/46))
   return peaks.slice(start,end).reduce((max,v)=>Math.max(max,Math.abs(v)),0)
 })
 const max=Math.max(.01,...bars)
 return <div className="group/audio flex h-full flex-col gap-2 p-3" onMouseEnter={play}
   onMouseLeave={()=>player.current?.pause()}>
   <audio ref={player} src={src} preload="metadata" onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)}
     onLoadedMetadata={e=>setDuration(e.currentTarget.duration)} onTimeUpdate={e=>setTime(e.currentTarget.currentTime)}
     onEnded={()=>setPlaying(false)} onError={()=>setError('音频无法播放')}/>
   <div className="relative min-h-0 flex-1 rounded-[13px] bg-[#292929]">
     <div className="absolute inset-x-3 inset-y-1 flex items-center justify-between">
       {bars.map((v,i)=><span key={i} className="w-[3px] rounded-full" style={{height:Math.max(5,Math.sqrt(v/max)*69)+'%',background:i/46<fraction?'white':'#696969'}}/>)}
       <span className="absolute inset-y-0 w-[2px] rounded-full bg-[#ff5749]" style={{left:fraction*100+'%'}}/>
       <input aria-label="播放进度" type="range" min={0} max={duration||1} step="0.01" value={time}
         onPointerDown={e=>e.stopPropagation()} onMouseDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()}
         onChange={e=>{if(duration){player.current!.currentTime=+e.target.value;setTime(+e.target.value)}}}
         className="absolute inset-0 h-full w-full cursor-pointer opacity-0"/>
     </div>
     <div className="absolute right-1 top-1 flex gap-1 opacity-0 group-hover/audio:opacity-100 focus-within:opacity-100"
       onMouseDown={e=>e.stopPropagation()} onPointerDown={e=>e.stopPropagation()}>
       <RevealFile nodeId={node.id} url={src} size={14} className="rounded-lg bg-black/60 p-2"/>
       <a title="下载音频" href={src} download={data?.name||node.title} className="rounded-lg bg-black/60 p-2"><Download size={14}/></a>
     </div>
   </div>
   <div className="flex h-8 items-center justify-between px-3 text-[13px] font-medium tabular-nums text-[#aaa]">
     <span>{clock(time)}</span>
     <button className="grid h-8 w-10 place-items-center text-white" aria-label={playing?'暂停':'播放'}
       onPointerDown={e=>e.stopPropagation()} onMouseDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()}
       onClick={()=>player.current!.paused?play():player.current!.pause()}>
       {playing?<Pause size={19} fill="currentColor"/>:<Play size={18} fill="currentColor"/>}
     </button>
     <span>{error||clock(duration)}</span>
   </div>
 </div>
}
