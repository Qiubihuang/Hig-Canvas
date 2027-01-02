// One isolated content script per chat tab. Only the bound tab can claim a job.
;(()=>{
  const find=(name,root=document)=>root.querySelector('[data-testid="'+name+'"]')
  const normalize=s=>s.replace(/[\s\u200b-\u200d\ufeff]/g,'')
  const messages=()=>[...document.querySelectorAll('[data-testid="send_message"],[data-testid="receive_message"]')]
  const editor=()=>document.querySelector('#input-engine-container .tiptap[contenteditable=true]')
  const imageSelector='[data-testid="message_image_content"] img'
  const src=img=>img.currentSrc||img.src
  const host=()=>location.origin+location.pathname
  const ask=(doubao,data={})=>chrome.runtime.sendMessage({doubao,...data})
  function decodeReference(data){
    if(typeof Uint8Array.fromBase64==='function')return Uint8Array.fromBase64(data)
    const binary=atob(data)
    const bytes=new Uint8Array(binary.length)
    for(let i=0;i<bytes.length;i++)bytes[i]=binary.charCodeAt(i)
    return bytes
  }
  const started=Date.now()
  let current
  function refusal(text,failed){
    const declined=/(?:^|[。！!，,：:]|抱歉|对不起)(?:我|豆包)?(?:暂时|目前)?(?:无法|不能|不可以)(?:再|继续|为你|为您|帮你|帮您|按此要求){0,3}(?:生成|绘制|创作)(?:图像|图片|这张图|这类图|该图|[。，,！!]|$)/
    const restricted=/(?:触发|违反|不符合).{0,12}(?:内容安全|安全限制|安全策略|社区规范|内容规范)|(?:因|由于|受)内容安全限制/
    if(/(?:被|遭到)(?:内容)?安全(?:策略)?拦截|触发了?内容安全限制/.test(text)||restricted.test(text)&&(failed||declined.test(text)))return 'safety'
    if(failed)return 'generationFailed'
    if(declined.test(text))return 'declined'
  }
  function pictureStage(response){
    // Match only this turn. Doubao sometimes uses an accessibility label instead
    // of a text node, or splits the progress label across several elements.
    // textContent also includes hidden status labels. Read rendered lines first,
    // as the card can still contain a completion label after a refusal.
    const lines=(response.innerText?.trim()||response.textContent||'').split(/[\r\n]+/).map(normalize)
    const text=lines.join('')
    const failed=/^(?:(?:图片|图像)生成失败|生成(?:图片|图像)失败|生图失败|未能生成(?:图片|图像))/
    const finished=/已完成(?:图片|图像)生成|(?:图片|图像)(?:已生成|生成(?:已)?完成|生成成功)|已生成(?:图片|图像)/
    const generating=/正在(?:为你|为您)?生成(?:图片|图像)|(?:图片|图像)(?:正在)?生成中|正在绘制(?:图片|图像)/
    let failure=lines.some(line=>failed.test(line))||failed.test(text)
    const completeLabel=/^(?:已生成|生成完成|生成成功)(?:[。！!…]|\d+张(?:图片)?)?$/
    const visiblyGenerating=generating.test(text)||lines.some(line=>/^生成中[.。…]*$/.test(line))
    let active=visiblyGenerating,ready=finished.test(text)||lines.some(line=>completeLabel.test(line))
    for(const el of response.querySelectorAll('[aria-label],[title],[alt]')){
      for(const key of ['aria-label','title','alt']){
        const label=el.getAttribute?.(key)
        if(!label)continue
        const value=normalize(label)
        if(!visiblyGenerating&&(finished.test(value)||completeLabel.test(value)))ready=true
        if(failed.test(value))failure=true
        if(generating.test(value))active=true
      }
    }
    const reason=refusal(text,failure)
    if(reason)return reason
    // The image loader may remain busy until the completed card is visible.
    if(ready)return 'cardReady'
    if(active||response.querySelector('[data-testid="message_image_content"][aria-busy="true"],[data-testid="message_image_content"] [role="progressbar"]'))return 'generating'
  }
  function sendControl(box){
    return box.querySelector('#flow-end-msg-send')||find('chat_input_send_button',box)||find('send_button',box)||
      box.querySelector('button[aria-label="发送"],[role="button"][aria-label="发送"],button[title="发送"]')
  }
  function uploaded(box,count){
    // Doubao renders both an SVG placeholder and the actual thumbnail inside
    // each card. Count attachments, not the images used to paint them.
    const cards=box.querySelectorAll('[data-testid="attachment-image-card"]')
    if(cards.length)return cards.length===count
    // Some composer versions render an attachment as a CSS thumbnail. An
    // offscreen preview may never decode, even when the upload is complete.
    const pics=[...box.querySelectorAll('img,[style*="background-image"]')].filter(i=>{
      if(i.clientWidth<28)return false
      if(src(i))return /^(blob:|data:image\/(?!svg)|https:)/i.test(src(i))
      return !i.querySelector?.('img')&&/^url\(["']?(blob:|data:image|https:)/.test(i.style?.backgroundImage||'')
    })
    if(count)return pics.length===count
    return pics.length===0&&
      !box.querySelector('[role=progressbar],[aria-busy=true],[data-testid*="uploading"]')&&
      !/上传失败|上传中|重新上传/.test(box.innerText)
  }
  async function run(task){
    const {chat,refs,prompt}=task
    const expected=normalize(prompt)
    const expectedBody=expected.replace(/^生成图片[：:]/,'')
    let trackedReply
    const valid=()=>current===task&&host()===chat
    const pause=ms=>new Promise(resolve=>doubaoTimer(task,ms,resolve))
    const request=async(op,data)=>{
      if(!valid())throw Error('对话已切换')
      const response=await ask(op,{run:task.run,...data})
      if(!response||response.error)throw Error(response?.error||'任务已结束')
      return response
    }
    const seen=new Set()
    function mark(stage,sourceUrl){
      if(seen.has(stage))return
      seen.add(stage)
      request('stage',{stage,hidden:document.hidden,sourceUrl}).catch(()=>{})
    }
    // Race-free notification for DOM updates, resource loads and external checks.
    function waitForResult(check,timeout,composer,timeoutMessage){
      return new Promise((resolve,reject)=>{
        const end=Date.now()+timeout
        let done=false,timer
        const observer=typeof MutationObserver==='function'?new MutationObserver(changed):null
        function changed(records){
          if(!composer&&trackedReply?.isConnected){
            // Streaming tokens, history loads and animations elsewhere in the chat
            // must not trigger a scan of every previous turn.
            let relevant=false
            for(const record of records){
              if(trackedReply.contains(record.target)){
                relevant=true
              }else if(record.addedNodes.length){
                for(const node of record.addedNodes){
                  if(node.nodeType!==1)continue
                  const selector='[data-testid="send_message"],[data-testid="receive_message"]'
                  if(node.matches(selector)||node.querySelector(selector)){
                    trackedReply=null
                    return checkNow()
                  }
                }
              }
            }
            if(!relevant)return
          }
          checkNow()
        }
        function finish(error,value){
          done=true
          observer?.disconnect()
          document.removeEventListener?.('visibilitychange',checkNow)
          document.removeEventListener?.('load',onLoad,{capture:true})
          delete task.check
          if(timer!=null)clearTimeout(timer)
          if(error)reject(error);else resolve(value)
        }
        function checkNow(){
          if(done)return
          try{
            if(!valid())throw Error('对话已切换')
            if(Date.now()>=end)throw Error(timeoutMessage||(composer?'发送按钮或附件尚未就绪，未自动发送。':'未能确认本次成图，请在豆包选图回传。'))
            const img=check()
            if(img)finish(null,img)
          }catch(e){finish(e)}
        }
        function onLoad(e){
          if(e.target?.tagName!=='IMG'||(trackedReply?.isConnected&&!trackedReply.contains(e.target)))return
          checkNow()
        }
        function tick(){
          checkNow()
          if(!done)timer=setTimeout(tick,composer?150:2000)
        }
        task.check=checkNow
        const root=composer||find('message-list')||document.body
        observer?.observe(root,{childList:true,subtree:true,characterData:!composer||!!timeoutMessage,attributes:true,attributeFilter:composer?['disabled','aria-disabled','aria-busy','class','src']:['src','srcset','title','alt','aria-label','aria-busy']})
        document.addEventListener?.('visibilitychange',checkNow)
        document.addEventListener?.('load',onLoad,{capture:true})
        tick()
      })
    }
    async function until(check,timeout,why){
      const end=Date.now()+timeout
      while(valid()&&Date.now()<end){
        const value=check()
        if(value)return value
        await pause(400)
      }
      throw Error(why)
    }
    const before=new WeakSet(),oldImages=new Set()
    async function submit(){
      if(task.sent)throw Error('网页重新载入，已停止自动发送。请核对本次结果。')
      let el=await until(editor,20000,'请登录并检查豆包输入框。')
      const warm=document.readyState==='complete'&&Date.now()-started>1500
      if(task.cold){
        // A new chat first paints a temporary TipTap before restoring history.
        // Do not request foreground access just because the tab is new.
        const began=Date.now()
        let stable=began
        await waitForResult(()=>{
          const live=editor(),now=Date.now()
          if(live!==el){el=live;stable=now}
          if(!live||!live.closest('#input-engine-container'))return false
          if(document.readyState!=='complete'&&now-began<6000)return false
          return now-stable>=1000
        },20000,document.body)
      }else if(!warm)await pause(850)
      el=await until(editor,5000,'请检查豆包输入框。')
      let box=el.closest('#input-engine-container')
      // Hidden Chromium tabs can defer layout. Read the actual TipTap text
      // nodes, independent of whether the paragraphs have been painted.
      const content=node=>normalize(node.textContent??node.innerText)
      const empty=()=>valid()&&el===editor()&&!content(el)&&uploaded(box,0)
      if(!valid()||el!==editor())throw Error('对话已切换')
      // Only a new submission owns this bound composer. Never select the page
      // or touch a draft while collecting a previous result.
      if(task.cold&&lastInteraction>=started&&lastInteraction)throw Error('输入框已手动操作，未发送。')
      if(content(el)){
        el.focus({preventScroll:true})
        const selection=document.getSelection()
        const range=document.createRange()
        range.selectNodeContents(el)
        selection.removeAllRanges()
        selection.addRange(range)
        document.execCommand('delete',false)
      }
      // The delete icon on Doubao image cards is a hover-only SVG. It has
      // no HTMLElement.click(). Re-query after each removal (React can remount).
      const cleared=new WeakSet(),interaction=lastInteraction
      await until(()=>{
        if(lastInteraction!==interaction)throw Error('清理草稿时检测到手动操作，未发送。')
        if(empty())return true
        if(!valid()||editor()!==el||uploaded(box,0))return false
        const remove=box.querySelectorAll('[aria-label],[title],[data-testid]')
        for(const button of remove){
          if(cleared.has(button)||!box.contains(button))continue
          const cardDelete=button.getAttribute('data-testid')==='attachment-delete-btn'&&
            button.closest('[data-testid="attachment-image-card"]')
          if(!cardDelete&&!['aria-label','title','data-testid'].some(k=>/^(?:删除|移除)(?:参考图|图片|文件|附件)$|^(?:delete|remove)[-_ ](?:image|file|attachment)$/i.test(button.getAttribute(k)||'')))continue
          cleared.add(button)
          if(typeof button.click==='function')button.click()
          else button.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,composed:true}))
          break
        }
        return empty()
      },8000,'旧草稿或附件未清空，未发送。')
      await request('stage',{stage:'loaded',hidden:document.hidden})
      if(!empty())throw Error('输入框已变更。')
      el.focus({preventScroll:true})
      // TipTap handles insertText and the native paste event without touching the clipboard.
      document.execCommand('insertText',false,prompt)
      // TipTap may remount the editor or commit text after insertText returns.
      // Wait for the exact prompt without inserting or sending it twice.
      const matches=()=>{
        const live=editor()
        if(!live||content(live)!==expected)return false
        el=live
        box=live.closest('#input-engine-container')
        return !!box
      }
      if(!matches()){
        await waitForResult(matches,18000,box,'未能完整填入提示词。')
      }
      if(task.remoteRef)mark('reuse')
      const busy=()=>box.querySelector('[role=progressbar],[aria-busy=true],[data-testid*="uploading"]')||
        /上传中|解释图片/.test(box.innerText)
      let pastedAt,retried=false,observed=false
      function pasteRefs(){
        el.focus({preventScroll:true})
        if(!valid()||!matches()||!uploaded(box,0))throw Error('参考图粘贴前输入框已变化。')
        const files=new DataTransfer()
        refs.forEach((data,i)=>{
          const bytes=decodeReference(data)
          const ext=bytes[0]===255?'jpeg':bytes[0]===82?'webp':bytes[0]===71?'gif':'png'
          files.items.add(new File([bytes],'ref-'+(i+1)+'.'+ext,{type:'image/'+ext}))
        })
        const paste=new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:files})
        pastedAt=Date.now()
        el.dispatchEvent(paste)
      }
      if(refs.length){
        mark('attach')
        pasteRefs()
        // Give the composer a render turn to register files, not time to upload.
        await pause(300)
      }
      function ready(){
        if(!matches())return false
        const send=sendControl(box)
        if(/上传失败|重新上传/.test(box.innerText))throw Error('参考图上传失败，未发送。')
        if(refs.length){
          // Cancelling the paste event does not prove Doubao attached the files.
          if(!uploaded(box,0)||busy())observed=true
          if(!uploaded(box,refs.length)){
            // A freshly mounted editor can swallow paste before the file plugin
            // is bound. Retry files only, never text, reservation or Send.
            if((task.cold||task.recovered)&&!retried&&!observed&&Date.now()-pastedAt>=4500&&
                lastInteraction<pastedAt&&!task.sent){
              retried=true
              pasteRefs()
            }
            return false
          }
          if(box.querySelector('[role=progressbar],[aria-busy=true],[data-testid*="uploading"]'))return false
        }
        return send&&!send.disabled&&send.getAttribute('aria-disabled')!=='true'&&send.getClientRects().length
      }
      await waitForResult(ready,refs.length?65000:18000,box)
      if(!refs.length&&!warm)await pause(250)
      if(!valid()||!ready())throw Error('请检查参考图和提示词。')
      messages().forEach(e=>before.add(e))
      document.querySelectorAll(imageSelector).forEach(i=>oldImages.add(src(i)))
      // Claim just before the click. A reload, timeout, or lost response never triggers another click.
      await request('reserve')
      if(!valid()||!ready())throw Error('发送前输入内容发生变化。')
      if(document.dispatchEvent){
        const painted=()=>mark('backgroundFrame')
        const originals=new Set()
        const original=({detail})=>{
          if(!valid()||typeof detail!=='string'||detail.length>8192||!seen.has('streamGenerating')||oldImages.has(detail))return
          originals.add(detail)
          if(originals.size>1){task.skipRaw=true;return}
          task.originalUrl=detail
        }
        document.addEventListener('hig-doubao-original',original)
        const signal=({detail})=>{
          if(!valid()||!['streamFetch','streamXHR','streamGenerating','streamReady','streamFailure','streamImage','streamDone','resourceImage','resourceDone'].includes(detail))return
          mark(detail)
          // Give the stream a short chance to deliver the official original
          // before waking the tab for the normal download control.
          if(detail==='streamFailure')task.streamReady=false
          if(seen.has('streamReady')&&!seen.has('streamFailure')&&!task.blocked&&
             !/已完成图片生成|图片生成完成/.test(expected)&&
             (seen.has('streamGenerating')||seen.has('prompt'))){
            if(!task.streamReady&&seen.has('streamGenerating')&&(seen.has('streamFetch')||seen.has('streamXHR')))
              task.rawDeadline=Date.now()+3500
            task.streamReady=true
            if(detail==='streamDone'&&!task.originalUrl)task.skipRaw=true
            mark('cardReady')
          }
          task.check?.()
        }
        document.addEventListener('hig-doubao-signal',signal)
        const stop=()=>{
          document.removeEventListener('hig-doubao-original',original)
          document.removeEventListener('hig-doubao-signal',signal)
          document.removeEventListener('hig-doubao-painted',painted)
          document.dispatchEvent(new Event('hig-doubao-release'))
          task.stopProgress=null
        }
        task.stopProgress=stop
        document.addEventListener('hig-doubao-painted',painted,{once:true})
        document.dispatchEvent(new Event('hig-doubao-watch'))
      }
      sendControl(box).click()
      task.sent=true
      mark('submitted')
    }
    try{
      if(!task.collectOnly){
        task.submitting=true
        document.dispatchEvent?.(new Event('hig-doubao-compose'))
        try{await submit()}finally{
          task.submitting=false
          if(!task.stopProgress)document.dispatchEvent?.(new Event('hig-doubao-release'))
        }
      }
      let centered,failedAt,textSince=0,lastText=''
      const replyText=response=>(response.innerText?.trim()||response.textContent||'')
        .split(/[\r\n]+/).map(s=>s.trim()).filter(s=>s&&!/^(已回复|复制|重试|重新生成|消耗\s*[\d.]+|图片生成失败)$/.test(s))
        .join(' ').slice(0,500)
      const latestReply=()=>{
        const list=messages()
        const index=list.findLastIndex(e=>e.dataset.testid==='send_message')
        const mine=list[index]
        if(!mine||before.has(mine))return
        const text=normalize(mine.textContent||mine.innerText)
        if(!text.includes(expectedBody)){
          if(seen.has('reply'))throw Error('对话已更新，请核对本次成图。')
          return
        }
        mark('prompt')
        // A single prompt may produce a progress message and a separate final reply.
        const response=list.at(-1)
        if(!response||before.has(response)||response.dataset.testid!=='receive_message')return
        return response
      }
      const findResult=()=>{
        if(task.streamReady&&!task.skipRaw&&!task.blocked&&!seen.has('streamFailure')&&Date.now()<task.rawDeadline){
          if(task.originalUrl&&seen.has('streamDone')){
            const reply=latestReply()
            if(!reply||!['safety','declined','generationFailed'].includes(pictureStage(reply)))
              return {direct:task.originalUrl}
          }else return
        }
        const cached=trackedReply?.isConnected
        const response=cached?trackedReply:latestReply()
        if(!response)return
        trackedReply=response
        mark('reply')
        // A grey media card is often mounted while generation is still in progress.
        const stage=pictureStage(response)
        if(stage&&stage!=='generating'&&stage!=='cardReady'){
          // The failure badge can precede the explanation by one render.
          task.blocked=true
          failedAt??=Date.now()
          if(stage==='generationFailed'&&Date.now()-failedAt<800)return
          if(cached&&latestReply()!==response)throw Error('对话已更新，请核对本次成图。')
          throw Object.assign(Error('豆包图片生成失败'),{failureStage:stage,reply:replyText(response)})
        }
        failedAt=undefined
        task.blocked=false
        task.cardReady=stage==='cardReady'
        if(task.cardReady)mark('cardReady')
        else if(stage||seen.has('streamGenerating'))mark('generating')
        if(document.hidden){
          const card=response.querySelector?.('[class*="rich-media-item-"]')
          if(card){
            if(centered!==card){
              centered=card
              card.scrollIntoView({block:'nearest',behavior:'instant'})
            }
            response.dispatchEvent(new Event('hig-doubao-load-image',{bubbles:true}))
          }
        }
        const imgs=[...response.querySelectorAll(imageSelector)].filter(i=>!oldImages.has(src(i))&&i.src.startsWith('https:'))
        if(!imgs.length){
          // Only a finished assistant turn with no generation or media signals
          // can be a text-only answer. Allow a delayed card to mount first.
          const done=seen.has('streamDone')||response.querySelector?.('[data-testid="message_action_copy"],button[aria-label="复制"]')
          if(!done||stage||task.originalUrl||task.streamReady||seen.has('streamGenerating')||seen.has('generating')||
             response.querySelector?.('[class*="rich-media-item-"],[data-testid="message_image_content"],[aria-busy="true"]')){
            lastText=''
            return
          }
          const text=replyText(response)
          if(!text||/^(思考中|已回复|正在生成|生成中)[.。…]*$/.test(text))return
          if(lastText!==text){lastText=text;textSince=Date.now();return}
          if(Date.now()-textSince<1500||latestReply()!==response)return
          throw Object.assign(Error('豆包未出图'),{failureStage:'declined',reply:text})
        }
        mark('link')
        for(const i of imgs){
          if(!i.complete){
            i.fetchPriority='high'
            if(i.loading==='lazy')i.loading='eager'
          }
        }
        // One grid cell contains placeholder, thumbnail and full-size image elements.
        const slots=new Set(imgs.map(i=>i.closest('[class*="image-box-grid-item"]')||i.closest('[data-testid="message_image_content"]')))
        if(slots.size>1)throw Error('有多张成图，请选择要回传的一张。')
        // Publish the first decoded thumbnail without waiting for the export.
        // Only use the current turn, never a placeholder from an older reply.
        let checked=false
        if(!seen.has('preview')){
          const thumb=imgs.find(i=>i.complete&&Math.max(i.naturalWidth,i.naturalHeight)>=256)
          if(thumb){
            if(cached&&latestReply()!==response)throw Error('对话已更新，请核对本次成图。')
            checked=true
            mark('preview',src(thumb))
          }
        }
        const candidate=largestInSlot(imgs[0])
        if(oldImages.has(src(candidate))||!candidate.complete)return
        if(!(Math.max(candidate.naturalWidth,candidate.naturalHeight)>=768))return
        // Verify ownership once more before using an image from a cached reply.
        if(cached&&!checked&&latestReply()!==response)throw Error('对话已更新，请核对本次成图。')
        return candidate
      }
      let img=await waitForResult(findResult,task.collectOnly?20000:600000)
      if(img.direct){
        task.downloading=true
        try{
          mark('link')
          const {image}=await request('original',{url:img.direct})
          if(!image||task.skipRaw||seen.has('streamFailure'))throw Error('原图不可用')
          latestReply()
          task.stopProgress?.()
          mark('download')
          await request('result',{image,sourceUrl:img.direct})
          return
        }catch(error){
          if(!valid())return
          task.skipRaw=true
        }finally{task.downloading=false}
        img=await waitForResult(findResult,30000)
      }
      task.stopProgress?.()

      const previewUrl=src(img)
      task.exporting=true
      task.exportBeganHidden=document.hidden
      mark('finished',previewUrl)
      mark('full',previewUrl)
      // Clicking the control and receiving the original are separate events.
      const onExport=()=>{
        task.revealed=true
        mark('exportClicked')
      }
      const onCaptured=()=>{
        task.captured=true
        mark('exportReady')
      }
      const interaction=lastInteraction
      const hooks=task.exportHooks={onExport,onCaptured}
      let result=await imageResult(img,task.abort.signal,hooks)
      // The site can replace the card while its download control mounts.
      if(result.previewUrl&&valid()){
        await new Promise(resolve=>doubaoTimer(hooks,350,resolve))
        if(!valid())return
        trackedReply=null
        const fresh=interaction===lastInteraction&&findResult()
        if(fresh)result=await imageResult(fresh,task.abort.signal,hooks)
      }
      mark('download')
      task.exporting=false
      try{await request('result',{...result,sourceUrl:previewUrl})}
      catch(error){
        if(!result.image||!valid())throw error
        await request('result',{previewUrl})
      }
    }catch(e){
      task.exporting=false
      task.stopProgress?.()
      if(!valid())return
      if(e.failureStage){
        // Only send the current failed turn's bounded explanation to the local canvas.
        // A transient bridge error may retry this report, never the prompt.
        for(let attempt=0;attempt<3&&valid();attempt++){
          try{await request('fail',{stage:e.failureStage,reply:e.reply});return}
          catch{await pause(500)}
        }
        return
      }
      try{
        await request('manual')
        task.close=showFallback(task,request,e.message)
      }catch{}
    }
  }
  async function wake(){
    if(location.pathname.startsWith('/security/doubao-region-ban'))return ask('region')
    const task=await ask('read',{canReuse:true,attachRemote:true})
    if(!task?.run||task.chat!==host()||current?.run===task.run)return
    clearTask()
    current=task
    task.abort=new AbortController()
    await run(task)
  }
  function clearTask(){
    const old=current
    current=null
    old?.stopProgress?.()
    old?.abort.abort()
    old?.close?.()
    old?.check?.()
  }
  let lastInteraction=0
  chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
    if(sender.id!==chrome.runtime.id)return
    if(msg.doubao==='ping'){
      reply({ok:true,chat:host()})
      return
    }
    if(msg.doubao==='wake'){
      reply({ok:true})
      wake().catch(console.warn)
      return
    }
    if(msg.doubao==='shown'){
      const task=current?.run===msg.run?current:null
      task?.exportHooks?.checkDeadline?.()
      reply({waiting:!!(task?.submitting||task?.check||task?.exporting),submitting:!!task?.submitting,
        revealed:!!task?.revealed,captured:!!task?.captured,interacted:lastInteraction>=msg.since})
      return
    }
    if(!current||current.run!==msg.run)return
    if(msg.doubao==='pulse'){
      // Only advance work that already exists. DOM changes are picked up by
      // the reply observer. This path cannot request a tab switch or a retry.
      const waiting=document.hidden&&host()===current.chat&&
        !!(current.submitting||current.check)&&!current.exporting
      if(waiting){
        current.checkDeadline?.()
        document.dispatchEvent?.(new Event('hig-doubao-paint'))
        if(current.submitting)current.check?.()
      }
      reply({waiting})
      return
    }
    if(msg.doubao==='check'){
      current.checkDeadline?.()
      if(document.hidden&&(current.submitting||current.stopProgress)&&current.check){
        document.dispatchEvent?.(new Event('hig-doubao-paint'))
      }
      current.check?.()
      current.exportHooks?.checkDeadline?.()
      const finished=!!(current.streamReady||current.cardReady||current.exporting)
      // An older server may still send a timed recovery hint. Never activate
      // the chat for a pending result unless this turn has actually completed.
      const needsFocus=!current.submitting&&finished&&!current.captured&&(!current.revealed||current.exportBeganHidden)
      reply({ok:true,finished,submitting:!!current.submitting,
        show:!!(!current.blocked&&!current.downloading&&(current.skipRaw||!(Date.now()<current.rawDeadline))&&document.hidden&&host()===current.chat&&(current.check||current.exporting)&&needsFocus)})
    }else if(msg.doubao==='done'){
      clearTask()
      reply({ok:true})
    }
  })
  for(const type of ['pointerdown','keydown','wheel']){
    window.addEventListener(type,e=>{
      if(e.isTrusted&&!document.hidden)lastInteraction=Date.now()
    },{capture:true,passive:true})
  }
  wake().catch(console.warn)
})()
