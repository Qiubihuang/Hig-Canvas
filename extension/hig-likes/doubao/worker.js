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
      if(!check?.show||check.submitting||!check.finished)return
      if(!(await chrome.tabs.get(canvas.id)).active)return
      // Persist a single activation per phase across service worker restarts.
      const latest=(await session.get(id))[id]
      const phase='resultShown'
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
        if(!state?.waiting||state.captured)break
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
    clearRedirect(id)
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
  // The event only wakes the canvas. Its normal poll rechecks the active job.
  const redirects=new Map()
  const atRoot=url=>/^https:\/\/www\.doubao\.com\/chat\/?([?#]|$)/.test(url||'')
  function clearRedirect(id){
    clearTimeout(redirects.get(id)?.timer)
    redirects.delete(id)
  }
  function observeRoot(id,t){
    if(redirects.get(id)?.token===t.token)return
    clearRedirect(id)
    const entry={token:t.token,since:Date.now()}
    redirects.set(id,entry)
    entry.timer=setTimeout(async()=>{
      if(redirects.get(id)!==entry)return
      const live=(await session.get(id))[id]
      if(live?.token===t.token&&!live.reserved)
        chrome.tabs.sendMessage(t.owner,{doubao:'next',client:t.client}).catch(()=>{})
    },600)
  }
  chrome.tabs.onUpdated?.addListener(async(tabId,change,tab)=>{
    if(!change.url&&change.status!=='complete')return
    const id=key(tabId)
    if(!atRoot(change.url||tab.url)){clearRedirect(id);return}
    const task=(await session.get(id))[id]
    if(!task?.cold||task.reserved)return
    observeRoot(id,task)
    if(change.status==='complete'&&Date.now()-redirects.get(id).since>=600)
      chrome.tabs.sendMessage(task.owner,{doubao:'next',client:task.client}).catch(()=>{})
  })
  async function checkMissing(id,t){
    if(!t.cold||t.reserved||!chrome.tabs.get)return false
    const tab=await chrome.tabs.get(Number(id.slice(7))).catch(()=>null)
    if(!atRoot(tab?.url)||tab.pendingUrl&&!atRoot(tab.pendingUrl)){clearRedirect(id);return false}
    observeRoot(id,t)
    if(tab.pendingUrl||tab.status!=='complete'||Date.now()-redirects.get(id).since<600)return false
    const latest=(await session.get(id))[id]
    if(latest?.token!==t.token||latest.reserved)return false
    if(t.auto&&!t.recovered)await park(t,Number(id.slice(7)))
    else await bridge({op:'fail',client:t.client,token:t.token})
    await forget(id,t)
    if((await chrome.storage.local.get('doubaoChat')).doubaoChat===t.chat)
      await chrome.storage.local.set({doubaoChat:null,doubaoNotice:'原豆包对话未打开，可能已删除或登录已过期。请先检查登录。'})
    return true
  }
  const pendingKey=client=>'binding:'+client
  async function park({client,token,owner,windowId},reuseTab=null){
    await session.set({[pendingKey(client)]:{client,token,owner,windowId,reuseTab,until:Date.now()+125000}})
  }
  async function connected(tabId,chat){
    let timer
    try{
      const response=await Promise.race([
        chrome.tabs.sendMessage(tabId,{doubao:'ping'},{frameId:0}).catch(()=>null),
        new Promise(resolve=>{timer=setTimeout(()=>resolve(null),1000)})
      ])
      return response?.ok&&response.chat===chat
    }finally{clearTimeout(timer)}
  }
  async function onTab(task){
    const tabs=await chrome.tabs.query({url:task.chat+'*'})
    const matches=tabs.filter(t=>t.url?.split(/[?#]/)[0]===task.chat&&!t.discarded)
    const open=matches.find(t=>t.windowId===task.windowId)||matches[0]
    const tab=open||await chrome.tabs.create({url:'about:blank',active:false})
    const id=key(tab.id)
    // Probe before publishing the task. A late ping cannot submit anything.
    let reload=false
    if(open&&!await connected(tab.id,task.chat)){
      const live=await chrome.tabs.get(tab.id)
      if(live.pendingUrl||live.url?.split(/[?#]/)[0]!==task.chat||
         (await session.get(id))[id]||(await chrome.storage.local.get('doubaoChat')).doubaoChat!==task.chat)
        throw Error('豆包页面已变化')
      reload=!await connected(tab.id,task.chat)
      if(reload&&live.active)throw Error('请刷新正在使用的豆包页面')
    }
    if((await session.get(id))[id])throw Error('豆包页面已有任务')
    await session.set({[id]:{...task,cold:!open||reload}})
    try{
      if(!open)return await chrome.tabs.update(tab.id,{url:task.chat,active:false})
      if(reload){
        const now=await chrome.tabs.get(tab.id)
        const saved=(await session.get(id))[id]
        if(saved?.token!==task.token||saved.reserved||now.active||now.pendingUrl||
           now.url?.split(/[?#]/)[0]!==task.chat)throw Error('豆包页面已变化')
        // The refreshed script reads this same task on startup. Never
        // dispatch a second wake or retry a possibly submitted request.
        return await chrome.tabs.reload(tab.id)
      }
      const response=await chrome.tabs.sendMessage(tab.id,{doubao:'wake'},{frameId:0})
      if(!response?.ok)throw Error('豆包连接已中断')
    }catch(error){
      if((await session.get(id))[id]?.token===task.token)await forget(id,task)
      throw error
    }
  }
  async function handle(msg,sender){
    const url=new URL(sender.url)
    const {doubaoChat:chat}=await chrome.storage.local.get('doubaoChat')
    if([home,'http://localhost:3196'].includes(url.origin)&&['poll','createBinding','cancelBinding'].includes(msg.doubao)){
      const client=msg.client
      const slot=pendingKey(client)
      const waiting=(await session.get(slot))[slot]
      if(waiting&&waiting.owner!==sender.tab.id)return {}
      if(msg.doubao!=='poll'){
        if(!waiting||waiting.token.slice(0,12)!==msg.run||chat)return {}
        if(msg.doubao==='cancelBinding'){
          await session.remove(slot)
          await bridge({op:'cancel',client,token:waiting.token})
          return {}
        }
        // A cancelled or replaced job must never start a setup tab.
        await bridge({op:'stage',client,token:waiting.token,stage:'binding'})
        if(waiting.creating||waiting.until<Date.now())return {}
        await session.set({[slot]:{...waiting,creating:true,started:Date.now()}})
        return {ok:true}
      }
      const {token,active}=await bridge({op:'poll',client})
      if(waiting){
        if(!active||token)await session.remove(slot)
        else if(chat||waiting.until<Date.now()||waiting.creating&&Date.now()-waiting.started>5000&&!(await session.get('higSetup')).higSetup){
          await session.remove(slot)
          try{
            if(!chatPattern.test(chat))throw Error('未绑定')
            await bridge({op:'stage',client,token:waiting.token,stage:'binding'})
            await onTab({...waiting,chat,recovered:true})
          }catch{await bridge({op:'fail',client,token:waiting.token})}
          return {active}
        }else return {active,bind:waiting.creating?null:waiting.token.slice(0,12)}
      }
      let preparing=!!active&&!token
      if(token){
        try{
          if(!chat&&msg.generate){
            await park({token,client,owner:sender.tab.id,windowId:sender.tab.windowId})
            return {active:true,bind:token.slice(0,12)}
          }
          if(!chatPattern.test(chat)||msg.chat!==chat)throw Error('绑定已改变')
          await onTab({token,client,chat,auto:!!msg.generate,owner:sender.tab.id,windowId:sender.tab.windowId})
        }catch{await bridge({op:'fail',token,client})}
      }else{
        // Canvas traffic keeps the check independent of a hidden document's timer budget.
        for(const [id,t] of Object.entries(await session.get(null))){
          if(!id.startsWith('doubao-')||t.client!==client||t.chat!==chat)continue
          if(!active){await forget(id,t);continue}
          if(await checkMissing(id,t))return {active,bind:t.auto&&!t.recovered?t.token.slice(0,12):null}
          preparing=false
          const run=t.token.slice(0,12)
          const state=await checkChat(Number(id.slice(7)),run)
          if(state?.show&&!state.submitting&&state.finished)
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
    if(op!=='region'){
      if(chat!==task.chat)throw Error('请确认对话绑定')
      if(url.origin+url.pathname!==task.chat){
        const live=await chrome.tabs.get(sender.tab.id)
        if(live.url?.split(/[?#]/)[0]!==task.chat)throw Error('请确认对话绑定')
      }
    }
    if(op!=='read'&&op!=='region'&&msg.run!==task.token.slice(0,12))throw Error('任务已切换')
    if(op==='reserve')await session.set({[id]:{...task,reserved:true}})
    if(op==='original')return {image:await preview(msg.url,false,true)}
    if(op==='stage'&&msg.hidden&&['loaded','attach','submitted'].includes(msg.stage))startPulse(sender.tab.id,task.token)
    if(op==='manual'||(op==='stage'&&msg.stage==='finished'))stopPulse(task.token)
    const fallback=op==='result'&&!!msg.previewUrl&&!msg.image
    if(op==='stage'&&['cardReady','full'].includes(msg.stage)&&msg.hidden){
      chrome.tabs.get(task.owner).then(canvas=>showBriefly(canvas,id,task,true)).catch(()=>{})
    }
    const image=fallback?await preview(msg.previewUrl):msg.image
    const result=await bridge({op,client:task.client,token:task.token,image,fallback,sourceUrl:msg.sourceUrl||msg.previewUrl,stage:msg.stage,hidden:msg.hidden,canReuse:msg.canReuse,
      reply:op==='fail'&&typeof msg.reply==='string'?msg.reply.slice(0,500):undefined})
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
    return op==='read'?{...result,cold:!!task.cold,recovered:!!task.recovered,run:task.token.slice(0,12),chat}:result
  }
  chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
    if(sender.id!==chrome.runtime.id||sender.frameId!==0||!sender.tab||!msg.doubao)return
    handle(msg,sender).then(reply,e=>reply({error:e.message}))
    return true
  })
  async function stop(tab){
    const id=key(tab)
    clearRedirect(id)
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
