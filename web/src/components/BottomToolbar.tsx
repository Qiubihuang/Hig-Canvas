import React, {useEffect,useRef,useState} from 'react'
import {Check,ChevronDown,Waypoints,GalleryHorizontal,EyeOff} from 'lucide-react'
import {useStudioStore} from '../store/studioStore'

import {Storyboard} from './Storyboard'

export function BottomToolbar({onFitView}:{onFitView:()=>void}){
  const toolMode=useStudioStore(s=>s.toolMode)
  const zoom=useStudioStore(s=>s.zoom)
  const snap=useStudioStore(s=>s.snapToGrid)
  const agentOpen=useStudioStore(s=>s.agentOpen)
  const agentRunning=useStudioStore(s=>s.agentRunning)
  const setAgentOpen=useStudioStore(s=>s.setAgentOpen)
  const tab=useStudioStore(s=>s.activeSidebarTab)
  const expanded=useStudioStore(s=>s.sidebarExpanded)
  const dock=useStudioStore(s=>s.editorDockOpen)
  const canvasId=useStudioStore(s=>s.activeCanvasId)
  const board=useStudioStore(s=>s.storyboardOpen)
  const setBoard=(storyboardOpen:boolean)=>useStudioStore.setState(storyboardOpen?{storyboardOpen}:{storyboardOpen,agentPickMode:false})
  const [menu,setMenu]=useState('')
  const bar=useRef<HTMLDivElement>(null)
  const state=useStudioStore.getState
  const hidden=localStorage.getItem('wire-mode')==='隐藏'
  function toggleEdges(){
    if(!hidden)localStorage.setItem('wire-before-hide',localStorage.getItem('wire-mode')||'全部')
    localStorage.setItem('wire-mode',hidden?localStorage.getItem('wire-before-hide')||'全部':'隐藏')
    window.dispatchEvent(new Event('desk-display'))
    setMenu('')
  }
  const previous=useRef<{panX:number,panY:number,zoom:number}|null>(null)
  function finish(keep:boolean){
    if(!keep&&previous.current){
      state().undo()
      useStudioStore.setState(previous.current)
    }
    previous.current=null
    setMenu('')
  }
  function tidy(){
    const {nodes,panX,panY,zoom,autoLayout}=state()
    if(!nodes.length||previous.current||board)return
    previous.current={panX,panY,zoom}
    autoLayout()
    onFitView()
    setMenu('tidy')
  }
  useEffect(()=>{previous.current=null;setMenu('')},[canvasId])
  useEffect(()=>{
    function outside(e:MouseEvent){if(!previous.current&&!bar.current?.contains(e.target as Node))setMenu('')}
    function key(e:KeyboardEvent){
      if(previous.current&&e.key==='Enter'){e.preventDefault();finish(true);return}
      if(e.key==='Escape'){if(board&&document.querySelector('.sb-detail'))return;if(menu)finish(false);else if(!state().agentPickMode&&!((e.target as Element)?.closest?.(".libtv-glass[data-board]")))setBoard(false)}
    }
    window.addEventListener('mousedown',outside,true)
    window.addEventListener('keydown',key,true)
    window.addEventListener('canvas-tidy',tidy)
    return ()=>{
      window.removeEventListener('mousedown',outside,true)
      window.removeEventListener('keydown',key,true)
      window.removeEventListener('canvas-tidy',tidy)
    }
  },[menu,board,onFitView])
  const toggle=(id:string)=>setMenu(menu===id?'':id)
  const icon=(id:string)=><img width="16" height="16" alt="" src={'/canvas-tools/'+id+'.svg'}/>
  const scale=(z:number)=>state().setZoom(z,innerWidth/2,innerHeight/2)
  const hand=toolMode==='hand'
  if(board)return <Storyboard close={()=>setBoard(false)}/>
  return <>

    {menu==='tidy'&&<div className="fixed inset-0 z-[39]" onMouseDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()}/>}
    <div ref={bar} className="canvas-tools" data-tidying={menu==='tidy'||undefined} onMouseDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()}
      style={{left:board||!tab?68:'min(calc(100vw - 342px), '+(expanded&&tab==='assets'?736:390)+'px)',bottom:dock&&!board?178:14}}>
      {!board&&<>
        <button title={hand?'抓手工具 (H)':'移动 (V)'} onClick={()=>toggle('tool')}>{icon(hand?'hand':'cursor')}</button>
        <i/>
      </>}
      <button title="切换视图" onClick={()=>toggle('view')}>{icon('view')}</button>
      {!board&&<>
        <button title="整理画布 (Alt+Shift+F)" onClick={tidy}>{icon('tidy')}</button>
        <button title={hidden?'显示节点连线':'隐藏节点连线'} onClick={toggleEdges}>{hidden?<EyeOff/>:
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor"><circle cx="4" cy="3.5" r="1.6"/><circle cx="12" cy="12.5" r="1.6"/><path d="M5.6 3.5H11.5a2.25 2.25 0 0 1 0 4.5h-7a2.25 2.25 0 0 0 0 4.5h5.9"/></svg>}</button>
        <i/>
        <button title="缩放选项" onClick={()=>toggle('zoom')}>{Math.round(zoom*100)}%<ChevronDown size={11}/></button>
      </>}
      {menu&&<div className="canvas-tool-menu" style={{left:menu==='zoom'?146:menu==='tool'?0:38}}>
        {menu==='tool'&&<>
          <button onClick={()=>{state().setToolMode('select');setMenu('')}}>{icon('cursor')}移动<small>V</small></button>
          <button onClick={()=>{state().setToolMode('hand');setMenu('')}}>{icon('hand')}抓手工具<small>H</small></button>
        </>}
        {menu==='view'&&<>
          <p>切换视图</p>
          <button onClick={()=>{setBoard(false);setMenu('')}}><Waypoints/>节点画布{!board&&<Check/>}</button>
          <button onClick={()=>{setBoard(true);setMenu('')}}><GalleryHorizontal/>故事板{board&&<Check/>}</button>
        </>}
        {menu==='tidy'&&<>
          <p>是否保留此次整理结果？</p>
          <div className="flex gap-2"><button onClick={()=>finish(false)}>还原</button><button className="bg-white text-black" onClick={()=>finish(true)}>保留</button></div>
        </>}
        {menu==='zoom'&&<>
          <button onClick={()=>scale(zoom*1.18)}>放大<small>Ctrl +</small></button>
          <button onClick={()=>scale(zoom*.85)}>缩小<small>Ctrl −</small></button>
          <button onClick={onFitView}>适合屏幕<small>Ctrl 0</small></button><hr/>
          {[.5,1,2].map(z=><button key={z} onClick={()=>scale(z)}>缩放至{z*100}%</button>)}<hr/>
          <button onClick={state().toggleSnapGrid}>网格吸附{snap&&<Check/>}</button>
        </>}
      </div>}
    </div>
      {/* Bottom-right LibTV 创作Agent dark capsule button */}
      <button
        type="button"
        data-agent-toggle="true"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={() => setAgentOpen(!agentOpen)}
        aria-expanded={agentOpen} aria-controls="creation-assistant"
        aria-label={agentOpen?'收起创作 Agent':'打开创作 Agent'}
        className="agent-launch"
      >
        <span>{agentRunning?'创作中':'创作 Agent'}</span>
        <span className="agent-launch-ring"><span className="agent-orb"/></span>
      </button>
    </>
};
