// Background polling and WebSocket reconnects are not user input.
export function observeIdle(ws:WebSocket,safe:()=>boolean){
  let last=Date.now(),sent=0
  function report(active:boolean){
    if(ws.readyState===1)ws.send(JSON.stringify({type:'canvas-idle',active,safe:safe()}))
  }
  function input(){
    last=Date.now()
    if(last-sent>5000){sent=last;report(true)}
  }
  const events=['keydown','pointerdown','pointermove','wheel','input','touchstart','play']
  events.forEach(type=>window.addEventListener(type,input,{capture:true,passive:true}))
  ws.addEventListener('close',()=>events.forEach(type=>window.removeEventListener(type,input,true)))
  return {
    check:()=>report(Date.now()-last<6*60*60*1000),
    changed:()=>report(true)
  }
}
