import {useLayoutEffect,useRef,useState} from 'react'
import {useStageBounds} from './production/stageBounds'

type Size={w:number,h:number}
function savedSize(){
  try{
    const size=JSON.parse(localStorage.getItem('hig.editorSize')||'null')
    if(Number.isFinite(size?.w)&&Number.isFinite(size?.h))return size as Size
  }catch{}
  return null
}

export function useEditorSize(view:Size,x:number,bottom:number,sidebar:boolean,id:string){
  const ref=useRef<HTMLDivElement>(null)
  const [expanded,setExpanded]=useState(false)
  const [size,resize]=useState(savedSize)
  const [origin,anchor]=useState<{left:number,top:number}|null>(null)
  const before=useRef<DOMRect|null>(null)
  const animation=useRef<Animation|null>(null)
  const drag=useRef<{x:number,y:number,w:number,h:number}|null>(null)
  const area=useStageBounds(s=>expanded?null:s.area)
  const leftSafe=area?.left??(expanded?14:sidebar&&view.w>=970?392:74)
  const rightSafe=area?.right??(view.w-14)
  const maxW=Math.max(1,rightSafe-leftSafe)
  const maxH=Math.max(1,view.h-32)
  const width=Math.min(maxW,expanded?Math.max(668,size?.w??800):668)
  const height=Math.min(maxH,Math.max(390,size?.h??Math.round(view.h*.85)))
  const left=Math.max(leftSafe,Math.min(expanded?(origin?.left??(view.w-width)/2):x-width/2,rightSafe-width))
  const top=expanded?Math.max(16,Math.min(origin?.top??(view.h-height)/2,view.h-height-16)):bottom+8
  const toggle=()=>{
    const el=ref.current
    before.current=el?.getBoundingClientRect()??null
    // Reserve the inline editor footprint before moving it into the viewport.
    if(el?.hasAttribute('data-embedded')&&!expanded&&!el.hasAttribute('data-tween')){
      el.parentElement?.style.setProperty('--slot-height',before.current!.height+'px')
    }
    anchor(null)
    setExpanded(v=>!v)
  }
  useLayoutEffect(()=>{
    setExpanded(false)
    anchor(null)
    before.current=null
    animation.current?.cancel()
  },[id])
  useLayoutEffect(()=>{
    const el=ref.current,from=before.current
    before.current=null
    if(!el||!from)return
    animation.current?.cancel()
    el.removeAttribute('data-tween')
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return
    const to=el.getBoundingClientRect()
    // Measure in normal flow, then animate both endpoints in viewport coordinates.
    if(!expanded&&el.hasAttribute('data-embedded')){
      el.parentElement?.style.setProperty('--slot-height',to.height+'px')
    }
    const frame=(r:DOMRect)=>({left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'})
    el.dataset.tween=''
    const a=el.animate([frame(from),frame(to)],{duration:310,easing:'cubic-bezier(.22,1,.36,1)'})
    animation.current=a
    a.onfinish=a.oncancel=()=>{if(animation.current===a)el.removeAttribute('data-tween')}
  },[expanded])
  const grip={
    onPointerDown(e:React.PointerEvent<HTMLButtonElement>){
      if(e.button!==0)return
      e.preventDefault()
      e.stopPropagation()
      animation.current?.cancel()
      e.currentTarget.setPointerCapture(e.pointerId)
      anchor({left,top})
      drag.current={x:e.clientX,y:e.clientY,w:width,h:height}
    },
    onPointerMove(e:React.PointerEvent<HTMLButtonElement>){
      const d=drag.current
      if(!d)return
      resize({w:Math.min(view.w-left-14,Math.max(668,d.w+e.clientX-d.x)),
              h:Math.min(view.h-top-16,Math.max(390,d.h+e.clientY-d.y))})
    },
    onLostPointerCapture(){
      drag.current=null
      try{localStorage.setItem('hig.editorSize',JSON.stringify({w:width,h:height}))}catch{}
    }
  }
  return {ref,expanded,toggle,grip,style:{left,top,width,height:expanded?height:undefined}}
}
