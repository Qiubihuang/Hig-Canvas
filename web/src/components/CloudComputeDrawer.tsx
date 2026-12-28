import {useEffect,useState,useRef} from 'react'
import {Cloud,ArrowUpRight,X} from 'lucide-react'
import {useStudioStore} from '../store/studioStore'
import {clearPrices} from './useCreditQuote'

type Workspace={id:string,name:string,selected:boolean}
export function CloudComputeDrawer({embedded=false}:{embedded?:boolean}){
 const {connected}=useStudioStore(s=>s.comfy)
 const close=useStudioStore(s=>s.setSidebarTab)
 const [busy,setBusy]=useState('')
 const [error,setError]=useState('')
 const [rows,setRows]=useState<Workspace[]>([])
 const [armed,arm]=useState(false)
 const pending=useRef(false)
 async function check(action='workspaces',id?:string){
   if(pending.current)return
   if(action==='login'&&useStudioStore.getState().comfy.connected&&!armed)return
   pending.current=true
   arm(false)
   setBusy(action);setError('')
   try{
     if(action!=='workspaces'){
       const r=await fetch('/api/higgsfield/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id})})
       const status=await r.json()
       if(!r.ok)throw Error(status.error||'授权失败，请重试')
       clearPrices()
       useStudioStore.setState({comfy:status})
     }
     const res=await fetch('/api/higgsfield/workspaces',{cache:'no-store'})
     const list=await res.json()
     if(!Array.isArray(list))throw Error(list.error||'未取得工作区')
     setRows(list)
     if(!list.length)throw Error('没有可用工作区，请重新授权')
     useStudioStore.setState(s=>({comfy:{...s.comfy,connected:list.some(w=>w.selected)}}))
   }catch(e){setError((e as Error).message)}
   finally{pending.current=false;setBusy('')}
 }
 useEffect(()=>{
   const detect=()=>{if(!document.hidden)void check()}
   detect()
   window.addEventListener('focus',detect)
   document.addEventListener('visibilitychange',detect)
   const timer=window.setInterval(()=>{
     if(!useStudioStore.getState().comfy.connected||!rows.length)detect()
   },12000)
   return ()=>{
     clearInterval(timer)
     window.removeEventListener('focus',detect)
     document.removeEventListener('visibilitychange',detect)
   }
 },[connected,rows.length>0])
 const selected=rows.find(w=>w.selected)
 return <section className="p-3 text-sm text-zinc-200 space-y-4">
   <header className="flex items-center gap-2"><Cloud size={18}/><b className="grow">Higgsfield 账号</b>{!embedded&&<button onClick={()=>close(null)}><X size={16}/></button>}</header>
   <div className="rounded-2xl border border-white/10 bg-white/[.035] p-4 space-y-4">
     <div className="flex items-center justify-between gap-3">
       <span className={connected?'text-emerald-300':'text-zinc-300'}>{connected?'已连接'+(selected?' · '+selected.name:''):busy==='workspaces'?'正在检测连接…':error?'连接待确认':rows.length?'请选择工作区':'等待授权'}</span>
       {connected&&<button disabled={!!busy} className="text-[11px] text-zinc-500 hover:text-white" onClick={()=>arm(!armed)}>{armed?'取消':'强制重新授权'}</button>}
     </div>
     {rows.length>0&&<label className="block text-xs text-zinc-400">生成所用工作区
       <select className="mt-2 w-full rounded-lg bg-[#292929] p-2 text-zinc-100" disabled={!!busy} value={selected?.id||''} onChange={e=>check('workspace',e.target.value)}>
         {!selected&&<option disabled value="">选择工作区</option>}
         {rows.map(w=><option key={w.id} value={w.id}>{w.name||w.id}</option>)}
       </select></label>}
     {(!connected||armed)&&<button disabled={!!busy} onClick={()=>check('login')} className="w-full rounded-xl bg-white py-2.5 font-semibold text-black disabled:opacity-60">{busy==='login'?'请在浏览器中完成授权…':connected?'确认重新授权，可能需要重新登录':'连接 Higgsfield'}</button>}
     {error&&<p className="text-xs text-amber-300">{error}</p>}
     <p className="text-xs leading-5 text-zinc-400">生成会上传提示词和参考素材，使用所选工作区的积分。结果保存在本地资产库。</p>
   </div>
   <div className="text-xs leading-6 text-zinc-400">
    <b className="text-zinc-200">换电脑后如何连接</b>
    <p>将整个 Hig画布 文件夹复制到 Windows x64 电脑，安装 Node.js 24 后双击「启动画布.cmd」。在此点击连接，在浏览器登录并授权，然后核对工作区。</p>
    <p>如授权页未出现，可双击文件夹内的「登录Higgsfield.cmd」。返回画布后会自动检测连接。</p>
   </div>
   <a href="https://higgsfield.ai/" target="_blank" rel="noreferrer" className="flex gap-2 items-center text-zinc-300 text-xs">官网积分与历史 <ArrowUpRight size={14}/></a>
 </section>
}
