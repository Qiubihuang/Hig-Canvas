// Observe a newly submitted chat turn only. The page keeps its own response.
// Only fixed stage names and generated image links go to the content script.
;(()=>{
  let active
  const valid=t=>active===t&&location.pathname===t.path&&performance.now()<t.end
  function signal(t,name){
    if(!valid(t)||t.seen.has(name))return
    t.seen.add(name)
    document.dispatchEvent(new CustomEvent('hig-doubao-signal',{detail:name}))
  }
  function stop(){
    const t=active
    active=null
    t?.observer?.disconnect()
    t?.reader?.cancel().catch(()=>{})
    t?.cleanup?.()
  }
  document.addEventListener('hig-doubao-release',stop)
  document.addEventListener('hig-doubao-watch',()=>{
    stop()
    const start=performance.now()
    const t=active={path:location.pathname,start,end:start+610000,seen:new Set(),tail:''}
    if(typeof PerformanceObserver==='undefined')return
    t.observer=new PerformanceObserver(list=>{
      if(!valid(t)){if(active===t)stop();return}
      for(const entry of list.getEntries()){
        if(entry.startTime<start)continue
        const u=new URL(entry.name,location.href)
        if(u.hostname.endsWith('.byteimg.com')&&entry.initiatorType==='img'&&entry.duration>0)
          signal(t,'resourceImage')
        if(u.origin===location.origin&&/\/chat\/completion\/?$/.test(u.pathname))
          signal(t,'resourceDone')
      }
    })
    t.observer.observe({entryTypes:['resource']})
  })
  function claim(input){
    const t=active
    if(!t||!valid(t)||t.claimed||performance.now()-t.start>90000)return
    try{
      const u=new URL(input?.url||input,location.href)
      if(u.origin!==location.origin||!/\/chat\/completion\/?$/.test(u.pathname))return
      t.claimed=true
      return t
    }catch{}
  }
  function images(t,chunk){
    // Updates can be escaped JSON fragments spanning multiple events.
    const raw=(t.partial||'')+chunk
    t.partial=raw.slice(-16384)
    if(!t.seen.has('streamGenerating')||!raw.includes('image_ori_raw'))return
    const flat=raw.replace(/\\+u0026/g,'&').replace(/\\/g,'')
    for(const m of flat.matchAll(/"image_ori_raw"\s*:\s*\{[^{}]{0,512}?"url"\s*:\s*"(https:\/\/[\w.-]+\.byteimg\.com\/[^"\s]{1,8192})"/gi)){
      if(t.lastRaw===m[1])continue
      t.lastRaw=m[1]
      document.dispatchEvent(new CustomEvent('hig-doubao-original',{detail:m[1]}))
    }
  }
  function scan(t,chunk){
    if(!valid(t))return
    const text=t.tail+chunk
    t.tail=text.slice(-120)
    if(/图片生成失败|触发了内容安全限制/.test(text))signal(t,'streamFailure')
    if(/正在生成图片|图片生成中/.test(text))signal(t,'streamGenerating')
    images(t,chunk)
    if(!t.seen.has('streamFailure')&&/已完成图片生成|图片生成完成/.test(text))signal(t,'streamReady')
    if(/\.byteimg\.com\//.test(text))signal(t,'streamImage')
  }
  async function read(t,response){
    if(!valid(t)||!response.ok||!response.body||response.redirected)return
    const reader=t.reader=response.clone().body.getReader()
    const decoder=new TextDecoder()
    try{
      let size=0
      while(valid(t)&&size<2097152){
        const {value,done}=await reader.read()
        if(done){images(t,'\n');signal(t,'streamDone');break}
        size+=value.length
        scan(t,decoder.decode(value,{stream:true}))
      }
    }finally{t.reader=null;reader.cancel().catch(()=>{})}
  }
  // Install before the site caches these functions. Only the first matching
  // request after the canvas click has its reply inspected.
  const fetch=window.fetch
  if(fetch)window.fetch=function(...args){
    const promise=Reflect.apply(fetch,this,args)
    const t=claim(args[0])
    if(t){
      signal(t,'streamFetch')
      promise.then(response=>read(t,response)).catch(()=>{})
    }
    return promise
  }
  const proto=window.XMLHttpRequest?.prototype
  if(!proto)return
  const open=proto.open
  proto.open=function(...args){
    const result=Reflect.apply(open,this,args)
    const t=claim(args[1])
    if(t){
      signal(t,'streamXHR')
      let offset=0
      const progress=()=>{
        if(!valid(t)||this.responseType&&this.responseType!=='text'||offset>=2097152)return
        const text=this.responseText
        scan(t,text.slice(offset,2097152))
        offset=text.length
      }
      const end=()=>{progress();if(valid(t))images(t,'\n');signal(t,'streamDone');t.cleanup()}
      t.cleanup=()=>{
        this.removeEventListener('progress',progress)
        this.removeEventListener('loadend',end)
      }
      this.addEventListener('progress',progress)
      this.addEventListener('loadend',end)
    }
    return result
  }
})()
