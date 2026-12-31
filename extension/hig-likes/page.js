(()=>{
  let timer,busy=false,last='',sent=0,route=location.pathname
  let hovered,until=0
  const manualTimes=new Map()
  document.addEventListener('click',event=>{
    if(!event.isTrusted||!chrome.runtime?.id||!HigMatch.page(location.pathname))return
    const button=event.target.closest?.('button,[role="button"]')
    if(!button||HigMatch.state(button)===null)return
    const card=[...HigMatch.scan().cards.values()].find(c=>c.button===button)
    if(!card)return
    const at=Date.now()
    manualTimes.set(card.id,at)
    chrome.runtime.sendMessage({records:[],manual:{id:card.id,liked:!card.liked,at}}).catch(()=>{})
    sent=0
    schedule(800)
  },true)
  function reveal(id){
    const target=HigMatch.scan().visible.get(id)
    if(!target||hovered===id&&Date.now()<until)return
    const {cell,x,y}=target
    const el=document.elementFromPoint(x,y)
    if(!cell.contains(el))return
    hovered=id;until=Date.now()+15000
    const opts={bubbles:true,pointerType:'mouse',clientX:x,clientY:y}
    for(const name of ['pointerover','mouseover','pointerenter','mouseenter','pointermove','mousemove'])
      el.dispatchEvent(new PointerEvent(name,opts))
    schedule(450)
    setTimeout(()=>{
      if(!cell.isConnected||cell.matches(':hover'))return
      for(const name of ['pointerout','mouseout','pointerleave','mouseleave'])
        el.dispatchEvent(new PointerEvent(name,opts))
    },4000)
  }
  function schedule(ms=550){
    if(timer)return
    timer=setTimeout(()=>{timer=null;void check()},ms)
  }
  async function check(){
    if(busy||document.hidden||!HigMatch.page(location.pathname)||!chrome.runtime?.id)return
    if(route!==location.pathname){
      route=location.pathname
      sent=0
      schedule(2000)
      return
    }
    busy=true
    try{
      const observedAt=Date.now()
      const {cards,recognized,total,uuid,visible:targets}=HigMatch.scan()
      const visible=[...targets.keys()].slice(0,250)
      const records=[...cards.values()].slice(0,250).map(({id,liked,button})=>({id,liked,control:!!button}))
      const historyIds=[...new Set(Array.from(document.querySelectorAll('img[alt="image generation"],img[alt="video generation"],video,[class*="group/feed-cell"] img'),el=>HigMatch.job(el.currentSrc||el.src||el.poster||'' )).filter(Boolean))].slice(-250)
      const key=JSON.stringify([records,historyIds,total,uuid,recognized,visible])
      if(last===key&&Date.now()-sent<4000)return
      const result=await chrome.runtime.sendMessage({observedAt,records,historyIds,recognized,total,uuid,visible,collection:/\/asset\/favou?rites?\/?$/i.test(location.pathname)})
      if(!result?.ok)return
      sent=Date.now();last=key
      if(document.hidden||route!==location.pathname||!HigMatch.page(location.pathname))return
      if(result.reveal)return reveal(result.reveal)
      const action=result.action
      if(!action||(manualTimes.get(action.id)||-1)>=action.at)return
      const current=HigMatch.scan().cards.get(action.id)
      if(current?.button?.isConnected&&current.liked!==action.liked&&current.button.getClientRects().length){
        sent=0
        current.button.click()
        schedule(1300)
      }
    }catch{}finally{busy=false}
  }
  new MutationObserver(()=>schedule()).observe(document.documentElement,{subtree:true,childList:true,attributes:true,
    attributeFilter:['aria-pressed','aria-label','data-state','data-liked','src','fill','title']})
  document.addEventListener('visibilitychange',()=>{sent=0;schedule()})
  document.addEventListener('pointerover',()=>schedule(),true)
  document.addEventListener('scroll',()=>schedule(),true)
  chrome.storage.onChanged.addListener((changes)=>{if(changes.auto){sent=0;schedule()}})
  setInterval(()=>schedule(0),5000)
  schedule()
})()
