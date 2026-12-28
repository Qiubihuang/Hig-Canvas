import {Desk} from './components/Desk';
import { StudioHome } from './components/StudioHome';
import React, { useEffect } from 'react';
import { InfiniteCanvas } from './components/InfiniteCanvas';
import { useStudioStore } from './store/studioStore';

export default function App() {
  const bootstrap = useStudioStore((s) => s.bootstrap);

  useEffect(() => {
    const show=()=>{
      useStudioStore.setState({activeSidebarTab:null,agentOpen:false,editorDockOpen:false,expandedPanelNodeId:null});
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
  return <><InfiniteCanvas suspended={home}/>{!home&&<Desk/>}{home&&<StudioHome enter={()=>{sessionStorage.setItem('hig.view','canvas');setHome(false)}}/>}</>;
}
