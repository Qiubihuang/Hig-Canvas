import {useEffect,useState} from 'react'
import {Database,ShieldCheck,RotateCw,Trash2} from 'lucide-react'
import {Locations} from './StudioExtras'
import {CacheSettings} from './CacheSettings'
import {useStudioStore as studio} from '../store/studioStore'

type Report={originals:number;images:number;videos:number;audio:number;files:number;flat:number;previews:number;cloud:number;proxies:number;exports:number;backups:number;removed:number;checked:number;errors:string[];errorCount:number;mediaDir:string;projects:number}
type Trash={assets:{name:string;id:string}[];projects:{name:string;id:string}[]}
const size=(v:number)=>v>=1073741824?(v/1073741824).toFixed(2)+' GiB':v>=1048576?(v/1048576).toFixed(1)+' MiB':v>=1024?Math.round(v/1024)+' KiB':v+' B'
const panel="space-y-3 rounded-2xl border border-white/10 bg-white/[.035] p-4"
const btn="inline-flex items-center gap-1.5 rounded-lg bg-white/[.075] px-3 py-2 text-xs hover:bg-white/15 disabled:opacity-40"

type BackupInfo={directory:string;daily:boolean;busy:boolean;error?:string;verified?:string;latest?:{id:string;at:string;files:number;bytes:number}}
function BackupSettings(){
  const [state,set]=useState<BackupInfo>()
  const [issue,report]=useState('')
  const [pending,wait]=useState(false)
  async function update(action?:string){
    wait(true)
    try{
      const response=await fetch('/api/storage/backup',action?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action})}:{cache:'no-store'})
      const d:BackupInfo=await response.json()
      if(!response.ok)throw Error(d.error||'暂时无法读取备份')
      report('');set(d)
    }catch(e){report((e as Error).message)}finally{wait(false)}
  }
  useEffect(()=>{void update()},[])
  useEffect(()=>{
    if(!state?.busy||pending||issue)return
    const timer=setTimeout(()=>void update(),1500)
    return ()=>clearTimeout(timer)
  },[state,pending,issue])
  if(!state&&!issue)return null
  const busy=pending||state?.busy
  return <section className={panel}>
    <header className="flex items-center justify-between gap-3 text-sm">
      <strong>画布备份</strong>
      {state&&<label className="flex items-center gap-2 text-xs text-zinc-300"><input type="checkbox" className="accent-white" checked={state.daily} disabled={busy} onChange={e=>void update(e.target.checked?'enable':'disable')}/>每天自动备份</label>}
    </header>
    {state&&<>
      {state.latest?<div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span>最近备份　{new Date(state.latest.at).toLocaleString('zh-CN',{hour12:false})}</span>
        <span className="text-zinc-400">{state.latest.files} 份 · {size(state.latest.bytes)}</span>
      </div>:<p className="text-xs text-zinc-400">还没有备份</p>}
      <p className="break-all text-xs leading-5 text-zinc-400">{state.directory}</p>
      <p className="text-xs leading-5 text-zinc-500">Hig 运行期间自动增量备份项目、普通画布原件、生成记录和成片。外部影片工程需单独备份。</p>
      <div className="flex flex-wrap items-center gap-2">
        <button className={btn} disabled={busy} onClick={()=>void update('backup')}><Database size={14}/>立即备份</button>
        <button className={btn} disabled={busy||!state.latest} onClick={()=>void update('verify')}><ShieldCheck size={14}/>校验备份</button>
        <span role="status" className="text-xs text-zinc-400">{state.busy?'正在处理…':state.verified&&state.verified===state.latest?.id?'校验通过':''}</span>
      </div>
    </>}
    {(issue||state?.error)&&<p role="alert" className="break-all text-xs text-amber-300">{issue||state?.error} <button onClick={()=>void update()} className="underline">刷新</button></p>}
  </section>
}

export function StorageSettings(){
  const [data,set]=useState<Report>()
  const [trash,load]=useState<Trash>()
  const [busy,wait]=useState('')
  const [message,say]=useState('')
  async function run(action:string){
    wait(action);say('')
    try{
      const r=await fetch('/api/storage/report',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action})})
      if(r.status===404)throw Error('当前服务没有启用存储索引')
      const d:Report&{error?:string}=await r.json()
      if(!r.ok)throw Error(d.error)
      set(d)
      if(action==='trim')say('已释放 '+size(d.removed))
      if(action==='verify')say(d.errorCount?'发现 '+d.errorCount+' 项异常 · '+d.errors.join('、'):'校验通过 · '+d.checked+' 份托管原件')
      const history=await fetch('/api/local/trash',{cache:'no-store'})
      if(history.ok)load(await history.json())
    }catch(e){say((e as Error).message)}finally{wait('')}
  }
  useEffect(()=>{void run('summary')},[])
  async function restore(kind:keyof Trash,id:string){
    wait('restore')
    try{
      const r=await fetch('/api/local/trash',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,id})})
      if(!r.ok)throw Error((await r.json()).error)
      await studio.getState().refreshAssets()
      await run('summary')
      say('已恢复')
    }catch(e){say((e as Error).message)}finally{wait('')}
  }
  const parts=data?[
    {label:'视频',bytes:data.videos,color:'#73c8ce'},
    {label:'图片',bytes:data.images,color:'#989ad9'},
    {label:'音频',bytes:data.audio,color:'#d6b780'}
  ]:[]
  return <>
    <section className={panel}>
      <header className="flex items-center gap-2 text-sm"><Database size={16}/><strong>画布原件</strong>
        <button className="ml-auto text-zinc-400 hover:text-white" disabled={!!busy} title="刷新存储统计" onClick={()=>run('summary')}><RotateCw size={14} className={busy==='summary'?'animate-spin':''}/></button></header>
      {data&&<>
        <div className="flex items-baseline gap-3"><b className="text-2xl font-semibold tracking-tight">{size(data.originals)}</b><span className="text-xs text-zinc-400">{data.files} 份 · {data.projects} 个项目</span></div>
        <div className="flex h-2 overflow-hidden rounded-full bg-white/5">{parts.map(p=><span key={p.label} style={{background:p.color,width:(100*p.bytes/(data.originals||1))+'%'}}/>)}</div>
        <div className="flex flex-wrap gap-4 text-xs text-zinc-300">{parts.map(p=><span className="flex items-center gap-1.5" key={p.label}><i className="size-2 rounded-full" style={{background:p.color}}/>{p.label} {size(p.bytes)}</span>)}</div>
        <p className="break-all text-xs leading-5 text-zinc-500">{data.mediaDir} · 不含外部影片项目原件</p>
        <div className="space-y-2 border-t border-white/10 pt-3 text-xs text-zinc-400">
          {([['成片导出',data.exports],['自动保存',data.backups],['审片代理与离线预览',data.proxies],['云端素材预览',data.cloud],['可重建缩略图',data.previews]] as const).map(([k,n])=><div key={k} className="flex justify-between"><span>{k}</span><span className="tabular-nums text-zinc-200">{size(n)}</span></div>)}
        </div>
        <div className="flex gap-2">
          <button className={btn} disabled={!!busy} onClick={()=>run('verify')}><ShieldCheck size={14}/>{busy==='verify'?'正在校验…':'校验原件'}</button>
          <button className={btn} disabled={!!busy||!data.previews} onClick={()=>run('trim')}><Trash2 size={14}/>清理缩略图</button>
        </div>
      </>}
      <div role="status" className="break-all text-xs text-zinc-400">{message||(busy==='summary'?'正在统计…':'')}</div>
    </section>
    {trash&&<details className={panel}><summary className="cursor-pointer text-sm font-medium">回收站 · {trash.projects.length+trash.assets.length}</summary>
      {(['projects','assets'] as const).map(kind=>trash[kind].map(x=><div key={kind+x.id} className="flex items-center gap-3 text-xs"><span className="text-zinc-500">{kind==='projects'?'项目':'素材'}</span><span className="min-w-0 flex-1 truncate">{x.name}</span><button className={btn} disabled={!!busy} onClick={()=>restore(kind,x.id)}>恢复</button></div>))}
      {!trash.projects.length&&!trash.assets.length&&<p className="text-zinc-500">暂无已移除的项目或素材</p>}
    </details>}
    <BackupSettings/>
    <Locations/>
    <CacheSettings/>
  </>
}
