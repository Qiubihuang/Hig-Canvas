(()=>{
  let timer,busy=false,last='',sent=0,route=location.pathname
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
      const {cards,recognized,total,uuid}=HigMatch.scan()
      const records=[...cards.values()].slice(0,250).map(({id,liked})=>({id,liked}))
      const key=JSON.stringify([records,total,uuid,recognized])
      if(last===key&&Date.now()-sent<20000)return
      const result=await chrome.runtime.sendMessage({records,recognized,total,uuid,collection:/\/asset\/favou?rites?\/?$/i.test(location.pathname)})
      if(!result?.ok)return
      sent=Date.now();last=key
      if(!result.apply||document.hidden||!HigMatch.page(location.pathname))return
      const current=HigMatch.scan().cards.get(result.apply)
      if(current?.liked===false&&current.button.isConnected&&current.button.getClientRects().length){
        current.button.click()
        schedule(1300)
      }
    }catch{}finally{busy=false}
  }
  new MutationObserver(()=>schedule()).observe(document.documentElement,{subtree:true,childList:true,attributes:true,
    attributeFilter:['aria-pressed','aria-label','data-state','data-liked','src','fill','title']})
  document.addEventListener('visibilitychange',()=>{sent=0;schedule()})
  document.addEventListener('pointerover',()=>schedule(),true)
  chrome.storage.onChanged.addListener((changes)=>{if(changes.auto){sent=0;schedule()}})
  setInterval(()=>schedule(0),22000)
  schedule()
})()
