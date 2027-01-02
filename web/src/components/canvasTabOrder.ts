import type {PointerEvent as ReactPointerEvent} from 'react'

// Both the tab strip and the full list use the same project array. Only move
// the dragged page. Hidden pages and any deliveries added mid-drag stay intact.
export function moveCanvas<T extends {id:string}>(pages:T[],from:string,to:string){
  const a=pages.findIndex(p=>p.id===from),b=pages.findIndex(p=>p.id===to)
  if(a<0||b<0||a===b)return pages
  const next=pages.slice()
  next.splice(b,0,...next.splice(a,1))
  return next
}

type Slot={start:number;size:number}
export function dropIndex(slots:Slot[],from:number,position:number){
  let i=from
  while(i+1<slots.length&&position>=slots[i+1].start+slots[i+1].size/2)i++
  while(i>0&&position<=slots[i-1].start+slots[i-1].size/2)i--
  return i
}

export function dragCanvas(e:ReactPointerEvent<HTMLButtonElement>,vertical:boolean,
  onStart:()=>void,onDrop:(source:string,target:string)=>void){
  if(e.button!==0||!e.isPrimary)return
  const handle=e.currentTarget
  const item=handle.parentElement!
  const strip=item.parentElement!
  const items=Array.from(strip.querySelectorAll<HTMLElement>(':scope > [data-page]'))
  const from=items.indexOf(item)
  if(items.length<2||from<0)return
  const axis=vertical?'clientY':'clientX'
  const offset=vertical?'scrollTop':'scrollLeft'
  const edge=vertical?'top':'left'
  const size=vertical?'height':'width'
  const box=strip.getBoundingClientRect()
  const start=e[axis],scroll=strip[offset],pointer=e.pointerId
  // Read the natural scroll range before transforms can extend the scroll area.
  const maxScroll=vertical?strip.scrollHeight-strip.clientHeight:strip.scrollWidth-strip.clientWidth
  const slots=items.map(el=>{
    const r=el.getBoundingClientRect()
    return {start:r[edge],size:r[size]}
  })
  const gap=slots[1].start-slots[0].start-slots[0].size
  const step=slots[from].size+gap
  const last=slots[slots.length-1]
  const minShift=slots[0].start-slots[from].start
  const maxShift=last.start+last.size-slots[from].start-slots[from].size
  const translate=(n:number)=>(vertical?'translateY(':'translateX(')+n+'px)'
  let position=start,to=from,dragging=false,frame=0,finished=false

  function preview(){
    const delta=strip[offset]-scroll
    const x=position+delta
    to=dropIndex(slots,from,x)
    const dragShift=Math.max(minShift,Math.min(maxShift,x-start))
    items.forEach((el,i)=>{
      const shift=i===from?dragShift:i>from&&i<=to?-step:i<from&&i>=to?step:0
      el.style.transform=translate(shift)
    })
  }
  function tick(){
    frame=0
    if(!handle.isConnected)return cancel()
    const pos=position-box[edge],limit=Math.min(26,box[size]/4)
    const speed=pos<limit?pos-limit:pos>box[size]-limit?pos-box[size]+limit:0
    const before=strip[offset]
    if(speed)strip[offset]=Math.max(0,Math.min(maxScroll,before+Math.max(-12,Math.min(12,speed/2))))
    preview()
    if(strip[offset]!==before)frame=requestAnimationFrame(tick)
  }
  function move(ev:PointerEvent){
    if(ev.pointerId!==pointer)return
    position=ev[axis]
    if(!dragging){
      if(Math.abs(position-start)<5)return
      dragging=true
      onStart()
      strip.dataset.sorting=''
      item.dataset.dragging=''
    }
    if(!frame)frame=requestAnimationFrame(tick)
  }
  function end(ev:PointerEvent){
    if(ev.pointerId!==pointer)return
    if(dragging){
      position=ev[axis]
      preview()
    }
    cancel()
    if(dragging&&to!==from){
      onDrop(item.dataset.page!,items[to].dataset.page!)
      requestAnimationFrame(()=>item.scrollIntoView({block:'nearest',inline:'nearest'}))
    }
  }
  function escape(ev:KeyboardEvent){
    if(ev.key==='Escape')cancel()
  }
  function cancel(){
    if(finished)return
    finished=true
    cancelAnimationFrame(frame)
    handle.removeEventListener('pointermove',move)
    handle.removeEventListener('pointerup',end)
    handle.removeEventListener('lostpointercapture',cancel)
    handle.removeEventListener('pointercancel',cancel)
    window.removeEventListener('blur',cancel)
    window.removeEventListener('keydown',escape,true)
    if(handle.hasPointerCapture(pointer))handle.releasePointerCapture(pointer)
    if(!dragging)return
    delete strip.dataset.sorting
    delete item.dataset.dragging
    items.forEach(el=>el.style.removeProperty('transform'))
  }
  handle.setPointerCapture(pointer)
  handle.addEventListener('pointermove',move)
  handle.addEventListener('pointerup',end)
  handle.addEventListener('lostpointercapture',cancel)
  handle.addEventListener('pointercancel',cancel)
  window.addEventListener('blur',cancel)
  window.addEventListener('keydown',escape,true)
  return cancel
}
