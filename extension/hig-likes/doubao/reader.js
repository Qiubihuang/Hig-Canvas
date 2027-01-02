// Chromium suspends intersection notifications in hidden tabs. Keep only the
// lazy loaders of image cards and recheck their layout on a pending reply.
;(()=>{
  // A hidden chat can receive a reply but leave the DOM update pending until
  // the next animation frame. While this tab owns a submission, the canvas
  // heartbeat can flush one pending frame. Don't spoof focus or visibility.
  let release
  function startFrames(){
    if(release)return
    const request=window.requestAnimationFrame,cancel=window.cancelAnimationFrame
    if(!request||!cancel)return
    const pending=new Map()
    const path=location.pathname
    const until=Date.now()+610000
    const frame=function(callback){
      if(!document.hidden||release!==stop||location.pathname!==path||Date.now()>=until||typeof callback!=='function')
        return request.call(window,callback)
      const id=request.call(window,t=>{
        if(pending.delete(id))callback.call(window,t)
      })
      pending.set(id,callback)
      return id
    }
    const removeFrame=id=>{
      pending.delete(id)
      cancel.call(window,id)
    }
    function flush(){
      if(location.pathname!==path||Date.now()>=until)return stop()
      if(!document.hidden||!pending.size)return
      document.dispatchEvent(new Event('hig-doubao-painted'))
      const timestamp=performance.now()
      for(const [id,callback] of [...pending]){
        if(!pending.has(id))continue
        removeFrame(id)
        try{callback.call(window,timestamp)}catch(error){window.reportError?.(error)}
      }
    }
    function stop(){
      document.removeEventListener('hig-doubao-paint',flush)
      if(window.requestAnimationFrame===frame)window.requestAnimationFrame=request
      if(window.cancelAnimationFrame===removeFrame)window.cancelAnimationFrame=cancel
      release=null
    }
    release=stop
    window.requestAnimationFrame=frame
    window.cancelAnimationFrame=removeFrame
    document.addEventListener('hig-doubao-paint',flush)
  }
  document.addEventListener('hig-doubao-compose',startFrames)
  document.addEventListener('hig-doubao-watch',startFrames)
  document.addEventListener('hig-doubao-release',()=>release?.())
  const Native=window.IntersectionObserver
  // Index observed targets by their card. A reply can contain hundreds of
  // layout elements, but only a few are actually waiting on intersection.
  const cards=new WeakMap()
  const watched=new WeakMap()
  function remove(observer,element){
    const elements=watched.get(observer)
    const targets=elements?.get(element)
    if(!targets)return
    elements.delete(element)
    const records=targets.get(element)
    records?.delete(observer)
    if(!records?.size)targets.delete(element)
  }
  window.IntersectionObserver=class extends Native{
    #notify
    constructor(callback,options){
      super(callback,options)
      this.#notify=callback
    }
    observe(element){
      super.observe(element)
      const card=element.closest?.('[class*="rich-media-item-"]')
      if(!card)return
      let elements=watched.get(this)
      if(!elements)watched.set(this,elements=new Map())
      if(elements.has(element))remove(this,element)
      let targets=cards.get(card)
      if(!targets)cards.set(card,targets=new Map())
      elements.set(element,targets)
      let records=targets.get(element)
      if(!records)targets.set(element,records=new Map())
      records.set(this,this.#notify)
    }
    unobserve(element){
      super.unobserve(element)
      remove(this,element)
    }
    disconnect(){
      super.disconnect()
      for(const element of watched.get(this)?.keys()||[])remove(this,element)
      watched.delete(this)
    }
  }
  document.addEventListener('hig-doubao-load-image',event=>{
    const reply=event.target
    if(!document.hidden||!reply.matches?.('[data-testid="receive_message"]'))return
    for(const item of reply.querySelectorAll('[class*="rich-media-item-"]')){
      const targets=cards.get(item)
      if(!targets?.size)continue
      for(const [target,records] of [...targets]){
        if(!item.contains(target))continue
        const r=target.getBoundingClientRect()
        for(const [observer,notify] of [...records]){
          if(!records.has(observer))continue
          const bounds=observer.root?.getBoundingClientRect?.()||new DOMRectReadOnly(0,0,innerWidth,innerHeight)
          const left=Math.max(bounds.left,r.left),top=Math.max(bounds.top,r.top)
          const width=Math.min(bounds.right,r.right)-left,height=Math.min(bounds.bottom,r.bottom)-top
          if(width<=0||height<=0)continue
          remove(observer,target)
          const intersectionRect=new DOMRectReadOnly(left,top,width,height)
          notify.call(observer,[{target,rootBounds:bounds,boundingClientRect:r,intersectionRect,time:performance.now(),isIntersecting:true,intersectionRatio:width*height/(r.width*r.height)}],observer)
        }
      }
    }
  })
})()
