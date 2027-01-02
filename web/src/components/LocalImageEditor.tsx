import React,{useLayoutEffect,useRef,useState} from 'react'
import {Brush,Eraser,Pentagon,WandSparkles,Columns2,LoaderCircle} from 'lucide-react'
import {Check,Circle,Crop,Grid2X2,Maximize2,Minimize2,MousePointer2,PenLine,RectangleHorizontal,Redo2,RotateCw,Trash2,Undo2,X} from 'lucide-react'
import {api} from '../services/api'
import {useStudioStore} from '../store/studioStore'
import type {CanvasNode} from '../types/canvas'
import {mediaSize} from '../videoSize'
import {originalUrl} from './PreviewTile'
import {adjustBox,between,clamp,drawMarks,drawSource,grids,hitShape,initialEdit,rotateEdit,tiles} from './imageEditGeometry'
import type {Box,Edit,Mask,Point} from './imageEditGeometry'
import {canClose,drawMasks,eraseSelection,nearPoint} from './smartErase'
import './localImageEditor.css'

const tools=[['select','选择',MousePointer2],['rect','矩形',RectangleHorizontal],['ellipse','椭圆',Circle],
  ['pen','标注',PenLine],['erase','智能消除',WandSparkles],['crop','裁剪',Crop],['grid','宫格切分',Grid2X2]] as const
const maskTools=[['rect','矩形框选',RectangleHorizontal],['ellipse','椭圆框选',Circle],
  ['polygon','多边形套索',Pentagon],['brush','画笔',Brush],['subtract','擦除选区',Eraser]] as const
type Tool=typeof tools[number][0]
type Drag={id:number; start:Point; edge:string; index:number; draft:Edit; before:Edit}
const palette=['#111111','#ffffff','#888888','#f24e47','#ffc547','#3296ff']
type DrawingPrefs={tool:'rect'|'ellipse'|'pen';ink:string;pen:string;fill:boolean}
const prefsKey='hig.localEditor.drawing.v1'
function readDrawingPrefs():DrawingPrefs{
  const defaults:DrawingPrefs={tool:'rect',ink:palette[0],pen:palette[3],fill:true}
  try{
    const saved=JSON.parse(localStorage.getItem(prefsKey)||'{}')
    const valid=(value:unknown)=>typeof value==='string'&&/^#[\da-f]{6}$/i.test(value)
    return {
      tool:saved.tool==='ellipse'||saved.tool==='pen'?saved.tool:defaults.tool,
      ink:valid(saved.ink)?saved.ink:defaults.ink,
      pen:valid(saved.pen)?saved.pen:defaults.pen,
      fill:typeof saved.fill==='boolean'?saved.fill:defaults.fill,
    }
  }catch{return defaults}
}
const handles=['n','e','s','w','nw','ne','sw','se']
const state=useStudioStore.getState

export async function uploadCanvas(canvas:HTMLCanvasElement,index:number,projectName:string){
  const blob=await new Promise<Blob>((ok,no)=>canvas.toBlob(b=>b?ok(b):no(Error('图片导出失败')),'image/png'))
  const file=new File([blob],'image-'+Date.now()+'-'+index+'.png',{type:'image/png'})
  const {asset}=await api.uploadFile(file,projectName,{canvasPng:true})
  return {mediaUrl:asset.url,modelPreset:'',resolution:canvas.width+'×'+canvas.height,...mediaSize(canvas.width,canvas.height)}
}

async function applyEdit(img:HTMLImageElement,node:CanvasNode,edit:Edit){
  const {projectId,activeCanvasId,projectName}=state()
  const results:Awaited<ReturnType<typeof uploadCanvas>>[]=[]
  const parts=tiles(edit)
  if(parts.some(p=>!p.w||!p.h))throw Error('选区太小，无法切分')
  const canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d')
  if(!ctx)throw Error('无法创建图片')
  const check=()=>{
    const s=state()
    if(s.projectId!==projectId||s.activeCanvasId!==activeCanvasId||!s.nodes.some(n=>n.id===node.id&&n.mediaUrl===node.mediaUrl))
      throw Error('原图或画布已变化，请重新打开编辑器')
    return s
  }
  for(const tile of parts){
    check()
    canvas.width=tile.w
    canvas.height=tile.h
    ctx.translate(-tile.x,-tile.y)
    drawSource(ctx,img,edit)
    drawMarks(ctx,edit)
    results.push(await uploadCanvas(canvas,results.length,projectName))
  }
  const s=check()
  const [rows,cols]=edit.grid?edit.grid.split('×').map(Number):[1,1]
  const dx=Math.max(...results.map(r=>r.width))+44,dy=Math.max(...results.map(r=>r.height))+68
  let x=node.x+node.width+76
  for(const n of [...s.nodes].sort((a,b)=>a.x-b.x)){
    if(n.x+n.width>x-24&&n.x<x+cols*dx&&n.y+n.height>node.y-32&&n.y<node.y+rows*dy)x=n.x+n.width+76
  }
  const added=s.addNodes(results.map((r,i)=>({kind:'image',x:x+i%cols*dx,y:node.y+Math.floor(i/cols)*dy,
    overrides:{...r,title:edit.grid?edit.grid+' '+(i+1):node.title+(edit.repairs.length?' · 智能消除':' · 本地编辑'),status:'completed'}})))
  s.focusNode(added[0].id)
  void s.refreshAssets()
}

const fit={zoom:1,x:0,y:0}
type Area={w:number;h:number}
function bounded(camera:typeof fit,area:Area,w:number,h:number){
  const x=Math.max(0,(area.w+w*camera.zoom)/2-Math.min(48,w*camera.zoom/2))
  const y=Math.max(0,(area.h+h*camera.zoom)/2-Math.min(48,h*camera.zoom/2))
  return {...camera,x:clamp(camera.x,-x,x),y:clamp(camera.y,-y,y)}
}

// Keep the backing buffers the size of the viewport even at high magnification.
function layer(canvas:HTMLCanvasElement,view:Box,scale:number,area:Area,left:number,top:number){
  const ratio=Math.min(window.devicePixelRatio||1,2)
  const w=Math.max(1,Math.round(area.w*ratio)),h=Math.max(1,Math.round(area.h*ratio))
  if(canvas.width!==w)canvas.width=w
  if(canvas.height!==h)canvas.height=h
  const ctx=canvas.getContext('2d')!
  ctx.resetTransform()
  ctx.clearRect(0,0,w,h)
  ctx.save()
  ctx.scale(w/area.w,h/area.h)
  ctx.translate(left,top)
  ctx.scale(scale,scale)
  ctx.translate(-view.x,-view.y)
  ctx.beginPath()
  ctx.rect(view.x,view.y,view.w,view.h)
  ctx.clip()
  return ctx
}

export function LocalImageEditor({node,grid='',close}:{node:CanvasNode;grid?:string;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  const stage=useRef<HTMLDivElement>(null)
  const photo=useRef<HTMLCanvasElement>(null)
  const overlay=useRef<HTMLCanvasElement>(null)
  const selection=useRef<HTMLCanvasElement>(null)
  const job=useRef<AbortController|null>(null)
  const drag=useRef<Drag|null>(null)
  const [img,setImg]=useState<HTMLImageElement>()
  const [area,setArea]=useState({w:1,h:1})
  const [large,expand]=useState(false)
  const [error,fail]=useState('')
  const [busy,wait]=useState(false)
  const [prefs,setPrefs]=useState(readDrawingPrefs)
  const [tool,setTool]=useState<Tool>(grid?'grid':prefs.tool)
  const [selected,select]=useState(-1)
  const [maskTool,setMaskTool]=useState<Mask['kind']>('rect')
  const [brush,setBrush]=useState(40)
  const [polygon,setPolygon]=useState<Point[]>([])
  const [cursor,setCursor]=useState<Point>()
  const [compare,setCompare]=useState(false)
  const erasing=tool==='erase'
  const brushing=maskTool==='brush'||maskTool==='subtract'
  const {fill,ink,pen}=prefs
  React.useEffect(()=>{
    try{localStorage.setItem(prefsKey,JSON.stringify(prefs))}catch{/* Keep session preferences when storage is unavailable. */}
  },[prefs])
  function chooseTool(id:Tool){
    if(drag.current||busy)return
    if(id!=='erase'&&pending){fail('请先消除或清空选区，再切换工具');return}
    setCursor(undefined)
    fail('')
    select(-1)
    setTool(id)
    if(id==='rect'||id==='ellipse'||id==='pen')setPrefs(p=>({...p,tool:id}))
  }
  const [edit,setEdit]=useState(()=>initialEdit(1,1,grid))
  const past=useRef<Edit[]>([]),future=useRef<Edit[]>([])
  const changingColor=useRef(false)
  const full={x:0,y:0,w:edit.width,h:edit.height}
  const cropping=tool==='crop'
  const view=cropping?full:edit.crop
  const base=Math.max(.001,Math.min((area.w-16)/view.w,(area.h-16)/view.h))
  const [camera,setCamera]=useState(fit)
  const pan=useRef<{id:number;x:number;y:number}|null>(null)
  const scale=base*camera.zoom
  const left=(area.w-view.w*scale)/2+camera.x
  const top=(area.h-view.h*scale)/2+camera.y
  const mark=edit.marks[selected]
  const shape=mark&&mark.kind!=='pen'?mark:undefined
  const frame=cropping?edit.crop:shape?.box
  const current=shape?.color??(tool==='pen'?pen:ink)
  const solid=shape?.filled??fill
  const changed=edit.repairs.length>0||edit.turns!==0||edit.marks.length>0||edit.grid||edit.crop.w!==full.w||edit.crop.h!==full.h
  const pending=edit.masks.length>0||polygon.length>0

  useLayoutEffect(()=>{
    const el=dialog.current!
    el.showModal()
    const ro=new ResizeObserver(([entry])=>setArea({w:entry.contentRect.width,h:entry.contentRect.height}))
    ro.observe(stage.current!)
    const image=new Image()
    image.onload=()=>{
      setEdit(initialEdit(image.naturalWidth,image.naturalHeight,grid))
      setImg(image)
    }
    image.onerror=()=>fail('原图加载失败，请检查图片是否可用')
    image.src=originalUrl(node.mediaUrl!)
    return ()=>{job.current?.abort();image.onload=image.onerror=null;ro.disconnect();el.close()}
  },[node.mediaUrl,grid])
  useLayoutEffect(()=>{
    setCamera(fit)
  },[view.x,view.y,view.w,view.h,edit.turns])
  useLayoutEffect(()=>{
    const el=dialog.current!,surface=stage.current!
    function wheel(e:WheelEvent){
      e.stopPropagation()
      if(!surface.contains(e.target as Node)){
        if(e.ctrlKey||e.metaKey)e.preventDefault()
        return
      }
      e.preventDefault()
      if(!img||busy||drag.current||pan.current||!e.deltaY)return
      const r=surface.getBoundingClientRect()
      const x=e.clientX-r.left-r.width/2,y=e.clientY-r.top-r.height/2
      const pixels=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?r.height:1)
      setCamera(old=>{
        const zoom=clamp(old.zoom*Math.exp(-clamp(pixels,-240,240)*.0018),.15,16)
        const factor=zoom/old.zoom
        return bounded({zoom,x:x+(old.x-x)*factor,y:y+(old.y-y)*factor},area,view.w*base,view.h*base)
      })
    }
    el.addEventListener('wheel',wheel,{passive:false})
    return ()=>el.removeEventListener('wheel',wheel)
  },[img,busy,area,base,view.w,view.h])
  function startPan(e:React.PointerEvent<HTMLDivElement>){
    if(e.button!==1||!img||busy||drag.current||pan.current)return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.classList.add('panning')
    pan.current={id:e.pointerId,x:e.clientX-camera.x,y:e.clientY-camera.y}
  }
  function movePan(e:React.PointerEvent<HTMLDivElement>){
    const p=pan.current
    if(!p||p.id!==e.pointerId)return
    setCamera(bounded({zoom:camera.zoom,x:e.clientX-p.x,y:e.clientY-p.y},area,view.w*base,view.h*base))
  }
  function endPan(e:React.PointerEvent<HTMLDivElement>){
    if(pan.current?.id!==e.pointerId)return
    pan.current=null
    e.currentTarget.classList.remove('panning')
  }
  useLayoutEffect(()=>{
    if(!img)return
    const ctx=layer(photo.current!,view,scale,area,left,top)
    drawSource(ctx,img,edit,compare)
    ctx.restore()
  },[img,scale,view.x,view.y,view.w,view.h,edit.turns,edit.repairs,compare,area,left,top])
  useLayoutEffect(()=>{
    if(!img)return
    const ctx=layer(overlay.current!,view,scale,area,left,top)
    drawMarks(ctx,edit)
    ctx.restore()
  },[img,scale,view.x,view.y,view.w,view.h,edit.marks,area,left,top])
  useLayoutEffect(()=>{
    if(!selection.current)return
    const ctx=layer(selection.current,view,scale,area,left,top)
    drawMasks(ctx,edit.masks)
    ctx.restore()
  },[erasing,scale,view.x,view.y,view.w,view.h,edit.masks,area,left,top])

  function commit(next:Edit,before=edit,continuing=false){
    if(next===before)return
    if(!continuing)past.current.push(before)
    if(past.current.length>80)past.current.shift()
    future.current=[]
    setEdit(next)
    fail('')
  }
  function history(redo=false){
    if(drag.current||busy)return
    if(polygon.length){
      if(!redo)setPolygon(polygon.slice(0,-1))
      return
    }
    const next=(redo?future:past).current.pop()
    if(!next)return
    const stack=redo?past:future
    stack.current.push(edit)
    setEdit(next)
    if(next.masks.length)setTool('erase')
    fail('')
    select(-1)
  }
  function remove(){
    if(!shape)return
    commit({...edit,marks:edit.marks.filter((_,i)=>i!==selected)})
    select(-1)
  }
  function patchShape(patch:{color?:string;filled?:boolean;box?:Box},continuing=false){
    if(!shape)return
    commit({...edit,marks:edit.marks.map((m,i)=>i===selected?{...shape,...patch}:m)},edit,continuing)
  }
  function chooseColor(value:string,custom=false){
    if(tool==='pen')setPrefs(p=>({...p,pen:value}))
    else {
      setPrefs(p=>({...p,ink:value}))
      if(current!==value)patchShape({color:value},custom&&changingColor.current)
    }
    changingColor.current=custom
  }
  function point(e:React.PointerEvent){
    const r=e.currentTarget.getBoundingClientRect()
    return {x:view.x+Math.round(clamp((e.clientX-r.left)/r.width,0,1)*view.w),
      y:view.y+Math.round(clamp((e.clientY-r.top)/r.height,0,1)*view.h)}
  }
  function clearMask(){
    setPolygon([])
    if(edit.masks.length)commit({...edit,masks:[]})
    fail('')
  }
  function closePolygon(){
    if(!canClose(polygon)){fail('请至少选取三个不在同一直线上的点');return}
    commit({...edit,masks:[...edit.masks,{kind:'polygon',points:polygon}]})
    setPolygon([])
  }
  function addVertex(p:Point){
    fail('')
    if(polygon.length>=3&&nearPoint(polygon[0],p,scale)){closePolygon();return}
    if(polygon.length&&nearPoint(polygon[polygon.length-1],p,scale,2))return
    setPolygon([...polygon,p])
  }
  async function repair(){
    if(!img||busy||drag.current||polygon.length||!edit.masks.length)return
    const controller=new AbortController()
    job.current=controller
    wait(true);fail('');setCursor(undefined)
    try{
      const patch=await eraseSelection(img,edit,controller.signal)
      if(!controller.signal.aborted){
        commit({...edit,masks:[],repairs:[...edit.repairs,patch]})
        if(maskTool==='subtract')setMaskTool('brush')
      }
    }catch(err){
      if(!controller.signal.aborted)fail(err instanceof Error?err.message:'消除失败')
    }finally{
      job.current=null;wait(false)
      dialog.current?.focus({preventScroll:true})
    }
  }
  function begin(e:React.PointerEvent<HTMLDivElement>){
    if(!img||busy||compare||drag.current||pan.current||e.button!==0||tool==='grid')return
    e.preventDefault()
    const start=point(e)
    let edge=(e.target as HTMLElement).dataset.edge||''
    let index=-1
    if(erasing){
      dialog.current?.focus({preventScroll:true})
      setCursor(start)
      if(maskTool==='polygon'){addVertex(start);return}
      if(maskTool==='subtract'&&!edit.masks.length){fail('请先画出选区');return}
    }else if(cropping){
      if(edge==='move'&&edit.crop.w===full.w&&edit.crop.h===full.h)edge=''
    }else if(tool!=='pen'){
      index=edge?selected:hitShape(edit.marks,start)
      select(index)
      if(index!==-1)edge=edge||'move'
      else if(tool==='select')return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current={id:e.pointerId,start,edge,index,draft:edit,before:edit}
    if(tool==='pen'||(erasing&&brushing))move(e)
  }
  function move(e:React.PointerEvent<HTMLDivElement>){
    const d=drag.current
    if(erasing&&!busy&&!pan.current&&(brushing||maskTool==='polygon'))setCursor(point(e))
    if(!d||d.id!==e.pointerId)return
    const {before,start,edge,index}=d
    const p=point(e)
    const boxFor=(box:Box)=>{
      if(!edge)return between(start,p)
      const inside=box.x>=view.x&&box.y>=view.y&&box.x+box.w<=view.x+view.w&&box.y+box.h<=view.y+view.h
      return adjustBox(box,edge,p.x-start.x,p.y-start.y,inside?view:full)
    }
    let next:Edit
    if(erasing){
      let mask:Mask
      if(maskTool==='polygon')return
      if(maskTool==='brush'||maskTool==='subtract'){
        const prev=d.draft.masks[before.masks.length]
        const points=prev&&'points' in prev?prev.points:[]
        const last=points[points.length-1]
        if(last&&last.x===p.x&&last.y===p.y)return
        mask={kind:maskTool,size:brush,points:[...points,p]}
      }else{
        const box=between(start,p)
        if(!box.w||!box.h){d.draft=before;setEdit(before);return}
        mask={kind:maskTool,box}
      }
      next={...before,masks:[...before.masks,mask]}
    }else if(cropping){
      const crop=boxFor(before.crop)
      if(!crop.w||!crop.h)return
      next={...before,crop}
    }else{
      const marks=before.marks.slice()
      if(tool==='pen'){
        const last=d.draft.marks[marks.length]
        marks.push({kind:'pen',color:pen,points:last?.kind==='pen'?[...last.points,p]:[p]})
      }else if(index>=0){
        const m=marks[index]
        if(m.kind==='pen')return
        marks[index]={...m,box:boxFor(m.box)}
      }else{
        const box=between(start,p)
        if(!box.w||!box.h)return
        select(marks.length)
        marks.push({kind:tool==='ellipse'?'ellipse':'rect',box,color:ink,filled:fill})
      }
      next={...before,marks}
    }
    d.draft=next
    setEdit(next)
  }
  function finish(e:React.PointerEvent<HTMLDivElement>){
    const d=drag.current
    if(!d||d.id!==e.pointerId)return
    if(erasing&&e.type==='pointerup')move(e)
    drag.current=null
    if(e.type==='pointercancel'){setEdit(d.before);select(-1)}
    else commit(d.draft,d.before)
  }
  function key(e:React.KeyboardEvent){
    e.stopPropagation()
    if(busy||drag.current||e.nativeEvent.isComposing)return
    const k=e.key.toLowerCase()
    if(erasing&&k==='escape'&&pending){
      e.preventDefault()
      if(polygon.length){setPolygon([]);fail('')}else clearMask()
    }else if(polygon.length&&(k==='backspace'||k==='delete')){
      e.preventDefault();history()
    }else if(polygon.length&&k==='enter'){
      e.preventDefault();closePolygon()
    }else if(erasing&&brushing&&(k==='['||k===']')){
      e.preventDefault();setBrush(clamp(brush+(k===']'?5:-5),1,300))
    }else if((e.ctrlKey||e.metaKey)&&(k==='z'||k==='y')){
      e.preventDefault();history(k==='y'||e.shiftKey)
    }else if(shape&&(k==='delete'||k==='backspace')){
      e.preventDefault();remove()
    }else if(shape&&k.startsWith('arrow')){
      e.preventDefault()
      const step=e.shiftKey?10:1
      patchShape({box:adjustBox(shape.box,'move',k==='arrowleft'?-step:k==='arrowright'?step:0,
        k==='arrowup'?-step:k==='arrowdown'?step:0,full)})
    }
  }
  async function apply(){
    if(!img||!changed||pending||busy||drag.current)return
    wait(true);fail('')
    try{await applyEdit(img,node,edit);close()}
    catch(err){fail(err instanceof Error?err.message:'编辑失败');wait(false)}
  }
  const snap=cursor&&polygon.length>=3&&nearPoint(polygon[0],cursor,scale)
  const hint=erasing?job.current?'正在本地修复…':maskTool==='polygon'?
    '单击加点，双击、点起点或回车闭合，退格撤点，Esc 取消':brushing?'拖动涂抹，按 [ 或 ] 调整大小':
    '拖动框选，可叠加多个选区。红色区域将被消除':
    cropping?'拖动边角裁剪，框内移动':tool==='grid'?'按行从左到右切分':
    tool==='pen'?'在图上拖动画笔':shape?'拖动调整位置或大小，Delete 删除':tool==='select'?'点击形状进行调整':'在图上拖动画形状'
  return <dialog ref={dialog} className={'ia-dialog local-editor'+(large?' ia-large':'')+(erasing?' le-erasing':'')} aria-label="本地编辑"
    onPointerDown={e=>e.stopPropagation()} onPointerMove={e=>e.stopPropagation()} onPointerUp={e=>e.stopPropagation()}
    onMouseDown={e=>{if(e.button===1)e.preventDefault();e.stopPropagation()}}
    onAuxClick={e=>{e.preventDefault();e.stopPropagation()}}
    onCancel={e=>{e.preventDefault();if(!busy)close()}} onClick={e=>{if(!busy&&e.target===dialog.current)close()}} onKeyDown={key}>
    <fieldset disabled={busy}>
      <header>
        <strong>本地编辑</strong>
        <button className="le-fit" title="适应窗口 · 滚轮缩放，中键平移" onClick={()=>setCamera(fit)}>{Math.round(scale*100)}%</button>
        <button title="撤销" disabled={!past.current.length&&!polygon.length} onClick={()=>history()}><Undo2/></button>
        <button title="重做" disabled={!future.current.length||!!polygon.length} onClick={()=>history(true)}><Redo2/></button>
        <b/>
        <button title={large?'收起':'展开'} onClick={()=>expand(!large)}>{large?<Minimize2/>:<Maximize2/>}</button>
        <button title="关闭" onClick={close}><X/></button>
      </header>
      <nav aria-label="编辑工具">
        {tools.map(([id,label,Icon])=><button key={id} title={label} aria-label={label} aria-pressed={tool===id}
          onClick={()=>chooseTool(id)}><Icon/><span>{label}</span></button>)}
        <button title="顺时针旋转 90°" aria-label="旋转" disabled={!img||!!polygon.length} onClick={()=>commit(rotateEdit(edit))}><RotateCw/><span>旋转</span></button>
      </nav>
      <div className="le-stage" ref={stage} onPointerDownCapture={startPan} onPointerMove={movePan}
        onPointerUp={endPan} onPointerCancel={endPan} onLostPointerCapture={endPan}>
        {!img&&!error&&<small>正在加载原图…</small>}
        <canvas ref={photo}/><canvas ref={overlay}/>
        {erasing&&<canvas className="le-mask" ref={selection} hidden={compare}/>}
        <div className="le-image" style={{left,top,width:view.w*scale,height:view.h*scale,
          cursor:erasing?(brushing&&cursor&&!compare?'none':undefined):tool==='select'||tool==='grid'?'default':'crosshair'}}
          onPointerDown={begin} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
          onPointerLeave={()=>setCursor(undefined)}
          onDoubleClick={()=>{if(!busy&&erasing&&polygon.length>=3)closePolygon()}}>
          {erasing&&!compare&&!!polygon.length&&<svg className="le-lasso" width="100%" height="100%">
            <g transform={'scale('+scale+') translate('+(-view.x)+' '+(-view.y)+')'}>
              <polyline points={[...polygon,...(cursor?[snap?polygon[0]:cursor]:[])].map(p=>p.x+','+p.y).join(' ')}
                stroke="currentColor" strokeWidth={1/scale} strokeLinejoin="round" fill="#ff47691f" fillRule="evenodd"/>
              {polygon.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r={(i?2:snap?4:3)/scale}
                fill={i?'white':snap?'#1db889':'currentColor'} stroke={i?'currentColor':'white'} strokeWidth={1/scale}/>)}
            </g>
          </svg>}
          {erasing&&brushing&&cursor&&!compare&&<i className="le-brush" style={{left:(cursor.x-view.x)*scale,
            top:(cursor.y-view.y)*scale,width:brush*scale,height:brush*scale}}/>}
          {edit.grid&&!cropping&&!erasing&&<div className="ia-grid" style={{gridTemplateColumns:'repeat('+edit.grid.split('×')[1]+',1fr)'}}>
            {tiles(edit).map((_,i)=><span key={i}>{i+1}</span>)}</div>}
          {frame&&<div className={'ia-crop'+(cropping?'':' le-selection')} data-edge="move" data-small={Math.min(frame.w,frame.h)*scale<40}
            style={{left:(frame.x-view.x)*scale,top:(frame.y-view.y)*scale,width:frame.w*scale,height:frame.h*scale}}>
            {handles.map(edge=><i key={edge} data-edge={edge} style={{cursor:edge+'-resize'}}/>)}
          </div>}
        </div>
      </div>
      <div className="le-options">
        {erasing?<div className="le-erase-tools" role="group" aria-label="智能消除选区">
          {maskTools.map(([id,label,Icon])=><button key={id} aria-label={label} title={label} aria-pressed={maskTool===id}
            disabled={!!polygon.length&&id!=='polygon'}
            onClick={()=>{setMaskTool(id);setCursor(undefined);fail('')}}><Icon/><span>{label}</span></button>)}
          {brushing&&<label className="le-size"><input aria-label="画笔大小" type="range" min="1" max="300" value={brush}
            onChange={e=>setBrush(Number(e.target.value))}/>{brush} px</label>}
          {!!polygon.length&&<button disabled={!canClose(polygon)} onClick={closePolygon}>闭合</button>}
          <b/>
          <button title="清空选区" aria-label="清空选区" disabled={!pending} onClick={clearMask}><Trash2/><span>清空</span></button>
          <button className="le-fill" disabled={!edit.masks.length||!!polygon.length} onClick={repair}>
            <WandSparkles/>开始消除</button>
        </div>:cropping?<><span>{edit.crop.w} × {edit.crop.h}</span>
          <button onClick={()=>commit({...edit,crop:full})}>重置裁剪</button></>:
        tool==='grid'?['',...grids].map(g=><button key={g} aria-pressed={edit.grid===g} onClick={()=>commit({...edit,grid:g})}>{g||'不切分'}</button>):
        tool==='select'&&!shape?<small>选中矩形或椭圆后可调整颜色和填充</small>:
        <>
          {palette.map(c=><button className="le-color" aria-label={'颜色 '+c} key={c} aria-pressed={current===c}
            style={{backgroundColor:c,color:c==='#ffffff'||c==='#ffc547'?'#111':'white'}} onClick={()=>chooseColor(c)}>{current===c&&<Check/>}</button>)}
          <label title="自定义颜色" className="le-custom"><input type="color" aria-label="自定义颜色" value={current}
            onClick={()=>{changingColor.current=false}} onChange={e=>chooseColor(e.target.value,true)}/></label>
          {tool!=='pen'&&<>
            <b/>
            {[true,false].map(v=><button key={String(v)} aria-pressed={solid===v} onClick={()=>{setPrefs(p=>({...p,fill:v}));if(v!==solid)patchShape({filled:v})}}>{v?'实心':'描边'}</button>)}
            {shape&&<button title="删除形状" onClick={remove}><Trash2/></button>}
          </>}
        </>}
      </div>
      <footer>{error?<p role="alert">{error}</p>:<small>{hint}</small>}
        {erasing&&!!edit.repairs.length&&<button className="le-compare" title="按住查看消除前的图片"
          onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);setCompare(true)}}
          onPointerUp={()=>setCompare(false)} onLostPointerCapture={()=>setCompare(false)}
          onKeyDown={e=>{if(e.key===' ')setCompare(true)}} onKeyUp={()=>setCompare(false)} onBlur={()=>setCompare(false)}>
          <Columns2/>{compare?'原图':'按住对比'}</button>}
        <button disabled={!changed||!img||pending} onClick={apply}>{busy?'处理中…':edit.grid?'切分为 '+tiles(edit).length+' 张':'应用到画布'}</button>
      </footer>
    </fieldset>
    {busy&&job.current&&<div className="le-working" role="status"><LoaderCircle/>正在本地消除…
      <button onClick={()=>job.current?.abort()}>取消</button></div>}
  </dialog>
}
