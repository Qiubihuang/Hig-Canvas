// Doubao's display image and exported file may have the same dimensions.
// Prefer the official download control. A fallback must still be the same image.
async function imageResult(img,signal,hooks={}){
  const src=img.currentSrc||img.src
  const usable=img.complete&&Math.max(img.naturalWidth,img.naturalHeight)>=768
  try{
    return {image:await encodeImage(await downloadOriginal(img,signal,hooks))}
  }catch(error){
    signal.throwIfAborted()
    // The site can replace the whole card while the export is being prepared.
    if(!usable)throw error
    return {previewUrl:src}
  }
}
// A background tab can defer a short timer. A task heartbeat can also finish
// this wait, but only once and never before its deadline.
function doubaoTimer(hooks,ms,callback){
  const deadline=Date.now()+ms
  const check=()=>{if(Date.now()>=deadline)fire()}
  const cancel=()=>{
    clearTimeout(timer)
    if(hooks.checkDeadline===check)delete hooks.checkDeadline
  }
  function fire(){
    if(hooks.checkDeadline!==check)return
    cancel()
    callback()
  }
  hooks.checkDeadline=check
  const timer=setTimeout(fire,ms)
  return cancel
}
function waitForExportControl(card,selector,signal,hooks){
  const enabled=()=>{
    const element=card.querySelector(selector)
    return element&&!element.disabled&&element.getAttribute?.('aria-disabled')!=='true'
  }
  if(enabled())return
  return new Promise(resolve=>{
    const observer=new MutationObserver(()=>{if(enabled())finish()})
    function finish(){
      cancelTimer()
      observer.disconnect()
      signal.removeEventListener('abort',finish)
      resolve()
    }
    const cancelTimer=doubaoTimer(hooks,700,finish)
    signal.addEventListener('abort',finish,{once:true})
    observer.observe(card,{subtree:true,childList:true,attributes:true,attributeFilter:['disabled','aria-disabled']})
  })
}
async function downloadOriginal(img,signal,hooks={}){
  const card=img.closest('[data-testid="message_image_content"]')
  const selector='[data-testid="edit_image_hover_tag_download_btn"]'
  if(!card)throw Error('未找到成图卡片。')
  signal.throwIfAborted()
  const url=img.currentSrc||img.src
  if(!card.querySelector(selector)){
    for(const type of ['mouseover','mouseenter','mousemove'])img.dispatchEvent(new MouseEvent(type,{bubbles:true,view:window}))
  }
  const pending=waitForExportControl(card,selector,signal,hooks)
  if(pending)await pending
  signal.throwIfAborted()
  // Let the site's click handler mount, then resolve the live button. The
  // initial card can get replaced while the preview finishes rendering.
  if(!document.hidden)await new Promise(r=>doubaoTimer(hooks,120,r))
  signal.throwIfAborted()
  const buttons=card.querySelectorAll(selector)
  if(buttons.length!==1||!card.isConnected||!card.contains(img))throw Error('未能确认下载原图按钮。')
  const control=buttons[0]
  if(control.disabled||control.getAttribute?.('aria-disabled')==='true'||url!==(img.currentSrc||img.src))
    throw Error('豆包原图尚未就绪。')
  const file=await new Promise((resolve,reject)=>{
    const capture={capture:true}
    const stop=()=>{cleanup();reject(Error('下载已中断。'))}
    const cancelTimer=doubaoTimer(hooks,8000,()=>{cleanup();reject(Error('未收到豆包导出的原图。'))})
    function cleanup(){
      cancelTimer()
      signal.removeEventListener('abort',stop)
      window.removeEventListener('click',onDownload,capture)
      window.removeEventListener('pointerdown',onUser,capture)
    }
    function onUser(e){if(e.isTrusted)stop()}
    function onDownload(e){
      const a=e.target
      if(e.isTrusted||a.tagName!=='A'||!a.hasAttribute('download')||!a.href.startsWith('blob:'+location.origin+'/'))return
      if(!card.isConnected||url!==(img.currentSrc||img.src))return stop()
      e.preventDefault()
      cleanup()
      // Fetch immediately, before the site revokes the download URL.
      resolve(fetch(a.href,{signal}).then(r=>r.blob()))
      hooks.onCaptured?.()
    }
    signal.addEventListener('abort',stop,{once:true})
    window.addEventListener('click',onDownload,capture)
    window.addEventListener('pointerdown',onUser,capture)
    try{control.click();hooks.onExport?.()}catch(e){cleanup();reject(e)}
  })
  if(!file.size||file.size>32000000)throw Error('原图为空或超过 32 MB。')
  return file
}
function encodeImage(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(reader.result.split(',')[1])
    reader.onerror=()=>reject(Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
}
