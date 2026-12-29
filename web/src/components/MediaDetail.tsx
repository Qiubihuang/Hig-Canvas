import {useEffect,useState,useRef} from 'react'
import {MessageSquarePlus,Download,MoreHorizontal,X,Maximize2,Grid3X3,Sun,Orbit,ScanFace,GalleryHorizontal} from 'lucide-react'
import {useStudioStore} from '../store/studioStore'
import type {CanvasNode} from '../types/canvas'
import {NodeFloatingConsole} from './NodeFloatingConsole'

const tools=[
  {label:'人像质感调节',Icon:ScanFace,options:['自然肤质，保留细腻皮肤纹理','柔和人像，柔化肤质并保留五官细节','胶片质感，细微颗粒与柔和高光']},
  {label:'全景',Icon:GalleryHorizontal,options:['向左右延展场景，生成宽幅全景图','生成360度等距柱状投影全景图']},
  {label:'多角度',Icon:Orbit,options:['左侧45度视角','右侧45度视角','高机位俯拍','低机位仰拍','背面视角']},
  {label:'打光',Icon:Sun,options:['左侧柔光','右侧硬光','金色逆光，突出轮廓','阴天漫射光']},
  {label:'九宫格',Icon:Grid3X3,options:['生成3×3等分九宫格，展示同一主体的九个不同拍摄角度','生成3×3等分九宫格连续叙事分镜，由远景推进至特写']}
]
type Props={node:CanvasNode,dismiss:()=>void,locate:()=>void,select:(id:string)=>void}
export function MediaDetail({node,dismiss,locate,select}:Props){
  const [menu,setMenu]=useState('')
  const [large,enlarge]=useState(false)
  const head=useRef<HTMLDivElement>(null)
  const attached=useStudioStore(s=>s.agentAttachedNodeIds.includes(node.id))
  const state=useStudioStore.getState
  const image=node.kind==='image'
  const url=node.mediaUrl
  const reference=useStudioStore(s=>{
    if(url)return
    const edge=s.edges.find(e=>e.targetId===node.id&&e.role==='ref_image')
    return edge?s.nodes.find(n=>n.id===edge.sourceId&&n.kind==='image')?.mediaUrl:undefined
  })
  function toggle(key:string){setMenu(menu===key?'':key)}
  useEffect(()=>{
    function outside(e:MouseEvent){if(!head.current?.contains(e.target as Node))setMenu('')}
    function key(e:KeyboardEvent){
      if(e.key!=='Escape'||e.defaultPrevented||document.fullscreenElement)return
      if(menu)setMenu('')
      else if(large)enlarge(false)
      else if(!(e.target as Element)?.closest?.('input,textarea,[contenteditable],.libtv-glass')&&!document.querySelector('[data-open-editor],.hf-popup,.look-mask'))dismiss()
    }
    window.addEventListener('keydown',key)
    document.addEventListener('mousedown',outside)
    return ()=>{window.removeEventListener('keydown',key);document.removeEventListener('mousedown',outside)}
  },[menu,large,dismiss])
  function draft(label:string,instruction:string,video=false){
    const s=state()
    const x=Math.max(...s.nodes.map(n=>n.x+n.width))+80
    s.batchEdit(()=>{
      const next=s.addNode(video?'video':'image',x,node.y,{
        title:label,prompt:instruction,aspect:label==='全景'?'16:9':node.aspect,
        ...(video?{videoMode:'i2v' as const}:{imageMode:'edit' as const})
      })
      s.addEdge(node.id,next.id,'ref_image','参考')
      select(next.id)
    })
  }
  const chosen=tools.find(t=>t.label===menu)
  return <div className="sb-detail">
    <div className="sb-actions" ref={head}>
      <strong title={node.title}>{node.title}</strong>
      {url&&<>
        <button title={attached?'移出对话':'添加到对话'} aria-pressed={attached} onClick={()=>state().toggleAttachedNodeForAgent(node.id)}><MessageSquarePlus/></button>
        <a title="下载原文件" href={url} download><Download/></a>
      </>}
      <button title="更多" onClick={()=>toggle('more')}><MoreHorizontal/></button>
      <span className="mx-1 h-5 w-px bg-white/10"/><button title="关闭详情" onClick={dismiss}><X/></button>
      {menu&&<div className="sb-action-menu">
        {chosen?<><button onClick={()=>setMenu('more')}>‹ 返回更多</button><small>选择后新建参考图草稿</small>{chosen.options.map(option=><button key={option} onClick={()=>draft(chosen.label,'保持原图主体、身份与服饰一致。'+option+'。')}>{option}</button>)}</>:<>
          {url&&<button onClick={()=>{setMenu('');enlarge(true)}}><Maximize2/>放大预览</button>}
          {image&&url&&!node.material&&tools.map(({label,Icon})=><button key={label} onClick={()=>toggle(label)}><Icon/>{label}</button>)}
          <button onClick={locate}>定位到节点画布</button>
          {node.prompt&&<button onClick={async()=>{try{await navigator.clipboard.writeText(node.prompt||'');setMenu('')}catch{state().pushToast('无法访问剪贴板','error')}}}>复制提示词</button>}
          {image&&url&&!node.material&&<button onClick={()=>draft('图生视频','',true)}>新建图生视频</button>}
        </>}
      </div>}
    </div>
    <div className={'sb-viewer'+(large?' sb-large':'')} onMouseDown={e=>{
      if(large&&e.button===0&&e.target===e.currentTarget){e.stopPropagation();enlarge(false)}
    }}>
      {large&&<button title="收起预览" onClick={()=>enlarge(false)}><X/></button>}
      {!url&&reference?<><img src={reference} alt="参考原图"/><small className="sb-reference">参考原图 · 尚未生成</small></>:!url?<span>暂无{image?'图片':'视频'}</span>:image?<img src={url} alt={node.title} onDoubleClick={()=>enlarge(!large)}/>:<video key={url} controls playsInline src={url}/>}
    </div>
    {!node.material&&<div className="sb-editor-slot"><NodeFloatingConsole embedded node={node} screenX={0} screenBottomY={0}/></div>}
  </div>
}
