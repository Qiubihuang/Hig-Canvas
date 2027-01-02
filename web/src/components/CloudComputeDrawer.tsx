import {Component,useEffect,useState,useRef} from 'react'
import {Cloud,ArrowUpRight,X} from 'lucide-react'
import {useStudioStore} from '../store/studioStore'

import {clearPrices} from './useCreditQuote'

type Workspace={id:string,name:string,selected:boolean}
export class CloudComputeDrawer extends Component<{embedded?:boolean}> {
 state={failed:false}
 static getDerivedStateFromError(){return {failed:true}}
 render(){
   if(!this.state.failed)return <CloudAccount embedded={this.props.embedded}/>
   return <div role="alert" className="p-4 text-sm text-zinc-300">
     生成账号面板加载失败
     <button className="ml-3 text-zinc-100 underline underline-offset-4" onClick={()=>this.setState({failed:false})}>重新打开</button>
   </div>
 }
}

function DoubaoConnection(){
 const state=()=>document.documentElement.dataset.higDoubaoVersion!=='2'?'missing':document.documentElement.dataset.higDoubao?'ready':'unbound'
 const [connection,setConnection]=useState(state)
 const [link,setLink]=useState(document.documentElement.dataset.higDoubaoChat||'')
 const [note,setNote]=useState('')
 const [busy,setBusy]=useState(false)
 useEffect(()=>{
   const refresh=()=>{
     setConnection(state())
     setLink(document.documentElement.dataset.higDoubaoChat||'')
   }
   const saved=(e:Event)=>{
     setBusy(false)
     setNote((e as CustomEvent<string>).detail||'已保存')
   }
   refresh()
   window.addEventListener('hig-doubao-status',refresh)
   window.addEventListener('hig-doubao-saved',saved)
   return ()=>{
     window.removeEventListener('hig-doubao-status',refresh)
     window.removeEventListener('hig-doubao-saved',saved)
   }
 },[])
 function save(){
   const value=link.trim()
   const match=value.match(/^https:\/\/www\.doubao\.com\/chat\/(\d+)\/?(?:[?#].*)?$/)
   if(value&&!match)return setNote('请粘贴具体对话的链接，末尾应为数字')
   if(window.dispatchEvent(new Event('hig-doubao-probe',{cancelable:true})))return setNote('请刷新画布后重试')
   const detail=match?'https://www.doubao.com/chat/'+match[1]:''
   setLink(detail)
   setBusy(true)
   window.dispatchEvent(new CustomEvent('hig-doubao-save',{detail}))
 }
 return <>
   <div className="flex items-center justify-between"><b>豆包网页版</b>
     <span className="client-state" role="status" data-state={connection==='ready'?'verified':'unknown'}>
       {connection==='ready'?'已绑定对话':connection==='unbound'?'待绑定':'扩展未连接'}
     </span>
   </div>
   {document.documentElement.dataset.higDoubaoClient?<>
     <form className="flex gap-2" onSubmit={e=>{e.preventDefault();if(!busy)save()}}>
       <input className="min-w-0 flex-1 rounded-lg bg-black/25 px-3 py-2 text-xs" aria-label="豆包对话链接" placeholder="粘贴豆包对话链接（可选）" value={link} disabled={busy} onChange={e=>{setLink(e.target.value);setNote('')}}/>
       <button className="rounded-lg bg-white/10 px-3 text-xs" disabled={busy}>保存</button>
     </form>
     {note&&<div role="status" className="text-xs">{note}</div>}
     <p className="text-xs leading-5 text-zinc-400">留空保存或原对话已删除时，点击「豆包生成」后倒计时 2 秒，自动新建、置顶并绑定「生成图片」。</p>
   </>:<p className="text-xs text-zinc-400">请更新 Hig 扩展并刷新画布和豆包页面。</p>}
   {connection==='unbound'&&<a className="text-xs" href="https://www.doubao.com/chat/" target="_blank" rel="noreferrer">打开豆包 ↗</a>}
 </>
}

function GenerationAccounts(){

 const [status,setStatus]=useState({connected:false,message:'正在检测…'})
 const [busy,setBusy]=useState(false)
 useEffect(()=>{
   let active=true
   const check=async()=>{
     try{
       const r=await fetch('/api/chatgpt/status',{cache:'no-store'})
       if(!r.ok)throw Error()
       const data=await r.json()
       if(active)setStatus(data)
     }catch{if(active)setStatus({connected:false,message:'检测失败，请检查画布服务版本'})}
   }
   void check()
   window.addEventListener('focus',check)
   return ()=>{active=false;window.removeEventListener('focus',check)}
 },[])
 async function login(){
   setBusy(true)
   try{
     const r=await fetch('/api/agent/clients/codex/setup',{method:'POST',headers:{'Content-Type':'application/json','X-Hig-Chat':'1'},body:'{}'})
     const data=await r.json()
     setStatus({connected:false,message:data.message||data.error||'请完成登录'})
   }catch{setStatus({connected:false,message:'无法打开登录窗口'})}
   finally{setBusy(false)}
 }
 return <div className="space-y-3">
   <p className="text-xs text-zinc-400">在图片节点选择模型。视频和超分使用 Higgsfield。</p>
   <div className="rounded-2xl border border-white/10 bg-white/[.035] p-4 space-y-2">
     <div className="flex items-center justify-between"><b>ChatGPT</b>
       {!status.connected&&<button disabled={busy} className="rounded-lg bg-white/10 px-3 py-1 text-xs" onClick={login}>登录 Codex</button>}</div>
     <span role="status" className="client-state" data-state={status.connected?'verified':'unknown'}>{status.message}</span>
     <p className="text-xs leading-5 text-zinc-400">通过本机 Codex 发送提示词和参考图，使用 ChatGPT 账号额度。可用性取决于账号权限。生成失败不会切换账号。</p>
   </div>
   <div className="rounded-2xl border border-white/10 bg-white/[.035] p-4 space-y-2"><DoubaoConnection/>
   </div>
 </div>
}

function CloudAccount({embedded=false}:{embedded?:boolean}){
 const {connected}=useStudioStore(s=>s.comfy)
 const close=useStudioStore(s=>s.setSidebarTab)
 const [busy,setBusy]=useState('')
 const [error,setError]=useState('')
 const [rows,setRows]=useState<Workspace[]>([])
 const [armed,arm]=useState(false)
 const pending=useRef<AbortController|null>(null)
 const hasRows=useRef(false)
 async function check(action='workspaces',id?:string){
   if(pending.current)return
   if(action==='login'&&useStudioStore.getState().comfy.connected&&!armed)return
   const controller=new AbortController()
   pending.current=controller
   const {signal}=controller
   arm(false)
   setBusy(action);setError('')
   try{
     if(action!=='workspaces'){
       const r=await fetch('/api/higgsfield/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id})})
       const status=await r.json()
       if(!r.ok || typeof status?.connected!=='boolean')throw Error(status?.error||'授权失败，请重试')
       clearPrices()
       if(signal.aborted)return
       useStudioStore.setState({comfy:status})
     }
     const res=await fetch('/api/higgsfield/workspaces',{cache:'no-store',signal})
     const list=await res.json()
     if(signal.aborted)return
     if(!res.ok || !Array.isArray(list))throw Error(list?.error||'未取得工作区')
     if(!list.every(w=>typeof w?.id==='string' && w.id && typeof w.selected==='boolean' &&
        (w.name==null || typeof w.name==='string')))throw Error('工作区数据异常，请重新检测')
     hasRows.current=list.length>0
     setRows(list)
     const connected=list.some(w=>w.selected)
     useStudioStore.setState(s=>s.comfy.connected===connected?s:{comfy:{...s.comfy,connected}})
     if(!list.length)throw Error('没有可用工作区，请重新授权')
   }catch(e){
     if(!signal.aborted)setError(e instanceof SyntaxError?'工作区响应异常':(e as Error).message)
   }finally{
     if(pending.current===controller){pending.current=null;setBusy('')}
   }
 }
 useEffect(()=>{
   const detect=()=>{if(!document.hidden)void check()}
   detect()
   window.addEventListener('focus',detect)
   document.addEventListener('visibilitychange',detect)
   const timer=window.setInterval(()=>{
     if(!useStudioStore.getState().comfy.connected||!hasRows.current)detect()
   },12000)
   return ()=>{
     pending.current?.abort()
     pending.current=null
     window.clearInterval(timer)
     window.removeEventListener('focus',detect)
     document.removeEventListener('visibilitychange',detect)
   }
 },[])
 const selected=rows.find(w=>w.selected)
 const nameOf=(w:Workspace)=>/^(null|undefined)$/i.test(w.name?.trim())?'':w.name?.trim()||''
 const workspaceName=selected&&nameOf(selected)
 return <section className="p-3 text-sm text-zinc-200 space-y-4">
   <header className="flex items-center gap-2"><Cloud size={18}/><b className="grow">生成账号</b>{!embedded&&<button onClick={()=>close(null)}><X size={16}/></button>}</header>
   <GenerationAccounts/>
   <div className="rounded-2xl border border-white/10 bg-white/[.035] p-4 space-y-4">
     <b>Higgsfield</b>
     <div className="flex items-center justify-between gap-3">
       <span role="status" data-state={error?'failed':connected?'verified':busy?'pending':'unknown'} className="client-state !text-sm">{error?'连接待确认':connected?'已连接'+(workspaceName?' · '+workspaceName:''):busy==='workspaces'?'正在检测连接…':rows.length?'请选择工作区':'等待授权'}</span>
       {connected&&<button disabled={!!busy} className="text-[11px] text-zinc-500 hover:text-white" onClick={()=>arm(!armed)}>{armed?'取消':'强制重新授权'}</button>}
     </div>
     {rows.length>0&&<label className="block text-xs text-zinc-400">生成所用工作区
       <select className="mt-2 w-full rounded-lg bg-[#292929] p-2 text-zinc-100" disabled={!!busy} value={selected?.id||''} onChange={e=>check('workspace',e.target.value)}>
         {!selected&&<option disabled value="">选择工作区</option>}
         {rows.map(w=><option key={w.id} value={w.id}>{nameOf(w)||'未命名工作区'}</option>)}
       </select></label>}
     {(!connected||armed)&&<button disabled={!!busy} onClick={()=>check('login')} className="w-full rounded-xl bg-white py-2.5 font-semibold text-black disabled:opacity-60">{busy==='login'?'请在浏览器中完成授权…':connected?'确认重新授权，可能需要重新登录':'连接 Higgsfield'}</button>}
      {error&&<p role="alert" className="text-xs text-amber-300">{error}
       <button className="ml-2 text-zinc-100 underline underline-offset-4" disabled={!!busy} onClick={()=>check()}>重新检测</button>
     </p>}
     <p className="text-xs leading-5 text-zinc-400">生成会上传提示词和参考素材，使用所选工作区的积分。结果保存在本地资产库。</p>
   </div>
   <div className="text-xs leading-6 text-zinc-400">
    <b className="text-zinc-200">换电脑后如何连接</b>
    <p>安装 Node.js 24 后，Windows 双击「启动画布.cmd」，Mac 双击「启动画布.command」。在此点击连接，在浏览器登录并授权，然后核对工作区。</p>
    <p>如授权页未出现，可双击文件夹内的「登录Higgsfield.cmd」或 Mac 版「登录Higgsfield.command」。返回画布后会自动检测连接。</p>
   </div>
   <a href="https://higgsfield.ai/" target="_blank" rel="noreferrer" className="flex gap-2 items-center text-zinc-300 text-xs">官网积分与历史 <ArrowUpRight size={14}/></a>
 </section>
}
