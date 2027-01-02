type Point={panX:number;panY:number}

let cancel:undefined|(()=>void)
export function stopNavigationPan(){cancel?.()}

// Interpolate screen coordinates so every layer follows the same straight path.
export function navigationPan(from:Point,to:Point,move:(point:Point)=>boolean){
  stopNavigationPan()
  const dx=to.panX-from.panX,dy=to.panY-from.panY
  const distance=Math.hypot(dx,dy)
  if(distance<3||window.matchMedia('(prefers-reduced-motion: reduce)').matches){
    move(to)
    return
  }
  const duration=Math.min(650,220+distance*.32)
  const start=performance.now()
  const events=new AbortController()
  let frame=0
  const stop=()=>{
    cancelAnimationFrame(frame)
    events.abort()
    if(cancel===stop)cancel=undefined
  }
  cancel=stop
  // Offscreen video cards mount on selection. Their intrinsic resize event
  // reaches window in capture phase, but doesn't change the viewport.
  window.addEventListener('resize',event=>{
    if(event.target===window)stop()
  },{signal:events.signal})
  for(const type of ['pointerdown','wheel','keydown']){
    window.addEventListener(type,stop,{capture:true,passive:true,signal:events.signal})
  }
  const tick=(now:number)=>{
    const t=Math.max(0,Math.min(1,(now-start)/duration))
    const eased=t*t*(3-2*t)
    const point=t===1?to:{panX:from.panX+dx*eased,panY:from.panY+dy*eased}
    if(!move(point)||t===1)stop()
    else frame=requestAnimationFrame(tick)
  }
  frame=requestAnimationFrame(tick)
}
