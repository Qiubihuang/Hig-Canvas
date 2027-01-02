// Run only in the tab reserved by the extension for this setup.
;(()=>{
  const ask=(higBinding,chat)=>chrome.runtime.sendMessage({higBinding,chat})
  const here=()=>location.origin+location.pathname
  const numeric=()=>/^\/chat\/\d+$/.test(location.pathname)
  const blank=()=>/^\/chat\/?$/.test(location.pathname)
  const title='生成图片'
  const hello='这是图片生成专用对话，请只回复好的'
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const all=s=>[...document.querySelectorAll(s)]
  const visible=e=>e.getClientRects().length>0
  let bound,interrupted=false
  function verify(){
    if(interrupted||bound&&here()!==bound)throw Error('页面已切换或手动操作，已停止自动设置')
  }
  async function wait(fn,why,ms=8000){
    const end=Date.now()+ms
    do{
      verify()
      const value=fn()
      if(value)return value
      await delay(150)
    }while(Date.now()<end)
    throw Error(why)
  }
  const row=()=>all('a[href]').find(a=>a.href===bound&&a.querySelector('[data-testid="chat_list_item_more_button"]'))
  const menuItems=()=>all('[role="menuitem"]').filter(visible)
  const label=e=>e.innerText.trim().split(/\n|\s+Ctrl/)[0]
  async function menu(){
    const link=await wait(row,'请展开侧栏查看新对话')
    const button=link.querySelector('[data-testid="chat_list_item_more_button"]')
    const pointer={bubbles:true,cancelable:true,button:0,pointerType:'mouse',isPrimary:true}
    button.dispatchEvent(new PointerEvent('pointerdown',pointer))
    await delay(220)
    verify()
    if(button.getAttribute('aria-expanded')!=='true')button.click()
    return wait(()=>button.getAttribute('aria-expanded')==='true'&&menuItems().length&&menuItems(),'请手动打开新对话菜单')
  }
  const closeMenu=()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))
  const titled=()=>row()?.innerText.trim()===title
  async function customize(){
    if(!titled()){
      const rename=(await menu()).find(e=>/^(重命名|修改名称|修改标题|编辑标题|重命名对话)$/.test(label(e)))
      if(!rename)throw Error('未找到重命名选项')
      rename.click()
      const input=await wait(()=>all('input,textarea').find(e=>visible(e)&&
        (row()?.contains(e)||e.closest('[role="dialog"]')||e===document.activeElement&&e.value===row()?.innerText.trim())),
        '未找到标题输入框')
      const setter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input),'value').set
      setter.call(input,title)
      input.dispatchEvent(new Event('input',{bubbles:true}))
      await delay(180)
      verify()
      if(input.value!==title)throw Error('未能填写标题')
      const save=[...input.closest('[role="dialog"]')?.querySelectorAll('button')||[]].find(b=>/^(确定|确认|保存)$/.test(b.innerText.trim()))
      if(save)save.click()
      else input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',keyCode:13,bubbles:true,cancelable:true}))
      await wait(titled,'请把新对话重命名为「生成图片」')
    }
    const items=await menu()
    if(!items.some(e=>label(e)==='取消置顶')){
      const pin=items.find(e=>label(e)==='置顶')
      if(!pin)throw Error('未找到置顶选项')
      pin.click()
      await delay(650)
      if(!(await menu()).some(e=>label(e)==='取消置顶'))throw Error('未能确认置顶')
    }
    closeMenu()
    verify()
    if(!titled())throw Error('标题已变化，请核对')
    const result=await ask('finish',bound)
    if(!result.ok)throw Error(result.error||'绑定未完成')
  }
  async function start(){
    if(!blank()||!(await ask('begin'))?.ok)return
    const notice=document.createElement('div')
    notice.style.cssText='position:fixed;right:16px;top:16px;max-width:340px;z-index:2147483647;padding:14px 18px;border-radius:12px;background:#202124;color:white;font:14px/1.6 system-ui;box-shadow:0 4px 22px #0003'
    notice.textContent='Hig 画布 · 正在创建专用对话…'
    document.body.append(notice)
    const stop=e=>{if(e.isTrusted)interrupted=true}
    for(const type of ['pointerdown','keydown'])window.addEventListener(type,stop,true)
    try{
      const editor=()=>document.querySelector('#input-engine-container .tiptap[contenteditable=true]')
      await wait(editor,'请先登录豆包',15000)
      await delay(1400)
      verify()
      const el=editor()
      if(!blank()||!el||el.textContent.trim()||document.querySelector('[data-testid="attachment-image-card"],[data-testid="send_message"]'))
        throw Error('页面有草稿或已有消息，未改动内容')
      const prior=new Set(all('a[href]').map(a=>a.href))
      el.focus()
      document.execCommand('insertText',false,hello)
      const send=await wait(()=>{
        const b=document.querySelector('#input-engine-container #flow-end-msg-send,#input-engine-container [data-testid="chat_input_send_button"]')
        return b&&visible(b)&&!b.disabled&&b.getAttribute('aria-disabled')!=='true'&&b
      },'请检查登录状态和发送按钮')
      if(!blank()||editor()?.textContent.trim()!==hello||document.querySelector('[data-testid="attachment-image-card"]'))throw Error('草稿已变化，未发送')
      send.click()
      bound=await wait(()=>numeric()&&!prior.has(here())&&all('[data-testid="send_message"]').some(e=>e.innerText.trim()===hello)&&here(),'未确认新对话，请勿重复创建',20000)
      notice.textContent='Hig 画布 · 正在命名、置顶和绑定…'
      await wait(()=>document.querySelector('[data-testid="receive_message"]')?.innerText.trim(),'请等待豆包回复',25000)
      await delay(1500)
      verify()
      await customize()
      notice.textContent='Hig 画布 · 「生成图片」已置顶并绑定'
      setTimeout(()=>notice.remove(),5000)
    }catch(e){
      await ask('failed').catch(()=>{})
      notice.textContent='Hig 画布 · '+e.message+'。如已创建，请核对名称、置顶后在扩展中绑定当前对话。'
      notice.onclick=()=>notice.remove()
    }finally{
      for(const type of ['pointerdown','keydown'])window.removeEventListener(type,stop,true)
    }
  }
  chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
    if(sender.id!==chrome.runtime.id||!msg.higSetupStart)return
    if(!blank()||bound||interrupted){reply({ok:false});return}
    reply({ok:true})
    start().catch(console.warn)
  })
  start().catch(console.warn)
  // Only a confirmed deletion followed by departure from the bound chat
  // is relevant. Normal navigation, including New Chat, never clears it.
  document.addEventListener('click',e=>{
    if(!e.isTrusted||!numeric())return
    const b=e.target.closest?.('button,[role="button"]')
    const dialog=b?.closest('[role="dialog"],[role="alertdialog"]')
    if(!dialog||!/^确认删除$|^删除$/.test(b.innerText.trim())||!/删除.*(对话|聊天)/.test(dialog.innerText))return
    const old=here()
    let checks=0
    const timer=setInterval(()=>{
      if(here()!==old||++checks>25){
        clearInterval(timer)
        if(blank())ask('deleted',old).catch(()=>{})
      }
    },200)
  },true)
})()
