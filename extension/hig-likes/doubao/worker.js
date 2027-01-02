// Keep the job token in the service worker. Never expose it to a web page.
;(()=>{
  const home='http://127.0.0.1:3196'
  const chatPattern=/^https:\/\/www\.doubao\.com\/chat\/\d+$/
  const session=chrome.storage.session
  const key=id=>'doubao-'+id
  const showing=new Set()
  // Hidden tabs can defer both short composer waits and chained animation
  // frames. Nudge only this run, independently of the slower canvas poll.
  const pulses=new Map()
  function stopPulse(token){
    clearTimeout(pulses.get(token))
    pulses.delete(token)
  }
  function startPulse(tab,token){
    if(pulses.has(token))return
    const run=token.slice(0,12),end=Date.now()+610000
    function schedule(){
      const timer=setTimeout(async()=>{
        const state=await chrome.tabs.sendMessage(tab,{doubao:'pulse',run}).catch(()=>null)
        if(pulses.get(token)!==timer)return
        if(state?.waiting&&Date.now()<end)schedule()
        else pulses.delete(token)
      },400)
      pulses.set(token,timer)
    }
    schedule()
  }
  async function checkChat(target,run,since){
    // Bound the probe, but never treat a timeout as permission to grab focus.
    let timer
    try{
      return await Promise.race([
        chrome.tabs.sendMessage(target,{doubao:since==null?'check':'shown',run,since}).catch(()=>null),
        new Promise(resolve=>{timer=setTimeout(()=>resolve(null),900)})
      ])
    }finally{clearTimeout(timer)}
  }
  async function showBriefly(canvas,id,t,readyCard){
    const target=Number(id.slice(7)),run=t.token.slice(0,12)
    if(!canvas.active||canvas.id!==t.owner||showing.has(t.token)||t.resultShown)return
    showing.add(t.token)
    const owner=()=>chrome.tabs.sendMessage(canvas.id,{doubao:'owner',client:t.client,readyCard}).catch(()=>null)
    try{
      const tab=await chrome.tabs.get(target)
      if(tab.active||tab.windowId!==canvas.windowId||tab.url?.split(/[?#]/)[0]!==t.chat)return
      if(!(await owner())?.ready||!(await chrome.windows.get(tab.windowId)).focused)return
      const check=await checkChat(target,run)
      if(!check?.show||!(check.submitting||check.finished))return
      if(!(await chrome.tabs.get(canvas.id)).active)return
      // Persist a single activation per phase across service worker restarts.
      const latest=(await session.get(id))[id]
      const phase=check.submitting?'sendShown':'resultShown'
      if(latest?.token!==t.token||latest.resultShown||latest[phase])return
      await session.set({[id]:{...latest,[phase]:true}})
      const since=Date.now()
      try{await chrome.tabs.update(target,{active:true})}
      catch(error){
        const saved=(await session.get(id))[id]
        if(saved?.token===t.token)await session.set({[id]:{...saved,[phase]:false}})
        throw error
      }
      // A click may only start preparing the export. Hand back focus as soon as
      // the page emits its download, without waiting for encoding or disk I/O.
      for(let n=0;n<75&&Date.now()-since<6000;n++){
        await new Promise(resolve=>setTimeout(resolve,80))
        const state=await checkChat(target,run,since)
        if(state?.interacted)return
        if(!state?.waiting||state.captured||(check.submitting&&!state.submitting))break
      }
      if(!(await owner())?.same)return
      const now=await chrome.tabs.get(target)
      if(now.active&&now.windowId===canvas.windowId&&now.url===tab.url&&
          (await chrome.tabs.get(canvas.id)).windowId===canvas.windowId)
        await chrome.tabs.update(canvas.id,{active:true})
    }finally{showing.delete(t.token)}
  }
  async function preview(src,reference=false,original=false){
    const url=new URL(src)
    if(url.protocol!=='https:'||!url.hostname.endsWith('.byteimg.com')||url.port||url.username||url.password)throw Error('图片来源不受支持')
    const r=await fetch(url,{cache:'force-cache',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(original?5500:reference?3500:20000)})
    if(!r.ok||!r.headers.get('content-type')?.startsWith('image/')||Number(r.headers.get('content-length'))>32000000)throw Error('无法获取预览图')
    const bytes=new Uint8Array(await r.arrayBuffer())
    if((reference||original)&&![137,255,82,71].includes(bytes[0]))throw Error('请使用本地原图')
    if(!bytes.length||bytes.length>32000000)throw Error('预览图大小异常')
    if(typeof bytes.toBase64==='function')return bytes.toBase64()
    let data=''
    for(let i=0;i<bytes.length;i+=32768)data+=String.fromCharCode(...bytes.subarray(i,i+32768))
    return btoa(data)
  }
  async function forget(id,task){
    stopPulse(task.token)
    if((await session.get(id))[id]?.token!==task.token)return
    await session.remove(id)
    chrome.tabs.sendMessage(Number(id.slice(7)),{doubao:'done',run:task.token.slice(0,12)}).catch(()=>{})
  }
  async function bridge(data){
    const r=await fetch(home+'/api/doubao/bridge',{
      method:'POST',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(25000),
      headers:{'Content-Type':'application/json','X-Hig-Bridge':'1'},
      body:JSON.stringify(data)
    })
    const body=await r.json()
    if(!r.ok)throw Error(body.error||'请检查画布服务')
    return body
  }
  async function onTab(task){
    const tabs=await chrome.tabs.query({url:task.chat+'*'})
    const matches=tabs.filter(t=>t.url?.split(/[?#]/)[0]===task.chat&&!t.discarded)
    const open=matches.find(t=>t.windowId===task.windowId)||matches[0]
    const tab=open||await chrome.tabs.create({url:'about:blank',active:false})
    await session.set({[key(tab.id)]:task})
    if(!open)return chrome.tabs.update(tab.id,{url:task.chat,active:false})
    // If the tab was opened before the extension loaded, don't reload over an existing draft.
    const response=await chrome.tabs.sendMessage(tab.id,{doubao:'wake'})
    if(!response?.ok)throw Error('请刷新豆包页面')
  }
  async function handle(msg,sender){
    const url=new URL(sender.url)
    const {doubaoChat:chat}=await chrome.storage.local.get('doubaoChat')
    if([home,'http://localhost:3196'].includes(url.origin)&&msg.doubao==='poll'){
      const client=msg.client
      const {token,active}=await bridge({op:'poll',client})
      let preparing=!!active&&!token
      if(token){
        try{
          if(!chatPattern.test(chat)||msg.chat!==chat)throw Error('绑定已改变')
          await onTab({token,client,chat,owner:sender.tab.id,windowId:sender.tab.windowId})
        }catch{await bridge({op:'fail',token,client})}
      }else{
        // Canvas traffic keeps the check independent of a hidden document's timer budget.
        for(const [id,t] of Object.entries(await session.get(null))){
          if(!id.startsWith('doubao-')||t.client!==client||t.chat!==chat)continue
          if(!active){await forget(id,t);continue}
          preparing=false
          const run=t.token.slice(0,12)
          const state=await checkChat(Number(id.slice(7)),run)
          if(state?.show&&(state.submitting||state.finished))
            await showBriefly(sender.tab,id,t,state.finished).catch(()=>{})
        }
      }
      return {active,preparing}
    }
    if(url.origin!=='https://www.doubao.com')return
    const id=key(sender.tab.id)
    const task=(await session.get(id))[id]
    if(!task)return
    const op=msg.doubao
    if(!['read','localRef','cancel','result','region','reserve','manual','fail','stage','original'].includes(op))return
    if(op!=='region'&&(url.origin+url.pathname!==task.chat||chat!==task.chat))throw Error('请确认对话绑定')
    if(op!=='read'&&op!=='region'&&msg.run!==task.token.slice(0,12))throw Error('任务已切换')
    if(op==='original')return {image:await preview(msg.url,false,true)}
    if(op==='stage'&&msg.hidden&&['attach','submitted'].includes(msg.stage))startPulse(sender.tab.id,task.token)
    if(op==='manual'||(op==='stage'&&msg.stage==='finished'))stopPulse(task.token)
    const fallback=op==='result'&&!!msg.previewUrl&&!msg.image
    if(op==='stage'&&['cardReady','full'].includes(msg.stage)&&msg.hidden){
      chrome.tabs.get(task.owner).then(canvas=>showBriefly(canvas,id,task,true)).catch(()=>{})
    }
    const image=fallback?await preview(msg.previewUrl):msg.image
    const result=await bridge({op,client:task.client,token:task.token,image,fallback,sourceUrl:msg.sourceUrl||msg.previewUrl,stage:msg.stage,hidden:msg.hidden,canReuse:msg.canReuse})
    if(['result','cancel','region','fail'].includes(op))await forget(id,task)
    if(op==='result'||op==='fail')chrome.tabs.sendMessage(task.owner,{doubao:'next',client:task.client}).catch(()=>{})
    if(op==='read'&&result.referenceUrl&&!result.sent){
      // A URL in a text prompt is not a Doubao image attachment.
      if(msg.attachRemote){
        try{
          result.refs=[await preview(result.referenceUrl,true)]
          result.remoteRef=true
        }catch{}
      }
      if(!result.remoteRef){
        const local=await bridge({op:'localRef',client:task.client,token:task.token})
        result.refs=[local.ref]
      }
      delete result.referenceUrl
    }
    return op==='read'?{...result,run:task.token.slice(0,12),chat}:result
  }
  chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
    if(sender.id!==chrome.runtime.id||sender.frameId!==0||!sender.tab||!msg.doubao)return
    handle(msg,sender).then(reply,e=>reply({error:e.message}))
    return true
  })
  async function stop(tab){
    const id=key(tab)
    const task=(await session.get(id))[id]
    if(task){
      await forget(id,task)
      await bridge({token:task.token,client:task.client,op:'cancel'}).catch(()=>{})
    }
  }
  chrome.tabs.onRemoved.addListener(stop)
  chrome.storage.onChanged.addListener(async(changes,area)=>{
    if(area!=='local'||!changes.doubaoChat)return
    for(const [id,task] of Object.entries(await session.get(null))){
      if(id.startsWith('doubao-')&&task.chat!==changes.doubaoChat.newValue)await stop(Number(id.slice(7)))
    }
  })
})()
