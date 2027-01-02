if(location.port==='3196'&&['127.0.0.1','localhost'].includes(location.hostname)&&
   globalThis.higCanvasBridge!==chrome.runtime){
  globalThis.higCanvasBridge=chrome.runtime
  const client=sessionStorage.higDoubaoClient ||= crypto.randomUUID()
  let timer,chat,polling=false,again=false,probes=0
  let lastInput=0,dragging=false
  for(const type of ['keydown','pointerdown','wheel','pointerup','pointercancel']){
    window.addEventListener(type,e=>{
      if(!e.isTrusted)return
      lastInput=Date.now()
      if(type.startsWith('pointer'))dragging=type==='pointerdown'
    },{capture:true,passive:true})
  }
  window.addEventListener('blur',()=>{dragging=false})
  chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
    if(sender.id!==chrome.runtime.id)return
    if(msg.doubao==='owner')
      reply({same:client===msg.client,ready:document.hasFocus()&&!document.hidden&&!dragging&&Date.now()-lastInput>(msg.readyCard?350:2200)})
    if(msg.doubao==='next'&&client===msg.client){
      reply({ok:true})
      start()
    }
  })
  let guide,countdown,currentRun,generate=false
  function dismiss(){
    clearTimeout(countdown)
    guide?.remove()
    guide=null
  }
  function remind(run){
    if(chat||!generate||!run||currentRun===run)return
    dismiss()
    currentRun=run
    guide=document.createElement('div')
    guide.style.cssText='position:fixed;top:62px;right:18px;z-index:2147483647;max-width:304px;border-radius:14px;background:#232426;color:white;padding:16px;font:14px/1.6 system-ui;box-shadow:0 6px 28px #0004'
    const message=document.createElement('div')
    message.textContent='将发送一条初始化消息，新建「生成图片」并置顶、绑定。'
    const create=document.createElement('button'),close=document.createElement('button')
    close.textContent='取消'
    for(const b of [create,close])b.style.cssText='margin:12px 12px 0 0;padding:5px 12px;background:#444;color:white;border-radius:8px;cursor:pointer'
    create.style.cssText+=';background:white;color:#171717'
    const send=doubao=>chrome.runtime.sendMessage({doubao,client,run})
    close.onclick=async e=>{
      if(!e.isTrusted||close.disabled)return
      dismiss()
      await send('cancelBinding')
    }
    const begin=async()=>{
      if(!guide||chat||create.disabled||run!==currentRun)return
      clearTimeout(countdown)
      create.disabled=close.disabled=true
      try{
        const ready=await send('createBinding')
        if(ready?.ok&&!chat){
          const result=await chrome.runtime.sendMessage({higBinding:'create',client,run})
          if(!result?.ok)throw Error(result?.error||'请检查豆包登录')
        }
        dismiss()
      }catch(error){
        message.textContent=error.message
        create.hidden=true
        close.disabled=false
        close.textContent='关闭'
        await send('cancelBinding').catch(()=>{})
      }
    }
    create.onclick=e=>{if(e.isTrusted)begin()}
    guide.append(message,create,close)
    document.body.append(guide)
    create.textContent='立即新建 · 2 秒'
    countdown=setTimeout(()=>{
      create.textContent='立即新建 · 1 秒'
      countdown=setTimeout(begin,1000)
    },1000)
  }
  window.addEventListener('hig-doubao-save',async e=>{
    if(!chrome.runtime?.id||typeof e.detail!=='string')return
    const chat=e.detail||null
    const result=await chrome.runtime.sendMessage({higBinding:'save',chat}).catch(()=>null)
    window.dispatchEvent(new CustomEvent('hig-doubao-saved',{detail:result?.ok?'':result?.error||'请刷新画布后重试'}))
  })
  async function refresh(){
    const saved=await chrome.storage.local.get(['doubaoChat','doubaoNotice'])
    chat=saved.doubaoChat
    if(chat)dismiss()
    const data=document.documentElement.dataset
    data.higDoubaoChat=chat||''
    data.higDoubaoClient=client
    data.higDoubaoVersion='2'
    if(chat)data.higDoubao=client
    else delete data.higDoubao
    window.dispatchEvent(new Event('hig-doubao-status'))
  }
  function start(){
    if(!chrome.runtime?.id)return
    if(!chat&&!generate)return
    probes=2
    if(polling){again=true;return}
    poll()
  }
  async function poll(){
    clearTimeout(timer)
    if((!chat&&!generate)||polling)return
    polling=true
    let delay=0
    try{
      const r=await chrome.runtime.sendMessage({doubao:'poll',client,chat,generate})
      if(r?.bind)remind(r.bind)
      if(!r?.active&&!r?.error&&!again){generate=false;dismiss()}
      if(r?.error)delay=5000
      else if(r?.active){
        // Preparing reference images can outlast the first poll. Probe briefly,
        // then use the normal heartbeat while the tab is processing the job.
        delay=1800
        if(r.preparing&&probes>0)delay=probes--===2?200:500
      }
    }catch{
      if(chrome.runtime?.id)delay=1500
    }finally{
      polling=false
      if(again){again=false;delay=1}
      if((chat||generate)&&delay)timer=setTimeout(poll,delay)
    }
  }
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='local'&&changes.doubaoChat)refresh().then(start)
  })
  window.addEventListener('hig-doubao-probe',e=>{
    if(chrome.runtime?.id)e.preventDefault()
  })
  window.addEventListener('pageshow',e=>{if(e.persisted)start()})
  window.addEventListener('hig-doubao-start',e=>{generate=e.detail!=='collect';start()})
  refresh().then(()=>{if(chat)start()})
}
