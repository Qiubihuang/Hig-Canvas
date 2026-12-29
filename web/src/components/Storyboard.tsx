import React,{useState} from 'react'
import {MessageSquarePlus,Check,ChevronDown,Search,Plus,FileText,Music,Play,Image as Picture,Waypoints,ArrowDownAZ} from 'lucide-react'
import {useStudioStore} from '../store/studioStore'
import type {CanvasNode} from '../types/canvas'
import {previewUrl} from './PreviewTile'
import {MediaDetail} from './MediaDetail'
import {ChevronLeft,ChevronRight} from 'lucide-react'
import './storyboard.css'

const defaults={assets:49,text:26,images:54,notes:71}
type Axis=keyof typeof defaults
function Split({axis}:{axis:Axis}){
  const vertical=axis==='assets'||axis==='text'
  function change(el:HTMLElement,value:number){
    const percent=Math.max(axis==='assets'?28:15,Math.min(axis==='assets'?78:85,value))
    el.closest<HTMLElement>('[data-canvas-surface]')?.style.setProperty('--sb-'+axis,percent+'%')
    el.setAttribute('aria-valuenow',String(Math.round(percent)))
  }
  return <div className={'sb-divider '+(vertical?'vertical':'horizontal')} role="separator" tabIndex={0}
    aria-label={{assets:'项目素材宽度',text:'文本栏宽度',images:'图片栏高度',notes:'文本栏高度'}[axis]}
    aria-orientation={vertical?'vertical':'horizontal'}
    onDoubleClick={e=>change(e.currentTarget,defaults[axis])}
    onKeyDown={e=>{
      if(!['ArrowLeft','ArrowUp','ArrowRight','ArrowDown'].includes(e.key))return
      e.preventDefault()
      change(e.currentTarget,Number(e.currentTarget.getAttribute('aria-valuenow')||defaults[axis])+(['ArrowLeft','ArrowUp'].includes(e.key)?-2:2))
    }}
    onPointerDown={e=>{if(e.button===0){e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId)}}}
    onPointerMove={e=>{
      const el=e.currentTarget
      if(!el.hasPointerCapture(e.pointerId))return
      const rect=(axis==='assets'?el.closest('.sb-root')!:el.parentElement!).getBoundingClientRect()
      change(el,100*(vertical?(e.clientX-rect.left)/rect.width:(e.clientY-rect.top)/rect.height))
    }}/>
}
const labels={文本:['全部','剧本','其他'],音频:['全部'],图片:['全部','角色','场景','物品','其他'],视频:['全部','视频片段','成片']}
type Kind=keyof typeof labels
function kind(n:CanvasNode):Kind|undefined{
  if(n.kind==='image')return '图片'
  if(n.kind==='video')return '视频'
  if(n.kind==='audio')return '音频'
  if(n.kind==='text'||n.kind.startsWith('script'))return '文本'
}
function category(n:CanvasNode){
  if(n.kind.startsWith('script'))return '剧本'
  if(n.kind==='video')return /成片|导出/.test(n.title)?'成片':'视频片段'
  if(n.kind==='image'){
    if(/人物|人像|角色|定妆/.test(n.title))return '角色'
    if(/场景|环境|风景/.test(n.title))return '场景'
    if(/物品|道具|产品/.test(n.title))return '物品'
  }
  return '其他'
}
export function Storyboard({close}:{close:()=>void}){
  const nodes=useStudioStore(s=>s.nodes)
  const canvases=useStudioStore(s=>s.canvases)
  const active=useStudioStore(s=>s.activeCanvasId)
  const attached=useStudioStore(s=>s.agentAttachedNodeIds)
  const [search,setSearch]=useState(false)
  const [query,setQuery]=useState('')
  const [sort,setSort]=useState(false)
  const [filters,setFilters]=useState<Partial<Record<Kind,string>>>({})
  const [fold,setFold]=useState<Partial<Record<Kind,boolean>>>({})
  const items=React.useMemo(()=>{
    const list=canvases.flatMap(c=>(c.id===active?nodes:c.nodes).map(n=>({n,canvas:c.id})))
      .filter(({n})=>(n.title+' '+(n.prompt||'')).toLowerCase().includes(query.trim().toLowerCase()))
    return sort?list.sort((a,b)=>a.n.title.localeCompare(b.n.title,'zh',{numeric:true})):list
  },[nodes,canvases,active,query,sort])
  type Entry={id:string,canvas:string}
  const [history,visit]=useState<{entries:(Entry|null)[],index:number}>({entries:[null],index:0})
  const current=history.entries[history.index]
  const detail=current?.canvas===active?nodes.find(n=>n.id===current.id):undefined
  React.useEffect(()=>{if(current&&(!detail||current.canvas!==active))visit({entries:[null],index:0})},[current,active,detail])
  React.useEffect(()=>{
    useStudioStore.setState({boardPreviewId:detail?.id})
    return ()=>useStudioStore.setState({boardPreviewId:undefined})
  },[detail?.id])
  function show(entry:Entry|null,index?:number){
    const state=useStudioStore.getState()
    if(entry&&entry.canvas!==active)state.switchCanvas(entry.canvas)
    if(index!==undefined)visit({...history,index})
    else visit({entries:[...history.entries.slice(0,history.index+1),entry],index:history.index+1})
  }
  function open(n:CanvasNode,canvas:string,locate=false){
    const state=useStudioStore.getState()
    if(canvas===active&&state.agentPickMode){state.toggleAttachedNodeForAgent(n.id);return}
    if(!locate&&(n.kind==='image'||n.kind==='video')){
      if(current?.id!==n.id||canvas!==active)show({id:n.id,canvas})
      return
    }
    if(canvas!==active)state.switchCanvas(canvas)
    close()
    state.selectNodes([n.id])
    const z=Math.min(1,innerWidth*.7/n.width,innerHeight*.55/n.height)
    state.setViewport(innerWidth/2-(n.x+n.width/2)*z,innerHeight*.4-(n.y+n.height/2)*z,z)
  }
  function panel(k:Kind){
    const list=items.filter(({n})=>kind(n)===k)
    const tab=filters[k]||'全部'
    return <section className="sb-section">
      <header><strong>{k}</strong><span>{list.length}</span>
        <nav>{labels[k].length>1&&labels[k].map(t=><button key={t} aria-pressed={tab===t} onClick={()=>setFilters({...filters,[k]:t})}>{t}</button>)}</nav>
        <button title={fold[k]?'展开':'收起'} onClick={()=>setFold({...fold,[k]:!fold[k]})}><ChevronDown style={{transform:fold[k]?'rotate(-90deg)':''}}/></button>
      </header>
      {!fold[k]&&<div className="sb-items" data-kind={k}>
        {list.filter(({n})=>tab==='全部'||category(n)===tab).map(({n,canvas})=>
          <div key={canvas+n.id} className="sb-card">
            <button title={n.title+' · '+(canvas===active?'点击查看，右键加入助手上下文':'打开所属画布的素材')}
              aria-pressed={canvas===active&&(attached.includes(n.id)||detail?.id===n.id)}
              onContextMenu={e=>{e.preventDefault();if(canvas===active)useStudioStore.getState().toggleAttachedNodeForAgent(n.id)}}
              onClick={()=>open(n,canvas)}>
              {k==='文本'?<FileText/>:k==='音频'?<Music/>:
                <div className="sb-thumb">
                  {n.mediaUrl?(k==='图片'?<img loading="lazy" src={previewUrl(n.mediaUrl)||n.mediaUrl} onError={e=>{if(e.currentTarget.getAttribute('src')!==n.mediaUrl)e.currentTarget.src=n.mediaUrl!}}/>:
                    <video muted loop playsInline preload={previewUrl(n.mediaUrl)?"none":"metadata"} poster={previewUrl(n.mediaUrl,true)} src={n.mediaUrl}
                      onMouseEnter={e=>void e.currentTarget.play().catch(()=>{})}
                      onMouseLeave={e=>{e.currentTarget.pause();e.currentTarget.currentTime=0}}/>):k==='图片'?<Picture/>:null}
                  {k==='视频'&&<><Play fill="currentColor"/>{!!n.duration&&<small>{n.duration}秒</small>}</>}
                </div>}
              <span>{n.title}</span>
            </button>
            {(k==='图片'||k==='视频')&&<button type="button" className="sb-chat" title={canvas===active&&attached.includes(n.id)?'移出对话':'添加到对话'}
              aria-pressed={canvas===active&&attached.includes(n.id)} onClick={()=>{
                if(canvas!==active)show({id:n.id,canvas})
                useStudioStore.getState().toggleAttachedNodeForAgent(n.id)
              }}>{canvas===active&&attached.includes(n.id)?<Check/>:<MessageSquarePlus/>}对话</button>}
            {k==='音频'&&n.mediaUrl&&<audio controls preload="none" src={n.mediaUrl}/>}
          </div>)}
      </div>}
    </section>
  }
  function stack(top:Kind,bottom:Kind,axis:Axis){
    return <div className="sb-stack" style={{gridTemplateRows:fold[top]?'40px 1px 1fr':fold[bottom]?'1fr 1px 40px':'var(--sb-'+axis+','+defaults[axis]+'%) 1px 1fr'}}>
      {panel(top)}<Split axis={axis}/>{panel(bottom)}
    </div>
  }
  return <div className="sb-root fixed inset-0" data-board="" onMouseDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()}>
    <div className="sb-assets">
      <header>{[-1,1].map(step=>{
        const index=history.index+step
        return <button key={step} disabled={index<0||index>=history.entries.length} title={step<0?'后退':'前进'} onClick={()=>show(history.entries[index],index)}>{step<0?<ChevronLeft/>:<ChevronRight/>}</button>
      })}<strong>项目素材</strong>
        {search&&<input autoFocus placeholder="搜索素材" value={query} onChange={e=>setQuery(e.target.value)}/>}
        <button title="搜索素材" onClick={()=>{setSearch(!search);setQuery('')}}><Search/></button>
        <button title="导入当前画布" onClick={()=>document.querySelector<HTMLInputElement>('[data-board-upload]')?.click()}><Plus/></button>
        <button title="按名称排序" aria-pressed={sort} onClick={()=>setSort(!sort)}><ArrowDownAZ/></button>
      </header>
      <div className="sb-columns" data-detail={!!detail}>
        {!detail&&<>{stack('文本','音频','notes')}<Split axis="text"/></>}
        {stack('图片','视频','images')}
        {detail&&<><Split axis="text"/><MediaDetail key={detail.id} node={detail} dismiss={()=>show(null)} locate={()=>open(detail,active,true)} select={id=>show({id,canvas:active})}/></>}
      </div>
      <footer><button onClick={close}><Waypoints/>返回节点画布</button></footer>
      <Split axis="assets"/>
    </div>
  </div>
}