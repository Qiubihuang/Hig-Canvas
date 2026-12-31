import {useEffect,useState} from 'react'
import {FolderOpen} from 'lucide-react'

type Stats={days:number,originals:number,previews:number,busy:boolean,removed?:number}
const mb=(n:number)=>(n/1048576).toFixed(1)+' MB'

export function CacheSettings(){
  const [stats,setStats]=useState<Stats>()
  const [working,setWorking]=useState(false)
  const [error,setError]=useState('')
  async function run(action?:string,days?:number){
    setWorking(true)
    setError('')
    try{
      const r=await fetch('/api/higgsfield/cache',action?{method:'POST',headers:{'Content-Type':'application/json','X-Hig-Assets':'1'},body:JSON.stringify({action,days})}:{cache:'no-store'})
      if(!r.ok)throw Error()
      const data=await r.json()
      if(!Number.isFinite(data.days)||!Number.isFinite(data.originals)||!Number.isFinite(data.previews))throw Error()
      setStats(data)
    }catch{setError('无法读取或更新缓存设置，请检查画布服务。')}
    finally{setWorking(false)}
  }
  useEffect(()=>{void run()},[])
  return <section className="space-y-3 rounded-2xl border border-white/10 bg-white/[.035] p-4">
    <header className="flex items-center justify-between"><strong className="text-sm">Hig 素材缓存</strong>
      <button disabled={working} className="flex items-center gap-1 text-zinc-400 hover:text-white" onClick={()=>run('open')}><FolderOpen size={14}/>预览目录</button></header>
    {stats&&<>
      <div className="text-zinc-400">本地原件 {mb(stats.originals)}　磁盘预览 {mb(stats.previews)}</div>
      <div className="flex flex-wrap gap-1" role="group" aria-label="原件闲置保留期">{[30,60,90,0].map(n=><button key={n} disabled={working||stats.busy} aria-pressed={stats.days===n}
        className={'rounded-lg px-3 py-2 '+(stats.days===n?'bg-white/15 text-white':'text-zinc-400 hover:bg-white/5')} onClick={()=>run('set',n)}>{n?n+' 天':'永久保留'}</button>)}</div>
      <p className="leading-5 text-zinc-400">{stats.days?'原件连续 '+stats.days+' 天未使用后自动清理。':'不自动清理原件。'}保留缩略图与预览。项目引用、已收藏、手动上传或无法验证云端副本的文件不会清理。</p>
      {!!stats.days&&<button disabled={working||stats.busy} onClick={()=>run('clean')} className="rounded-lg bg-white/10 px-3 py-2 disabled:opacity-50">{stats.busy||working?'处理中…':'清理到期原件'}</button>}
      {stats.removed!=null&&<span role="status" className="ml-3 text-zinc-400">已释放 {mb(stats.removed)}</span>}
    </>}
    {error&&<button role="alert" onClick={()=>run()}>{error} 重试</button>}
  </section>
}
