import {useState,useEffect,useRef} from 'react'
import {Search,Upload,Download,X,Music} from 'lucide-react'
import {useStudioStore} from '../store/studioStore'
import {api} from '../services/api'
import {AssetGrid,AssetCaption,assetFrame} from './AssetGrid'
import {PreviewTile} from './PreviewTile'
import {RevealFile} from './RevealFile'
import type {AssetItem} from '../types/canvas'

type Library={extra?:AssetItem[];projects:{id:string;name:string;canvases:{id:string;name:string}[]}[];links:{project:string;canvas:string;url:string}[]}
const day=(value:string)=>{
 const d=new Date(value)
 return isNaN(+d)?'':[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
const origins:Record<string,string>={'project-node':'画布节点',upload:'本地上传',higgsfield:'Higgsfield',chatgpt:'ChatGPT','comfy-local':'ComfyUI',gallery:'参考图库','editor-export':'成片导出',tts:'语音合成','canvas-save':'画布收藏','ffmpeg-trim':'视频裁剪','ffmpeg-crop':'画面裁切','last-frame':'提取尾帧'}
const field='min-w-0 max-w-44 truncate rounded-lg bg-[#222] px-3 py-2 text-zinc-300'
export function HomeAssets(){
 const savedAssets=useStudioStore(s=>s.assets)
 const [tab,setTab]=useState('全部')
 const [kind,setKind]=useState('')
 const [query,search]=useState('')
 const [error,report]=useState('')
 const [library,setLibrary]=useState<Library>()
 const [project,choose]=useState('')
 const [page,switchPage]=useState('')
 const [date,when]=useState('')
 const [origin,source]=useState('')
 const [month,period]=useState('')
 useEffect(()=>{
   const ac=new AbortController()
   fetch('/api/storage/library',{signal:ac.signal,cache:'no-store'}).then(r=>r.ok?r.json():undefined).then(setLibrary).catch(()=>{})
   return ()=>ac.abort()
 },[savedAssets])
 const assets=[...savedAssets,...(library?.extra||[])]
 const current=library?.projects.find(p=>p.id===project)
 const scope=new Set(library?.links.filter(x=>x.project===project&&(!page||x.canvas===page)).map(x=>x.url))
 const months=Array.from(new Set(assets.map(a=>day(a.createdAt).slice(0,7)).filter(Boolean))).sort().reverse()
 const originsUsed=Array.from(new Set(assets.map(a=>a.source).filter(Boolean))).sort()
 const [preview,show]=useState<AssetItem>()
 const uses=preview?library?.links.filter(link=>link.url===preview.url).flatMap(link=>{
   const project=library.projects.find(p=>p.id===link.project)
   const canvas=project?.canvases.find(c=>c.id===link.canvas)
   return project&&canvas?[{project,canvas}]:[]
 })||[]:[]
 const input=useRef<HTMLInputElement>(null)
 const refresh=useStudioStore(s=>s.refreshAssets)
 useEffect(()=>{void refresh()},[refresh])
 async function upload(files:File[]){
   report('')
   try{for(const file of files)await api.uploadFile(file,useStudioStore.getState().projectName)}
   catch(e){report((e as Error).message)}
   finally{await refresh()}
 }
 const rows=assets.filter(a=>(!kind||a.type===kind)&&
   (!project||(!page&&a.projectId===project)||scope.has(a.url))&&(!origin||origin===a.source)&&
   (!month||day(a.createdAt).startsWith(month))&&(!date||day(a.createdAt)===date)&&
   (tab==='全部'||(tab==='我保存的'?a.saved:tab==='我上传的'?a.source==='upload':a.source!=='upload'))&&
   [a.name,a.prompt,a.projectName,a.folder].some(v=>v?.toLowerCase().includes(query.trim().toLowerCase())))
 return <section onDrop={e=>{e.preventDefault();e.stopPropagation();void upload(Array.from(e.dataTransfer.files))}}
   onKeyDown={e=>{if(e.key==='Escape'&&preview){e.stopPropagation();show(undefined)}}} className="min-h-[80vh]">
   <header className="flex flex-wrap items-center gap-3">
    <h1 className="mr-auto text-xl font-semibold">资产</h1>
    <label className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2 text-zinc-400"><Search size={15}/><input type="search" className="bg-transparent outline-none" placeholder="搜索名称、分组、提示词、项目" value={query} onChange={e=>search(e.target.value)}/></label>
    <input hidden type="file" multiple ref={input} accept="image/*,video/*,audio/*" onChange={e=>{void upload(Array.from(e.target.files||[]));e.target.value=''}}/>
    <button className="flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-black" onClick={()=>input.current?.click()}><Upload size={15}/>上传素材</button>
   </header>
   <nav className="mb-5 mt-6 flex flex-wrap items-center gap-5 border-b border-white/10">
    {['全部','生成历史','我保存的','我上传的'].map(t=><button key={t} aria-pressed={tab===t} className="border-b-2 border-transparent py-3 text-zinc-400 hover:text-white aria-pressed:border-white aria-pressed:text-white" onClick={()=>setTab(t)}>{t}</button>)}
    <select aria-label="素材类型" className="ml-auto rounded-lg bg-[#222] p-2" value={kind} onChange={e=>setKind(e.target.value)}><option value="">全部类型</option><option value="image">图片</option><option value="video">视频</option><option value="audio">音频</option></select>
   </nav>
   <div className="mb-5 flex flex-wrap items-center gap-2 text-xs">
     {library&&<select aria-label="项目范围" className={field} value={project} onChange={e=>{choose(e.target.value);switchPage('')}}><option value="">全部项目</option>{library.projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>}
     {current&&<select aria-label="画布范围" className={field} value={page} onChange={e=>switchPage(e.target.value)}><option value="">全部画布</option>{current.canvases.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>}
     <select aria-label="来源" className={field} value={origin} onChange={e=>source(e.target.value)}><option value="">全部来源</option>{originsUsed.map(s=><option key={s} value={s}>{origins[s]||s}</option>)}</select>
     <select aria-label="年月" className={field} value={month} onChange={e=>{period(e.target.value);when('')}}><option value="">全部月份</option>{months.map(s=><option key={s}>{s}</option>)}</select>
     <input aria-label="具体日期" title="按本地日期筛选" type="date" className={field+' [color-scheme:dark]'} value={date} onChange={e=>{when(e.target.value);period(e.target.value.slice(0,7))}}/>
     {(project||origin||month||date||kind||query)&&<button className="px-2 text-zinc-400 hover:text-white" onClick={()=>{choose('');switchPage('');source('');period('');when('');setKind('');search('')}}>清除筛选</button>}
     <span className="ml-auto tabular-nums text-zinc-500">{rows.length} 份素材</span>
   </div>
   {error&&<p role="alert">{error}</p>}
   {!rows.length&&<p className="py-24 text-center text-zinc-500">暂无匹配素材</p>}
   <AssetGrid>{rows.map(a=><button key={a.id} onClick={()=>show(a)} className="group min-w-0 text-left">
     <div className={assetFrame}>{a.type==='audio'?<Music className="m-auto h-full"/>:<PreviewTile url={a.url} name={a.name} video={a.type==='video'}/>}</div>
     <AssetCaption title={a.prompt||a.name} subtitle={a.cloudModel||a.projectName||a.name}/>
   </button>)}</AssetGrid>
   {preview&&<div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-black/90" onClick={()=>show(undefined)}>
     <div className="flex w-[90%] items-center gap-5"><span className="mr-auto truncate">{preview.name}</span>
     <RevealFile url={preview.url} canvasId={page||undefined} size={18} className="text-zinc-300 hover:text-white"/>
     <a href={preview.url} download={preview.name} title="下载" onClick={e=>e.stopPropagation()}><Download size={18}/></a><button autoFocus aria-label="关闭"><X size={20}/></button></div>
     {uses.length>0&&<div className="flex max-h-[12vh] w-[90%] flex-wrap items-center gap-1.5 overflow-auto text-xs text-zinc-400" onClick={e=>e.stopPropagation()}>
       <span className="mr-1">使用位置</span>
       {uses.map(({project:p,canvas:c})=><button key={p.id+'/'+c.id} className="max-w-xs truncate rounded-lg bg-white/10 px-2 py-1 hover:bg-white/20 hover:text-white" title={p.name+' / '+c.name+' · 查看同画布素材'} onClick={()=>{
         choose(p.id);switchPage(c.id);setKind('');period('');when('');source('');search('');setTab('全部');show(undefined)
       }}>{p.name} / {c.name}</button>)}
     </div>}
     {preview.type==='image'?<img className="max-h-[80vh] max-w-[90%] object-contain" alt={preview.name} src={preview.url}/>:<video className="max-h-[80vh] max-w-[90%]" controls autoPlay src={preview.url} onClick={e=>e.stopPropagation()}/>}
   </div>}
 </section>
}
