// Keep the controls mounted. Opening the menu never waits for a console render.
export function bindParamPopup(button:HTMLButtonElement,panel:HTMLDivElement,kind:'params'|'model'='params'){
  const native=typeof panel.showPopover==='function'
  const position=()=>{
    const r=button.getBoundingClientRect()
    if(kind==='model'){
      const above=r.top>=innerHeight-r.bottom
      Object.assign(panel.style,{
        left:Math.max(6,Math.min(r.left-6,innerWidth-242))+'px',
        top:above?'auto':r.bottom+5+'px',
        bottom:above?innerHeight-r.top+5+'px':'auto',
        maxHeight:Math.max(1,(above?r.top:innerHeight-r.bottom)-12)+'px'
      })
      return
    }
    Object.assign(panel.style,{
      left:Math.max(8,Math.min(r.left,innerWidth-348))+'px',
      top:'auto',
      bottom:innerHeight-r.top+6+'px',
      maxHeight:Math.max(1,r.top-14)+'px'
    })
  }
  function outside(e:Event){
    if(!panel.contains(e.target as Node)&&!button.contains(e.target as Node))close()
  }
  function escape(e:KeyboardEvent){
    if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close();button.focus({preventScroll:true})}
  }
  function mark(open:boolean){
    panel.classList.toggle('hf-popup',open)
    button.setAttribute('aria-expanded',String(open))
    if(open){
      window.addEventListener('resize',position)
      window.addEventListener('keydown',escape,true)
      window.addEventListener('pointerdown',outside,true)
    }else{
      window.removeEventListener('resize',position)
      window.removeEventListener('keydown',escape,true)
      window.removeEventListener('pointerdown',outside,true)
    }
  }
  function close(){
    if(native&&panel.matches(':popover-open'))panel.hidePopover()
    panel.hidden=true
    mark(false)
  }
  function toggle(){
    if(button.disabled)return
    if(!panel.hidden)return close()
    position()
    mark(true)
    panel.hidden=false
    if(native)panel.showPopover()
    const scroll=kind==='model'?panel.querySelector('.model-rows'):panel
    if(scroll)scroll.scrollTop=0
  }
  function pick(e:MouseEvent){
    if((e.target as Element).closest('.model-rows button'))close()
  }
  if(native)panel.setAttribute('popover','manual')
  button.addEventListener('click',toggle)
  if(kind==='model')panel.addEventListener('click',pick)
  return ()=>{
    button.removeEventListener('click',toggle)
    panel.removeEventListener('click',pick)
    close()
  }
}
