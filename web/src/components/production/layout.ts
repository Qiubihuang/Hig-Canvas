import { create } from 'zustand'
import { useSyncExternalStore } from 'react'
import { useStudioStore as studio } from '../../store/studioStore'
import {stopNavigationPan} from '../../store/navigationPan'
import type { FinalFile, Source } from '../../store/production'

export type View='list'|'grid'|'canvas'
type Pane='projects'|'chat'|'files'
type ReadingPane='chat'|'documents'
type Layout={
  showTests?:boolean
  enabled:boolean
  mode:View
  projects:boolean
  chat:boolean
  reading:ReadingPane
  files:boolean
  popup:'export'|'editor'|'mcp'|null
  mobile:Pane|null
  choice:(Source & {url?:string})|null
  playNode?:Source
  locatedNode?:string
  pendingSource?:Source
  linkedTake?:Source & {url?:string}
}
const layoutKey='hig.production.layout'
function preference(){
  try{return localStorage.getItem(layoutKey)??sessionStorage.getItem(layoutKey)}
  catch{return sessionStorage.getItem(layoutKey)}
}
function rememberLayout(enabled:boolean){
  const value=enabled?'managed':'simple'
  sessionStorage.setItem(layoutKey,value)
  try{localStorage.setItem(layoutKey,value)}catch{/* Fall back to the session. */}
}
const last=sessionStorage.getItem('hig.production')
const initial=preference()
const paneVisible=(key:Pane)=>sessionStorage.getItem('hig.production.pane.'+key)!=='closed'
export const useFilm=create<Layout>(()=>({
  enabled:initial?initial==='managed':!!last,mode:last==='grid'||last==='canvas'?last:'list',
  projects:paneVisible('projects'),chat:paneVisible('chat'),files:paneVisible('files'),
  reading:sessionStorage.getItem('hig.production.reading')==='documents'?'documents':'chat',
  popup:null,mobile:null,choice:null,
}))
export const film=useFilm.setState
function subscribe(resize:()=>void){
  window.addEventListener('resize',resize)
  return ()=>window.removeEventListener('resize',resize)
}
export const useNarrow=()=>useSyncExternalStore(subscribe,()=>innerWidth<1000)
useFilm.subscribe((s,prev)=>{
  if(s.reading!==prev.reading)sessionStorage.setItem('hig.production.reading',s.reading)
  for(const key of ['projects','chat','files'] as const){
    if(s[key]!==prev[key])sessionStorage.setItem('hig.production.pane.'+key,s[key]?'open':'closed')
  }
  if(s.enabled===prev.enabled&&s.mode===prev.mode)return
  if(s.enabled)sessionStorage.setItem('hig.production',s.mode)
  else sessionStorage.removeItem('hig.production')
})

export function enterProjectLayout(){
  const s=studio.getState()
  const pref=preference()
  let enabled=pref==='managed'
  if(!pref){
    // Migrate the first workspace only. Later projects must respect the global layout.
    const legacy=sessionStorage.getItem(layoutKey+'.'+s.projectId)
    enabled=legacy?legacy==='managed':useFilm.getState().enabled||!!s.production.archive?.key
    rememberLayout(enabled)
  }
  if(enabled)studio.setState({storyboardOpen:false,activeSidebarTab:null,agentOpen:false,editorDockOpen:false})
  film({enabled,choice:null,popup:null,mobile:null,linkedTake:undefined,pendingSource:undefined,locatedNode:undefined,playNode:undefined})
}

export function toggleFilm(){
  const enabled=!useFilm.getState().enabled
  rememberLayout(enabled)
  studio.setState({activeSidebarTab:null,editorDockOpen:false,storyboardOpen:false,agentOpen:false,agentPickMode:false})
  film({enabled,popup:null,mobile:null,choice:null,locatedNode:undefined})
}
export function setView(mode:View,pendingSource?:Source){
  if(mode!=='canvas')stopNavigationPan()
  studio.setState({agentOpen:false,activeSidebarTab:null,editorDockOpen:false})
  film({mode,mobile:innerWidth<1000&&mode!=='canvas'?'files':null,popup:null,playNode:undefined,pendingSource})
}

export function switchView(mode:View){
  const {mode:before,choice,linkedTake}=useFilm.getState()
  if(mode===before)return
  if(mode==='canvas'&&choice){
    focus(choice,{keepZoom:true})
    return
  }
  if(before==='canvas'){
    const {activeCanvasId:canvasId,selectedNodeIds,nodes}=studio.getState()
    const node=selectedNodeIds.length===1&&nodes.find(n=>n.id===selectedNodeIds[0])
    const selected=node&&['image','video','audio','editor'].includes(node.kind)?node:null
    const same=selected&&linkedTake?.canvasId===canvasId&&linkedTake.nodeId===selected.id
    film({choice:selected?{canvasId,nodeId:selected.id,url:same?linkedTake?.url:selected.mediaUrl}:null})
  }
  setView(mode)
}
export function togglePane(key:Pane){
  const s=useFilm.getState()
  if(innerWidth<1000)film({mobile:s.mobile===key?null:key})
  else film({[key]:!s[key]})
}
export function toggleReading(reading:ReadingPane){
  const s=useFilm.getState()
  if(reading===s.reading)return togglePane('chat')
  if(innerWidth<1000)film({reading,mobile:'chat'})
  else film({reading,chat:true})
}
export function review(choice:Layout['choice']){
  if(useFilm.getState().mode==='canvas')setView('list')
  film({choice:choice&&{...choice},popup:null,mobile:null})
}

let pendingFocus=0
export function focus(source:Source & {url?:string},{keepZoom=false}={}){
  cancelAnimationFrame(pendingFocus)
  stopNavigationPan()
  const s=studio.getState()
  const page=s.canvases.find(c=>c.id===source.canvasId)
  if(!page||!(page.id===s.activeCanvasId?s.nodes:page.nodes).some(n=>n.id===source.nodeId)){
    s.pushToast('原画布或节点已移除','info')
    return
  }
  if(page.id!==s.activeCanvasId)s.switchCanvas(page.id)
  film({choice:null,linkedTake:{canvasId:source.canvasId,nodeId:source.nodeId,url:source.url}})
  setView('canvas',source)
  pendingFocus=requestAnimationFrame(()=>{
    pendingFocus=0
    const current=studio.getState()
    if(current.projectId!==s.projectId||current.activeCanvasId!==page.id||useFilm.getState().mode!=='canvas')return
    const group=current.groups.find(g=>g.collapsed&&g.nodeIds.includes(source.nodeId))
    if(group)studio.setState({groups:current.groups.map(g=>g===group?{...g,collapsed:false}:g)})
    film({locatedNode:source.nodeId,pendingSource:undefined})
    current.focusNode(source.nodeId,keepZoom?s.zoom:undefined,keepZoom&&page.id===s.activeCanvasId)
    if(current.nodes.some(n=>n.id===source.nodeId&&n.kind==='video'&&n.mediaUrl))
      film({playNode:{canvasId:page.id,nodeId:source.nodeId}})
  })
}


// Build a new cut from frozen files. Never overwrite a cut that has already been edited.
export function newCut(files:FinalFile[]){
  const s=studio.getState()
  const x=s.nodes.length?Math.max(...s.nodes.map(n=>n.x+n.width))+96:120
  const editor=s.addNode('editor',x,120,{title:'定稿剪辑',editorData:{
    projectTitle:s.projectName,exportResolution:'1280x720',fps:24,
    clips:files.filter(f=>f.kind==='video').map(f=>({
      id:crypto.randomUUID(),sourceNodeId:f.nodeId,title:f.title,url:f.url,duration:f.duration||5,
      trimStart:0,trimEnd:f.duration||5,speed:1,fadeIn:0,fadeOut:0,nativeVolume:1,muteNative:false,
    })),
    audioTracks:files.filter(f=>f.kind==='audio').map(f=>({
      id:crypto.randomUUID(),kind:'bgm' as const,title:f.title,url:f.url,startTime:0,duration:f.duration||10,volume:0.85,muted:false,
    }))
  }})
  film({popup:null})
  s.setExpandedPanelNode(editor.id)
}
