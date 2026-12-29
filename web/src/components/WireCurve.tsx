import React,{useLayoutEffect,useRef,useState} from 'react'

// Both handles are horizontal. Their reach tends to zero as the ports cross.
export function makeBezier(x1:number,y1:number,x2:number,y2:number){
  const gap=x2-x1
  const reach=gap>=0 ? gap/2 : 6.25*Math.sqrt(-gap)
  return `M ${x1} ${y1} C ${x1+reach} ${y1}, ${x2-reach} ${y2}, ${x2} ${y2}`
}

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
