import {Desk} from './components/Desk';
import { StudioHome } from './components/StudioHome';
import React, { useEffect } from 'react';
import { InfiniteCanvas } from './components/InfiniteCanvas';
import { Production } from './components/production/FilmWorkspace'
import { useStudioStore } from './store/studioStore';

export default function App() {
  const bootstrap = useStudioStore((s) => s.bootstrap);

  useEffect(() => {
    const show=()=>{
      useStudioStore.setState({activeSidebarTab:null,agentOpen:false,editorDockOpen:false,expandedPanelNodeId:null,mcpEditing:false});
      sessionStorage.setItem('hig.view','home');setHome(true);
    };
    window.addEventListener("studio-home",show);
    bootstrap().finally(()=>setReady(true));
    return ()=>window.removeEventListener("studio-home",show);
  }, [bootstrap]);

  const [home,setHome]=React.useState(()=>sessionStorage.getItem('hig.view')!=='canvas');
  const [ready,setReady]=React.useState(false);
  useEffect(()=>{
    if(!ready)return
    let checking=false
    const refresh=async()=>{
      if(checking||document.hidden||useStudioStore.getState().comfy.connected)return
      checking=true
      try{await useStudioStore.getState().refreshComfy()}finally{checking=false}
    }
    void refresh()
    const timer=window.setInterval(refresh,10000)
    window.addEventListener('focus',refresh)
    document.addEventListener('visibilitychange',refresh)
    return ()=>{window.clearInterval(timer);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh)}
  },[ready])
  if(!ready)return <div className="fixed inset-0 grid place-items-center bg-zinc-950 text-zinc-400">正在载入画布…</div>
  return <><IdleScreen/><InfiniteCanvas suspended={home}/>{!home&&<><Desk/><Production/></>}{home&&<StudioHome enter={()=>{sessionStorage.setItem('hig.view','canvas');setHome(false)}}/>}</>;
}

function IdleScreen(){
  const [idle,setIdle]=React.useState(false)
  const [waiting,setWaiting]=React.useState(false)
  const dialog=React.useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const pause=()=>setIdle(true)
    window.addEventListener('hig-idle',pause)
    return ()=>window.removeEventListener('hig-idle',pause)
  },[])
  useEffect(()=>{
    if(!idle)return
    dialog.current?.showModal()
    let cancelled=false
    async function check(){
      try{
        const r=await fetch('/api/health',{cache:'no-store',signal:AbortSignal.timeout(2000)})
        if((await r.json()).service!=='Qiyu Studio Server'||cancelled)return
        cancelled=true
        window.dispatchEvent(new Event('hig-resume'))
        setIdle(false);setWaiting(false)
      }catch{}
    }
    const timer=window.setInterval(check,waiting?1000:10000)
    const timeout=window.setTimeout(()=>setWaiting(false),35000)
    return ()=>{cancelled=true;clearInterval(timer);clearTimeout(timeout)}
  },[idle,waiting])
  return idle?<dialog ref={dialog} onCancel={e=>e.preventDefault()} className="m-auto rounded-2xl border border-white/10 bg-neutral-900 p-8 text-center text-white backdrop:bg-black/75">
    {navigator.platform.startsWith('Mac') ? <>
      <h2 className="text-lg font-semibold">画布已休眠</h2>
      <p className="mt-4 text-sm text-neutral-400">双击「启动画布.command」恢复服务</p>
    </> : <>
    <h2 className="text-lg font-semibold">画布已休眠</h2>
    <p className="mt-2 mb-5 text-sm text-neutral-400">闲置 6 小时，本地服务已关闭。</p>
    <a className="inline-block rounded-xl bg-white px-5 py-2 text-sm text-black" href="higcanvas://start" onClick={e=>waiting?e.preventDefault():setWaiting(true)}>{waiting?'等待服务启动…':'启动画布'}</a>
    <p className="mt-4 text-xs text-neutral-400">也可双击「启动画布.cmd」恢复服务</p>
    </>}
  </dialog>:null
}
