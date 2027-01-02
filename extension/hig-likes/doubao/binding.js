// A setup tab is separate from generation jobs and never receives their tokens.
;(()=>{
  const local=chrome.storage.local,session=chrome.storage.session
  const chat=/^https:\/\/www\.doubao\.com\/chat\/\d+$/
  let opening=false
  const root=/^https:\/\/www\.doubao\.com\/chat\/?(?:[?#]|$)/
  async function create(owner,msg){
    if(opening)throw Error('正在创建，请稍候')
    opening=true
    try{
      const data=await session.get(null)
      if(data.higSetup?.until>Date.now())throw Error('请先完成已打开的豆包设置')
      if(Object.keys(data).some(k=>k.startsWith('doubao-')))throw Error('请先结束正在进行的豆包任务')
      const previous=(await local.get('doubaoChat')).doubaoChat||null
      const job=owner&&data['binding:'+msg.client]
      if(msg.run&&(!job?.creating||job.owner!==owner.id||job.token.slice(0,12)!==msg.run||previous))
        throw Error('任务或绑定已改变')
      if(job?.reuseTab&&msg.run){
        const tab=await chrome.tabs.get(job.reuseTab).catch(()=>null)
        if(tab&&tab.windowId===owner.windowId&&root.test(tab.url)&&!tab.pendingUrl){
          // Only reuse the cold tab opened for this job. Keep the document
          // intact so setup can detect drafts and refuse to overwrite them.
          await session.set({higSetup:{id:tab.id,owner:owner.id,until:Date.now()+120000,previous}})
          try{
            if(owner.active&&!tab.active)await chrome.tabs.update(tab.id,{active:true})
            const reply=await chrome.tabs.sendMessage(tab.id,{higSetupStart:true},{frameId:0})
            if(!reply?.ok)throw Error('请检查豆包首页或刷新页面')
            return {ok:true}
          }catch(error){
            await session.remove('higSetup')
            throw error
          }
        }
      }
      const tab=await chrome.tabs.create({url:'about:blank',active:true,...(owner?{windowId:owner.windowId}:{})})
      await session.set({higSetup:{id:tab.id,owner:owner?.id,until:Date.now()+120000,previous}})
      await chrome.tabs.update(tab.id,{url:'https://www.doubao.com/chat'})
      return {ok:true}
    }finally{opening=false}
  }
  async function handle(msg,sender){
    const url=new URL(sender.url)
    if(msg.higBinding==='save'&&sender.tab&&sender.frameId===0&&
       ['http://127.0.0.1:3196','http://localhost:3196'].includes(url.origin)){
      if(msg.chat!==null&&!chat.test(msg.chat))throw Error('请填写豆包对话链接')
      const state=await session.get(null)
      if(state.higSetup?.until>Date.now()||Object.keys(state).some(k=>k.startsWith('doubao-')))
        throw Error('请先结束当前豆包任务')
      await local.set({doubaoChat:msg.chat,doubaoNotice:null})
      return {ok:true}
    }
    if(msg.higBinding==='create'){
      if(sender.url!==chrome.runtime.getURL('popup.html')&&
         !['http://127.0.0.1:3196','http://localhost:3196'].includes(url.origin))return
      return create(sender.tab,msg)
    }
    if(!sender.tab||url.origin!=='https://www.doubao.com'||sender.frameId!==0)return
    if(msg.higBinding==='deleted'){
      const old=(await local.get('doubaoChat')).doubaoChat
      if(old===msg.chat&&chat.test(old))await local.set({doubaoChat:null,doubaoNotice:'已绑定的豆包对话已删除。'})
      return
    }
    const setup=(await session.get('higSetup')).higSetup
    if(!setup||setup.id!==sender.tab.id||setup.until<Date.now()){
      if(msg.higBinding==='finish')throw Error('新建对话的设置已过期')
      return
    }
    if(msg.higBinding==='begin'&&!setup.began&&root.test((await chrome.tabs.get(setup.id)).url)){
      await session.set({higSetup:{...setup,began:true}})
      return {ok:true}
    }
    if(!setup.began)return
    if(msg.higBinding==='failed'){
      await session.remove('higSetup')
      return
    }
    if(msg.higBinding==='finish'&&chat.test(msg.chat)){
      // A same-document transition can leave sender.url pointing at /chat.
      // Verify against the live, reserved tab, never just the supplied URL.
      let tab
      for(let i=0;i<8;i++){
        tab=await chrome.tabs.get(setup.id)
        if(tab.url?.split(/[?#]/)[0]===msg.chat)break
        if(i===7)throw Error('新对话地址与当前标签不一致')
        await new Promise(resolve=>setTimeout(resolve,150))
      }
      if((await session.get('higSetup')).higSetup?.id!==setup.id)throw Error('设置已取消')
      const current=(await local.get('doubaoChat')).doubaoChat||null
      if(current!==setup.previous)throw Error('绑定已改变，请手动确认')
      await local.set({doubaoChat:msg.chat,doubaoNotice:null})
      if((await local.get('doubaoChat')).doubaoChat!==msg.chat)throw Error('无法保存对话链接')
      await session.remove('higSetup')
      if(setup.owner&&tab.active){
        const owner=await chrome.tabs.get(setup.owner).catch(()=>null)
        if(owner?.windowId===tab.windowId&&/^http:\/\/(127\.0\.0\.1|localhost):3196\//.test(owner?.url||'')&&
           (await chrome.tabs.get(setup.id).catch(()=>null))?.active)
          await chrome.tabs.update(setup.owner,{active:true}).catch(()=>{})
      }
      return {ok:true}
    }
  }
  chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
    if(sender.id!==chrome.runtime.id||!msg.higBinding)return
    handle(msg,sender).then(r=>reply(r||{}),e=>reply({error:e.message}))
    return true
  })
  chrome.tabs.onRemoved.addListener(async id=>{
    if((await session.get('higSetup')).higSetup?.id===id)await session.remove('higSetup')
  })
})()
