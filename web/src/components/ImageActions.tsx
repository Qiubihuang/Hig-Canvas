import {originalUrl} from './PreviewTile'
import {layouts,skin,recipes,currentRecipe} from '../data/imageRecipes'
import {recipeDefaults} from '../data/nodeDefaults'
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {WandSparkles,Proportions as BadgeHd,Orbit,Grid2X2,ChevronDown,ChevronRight,Layers,RectangleHorizontal as Panorama,ScanFace,Expand,Grid3X3,Sun,ScanLine,Eraser,Brush,Crop,TextSearch,RotateCw,PenLine,Download,Maximize2,X,Check,Settings2,Film,Box,Camera,User,Clapperboard,Image as Picture} from 'lucide-react'
import type {CanvasNode} from '../types/canvas'
import {useStudioStore} from '../store/studioStore'
import {api} from '../services/api'
import {requestPrice} from './useCreditQuote'
import {mediaSize,emptyMediaSize} from '../videoSize'
import './imageActions.css'

const state=useStudioStore.getState
const direct:Record<string,string>={
 '高清':'bytedance_image_upscale','多角度':'3d_jutsu_angles','图层分离':'nano_banana_3_layer_separation',
 '扩图':'flux_2_pro_outpaint','打光':'nano_banana_2_relight','抠图':'image_background_remover'
}
const main=[['元素编辑',WandSparkles],['高清',BadgeHd],['多角度',Orbit],['宫格切分',Grid2X2]] as const
const more=[['图层分离',Layers],['720度全景图',Panorama],['人像质感调节',ScanFace],['扩图',Expand],['九宫格',Grid3X3],['打光',Sun],['抠图',ScanLine],['擦除',Eraser],['重绘',Brush],['裁剪',Crop],['提示词反推',TextSearch]] as const
const tools=[...main,...more]
const grids=['2×2','3×3','4×4','5×5','1×3','3×1']
const defaults=main.map(([name])=>String(name))
const storage='hig.picture.tools.v1'
function readTools():string[]{
 try{
  const names=JSON.parse(localStorage.getItem(storage)||'null')
  if(Array.isArray(names))return tools.filter(([name])=>names.includes(name)).slice(0,5).map(([name])=>name)
 }catch{}
 return defaults
}
type Entry=readonly [string,typeof Grid3X3,...unknown[]]
function createRecipeNode(source:CanvasNode,name:string){
 const s=state()
 const {maskFaces,...saved}=recipeDefaults(name,s.nodes)??{maskFaces:false}
 const aspect=saved.aspect??(name==='720度全景图'?'21:9':source.aspect||'Auto')
 const dims=emptyMediaSize(aspect)
 let x=source.x+source.width+188
 const y=source.y-26
 for(const n of [...s.nodes].sort((a,b)=>a.x-b.x)){
   if(n.x+n.width>x-24&&n.x<x+dims.width+40&&n.y+n.height>y-36&&n.y<y+dims.height+40)x=n.x+n.width+80
 }
 s.batchEdit(()=>{
   const result=s.addNode('image',x,y,{...dims,title:name,prompt:'',imageMode:'edit',
     aspect,resolutionTier:'4K',batchCount:1,...saved,imageRecipe:{name,maskFaces,...currentRecipe(name)}})
   s.addEdge(source.id,result.id,'ref_image','原图')
   s.selectNodes([result.id])
   const width=document.querySelector('[data-canvas-surface]')?.clientWidth||innerWidth
   const z=Math.min(1,Math.max(.45,s.zoom),Math.max(.35,(innerHeight-410)/dims.height))
   const cx=Math.min(width*.65,width-350)
   s.setViewport(Math.max(width/2,cx)-(result.x+dims.width/2)*z,
     Math.max(90,(innerHeight-310-dims.height*z)/2)-result.y*z,z)
 })
}

export function ImageActions({node,x,y}:{node:CanvasNode,x:number,y:number}){
 const [pins,pin]=useState(readTools)
 const [menu,show]=useState('')
 const [sub,hover]=useState('')
 const [detail,describe]=useState('')
 const [action,open]=useState('')
 const [pos,place]=useState({left:0,top:0,side:0,offset:0})
 const bar=useRef<HTMLDivElement>(null)
 const popup=useRef<HTMLDivElement>(null)
 const url=node.mediaUrl!
 useLayoutEffect(()=>{
   const el=bar.current!
   const fit=()=>{
    const area=document.querySelector('[data-canvas-surface]')!.getBoundingClientRect()
    const left=area.width>400?54:6
    el.hidden=x+node.width*state().zoom/2<left||x-node.width*state().zoom/2>area.width||y+(node.height+34)*state().zoom<42||y>innerHeight
    el.style.maxWidth=Math.max(200,area.width-left-8)+'px'
    el.style.left=Math.max(left,Math.min(x-el.offsetWidth/2,area.width-el.offsetWidth-6))+'px'
    el.style.top=Math.max(46,Math.min(y-el.offsetHeight-6,innerHeight-el.offsetHeight-8))+'px'
   }
   const observer=new ResizeObserver(fit)
   observer.observe(document.querySelector('[data-canvas-surface]')!)
   fit()
   window.addEventListener('resize',fit)
   return ()=>{observer.disconnect();window.removeEventListener('resize',fit)}
 },[x,y,pins,node.width,node.height])
 useEffect(()=>{show('')},[x,y])
 useEffect(()=>{
  if(!menu){describe('');return}
  function outside(e:Event){
    if(!bar.current?.contains(e.target as Node)&&!popup.current?.contains(e.target as Node))show('')
  }
  function key(e:KeyboardEvent){if(e.key==='Escape'){e.stopImmediatePropagation();if(sub)hover('');else show('')}}
  window.addEventListener('pointerdown',outside,true)
  window.addEventListener('keydown',key,true)
  window.addEventListener('resize',outside)
  return ()=>{window.removeEventListener('pointerdown',outside,true);window.removeEventListener('keydown',key,true);window.removeEventListener('resize',outside)}
 },[menu,sub])
 function locate(el:HTMLElement,name:string){
   const r=el.getBoundingClientRect()
   const left=Math.max(6,Math.min(r.left,innerWidth-(name==='更多'&&innerWidth>920?616:194)))
   place({left,top:Math.max(6,Math.min(r.bottom+5,innerHeight-(name==='更多'?470:menuHeight(name)))),side:left+390<innerWidth?186:-196,offset:0})
   hover('');show(menu===name?'':name)
 }
 function menuHeight(name:string){return name==='九宫格'?444:name==='人像质感调节'?126:234}
 function run(name:string){
   show('')
   if(recipes[name])return createRecipeNode(node,name)
   if(name==='提示词反推'||name==='Agent 辅助创作'){
    if(name==='提示词反推')useStudioStore.setState({agentImageDraft:'请根据这张参考图反推可直接用于生图的提示词，描述主体、构图、镜头、光线、色彩、材质和风格。若无法读取图片，请明确告知。'})
    state().attachNodesToAgent([node.id])
   }else open(name)
 }
 function branch(name:string,el:HTMLElement){
   describe('')
   if(!['九宫格','人像质感调节','宫格切分','自定义工具栏'].includes(name)){hover('');return}
   const top=Math.max(6,Math.min(el.getBoundingClientRect().top,innerHeight-(name==='自定义工具栏'?560:menuHeight(name))))
   place(p=>({...p,offset:top-p.top}));hover(name)
 }
 function entries(name:string):readonly Entry[]{
  if(name==='更多')return [...tools.filter(([n])=>!pins.includes(n)),['自定义工具栏',Settings2]]
  if(name==='九宫格')return layouts
  if(name==='自定义工具栏')return tools
  return (name==='人像质感调节'?skin:grids).map(n=>[n,name==='宫格切分'?Grid2X2:ScanFace])
 }
 function list(name:string){
  return entries(name).map(([n,Icon])=>{
   const nested=name==='更多'&&['九宫格','人像质感调节','宫格切分','自定义工具栏'].includes(n)
   const customize=name==='自定义工具栏'
   return <button key={n} title={customize?'最多固定五项':recipes[n]?currentRecipe(n).instruction:n} aria-expanded={nested?sub===n:undefined}
    disabled={customize&&!pins.includes(n)&&pins.length>=5}
    onPointerEnter={e=>{if(name==='更多')branch(n,e.currentTarget);else describe(recipes[n]?n:'')}}
    onClick={e=>{
     if(nested)return branch(n,e.currentTarget)
     if(customize){
      const next=pins.includes(n)?pins.filter(v=>v!==n):[...pins,n]
      pin(next);try{localStorage.setItem(storage,JSON.stringify(next))}catch{}
     }else run(n)
    }}><Icon/>{n}{nested?<ChevronRight className="ia-tail"/>:customize&&pins.includes(n)?<Check className="ia-tail"/>:null}</button>
  })
 }
 return createPortal(<div data-keep-agent="" className="ia-root" onMouseDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()} onWheel={e=>e.stopPropagation()}>
  <div ref={bar} className="ia-bar">
   <button onClick={()=>run('Agent 辅助创作')}><i className="agent-orb"/>Agent 辅助创作</button><b/>
   {tools.filter(([n])=>pins.includes(n)).map(([n,Icon])=>{
    const nested=['宫格切分','九宫格','人像质感调节'].includes(n)
    return <button key={n} aria-expanded={nested?menu===n:undefined} onClick={e=>nested?locate(e.currentTarget,n):run(n)}><Icon/>{n}{nested&&<ChevronDown/>}</button>
   })}
   <button aria-expanded={menu==='更多'} onClick={e=>locate(e.currentTarget,'更多')}>更多<ChevronDown/></button><b/>
   <button title="顺时针旋转" onClick={()=>run('旋转')}><RotateCw/></button>
   <button title="标注" onClick={()=>run('标注')}><PenLine/></button>
   <a title="下载原图" href={originalUrl(url)} download><Download/></a>
   <button title="放大预览" onClick={()=>{show('');state().openImagePreviewModal({url,title:node.title})}}><Maximize2/></button>
  </div>
  {menu&&<div ref={popup} className="ia-pop" style={{left:pos.left,top:pos.top}}>
   <div className="ia-list">{list(menu)}</div>
   {detail&&sub&&pos.left+610<innerWidth&&<aside className="ia-guide" style={{top:pos.offset}}>
    <img src={url} alt="当前参考图"/><strong>{detail}</strong><p>{currentRecipe(detail).instruction}</p>
    <button onClick={()=>run(detail)}>立即使用</button>
   </aside>}
   {sub&&<div className="ia-list ia-sub" style={{left:Math.max(6-pos.left,pos.side),top:pos.offset}}>
    {sub==='自定义工具栏'&&<small>固定到顶部 · {pins.length}/5</small>}{list(sub)}
   </div>}
  </div>}
  {action&&<ToolDialog node={node} name={action} close={()=>open('')}/>}
 </div>,document.body)
}

type Point={x:number,y:number}
type Stroke=Point[]
const angles=['左侧 45°','右侧 45°','正侧面','背面','高机位俯拍','低机位仰拍']
const lights=[['左前','fml'],['正前','fmm'],['右前','fmr'],['左后','bml'],['逆光','bmm'],['右后','bmr']]
function draw(ctx:CanvasRenderingContext2D,lines:Stroke[],ink:string){
 const {width:w,height:h}=ctx.canvas
 ctx.lineWidth=Math.max(2,Math.min(w,h)*.018)
 ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle=ink
 for(const line of lines){
  ctx.beginPath()
  ctx.moveTo(line[0].x*w,line[0].y*h)
  for(const p of line)ctx.lineTo(p.x*w,p.y*h)
  ctx.stroke()
 }
}
function ToolDialog({node,name,close}:{node:CanvasNode,name:string,close:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null)
 const preview=useRef<HTMLCanvasElement>(null)
 const img=useRef<HTMLImageElement>(null)
 const start=useRef<Point|null>(null)
 const [box,crop]=useState({x:.1,y:.1,w:.8,h:.8})
 const [lines,paint]=useState<Stroke[]>([])
 const [ink,color]=useState('#ff4949')
 const [degrees,rotate]=useState(90)
 const [choice,pick]=useState(name==='图层分离'?2:0)
 const [size,resize]=useState(name==='打光'?50:256)
 const [tone,tint]=useState('#fff1db')
 const [quality,adjust]=useState('soft')
 const [busy,wait]=useState(false)
 const [error,fail]=useState('')
 const [quote,price]=useState<{key:string,credits:number,time:number}>()
 const [text,write]=useState('')
 const native=direct[name]
 const grid=grids.includes(name)
 const brush=['标注','擦除','重绘'].includes(name)
 const local=grid||['旋转','裁剪','标注'].includes(name)
 const [rows,cols]=grid?name.split('×').map(Number):[1,1]
 const options:Record<string,string|number>=name==='高清'?{resolution:choice?'2k':'4k'}:
  name==='多角度'?{resolution:'2k',aspect_ratio:node.aspect&&node.aspect!=='Auto'&&node.aspect!=='21:9'?node.aspect:'1:1'}:
  name==='打光'?{light_source:lights[choice][1],color:tone,brightness:size,light_quality:quality}:
  name==='扩图'?Object.fromEntries(['left','right','top','bottom'].map((dir,i)=>['expand_'+dir,!choice||choice===i+1?size:0])):
  name==='图层分离'?{layer_count:choice+2}:{}
 const prompt=name==='多角度'?'保持参考图的时间、主体姿态、动作状态与场景不变，仅改变机位为'+angles[choice]+'。':native?name:text.trim()
 const payload={modelPreset:native,kind:'image',title:name,mode:'edit',prompt,refImageUrls:[node.mediaUrl],hfOptions:options}
 const key=JSON.stringify(payload)
 useLayoutEffect(()=>{const el=dialog.current!;el.showModal();return ()=>el.close()},[])
 useEffect(()=>{
  if(!brush||!preview.current)return
  const ctx=preview.current.getContext('2d')!
  ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);draw(ctx,lines,ink)
 },[lines,ink,brush])
 function point(e:React.PointerEvent){
  const r=e.currentTarget.getBoundingClientRect()
  return {x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))}
 }
 async function save(i:number){
  const source=img.current!
  const w=source.naturalWidth,h=source.naturalHeight
  if(!w||!h)throw Error('图片尚未加载')
  const rect=grid?{x:i%cols/cols,y:Math.floor(i/cols)/rows,w:1/cols,h:1/rows}:name==='裁剪'?box:{x:0,y:0,w:1,h:1}
  const x=Math.round(w*rect.x),y=Math.round(h*rect.y)
  const cw=Math.round((rect.x+rect.w)*w)-x,ch=Math.round((rect.y+rect.h)*h)-y
  if(cw<1||ch<1)throw Error('选区过小，请重新拖选')
  const canvas=document.createElement('canvas')
  const angle=name==='旋转'?degrees:0
  canvas.width=angle%180?ch:cw;canvas.height=angle%180?cw:ch
  const ctx=canvas.getContext('2d')!
  ctx.save();ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(angle*Math.PI/180)
  ctx.drawImage(source,x,y,cw,ch,-cw/2,-ch/2,cw,ch);ctx.restore()
  if(brush)draw(ctx,lines,ink)
  const blob=await new Promise<Blob>((ok,no)=>canvas.toBlob(b=>b?ok(b):no(Error('图片导出失败')),'image/png'))
  const {asset}=await api.uploadFile(new File([blob],'image-'+Date.now()+'-'+i+'.png',{type:'image/png'}),state().projectName)
  return {mediaUrl:asset.url,resolution:canvas.width+'×'+canvas.height,...mediaSize(canvas.width,canvas.height)}
 }
 async function apply(){
  if(busy)return
  wait(true);fail('')
  try{
   if(native&&(!quote||quote.key!==key||Date.now()-quote.time>120000)){
    price({key,...await requestPrice(payload)});return
   }
   if(brush&&!lines.some(l=>l.length>1))throw Error('请先在图片上涂画')
   const results:Awaited<ReturnType<typeof save>>[]=[]
   if(local||brush)for(let i=0;i<cols*rows;i++)results.push(await save(i))
   const s=state()
   if(!s.nodes.some(n=>n.id===node.id&&n.mediaUrl===node.mediaUrl))throw Error('原图已变化，请重新选择')
   let x=node.x+node.width+76
   const dx=(results[0]?.width||410)+44,dy=(results[0]?.height||231)+68
   for(const n of [...s.nodes].sort((a,b)=>a.x-b.x)){
    if(n.x+n.width>x-24&&n.x<x+cols*dx&&n.y+n.height>node.y-32&&n.y<node.y+rows*dy)x=n.x+n.width+76
   }
   const ids:string[]=[]
   s.batchEdit(()=>{
    if(local){
     results.forEach((r,i)=>ids.push(s.addNode('image',x+i%cols*dx,node.y+Math.floor(i/cols)*dy,{...r,title:name+(grid?' '+(i+1):''),status:'completed'}).id))
    }else{
     const desc=brush?'第一张是原图，第二张标出了操作区域。只修改涂画范围，成图中移除所有标记，其他区域保持不变。'+(name==='擦除'?'移除选中物体，按周围纹理自然补全。':''):''
     const result=s.addNode('image',x,node.y,{title:name,prompt:desc+prompt,imageMode:'edit',
       aspect:node.aspect||'Auto',
       ...(brush?{pinnedRefUrls:[{label:'编辑区域',role:'ref' as const,url:results[0].mediaUrl}]}:{}),
       ...(native?{status:'queued',progress:0,sourceMediaUrl:node.mediaUrl}:{})})
     ids.push(result.id);s.addEdge(node.id,result.id,'ref_image','原图')
    }
   })
   if(native){
    try{
     const {job}=await api.generate({...payload,nodeId:ids[0],projectName:s.projectName})
     s.updateNode(ids[0],{activeJobId:job.id});void s.refreshQueue()
    }catch(e){
     s.updateNode(ids[0],{status:'failed',statusMessage:String(e)})
     s.pushToast(String(e),'error')
    }
   }
   if(state().nodes.some(n=>n.id===ids[0]))s.focusNode(ids[0])
   close()
  }catch(e){fail(e instanceof Error?e.message:String(e))}
  finally{wait(false)}
 }
 const choices=name==='高清'?['4K','2K']:name==='多角度'?angles:name==='打光'?lights.map(l=>l[0]):name==='图层分离'?['2 层','3 层','4 层']:name==='扩图'?['四周','向左','向右','向上','向下']:[]
 return <dialog className="ia-dialog" ref={dialog} aria-label={name} onCancel={e=>{e.preventDefault();if(!busy)close()}}
   onClick={e=>{if(!busy&&e.target===dialog.current)close()}} onKeyDown={e=>e.stopPropagation()}>
  <fieldset disabled={busy}>
   <header><strong>{grid?'宫格切分 · '+name:name}</strong><small>{native?'Higgsfield':local?'本地处理':'图生图草稿'}</small><button onClick={close} title="关闭"><X size={16}/></button></header>
   <div className="ia-stage">
    <div className="ia-frame" style={name==='旋转'?{transform:'rotate('+degrees+'deg)'}:undefined}
     onPointerDown={e=>{if(busy||(!brush&&name!=='裁剪'))return;e.currentTarget.setPointerCapture(e.pointerId);const p=point(e);start.current=p;if(brush)paint(v=>[...v,[p]])}}
     onPointerMove={e=>{
      const a=start.current;if(!a||busy)return
      const b=point(e)
      if(brush)paint(v=>[...v.slice(0,-1),[...v[v.length-1],b]])
      else crop({x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)})
     }} onLostPointerCapture={()=>{start.current=null}}>
     <img ref={img} src={node.mediaUrl} alt={node.title} draggable={false} style={name==='旋转'?{maxWidth:'min(42vh,75vw)',maxHeight:'min(42vh,75vw)'}:undefined} onLoad={()=>{
      if(preview.current){preview.current.width=img.current!.naturalWidth;preview.current.height=img.current!.naturalHeight}
     }}/>
     {brush&&<canvas ref={preview}/>}
     {grid&&<div className="ia-grid" style={{gridTemplateColumns:'repeat('+cols+',1fr)'}}>{Array.from({length:rows*cols},(_,i)=><span key={i}>{i+1}</span>)}</div>}
     {name==='裁剪'&&<div className="ia-crop" style={{left:box.x*100+'%',top:box.y*100+'%',width:box.w*100+'%',height:box.h*100+'%'}}/>}
    </div>
   </div>
   {choices.length>0&&<nav>{choices.map((n,i)=><button key={n} aria-pressed={i===choice} onClick={()=>pick(i)}>{n}</button>)}</nav>}
   {name==='扩图'&&<nav>扩展像素<input type="range" min="32" max="1024" step="32" value={size} onChange={e=>resize(+e.target.value)}/>{size}px</nav>}
   {name==='打光'&&<nav><input type="color" aria-label="光色" value={tone} onChange={e=>tint(e.target.value)}/>{['soft','hard','sharp'].map((v,i)=><button key={v} aria-pressed={quality===v} onClick={()=>adjust(v)}>{['柔光','硬光','锐光'][i]}</button>)}亮度<input type="range" value={size} onChange={e=>resize(+e.target.value)}/></nav>}
   {name==='旋转'&&<nav>{[90,180,270].map(n=><button key={n} aria-pressed={degrees===n} onClick={()=>rotate(n)}>{n}°</button>)}</nav>}
   {name==='裁剪'&&<small>在原图上拖动，框选保留区域</small>}
   {brush&&<nav>涂画标记<input aria-label="画笔颜色" type="color" value={ink} onChange={e=>color(e.target.value)}/><button onClick={()=>paint(v=>v.slice(0,-1))}>撤销一笔</button><button onClick={()=>paint([])}>清空</button></nav>}
   {!native&&!local&&name!=='擦除'&&<textarea value={text} placeholder="描述想修改的元素和效果…" onChange={e=>write(e.target.value)}/>}
   {name==='图层分离'&&<small>画布仅接收主结果，其他图层请在 Higgsfield 任务历史中查看。</small>}
   {error&&<p role="alert">{error}</p>}
   <footer><small>{native?'估价会上传原图，确认生成才提交任务':local?'创建新图片，保留原图':'创建关联节点，检查提示词后手动生成'}</small>
    <button disabled={!native&&!local&&!prompt&&name!=='擦除'} onClick={apply}>{busy?'处理中…':native?quote?.key===key?'确认生成 · '+quote.credits+' 积分':'查询积分':local?'应用到画布':'创建草稿'}</button>
   </footer>
  </fieldset>
 </dialog>
}
