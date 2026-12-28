import {useState} from 'react'
import {Download,Loader2} from 'lucide-react'

export function CanvasUpdate({save}:{save:()=>Promise<boolean>}){
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  async function run(){
    if(busy)return
    setBusy(true)
    setMessage('正在检查 GitHub 最新版本…')
    async function request(action:string,target?:string){
      const response=await fetch('/api/canvas-update/'+action,{
        method:'POST',headers:{'Content-Type':'application/json','X-Hig-Update':'1'},body:JSON.stringify({target})
      })
      if(response.status===404)throw Error('请关闭旧服务窗口并重新启动画布。')
      const result=await response.json()
      if(!response.ok)throw Error(result.error)
      return result
    }
    try {
      const {version,target}=await request('check')
      if(!target){setMessage('已是最新版本 · '+version);setBusy(false);return}
      setMessage('发现新版 '+target.slice(0,7)+'，正在保存画布…')
      if(!await save())throw Error('画布尚未保存完成，请稍后重试。')
      await request('apply',target)
      setMessage('正在更新，请保留更新窗口。服务重启后将自动刷新。')
      for(let i=0;i<180;i++){
        await new Promise(resolve=>setTimeout(resolve,3000))
        try{
          const response=await fetch('/api/comfy/endpoints',{cache:'no-store',signal:AbortSignal.timeout(2000)})
          if(response.ok){location.reload();return}
        }catch{}
      }
      setMessage('请查看更新窗口中的进度。若更新失败，请关闭服务后双击 update.cmd 重试。')
    } catch(err){setMessage((err as Error).message);setBusy(false)}
  }
  return <section className="rounded-2xl border border-white/10 bg-white/[.035] p-4 space-y-3">
    <div className="flex items-center justify-between gap-3">
      <b className="text-sm">Hig画布 · 正式版</b>
      <button disabled={busy} onClick={run} className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 font-medium text-black disabled:opacity-60">
        {busy?<Loader2 size={14} className="animate-spin"/>:<Download size={14}/>}检查并更新
      </button>
    </div>
    <p className="text-zinc-400 leading-5">发现新版后会保存当前画布、安装更新并重启本地服务。请先保存其他标签页中的工作，更新期间暂停编辑。</p>
    <p role="status" className="text-sky-200">{message}</p>
  </section>
}
