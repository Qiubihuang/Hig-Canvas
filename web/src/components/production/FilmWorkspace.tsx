import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {Check,ChevronDown,Maximize2} from 'lucide-react'
import {useStudioStore as studio} from '../../store/studioStore'
import {canvasLibrary,sameSource,type Item} from '../../store/production'
import {enterProjectLayout,film,review,useFilm,useNarrow} from './layout'
import {Journal,Projects} from './FilmJournal'
import {FilmDocuments} from './FilmDocuments'
import {useStageBounds} from './stageBounds'
import {Files,Preview} from './FilmFiles'
import {Access,Approval,Cut,ExportFiles,Modal,type Edit} from './FilmDialogs'

function CanvasStage({selected}:{selected?:Item}){
  const ref=useRef<HTMLDivElement>(null)
  const page=studio(s=>s.activeCanvasId)
  const fit=()=>studio.getState().fitView(innerWidth,innerHeight)
  const files=studio(s=>s.production.files)
  const final=selected&&files.find(f=>sameSource(f,selected))
  useLayoutEffect(()=>{
    const el=ref.current!
    const surface=document.querySelector<HTMLElement>('[data-canvas-surface]')!
    const align=()=>{
      const r=el.getBoundingClientRect()
      useStageBounds.setState({area:{left:r.left+8,right:r.right-8}})
      surface.style.setProperty('--film-left',r.left+'px')
      surface.style.setProperty('--film-right',innerWidth-r.right+'px')
    }
    align()
    const observer=new ResizeObserver(align)
    observer.observe(el)
    const cameraKey='hig.production.viewport.'+studio.getState().projectId+'.'+page
    const saved=sessionStorage.getItem(cameraKey)
    sessionStorage.removeItem(cameraKey)
    const [x,y,z]=saved?.split(',').map(Number)??[]
    if([x,y,z].every(Number.isFinite)&&z>0)studio.getState().setViewport(x,y,z)
    else if(useFilm.getState().pendingSource?.canvasId!==page)fit()
    const remember=()=>{
      const s=studio.getState()
      if(s.activeCanvasId===page)sessionStorage.setItem(cameraKey,[s.panX,s.panY,s.zoom].join(','))
    }
    window.addEventListener('pagehide',remember)
    return ()=>{
      window.removeEventListener('pagehide',remember)
      observer.disconnect()
      useStageBounds.setState({area:null})
      surface.style.removeProperty('--film-left')
      surface.style.removeProperty('--film-right')
    }
  },[page])
  return <div className="fm-stage" ref={ref}>
    <div className="fm-stage-tools">
      <button title="适合可见画布" onClick={fit}><Maximize2/></button>
      {selected&&selected.takes.length>0&&<button className="fm-strong" title="查看历史版本" onClick={()=>review(selected)}>
        {final&&<Check/>}{selected.takes.length} 个版本<ChevronDown/></button>}
    </div>
  </div>
}

function Divider({pane}:{pane:'projects'|'chat'|'files'}){
  const ref=useRef<HTMLDivElement>(null)
  const side=pane==='files'?-1:1
  const key='fm.width.'+pane
  useLayoutEffect(()=>{
    const handle=ref.current!
    const target=(side===1?handle.previousElementSibling:handle.nextElementSibling) as HTMLElement
    target.style.width=localStorage.getItem(key)||''
    return ()=>{target.style.width=''}
  },[key,side])
  return <div className="fm-divider" role="separator" aria-orientation="vertical" title="拖动调宽，双击恢复" ref={ref}
    onDoubleClick={e=>{
      const el=e.currentTarget
      const target=(side===1?el.previousElementSibling:el.nextElementSibling) as HTMLElement
      target.style.width=''
      localStorage.removeItem(key)
    }}
    onPointerDown={e=>{
      const el=e.currentTarget
      const target=(side===1?el.previousElementSibling:el.nextElementSibling) as HTMLElement
      const middle=el.parentElement!.querySelector<HTMLElement>('.fm-preview,.fm-stage')!
      const origin=e.clientX,start=target.offsetWidth,max=start+middle.offsetWidth-260
      el.setPointerCapture(e.pointerId)
      el.onpointermove=ev=>{
        target.style.width=Math.max(pane==='projects'?150:210,Math.min(max,start+side*(ev.clientX-origin)))+'px'
      }
      el.onlostpointercapture=()=>{el.onpointermove=null;if(target.style.width)localStorage.setItem(key,target.style.width)}
    }}/>
}

function Workspace(){
  const layout=useFilm()
  const {mode,popup}=layout
  const pages=studio(s=>s.canvases)
  const active=studio(s=>s.activeCanvasId)
  const nodes=studio(s=>s.nodes)
  const selection=studio(s=>s.selectedNodeIds)
  const allFiles=studio(s=>s.production.files)
  const [edit,show]=useState<Edit>()
  const {items,finals:files,test}=useMemo(()=>canvasLibrary(pages,active,nodes,allFiles),[pages,active,nodes,allFiles])
  const selected=selection.length===1?items.find(i=>selection[0]===i.nodeId):undefined
  const firstFinal=files.find(f=>f.folder==='成片')||files[0]
  const defaultSource=selected||firstFinal||items.find(i=>i.takes.length)||items[0]
  const choice=layout.choice?.canvasId===active?layout.choice:null
  const current=mode==='canvas'?(layout.pendingSource?.canvasId===active?layout.pendingSource:selected):choice||defaultSource
  const item=current&&items.find(i=>sameSource(i,current))
  const final=current&&files.find(f=>sameSource(f,current))
  const related=item?.node.archiveKey?items.filter(i=>i.node.archiveKey===item.node.archiveKey||i.takes.some(v=>v.series&&item.takes.some(t=>t.series===v.series))):[]
  const url=choice?.url||(!choice&&!selected&&firstFinal?.url)||item?.node.mediaUrl
  const take=item?.takes.find(v=>v.url===url)||(final&&url===final.url?final:undefined)||item?.takes[item.takes.length-1]||final
  const link=item?{canvasId:item.canvasId,nodeId:item.nodeId,title:item.node.title}:undefined
  const narrow=useNarrow()
  useLayoutEffect(()=>{film({choice:null});show(undefined)},[active])
  useEffect(()=>{
    if(!narrow||!layout.mobile)return
    function dismiss(e:KeyboardEvent){
      if(e.key==='Escape'&&!document.querySelector('dialog[open]'))film({mobile:null})
    }
    window.addEventListener('keydown',dismiss)
    return ()=>window.removeEventListener('keydown',dismiss)
  },[layout.mobile,narrow])
  const visible=(pane:'projects'|'chat'|'files')=>narrow?layout.mobile===pane:layout[pane]
  const close=()=>film({popup:null})
  return <>
    <main className="fm fm-main" data-view={mode} data-mobile={narrow?layout.mobile:undefined}
      onKeyDown={e=>{if(e.key!=='Escape'&&!((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'))e.stopPropagation()}}>
      {narrow&&layout.mobile&&<button className="fm-curtain" aria-label="收起侧栏" onClick={()=>film({mobile:null})}/>}
      {visible('projects')&&<Projects/>}
      {!narrow&&layout.projects&&<Divider pane="projects"/>}
      <div className="fm-chat-slot" hidden={!visible('chat')}>
        <div className="h-full" hidden={layout.reading!=='chat'}><Journal link={link}/></div>
        {layout.reading==='documents'&&<FilmDocuments/>}
      </div>
      {!narrow&&layout.chat&&<Divider pane="chat"/>}
      {mode==='canvas'?<CanvasStage selected={selected}/>:<Preview item={item} take={take} final={final} related={related}
        onApprove={()=>{if(item&&take)show({item,url:take.url})}} onEdit={file=>show({file})}/>}
      {!narrow&&layout.files&&<Divider pane="files"/>}
      {visible('files')&&<Files key={active} items={items} finals={files} test={test} current={current} onEdit={file=>show({file})}/>}
    </main>
    {edit&&<Approval edit={edit} close={()=>show(undefined)}/>}
    {popup&&<Modal key={popup} title={{mcp:'连接 Codex',editor:'剪辑',export:'导出'}[popup]} close={close}>
      {popup==='mcp'?<Access/>:popup==='editor'?<Cut/>:<ExportFiles/>}
    </Modal>}
  </>
}

export function Production(){
  const enabled=useFilm(s=>s.enabled)
  const id=studio(s=>s.projectId)
  useLayoutEffect(enterProjectLayout,[id])
  return enabled?<Workspace key={id}/>:null
}
