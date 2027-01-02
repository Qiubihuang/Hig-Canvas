if(location.port==='3196'){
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
  async function refresh(){
    chat=(await chrome.storage.local.get('doubaoChat')).doubaoChat
    const data=document.documentElement.dataset
    data.higDoubaoVersion='2'
    if(chat)data.higDoubao=client
    else delete data.higDoubao
    window.dispatchEvent(new Event('hig-doubao-status'))
  }
  function start(){
    if(!chat)return
    probes=2
    if(polling){again=true;return}
    poll()
  }
  async function poll(){
    clearTimeout(timer)
    if(!chat||polling)return
    polling=true
    let delay=0
    try{
      const r=await chrome.runtime.sendMessage({doubao:'poll',client,chat})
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
      if(chat&&delay)timer=setTimeout(poll,delay)
    }
  }
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='local'&&changes.doubaoChat)refresh().then(()=>{if(chat)start()})
  })
  window.addEventListener('hig-doubao-probe',e=>{
    if(chrome.runtime?.id&&chat)e.preventDefault()
  })
  window.addEventListener('pageshow',e=>{if(e.persisted)start()})
  window.addEventListener('hig-doubao-start',start)
  refresh().then(()=>{if(chat)start()})
}
