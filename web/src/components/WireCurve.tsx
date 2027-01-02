import React,{useLayoutEffect,useRef,useState} from 'react'
import type {CanvasNode} from '../types/canvas'

// Undo the CSS world scale for stroke thickness; the media starts below the title.
export function NodeFocusRing({node,zoom,id}:{node:Pick<CanvasNode,'x'|'y'|'width'|'height'|'kind'>,zoom:number,id:string}){
  const pad=1.25/zoom
  const rect={x:node.x-pad,y:node.y+24-pad,width:node.width+2*pad,height:node.height+2*pad,
    rx:Math.max(4/zoom,(node.kind==='audio'?18:10)+pad)}
  return <g>
    <defs>
      <linearGradient id={id} x1="0%" y1="75%" x2="100%" y2="25%">
        <stop stopColor="#43ed91"/>
        <stop offset=".52" stopColor="#e6ee58"/>
        <stop offset="1" stopColor="#ff983b"/>
      </linearGradient>
    </defs>
    <rect {...rect} stroke="#101214" strokeOpacity={.78} strokeWidth={4/zoom}/>
    <rect {...rect} stroke={'url(#'+id+')'} strokeWidth={2.25/zoom}/>
  </g>
}

// Both handles are horizontal. Their reach tends to zero as the ports cross.
export function makeBezier(x1:number,y1:number,x2:number,y2:number){
  const gap=x2-x1
  const reach=gap>=0 ? gap/2 : 6.25*Math.sqrt(-gap)
  return `M ${x1} ${y1} C ${x1+reach} ${y1}, ${x2-reach} ${y2}, ${x2} ${y2}`
}

// Each layer ends at the same point. Shorter, brighter strokes form the head.
const streak=[
  [210,1.45,.14],[155,1.55,.19],[105,1.65,.26],[65,1.75,.38],
  [35,2,.58],[12,2.5,.98],[15,5,.14],[8,8,.06]
] as const
export const WireHighlight=React.memo(function WireHighlight({d,zoom,length}:{d:string;zoom:number;length:number}){
  const duration=Math.max(1.25,Math.min(2.65,1+length/610))
  return <g className="wire-highlight" fill="none" stroke="#d5f4ff" pointerEvents="none" aria-hidden="true">
    {streak.map(([tail,width,opacity])=>
      <path key={tail} d={d} pathLength={1000} strokeWidth={width/zoom} strokeOpacity={opacity}
        strokeDasharray={tail+' '+(1350-tail)}
        style={{'--tail':tail+'px',animationDuration:duration+'s'} as React.CSSProperties}/>)}
  </g>
})

// Only interpolate the port offset. Node positions must follow the pointer immediately.
function useOffset(visible:boolean){
  const target=visible?16:-1
  const current=useRef(target)
  const [offset,set]=useState(target)
  useLayoutEffect(()=>{
    const start=current.current
    if(start===target)return
    if(matchMedia('(prefers-reduced-motion: reduce)').matches){
      current.current=target
      set(target)
      return
    }
    let frame=0
    const t0=performance.now()
    const tick=(time:number)=>{
      const t=Math.min(1,Math.max(0,(time-t0)/140))
      current.current=target+(start-target)*(1-t)**3
      set(current.current)
      if(t<1)frame=requestAnimationFrame(tick)
    }
    frame=requestAnimationFrame(tick)
    return ()=>cancelAnimationFrame(frame)
  },[target])
  return offset
}

type Props={
  start:number,end:number,y1:number,y2:number
  sourceOpen:boolean,targetOpen:boolean
  children:(d:string,mx:number,my:number)=>React.ReactElement
}
export function WireCurve({start,end,y1,y2,sourceOpen,targetOpen,children}:Props){
  const x1=start+useOffset(sourceOpen)
  const x2=end-useOffset(targetOpen)
  return children(makeBezier(x1,y1,x2,y2),(x1+x2)/2,(y1+y2)/2)
}
