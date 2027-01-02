function largestInSlot(img){
  const slot=img.closest('[class*="image-box-grid-item"]')||img.closest('[data-testid="message_image_content"]')
  if(!slot)return img
  return [...slot.querySelectorAll('img')].filter(i=>i.complete&&i.naturalWidth&&i.src.startsWith('https:'))
    .sort((a,b)=>b.naturalWidth*b.naturalHeight-a.naturalWidth*a.naturalHeight)[0]||img
}
function inspectControls(){
  const editor=document.querySelector('#input-engine-container .tiptap[contenteditable=true]')
  const last=[...document.querySelectorAll('[data-testid="receive_message"]')].at(-1)
  const img=last?.querySelector('[data-testid="message_image_content"] img')
  const full=img&&largestInSlot(img)
  return (editor?'已识别输入框':'未找到输入框')+(full?.naturalWidth?' · 成图 '+full.naturalWidth+' × '+full.naturalHeight:'')
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(sender.id===chrome.runtime.id&&msg.doubao==='inspect')reply(inspectControls())
})

function showFallback(task,request,reason){
  const host=document.createElement('div')
  const root=host.attachShadow({mode:'closed'})
  root.innerHTML=`<style>
    :host{position:fixed;top:12px;right:12px;z-index:2147483647;font:13px/1.6 system-ui;color:#eee}
    section{background:#202020;border:1px solid #444;padding:12px;border-radius:16px;max-width:310px;box-shadow:0 6px 30px #0003}
    button{font:inherit;border:0;background:#363636;color:inherit;border-radius:8px;padding:5px 9px;cursor:pointer;margin:5px 3px 0 0}
    button:first-of-type{background:white;color:#151515}
    p{margin:5px 0;color:#ccc}a{color:#eee}details{margin-top:6px}summary{cursor:pointer}
    pre{font:inherit;white-space:pre-wrap;overflow:auto;max-height:130px;user-select:text}
    img{width:42px;height:42px;object-fit:contain;margin:3px}
  </style><section><b>Hig 画布 · 豆包</b><p role="status"></p>
    <button>选图回传</button><button>本地原图</button><button>取消任务</button>
    <input hidden type="file" accept="image/png,image/jpeg,image/webp,image/avif">
    <details><summary>提示词与参考图</summary><button>复制提示词</button><pre></pre></details>
  </section>`
  document.body.append(host)
  const status=root.querySelector('p')
  const [pick,upload,cancel,copy]=root.querySelectorAll('button')
  const file=root.querySelector('input')
  const details=root.querySelector('details')
  root.querySelector('pre').textContent=task.prompt
  copy.onclick=()=>navigator.clipboard.writeText(task.prompt)
  task.refs.forEach((data,i)=>{
    const a=document.createElement('a')
    a.download='ref-'+(i+1)+'.png'
    a.href='data:image/png;base64,'+data
    const img=new Image()
    img.src=a.href
    a.append(img)
    details.append(a)
  })
  const note=reason+(task.sent?' 请核对网页后手动选择成图。':' 请检查输入框，确认后手动发送，再选择成图。')
  status.textContent=note
  function stopPicking(){
    document.removeEventListener('click',choose,true)
    pick.textContent='选图回传'
  }
  function close(){
    stopPicking()
    host.remove()
  }
  cancel.onclick=async()=>{await request('cancel').catch(()=>{});close()}
  async function submit(blob){
    if(!blob||blob.size>32000000){status.textContent='请选择 32 MB 以内的图片';return}
    pick.disabled=upload.disabled=cancel.disabled=true
    status.textContent='正在回传…'
    try{
      const image=await encodeImage(blob)
      const r=await request('result',{image})
      if(!r?.ok)throw Error(r?.error||'未能保存图片')
      status.textContent='已回传画布'
      setTimeout(close,1600)
    }catch(e){
      status.textContent=e.message+'，可下载后选「本地原图」'
      pick.disabled=upload.disabled=cancel.disabled=false
    }
  }
  async function choose(e){
    if(!e.isTrusted||e.target===host)return
    const img=e.target.closest('img')
    if(!img||img.naturalWidth<128)return
    e.preventDefault()
    e.stopImmediatePropagation()
    stopPicking()
    try{
      const result=await imageResult(largestInSlot(img),task.abort.signal)
      await request('result',{...result,sourceUrl:img.currentSrc||img.src})
      close()
    }catch{status.textContent='网页限制读取，请下载成图后选「本地原图」。'}
  }
  pick.onclick=()=>{
    if(pick.textContent==='退出选图'){stopPicking();status.textContent=note;return}
    status.textContent='点击本次成图，使用豆包的「下载原图」回传。'
    pick.textContent='退出选图'
    document.addEventListener('click',choose,true)
  }
  upload.onclick=()=>{stopPicking();file.click()}
  file.onchange=()=>{if(file.files[0])submit(file.files[0]);file.value=''}
  return close
}
