import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'

const scripts=await Promise.all(['page','automation','original','reader'].map(file=>
  readFile(new URL('../extension/hig-likes/doubao/'+file+'.js',import.meta.url),'utf8')))

test('only the scoped stream signals completion, including a split UTF-8 label',async()=>{
  const source=await readFile(new URL('../extension/hig-likes/doubao/signals.js',import.meta.url),'utf8')
  const document=new EventTarget(),events=[]
  const location=new URL('https://www.doubao.com/chat/42')
  document.addEventListener('hig-doubao-signal',e=>events.push(e.detail))
  let send
  const window={fetch:async()=>new Response(new ReadableStream({start(c){send=c}}))}
  vm.runInNewContext(source,{window,document,location,performance,URL,TextDecoder,CustomEvent})
  const watch=()=>document.dispatchEvent(new Event('hig-doubao-watch'))
  const next=()=>new Promise(resolve=>setImmediate(resolve))
  watch()
  await window.fetch('https://other.invalid/chat/completion')
  await window.fetch('/other')
  assert.deepEqual(events,[])
  const response=await window.fetch('/api/v1/chat/completion?test=1')
  const originals=[],raw='https://example.byteimg.com/raw?a=1&b=2'
  document.addEventListener('hig-doubao-original',e=>originals.push(e.detail))
  const text='正在生成图片\ndata: '+JSON.stringify({payload:JSON.stringify({gen_image_block:{
    image_ori_raw:{url:raw},image_ori:{url:'https://example.byteimg.com/display'}
  }})})+'\n参考图 https://example.byteimg.com/demo 正在生成图片 已完成图片生成'
  const bytes=Buffer.from(text)
  const split=bytes.indexOf('image_ori_raw')+8
  send.enqueue(bytes.subarray(0,split))
  await next()
  assert.deepEqual(originals,[])
  send.enqueue(bytes.subarray(split,-5))
  await next()
  assert.deepEqual(events,['streamFetch','streamGenerating','streamImage'])
  send.enqueue(bytes.subarray(-5))
  send.close()
  assert.equal(await response.text(),text)
  await next()
  assert.deepEqual(events.slice(3),['streamReady','streamDone'])
  assert.deepEqual(originals,[raw])
  events.length=0
  watch()
  await window.fetch('/chat/completion')
  send.enqueue(Buffer.from('图片生成失败 已完成图片生成'))
  await next()
  document.dispatchEvent(new Event('hig-doubao-release'))
  send.close()
  await next()
  assert.deepEqual(events,['streamFetch','streamFailure'])
})

test('coalesce canvas wakeups, handle the next job immediately and stop when idle',async()=>{
  const source=await readFile(new URL('../extension/hig-likes/doubao/canvas.js',import.meta.url),'utf8')
  const window=new EventTarget(),timers=new Map(),requests=[]
  const tick=()=>new Promise(resolve=>setImmediate(resolve))
  let listener
  const chrome={
    runtime:{id:'hig',onMessage:{addListener(fn){listener=fn}},
      sendMessage:()=>new Promise(resolve=>requests.push(resolve))},
    storage:{local:{get:async()=>({doubaoChat:'bound'})},onChanged:{addListener(){}}}
  }
  const ctx=vm.createContext({window,chrome,Event,location:{hostname:'127.0.0.1',port:'3196'},sessionStorage:{higDoubaoClient:'a'},
    document:{documentElement:{dataset:{}}},clearTimeout:key=>timers.delete(key),
    setTimeout(fn,ms){timers.set(fn,ms);return fn}})
  vm.runInContext(source,ctx)
  vm.runInContext(source,ctx)
  assert.equal(window.dispatchEvent(new Event('hig-doubao-probe',{cancelable:true})),false)
  await tick()
  for(let i=0;i<10;i++)window.dispatchEvent(new Event('hig-doubao-start'))
  assert.equal(requests.length,1)
  requests.shift()({active:false})
  await tick()
  assert.deepEqual([...timers.values()],[1])
  const run=async(ms,response)=>{
    const [fn]=timers.keys()
    assert.equal(timers.get(fn),ms)
    fn()
    requests.shift()(response)
    await tick()
  }
  await run(1,{active:true,preparing:true})
  await run(200,{active:true,preparing:true})
  await run(500,{active:true})
  assert.deepEqual([...timers.values()],[1800])
  listener({doubao:'next',client:'a'},{id:'hig'},()=>{})
  assert.equal(timers.size,0)
  assert.equal(requests.length,1)
  requests.shift()({active:false})
  await tick()
  assert.equal(timers.size,0)
})

test('only completed results can focus a tab, even with older submission hints',async()=>{
  const script=await readFile(new URL('../extension/hig-likes/doubao/worker.js',import.meta.url),'utf8')
  const chat='https://www.doubao.com/chat/42'
  for(const scenario of ['normal','typing','third','interaction','differentWindow','ready','submit','export','frozen','otherRun','late','never','slowExport']){
    let listener,active=1
    let checks=0,clock=0
    const changes=[],times=[],store={'doubao-2':{token:'123',owner:1,client:'a',chat}}
    const events={addListener(){}}
    const chrome={
      runtime:{id:'hig',onMessage:{addListener(fn){listener=fn}}},
      windows:{get:async()=>({focused:true})},
      storage:{local:{get:async()=>({doubaoChat:chat})},onChanged:events,
        session:{get:async()=>store,set:async data=>Object.assign(store,data)}},
      tabs:{onRemoved:events,get:async id=>({id,active:active===id,windowId:scenario==='differentWindow'&&id===2?2:1,url:chat}),
        update:async id=>{active=id;changes.push(id);times.push(clock)},
        sendMessage:async(id,msg)=>{
          if(msg.doubao==='owner')return {same:true,ready:scenario!=='typing'}
          if(msg.doubao==='check'){
            if(['frozen','otherRun'].includes(scenario))return new Promise(()=>{})
            if(scenario==='late'&&clock===30000)return new Promise(()=>{})
            return {show:scenario!=='ready',submitting:scenario==='submit',finished:scenario!=='never'&&clock>=41691}
          }
          checks++
          if(scenario==='submit')return {waiting:true,submitting:false}
          if(scenario==='export')return {waiting:true,revealed:checks>=2,captured:checks>=5}
          if(scenario==='slowExport')return {waiting:true,revealed:true,captured:false}
          if(scenario==='third')active=3
          return {waiting:false,interacted:scenario==='interaction'}
        }}
    }
    vm.runInNewContext(script,{chrome,URL,AbortSignal,Date:{now:()=>clock},setTimeout:setImmediate,clearTimeout:clearImmediate,
      fetch:async()=>({ok:true,json:async()=>({active:true,wakeRun:scenario==='otherRun'?'other':'123'})})})
    for(clock=0;clock<=90000;clock+=15000){
      const result=await new Promise(resolve=>listener({doubao:'poll',client:'a',chat},
        {id:'hig',frameId:0,tab:{id:1,windowId:1,active:active===1},url:'http://127.0.0.1:3196/'},resolve))
      assert.equal(result.active,true)
    }
    assert.deepEqual(changes,['normal','export','late','slowExport'].includes(scenario)?[2,1]:['third','interaction'].includes(scenario)?[2]:[],scenario)
    if(scenario==='late')assert.equal(times[0],45000)
    if(scenario==='submit')assert.equal(checks,0)
    if(scenario==='export')assert.equal(checks,5)
    if(scenario==='slowExport')assert.equal(checks,75)
  }
})

test('hidden task pulses are local, coalesced and stop when the job finishes',async()=>{
  const script=await readFile(new URL('../extension/hig-likes/doubao/worker.js',import.meta.url),'utf8')
  const chat='https://www.doubao.com/chat/42',timers=new Map(),pulses=[]
  let listener,release,requests=0
  const events={addListener(){}}
  const chrome={runtime:{id:'hig',onMessage:{addListener(fn){listener=fn}}},
    tabs:{onRemoved:events,sendMessage:(id,msg)=>new Promise(resolve=>{
      pulses.push([id,msg.doubao,msg.run])
      release=resolve
    })},storage:{local:{get:async()=>({doubaoChat:chat})},onChanged:events,
    session:{get:async()=>({'doubao-2':{client:'a',token:'123',chat}})}}}
  vm.runInNewContext(script,{chrome,URL,AbortSignal,setTimeout(fn,ms){timers.set(fn,ms);return fn},
    clearTimeout:fn=>timers.delete(fn),fetch:async()=>{requests++;return {ok:true,json:async()=>({})}}})
  const stage=(stage,hidden=true)=>new Promise(resolve=>listener({doubao:'stage',stage,run:'123',hidden},
    {id:'hig',frameId:0,tab:{id:2},url:chat},resolve))
  const tick=()=>{
    assert.equal(timers.size,1)
    const [fn]=timers.keys()
    assert.equal(timers.get(fn),400)
    timers.delete(fn)
    return fn()
  }
  await stage('attach',false)
  assert.equal(timers.size,0)
  await stage('attach')
  await stage('submitted')
  const first=tick()
  release({waiting:true})
  await first
  const pending=tick()
  assert.equal(requests,3)
  await stage('finished')
  release({waiting:true})
  await pending
  assert.deepEqual(pulses,[[2,'pulse','123'],[2,'pulse','123']])
  assert.equal(timers.size,0)
})

// Keep the real content scripts in this fixture. No network or browser login is needed.
async function chat({hiddenText=false,oldCards=0,stuck=false,cards=false,cold=false,lostPastes=0,draft='',lateText=false,collectOnly=false,sent=false,multiple=false,refs=[],remoteRef,hidden=false,noDownload=false,lateControl=false,requiresFocus=false,progress=false,noise=0,replaceReply=false,replyText,previousText,visibleText}={}){
  let attempts=0
  let backgroundReady=false,returned=false,refocus=false,tooEarly=false
  const earlyReturn=progress==='button'||progress==='preview'
  let observer,historyReads=0
  const chat='https://www.doubao.com/chat/42'
  const prompt='生成图片：请使用 Seedream 5.5 仅生成一张图片。\n橙色小猫'
  let clock=0,clicks=0,pastes=0,attachments=[],downloads=0
  const window=new EventTarget()
  const exports=new Map()
  const actions=[],messages=[],stream=String(progress).startsWith('stream')
  function appendReply(){
    const images=[]
    for(let i=0;i<(multiple?2:1);i++){
      const url='blob:https://www.doubao.com/'+messages.length+'-'+i
      const control={click(){
        downloads++
        const link=new Event('click',{cancelable:true})
        Object.defineProperty(link,'target',{value:{tagName:'A',hasAttribute:k=>k==='download',href:url}})
        window.dispatchEvent(link)
        exports.set(url,link.defaultPrevented)
      }}
      const slot={isConnected:true,contains:()=>true,querySelector:()=>control,
        querySelectorAll:s=>s==='img'?resources:noDownload||(lateControl&&++attempts===1)?[]:[control]}
      const resources=[384,1536].map(n=>({isConnected:true,get complete(){return !earlyReturn||backgroundReady||(progress==='preview'&&n===384)},src:'https://p5-flow-imagex-sign.byteimg.com/'+messages.length+'/'+i+'/'+n,
        naturalHeight:n,naturalWidth:n,closest:()=>slot}))
      images.push(...resources)
    }
    let loaded=!hidden||requestedFocus
    const lazy={scrollIntoView(){}}
    messages.push({dataset:{testid:'send_message'},innerText:prompt},
      {dataset:{testid:'receive_message'},isConnected:true,contains(el){return this===el},
        innerText:visibleText,
        textContent:(messages.length?replyText:previousText)??(progress&&!['plain','labels'].includes(progress)?'正在生成图片':''),
        querySelector:s=>s.includes('download_btn')?progress==='button'?{getAttribute:()=>null,getClientRects:()=>[{}]}:null:s.includes('rich-media-item')&&progress!=='streamText'?lazy:null,
        querySelectorAll:s=>s.includes('aria-label')?['labels','staleLabel'].includes(progress)?[{getAttribute:k=>k==='aria-label'?(progress==='labels'&&checks<4?'正在生成图片':'已完成 图片生成'):null}]:[]:
          (loaded||stream&&!document.hidden)&&(!progress||!document.hidden||backgroundReady)?images:[],
        dispatchEvent(e){if(e.type==='hig-doubao-load-image')loaded=true}})
  }
  let listener,requestedFocus=false,checks=0
  appendReply()
  const button={getClientRects:()=>[{}],getAttribute:()=>null,click(){clicks++;appendReply()}}
  let removed=0
  attachments=Array.from({length:oldCards},()=>({src:'blob:old',clientWidth:52}))
  const icons=attachments.map(img=>({
    closest:s=>s.includes('attachment-image-card')?img:null,
    getAttribute:k=>k==='data-testid'?'attachment-delete-btn':'delete',
    dispatchEvent(e){
      assert.equal(e.type,'click')
      assert.ok(e.bubbles)
      if(!stuck){attachments=attachments.filter(i=>i!==img);removed++}
    }
  }))
  const box={contains:b=>icons.includes(b),get innerText(){return attachments.length?'上传中':''},querySelectorAll:s=>{
    if(s.includes('aria-label'))return icons
    if(s.includes('attachment-image-card'))return cards?attachments:[]
    return cards?attachments.flatMap(img=>[{clientWidth:52,src:'data:image/svg+xml,placeholder'},img]):attachments
  },querySelector:s=>
    (requiresFocus?!document.hidden&&s==='#flow-end-msg-send':s.includes('chat_input_send_button'))?button:null}
  const input={innerText:draft,closest:()=>box,focus(){},dispatchEvent(e){
    if(++pastes<=lostPastes)return false
    attachments=e.clipboardData.files.map(f=>({complete:true,naturalWidth:100,clientWidth:48,src:'blob:'+f.name}))
  }}
  let selected,cleared=0,painted=false
  const document={
    hidden,body:{},readyState:'complete',
    createRange:()=>({selectNodeContents(el){this.el=el}}),
    getSelection:()=>({removeAllRanges(){selected=null},addRange(range){selected=range.el}}),
    querySelector:()=>input,
    querySelectorAll:s=>{if(!s.includes('send_message'))return messages[1].querySelectorAll(s);historyReads++;return messages},
    execCommand(cmd,_,text){
      if(cmd==='delete'&&selected===input){cleared++;input.innerText='';return}
      if(hiddenText){
        Object.defineProperty(input,'textContent',{get:()=>hiddenText==='stalled'&&document.hidden&&!painted?'':text})
        return
      }
      if(lateText)queueMicrotask(()=>input.innerText+=text)
      else input.innerText+=text
    }
  }
  let finish
  const end=new Promise(resolve=>{finish=resolve})
  const runtime={id:'ext',onMessage:{addListener(fn){listener=fn}},async sendMessage(msg){
    actions.push(msg)
    if(msg.doubao==='original')return progress==='streamDirect'?{image:btoa('original')}:{error:'expired'}
    if(earlyReturn&&msg.stage==='exportClicked'){
      listener({doubao:'shown',run:'123',since:1},{id:'ext'},r=>{returned=r.revealed&&r.waiting})
      document.hidden=true
      listener({doubao:'check',run:'123'},{id:'ext'},r=>{refocus=r.show})
    }
    if(msg.doubao==='read')return {chat,run:'123',refs,prompt,sent,collectOnly,remoteRef,cold}
    if(['result','manual','fail'].includes(msg.doubao))finish()
    return {ok:true}
  }}
  const env=vm.createContext({document,chrome:{runtime},location:new URL(chat),URL,console,window,AbortController,Event,
    MouseEvent:Event,MutationObserver:class{constructor(fn){observer=fn}observe(){}disconnect(){}},
    fetch:async url=>({blob:async()=>new Blob([url])}),
    FileReader:class{async readAsDataURL(blob){
      this.result='data:image/png;base64,'+Buffer.from(await blob.text()).toString('base64')
      this.onload()
    }},
    clearTimeout(){},
    Date:{now:()=>clock},setTimeout(fn,ms){
      clock+=ms
      if(ms===300&&progress==='delayedPaste'){
        // Simulate a hidden page whose paste timer never runs. A stale pulse
        // is ignored and only one in-date pulse may finish the wait.
        queueMicrotask(()=>{
          clock--
          for(const run of ['123','stale','123','123']){
            listener({doubao:'pulse',run},{id:'ext'},()=>{})
            clock++
          }
        })
        return 42
      }
      if(progress&&document.hidden&&ms===2000){
        if(progress==='streamText'&&checks===1){
          document.dispatchEvent(new CustomEvent('hig-doubao-signal',{detail:'streamDone'}))
        }else if(stream&&checks===1){
          document.dispatchEvent(new CustomEvent('hig-doubao-signal',{detail:'streamFetch'}))
          document.dispatchEvent(new CustomEvent('hig-doubao-signal',{detail:'streamGenerating'}))
          if(progress!=='streamOnly')document.dispatchEvent(new CustomEvent('hig-doubao-original',{detail:'https://example.byteimg.com/raw'}))
          document.dispatchEvent(new CustomEvent('hig-doubao-signal',{detail:'streamReady'}))
          document.dispatchEvent(new CustomEvent('hig-doubao-signal',{detail:'streamDone'}))
        }
        if(!checks){
          for(let n=0;n<noise;n++)observer([{target:messages[1],addedNodes:[]}])
          if(replaceReply)messages.push({dataset:{testid:'send_message'},innerText:'unrelated prompt'})
        }
        checks++
        if(progress==='lateFailure'&&checks===2)messages.at(-1).textContent='已完成图片生成'
        if(progress==='lateFailure'&&checks===3)messages.at(-1).textContent='图片生成失败\n还是被安全拦截了。'
        if(progress==='split'&&checks===2){
          const final={...messages.at(-1),textContent:'图片生成失败\n还是被安全拦截了。'}
          messages.push(final)
          observer([{target:{},addedNodes:[{nodeType:1,matches:()=>true}]}])
        }
        if(progress==='refused'&&checks===2)messages.at(-1).textContent='图片生成失败'
        if(progress==='refused'&&checks===2){
          observer([{target:messages.at(-1),addedNodes:[]}])
          messages.at(-1).textContent+='这组描述触发了内容安全限制，我不能继续生成。'
        }
        if((checks===6&&(progress==='complete'||earlyReturn))||(checks===20&&progress==='delayed'))messages.at(-1).textContent='已完成图片生成'
        if(checks===5&&progress==='changing')messages.at(-1).textContent='处理细节中'
        if(checks===12&&['frozen','lateReady'].includes(progress))messages.at(-1).textContent=''
        if(checks===15&&progress==='lateReady')messages.at(-1).textContent='正在生成图片'
        if(checks===21&&progress==='lateReady')messages.at(-1).textContent='已完成图片生成'
        if(checks===15&&progress==='shortLabel')messages.at(-1).textContent='正在生成图片\n已生成'
        listener({doubao:'check',run:'123',recover:checks>=12},{id:'ext'},r=>{
          if(r.show&&progress!=='lateFailure'){requestedFocus=checks;document.hidden=false}
        })
        if(earlyReturn&&!document.hidden){
          observer([{target:messages.at(-1),addedNodes:[]}])
          listener({doubao:'shown',run:'123',since:1},{id:'ext'},r=>{tooEarly=r.revealed})
          backgroundReady=true
        }
      }
      if((requiresFocus||hiddenText==='stalled')&&document.hidden&&ms===150&&clock>=3500){
        listener({doubao:'check',run:'123'},{id:'ext'},r=>{
          if(r.show){requestedFocus=true;document.hidden=false}
        })
      }
      queueMicrotask(fn)
    },atob,
    File:class{constructor(_,name){this.name=name}},
    DataTransfer:class{files=[];items={add:f=>this.files.push(f)}},
    ClipboardEvent:class{constructor(_,data){Object.assign(this,data)}}})
  if(hiddenText==='stalled'){
    const events=new EventTarget()
    for(const key of ['addEventListener','removeEventListener','dispatchEvent'])document[key]=events[key].bind(events)
    events.addEventListener('hig-doubao-paint',()=>{painted=true})
  }
  if(stream){
    const events=new EventTarget()
    for(const key of ['addEventListener','removeEventListener','dispatchEvent'])document[key]=events[key].bind(events)
    const query=document.querySelectorAll
    document.querySelectorAll=s=>progress!=='streamText'&&document.hidden&&s.includes('send_message')?[]:query(s)
  }
  vm.runInContext(scripts[2],env)
  vm.runInContext(scripts[0],env)
  env.showFallback=()=>{}
  vm.runInContext(scripts[1],env)
  await end
  const last=actions.at(-1)
  const original=Buffer.from(last.image||'','base64').toString()
  return {removed,pastes,cleared,tooEarly,returned,refocus,historyReads,requestedFocus,clicks,actions,last,original,downloads,intercepted:exports.get(original),text:input.innerText,count:attachments.length}
}

test('unrelated chat mutations do not rescan history or skip final ownership check',async()=>{
  const r=await chat({hidden:true,progress:'complete',noise:500})
  assert.equal(r.historyReads,3)
  assert.ok(r.last.image)
  const moved=await chat({hidden:true,progress:'stalled',replaceReply:true})
  assert.equal(moved.downloads,0)
  assert.equal(moved.last.doubao,'manual')
})

test('a refusal ends the matching job without downloading, retrying or requesting manual input',async()=>{
  const refusal='图片生成失败\n这组描述触发了内容安全限制，我不能继续生成。可以改成其他方向。'
  for(const [input,reason] of [
    [{replyText:refusal},'safety'],
    [{hidden:true,progress:'refused'},'safety'],
    [{hidden:true,progress:'split'},'safety'],
    [{replyText:'已完成图片生成',visibleText:'已回复\n图片生成失败\n还是被安全拦截了。'},'safety'],
    [{replyText:'已完成图片生成\n图片生成失败'},'generationFailed'],
    [{replyText:'图片生成失败'},'generationFailed'],
    [{replyText:'抱歉，我无法为你生成这张图片。'},'declined']
  ]){
    const r=await chat(input)
    assert.equal(r.clicks,1)
    assert.equal(r.downloads,0)
    assert.equal(r.last.doubao,'fail')
    assert.equal(r.last.stage,reason)
    assert.equal(r.requestedFocus,false)
    assert.ok(!r.actions.some(a=>['finished','full'].includes(a.stage)))
    assert.equal(r.actions.some(a=>a.doubao==='manual'||a.doubao==='result'),false)
    assert.deepEqual(Object.keys(r.last).sort(),['doubao','reply','run','stage'])
  }
  const ok=await chat({previousText:refusal,replyText:'已完成图片生成。之前图片生成失败的问题已解决。'})
  assert.equal(ok.last.doubao,'result')
  assert.equal(ok.downloads,1)
})

test('a late refusal supersedes a ready card while the canvas is busy',async()=>{
  const r=await chat({hidden:true,progress:'lateFailure'})
  assert.ok(r.actions.some(a=>a.stage==='cardReady'))
  assert.ok(!r.actions.some(a=>a.stage==='finished'||a.doubao==='manual'))
  assert.equal(r.last.doubao,'fail')
  assert.equal(r.last.stage,'safety')
  assert.equal(r.downloads,0)
})

test('link references are sent as actual files even during upload',async()=>{
  const r=await chat({remoteRef:true,refs:['YWJj']})
  assert.equal(r.count,1)
  assert.equal(r.clicks,1)
  assert.doesNotMatch(r.text,/上一条回复/)
  assert.match(r.last.sourceUrl,/byteimg.com\/2\/0\/1536/)
})
test('signed link read falls back to local bytes and never yields text only',async()=>{
  const script=await readFile(new URL('../extension/hig-likes/doubao/worker.js',import.meta.url),'utf8')
  const chat='https://www.doubao.com/chat/42'
  let listener
  const events={addListener(){}}
  const chrome={runtime:{id:'hig',onMessage:{addListener(fn){listener=fn}}},
    tabs:{onRemoved:events},storage:{local:{get:async()=>({doubaoChat:chat})},onChanged:events,
    session:{get:async()=>({'doubao-2':{client:'a',token:'123',chat}})}}}
  for(const expired of [false,true]){
    let local=0
    vm.runInNewContext(script,{chrome,URL,AbortSignal,btoa,fetch:async(url,opts)=>{
      if(String(url).includes('byteimg.com'))return {ok:!expired,headers:{get:()=> 'image/png'},arrayBuffer:async()=>new Uint8Array([137,80,78,71]).buffer}
      const {op}=JSON.parse(opts.body)
      if(op==='localRef')local++
      return {ok:true,json:async()=>op==='localRef'?{ref:'local'}:{referenceUrl:'https://p5.byteimg.com/image',refs:[]}}
    }})
    const result=await new Promise(resolve=>listener({doubao:'read',attachRemote:true,canReuse:true},
      {id:'hig',frameId:0,tab:{id:2},url:chat},resolve))
    assert.deepEqual([...result.refs],expired?['local']:['iVBORw=='])
    assert.equal(local,Number(expired))
  }
})
test('background first run reads unpainted TipTap text without activating the tab',async()=>{
  const r=await chat({cold:true,hidden:true,hiddenText:true,refs:['YWJj']})
  assert.equal(r.pastes,1)
  assert.equal(r.actions.find(a=>a.stage==='submitted').hidden,true)
  assert.equal(r.clicks,1)
})
test('a suspended prompt uses background frames before attachment and sends once',async()=>{
  const r=await chat({cold:true,hidden:true,hiddenText:'stalled',refs:['YWJj']})
  assert.equal(r.requestedFocus,false)
  assert.equal(r.pastes,1)
  assert.equal(r.clicks,1)
})
test('cold background chat clears old SVG attachments and text before replacing them',async()=>{
  const r=await chat({oldCards:2,cards:true,draft:'old',cold:true,hidden:true,refs:['YWJj']})
  assert.equal(r.removed,2)
  assert.equal(r.cleared,1)
  assert.equal(r.pastes,1)
  assert.equal(r.count,1)
  assert.equal(r.clicks,1)
  assert.equal(r.actions.find(a=>a.stage==='submitted').hidden,true)
  assert.equal(r.last.doubao,'result')
})

test('a stuck old image prevents new text, attachment and submission',async()=>{
  const r=await chat({oldCards:1,cards:true,stuck:true,cold:true,refs:['YWJj']})
  assert.equal(r.text,'')
  assert.equal(r.pastes,0)
  assert.equal(r.clicks,0)
  assert.equal(r.last.doubao,'manual')
})

test('cold chat counts a placeholder and photo in one Doubao card as one attachment',async()=>{
  const r=await chat({cold:true,hidden:true,cards:true,refs:['YWJj']})
  assert.equal(r.pastes,1)
  assert.equal(r.clicks,1)
  assert.equal(r.last.doubao,'result')
})

test('a new hidden chat recovers a swallowed paste without duplicating text or submission',async()=>{
  const r=await chat({cold:true,hidden:true,refs:['YWJj'],lostPastes:1})
  assert.equal(r.requestedFocus,false)
  assert.equal(r.pastes,2)
  assert.equal(r.count,1)
  assert.equal(r.text.split('橙色小猫').length,2)
  assert.equal(r.actions.filter(a=>a.doubao==='reserve').length,1)
  assert.equal(r.clicks,1)
  assert.equal(r.last.doubao,'result')
})

test('a consumed paste with no thumbnail never sends a text-only job',async()=>{
  const r=await chat({cold:true,refs:['YWJj'],lostPastes:10})
  assert.equal(r.pastes,2)
  assert.equal(r.clicks,0)
  assert.equal(r.actions.some(a=>a.doubao==='reserve'),false)
  assert.equal(r.last.doubao,'manual')
})

test('one submit, two references, ignore previous reply, prefer 1536 over thumbnail',async()=>{
  const r=await chat({refs:['YWJj','ZGVm']})
  assert.equal(r.clicks,1)
  assert.equal(r.count,2)
  assert.equal(r.actions.filter(a=>a.doubao==='reserve').length,1)
  assert.equal(r.last.doubao,'result')
  assert.equal(r.last.src,undefined)
  assert.equal(r.original,'blob:https://www.doubao.com/2-0')
  assert.equal(r.downloads,1)
  assert.equal(r.intercepted,true)
})
test('finished text-only turn reports the current reply without waiting for an image',async()=>{
  const replyText='我不能生成以这个主题为重点的画面。可以改成其他方向。'
  const r=await chat({hidden:true,progress:'streamText',replyText})
  assert.equal(r.last.doubao,'fail')
  assert.equal(r.last.reply,replyText)
  assert.equal(r.requestedFocus,false)
  assert.equal(r.clicks,1)
})
test('hidden stream returns the original or falls back to export without resubmitting',async()=>{
  for(const progress of ['streamDirect','streamFallback']){
    const r=await chat({hidden:true,progress})
    assert.equal(r.actions.filter(a=>a.doubao==='original').length,1)
    assert.equal(r.clicks,1)
    assert.equal(r.last.doubao,'result')
    if(progress==='streamDirect'){
      assert.equal(r.last.sourceUrl,'https://example.byteimg.com/raw')
      assert.equal(r.original,'original')
      assert.equal(r.requestedFocus,false)
      assert.equal(r.downloads,0)
    }else assert.equal(r.downloads,1)
  }
})
test('stream can wake a hidden page before it mounts the sent or received message',async()=>{
  const r=await chat({hidden:true,progress:'streamOnly'})
  assert.equal(r.requestedFocus,2)
  assert.equal(r.clicks,1)
  assert.equal(r.downloads,1)
  assert.equal(r.last.doubao,'result')
})
test('a permanently disabled hidden composer cannot steal focus or submit',async()=>{
  const r=await chat({hidden:true,requiresFocus:true})
  assert.equal(r.requestedFocus,false)
  assert.equal(r.actions.filter(a=>a.doubao==='reserve').length,0)
  assert.equal(r.clicks,0)
  assert.equal(r.last.doubao,'manual')
})
test('a suspended paste timer does not block sending the reference or resubmit',async()=>{
  const r=await chat({hidden:true,refs:['YWJj'],progress:'delayedPaste',replyText:'已完成图片生成'})
  assert.equal(r.count,1)
  assert.equal(r.clicks,1)
  assert.equal(r.actions.filter(a=>a.doubao==='reserve').length,1)
  assert.equal(r.last.doubao,'result')
})
test('late completion after a blank or generating state retains the single result activation',async()=>{
  for(const [progress,expected] of [['complete',6],['shortLabel',15],['delayed',20],['lateReady',21],['frozen',false],['staleLabel',false],['stalled',false],['plain',false],['changing',false]]){
    const r=await chat({hidden:true,progress})
    assert.equal(r.requestedFocus,expected,progress)
    assert.equal(r.actions.filter(a=>a.stage==='finished').length,expected?1:0)
    assert.equal(r.clicks,1)
    assert.equal(r.last.doubao,expected?'result':'manual')
  }
})
test('detect accessibility progress and export exactly once after completion',async()=>{
  const r=await chat({hidden:true,progress:'labels'})
  assert.equal(r.requestedFocus,4)
  for(const stage of ['generating','cardReady','finished','exportClicked','exportReady'])
    assert.equal(r.actions.filter(a=>a.stage===stage).length,1,stage)
  assert.equal(r.clicks,1)
  assert.equal(r.downloads,1)
})
test('return after receiving the verified export, then save in background without refocusing',async()=>{
  for(const progress of ['button','preview']){
    const r=await chat({hidden:true,progress})
    assert.equal(r.requestedFocus,6)
    assert.equal(r.tooEarly,false)
    if(progress==='preview'){
      const thumb=r.actions.find(a=>a.stage==='preview')
      assert.match(thumb.sourceUrl,/\/384$/)
      assert.ok(r.actions.indexOf(thumb)<r.actions.findIndex(a=>a.stage==='full'))
      assert.match(r.last.sourceUrl,/\/1536$/)
    }
    assert.equal(r.returned,true,progress)
    assert.equal(r.refocus,false)
    assert.equal(r.actions.find(a=>a.stage==='download').hidden,true)
    assert.equal(r.downloads,1)
    assert.equal(r.clicks,1)
    assert.ok(r.last.image)
  }
})
test('recover latest result without typing or submitting',async()=>{
  const r=await chat({collectOnly:true,sent:true,draft:'user draft'})
  assert.equal(r.clicks,0)
  assert.equal(r.text,'user draft')
  assert.equal(r.original,'blob:https://www.doubao.com/0-0')
})
test('hidden reply triggers the lazy loader and returns the export only',async()=>{
  const r=await chat({hidden:true})
  assert.equal(r.original,'blob:https://www.doubao.com/2-0')
  assert.equal(r.downloads,1)
  assert.equal(r.actions.find(a=>a.stage==='download').hidden,true)
})
test('retry a late original control without sending another generation',async()=>{
  const r=await chat({lateControl:true})
  assert.equal(r.clicks,1)
  assert.equal(r.downloads,1)
  assert.ok(r.last.image)
})
test('missing original control uses the largest matching preview without resubmission',async()=>{
  const r=await chat({noDownload:true})
  assert.equal(r.last.doubao,'result')
  assert.match(r.last.previewUrl,/\/2\/0\/1536$/)
  assert.equal(r.downloads,0)
  assert.equal(r.clicks,1)
})
test('load only intersecting media in the requested hidden reply, once, respecting cleanup',()=>{
  const window={IntersectionObserver:class{observe(){} unobserve(){} disconnect(){}}}
  let dispatch
  const document={hidden:true,addEventListener(name,fn){if(name==='hig-doubao-load-image')dispatch=fn}}
  class DOMRectReadOnly{
    constructor(x,y,w,h){Object.assign(this,{left:x,top:y,right:x+w,bottom:y+h,width:w,height:h})}
  }
  vm.runInNewContext(scripts[3],{window,document,DOMRectReadOnly,innerWidth:500,innerHeight:400,performance})
  const card=y=>({closest(){return this},contains(el){return el===this||el.parent===this},getBoundingClientRect:()=>new DOMRectReadOnly(10,y,200,100)})
  const [target,offscreen,other,removed]=[50,500,100,80].map(card)
  const calls=[]
  const observer=new window.IntersectionObserver(([entry])=>calls.push(entry.target))
  for(const el of [target,offscreen,other,removed])observer.observe(el)
  observer.unobserve(removed)
  const event={target:{matches:()=>true,querySelectorAll:()=>[target,offscreen,removed]}}
  document.hidden=false
  dispatch(event)
  assert.deepEqual(calls,[])
  document.hidden=true
  dispatch(event)
  dispatch(event)
  assert.deepEqual(calls,[target])
  observer.disconnect()
  dispatch({target:{matches:()=>true,querySelectorAll:()=>[other]}})
  assert.deepEqual(calls,[target])
  const child={...card(40),parent:target,closest:()=>target}
  observer.observe(child)
  dispatch(event)
  dispatch(event)
  assert.deepEqual(calls,[target,child])
})
test('hidden chat frames run once per canvas heartbeat and native scheduling is restored',()=>{
  const pending=new Map(),calls=[]
  let next=0
  const request=fn=>{pending.set(++next,fn);return next}
  const cancel=id=>pending.delete(id)
  const window={IntersectionObserver:class{},requestAnimationFrame:request,cancelAnimationFrame:cancel}
  const document=new EventTarget()
  document.hidden=true
  const send=type=>document.dispatchEvent(new Event('hig-doubao-'+type))
  vm.runInNewContext(scripts[3],{window,document,location:{pathname:'/chat/42'},performance,Event})
  send('watch')
  const ignored=window.requestAnimationFrame(()=>calls.push('cancelled'))
  window.cancelAnimationFrame(ignored)
  window.requestAnimationFrame(()=>{
    calls.push('one')
    window.requestAnimationFrame(()=>calls.push('two'))
  })
  send('paint')
  assert.deepEqual(calls,['one'])
  send('paint')
  assert.deepEqual(calls,['one','two'])
  assert.equal(pending.size,0)
  document.hidden=false
  window.requestAnimationFrame(()=>calls.push('native'))
  send('paint')
  assert.equal(calls.length,2)
  send('release')
  assert.equal(window.requestAnimationFrame,request)
  assert.equal(window.cancelAnimationFrame,cancel)
})
test('unrelated downloads pass through, and abort releases the pending export handler',async()=>{
  const window=new EventTarget(),abort=new AbortController()
  const document={hidden:true}
  const env=vm.createContext({window,document,location:new URL('https://www.doubao.com/chat/42'),setTimeout,clearTimeout})
  vm.runInContext(scripts[2],env)
  const card={isConnected:true,contains:()=>true,querySelector:()=>true,querySelectorAll:()=>[{click(){}}]}
  function click(url){
    const event=new Event('click',{cancelable:true})
    Object.defineProperty(event,'target',{value:{tagName:'A',hasAttribute:()=>true,href:url}})
    return window.dispatchEvent(event)
  }
  const waiting=env.downloadOriginal({closest:()=>card,src:'test'},abort.signal)
  assert.ok(click('https://www.doubao.com/other.png'))
  assert.ok(click('blob:https://example.com/other'))
  abort.abort()
  await assert.rejects(waiting,/中断/)
  assert.ok(click('blob:https://www.doubao.com/after'))
})
test('canvas checks enforce export deadlines even if hidden browser timers never fire',async()=>{
  const window=new EventTarget(),abort=new AbortController(),hooks={}
  let now=0,clicked=0,captured=0
  hooks.onCaptured=()=>captured++
  const env=vm.createContext({window,document:{hidden:true},location:new URL('https://www.doubao.com/chat/42'),
    Date:{now:()=>now},setTimeout:()=>1,clearTimeout(){}})
  vm.runInContext(scripts[2],env)
  const card={isConnected:true,contains:()=>true,querySelector:()=>true,querySelectorAll:()=>[{click(){clicked++}}]}
  const waiting=env.downloadOriginal({closest:()=>card,src:'test'},abort.signal,hooks)
  assert.equal(clicked,1)
  now=7999
  hooks.checkDeadline()
  assert.equal(typeof hooks.checkDeadline,'function')
  now=8000
  hooks.checkDeadline()
  await assert.rejects(waiting,/未收到豆包导出的原图/)
  assert.equal(hooks.checkDeadline,undefined)
  assert.equal(captured,0)
  assert.equal(clicked,1)
})
test('a disabled export control is only clicked once after it becomes usable',async()=>{
  const window=new EventTarget(),abort=new AbortController()
  let changed,clicks=0,disconnected=false
  const env=vm.createContext({window,document:{hidden:true},location:new URL('https://www.doubao.com/chat/42'),
    setTimeout,clearTimeout,MutationObserver:class{
      constructor(fn){changed=fn}
      observe(){}
      disconnect(){disconnected=true}
    }})
  vm.runInContext(scripts[2],env)
  const button={disabled:true,click(){clicks++;abort.abort()}}
  const card={isConnected:true,contains:()=>true,querySelector:()=>button,querySelectorAll:()=>[button]}
  const waiting=env.downloadOriginal({closest:()=>card,src:'test'},abort.signal)
  changed()
  assert.equal(clicks,0)
  button.disabled=false
  changed()
  await assert.rejects(waiting,/中断/)
  assert.equal(clicks,1)
  assert.equal(disconnected,true)
})
test('clear only the bound composer for a new submission and wait for a delayed prompt',async()=>{
  const r=await chat({draft:'existing',lateText:true,refs:['YWJj']})
  assert.equal(r.cleared,1)
  assert.equal(r.count,1)
  assert.equal(r.clicks,1)
  assert.doesNotMatch(r.text,/existing/)
  assert.match(r.text,/橙色小猫/)
  assert.equal(r.last.doubao,'result')
})
test('stop on reload or ambiguous results without clearing a new draft',async()=>{
  for(const input of [{sent:true,draft:'existing'},{multiple:true}]){
    const r=await chat(input)
    assert.equal(r.clicks,input.multiple?1:0)
    assert.equal(r.last.doubao,'manual')
    if(input.draft)assert.equal(r.text,input.draft)
  }
})

test('binding setup accepts only the reserved tab, one start and its numeric chat URL',async()=>{
  const script=await readFile(new URL('../extension/hig-likes/doubao/binding.js',import.meta.url),'utf8')
  const session={},local={doubaoChat:'https://www.doubao.com/chat/22'}
  const storage=obj=>({get:async()=>({...obj}),set:async values=>Object.assign(obj,values),remove:async k=>delete obj[k]})
  const popup='chrome-extension://ext/popup.html',root='https://www.doubao.com/chat'
  let listen,created=0
  const chrome={runtime:{id:'ext',getURL:()=>popup,onMessage:{addListener(f){listen=f}}},
    storage:{local:storage(local),session:storage(session)},
    tabs:{create:async()=>({id:++created}),get:async id=>({id,url:root}),update:async()=>{},onRemoved:{addListener(){}}}}
  vm.runInNewContext(script,{URL,chrome,setTimeout:fn=>fn()})
  const ask=(higBinding,url,id,chat)=>new Promise(resolve=>listen({higBinding,chat},
    {id:'ext',url,frameId:0,tab:id?{id}:undefined},resolve))
  assert.equal((await ask('create',popup)).ok,true)
  assert.ok((await ask('create',popup)).error)
  assert.equal(created,1)
  assert.equal((await ask('begin',root,3)).ok,undefined)
  assert.equal((await ask('begin',root,1)).ok,true)
  assert.equal((await ask('begin',root,1)).ok,undefined)
  chrome.tabs.get=async id=>({id,url:root+'/42'})
  assert.equal((await ask('finish',root+'/42',1,root+'/44')).ok,undefined)
  assert.equal(local.doubaoChat,root+'/22')
  assert.equal((await ask('finish',root,1,root+'/42')).ok,true)
  assert.equal(local.doubaoChat,root+'/42')
  await ask('deleted',root,1,root+'/22')
  assert.equal(local.doubaoChat,root+'/42')
  await ask('deleted',root,1,root+'/42')
  assert.equal(local.doubaoChat,null)
  assert.match(local.doubaoNotice,/删除/)
  const canvas='http://127.0.0.1:3196/'
  assert.ok((await ask('save',canvas,3,root)).error)
  assert.equal((await ask('save',canvas,3,root+'/77')).ok,true)
  assert.equal(local.doubaoChat,root+'/77')
  assert.equal((await ask('save',canvas,3,null)).ok,true)
  assert.equal(local.doubaoChat,null)
  const activated=[]
  chrome.tabs.get=async id=>({id,windowId:1,active:id===2,url:id===2?root+'/55':canvas})
  chrome.tabs.update=async(id,opts)=>{if(opts.active)activated.push(id)}
  assert.equal((await ask('create',canvas,3)).ok,true)
  const live=chrome.tabs.get
  chrome.tabs.get=async id=>({id,url:root})
  assert.equal((await ask('begin',root,2)).ok,true)
  chrome.tabs.get=live
  assert.equal((await ask('finish',root,2,root+'/55')).ok,true)
  assert.equal(local.doubaoChat,root+'/55')
  assert.deepEqual(activated,[3])
  local.doubaoChat=null
  session['binding:a']={owner:3,reuseTab:8,token:'abc',creating:true}
  chrome.tabs.get=async id=>({id,url:root,windowId:1})
  chrome.tabs.sendMessage=async(id,msg)=>({ok:id===8&&msg.higSetupStart})
  const result=await new Promise(resolve=>listen({higBinding:'create',client:'a',run:'abc'},
    {id:'ext',url:canvas,frameId:0,tab:{id:3,windowId:1,active:true}},resolve))
  assert.equal(result.ok,true)
  assert.equal(created,2)
  assert.equal(session.higSetup.id,8)
  assert.deepEqual(activated,[3,8])
})

test('stale bound tab reloads once before submission, never after wake or navigation',async()=>{
  const source=await readFile(new URL('../extension/hig-likes/doubao/worker.js',import.meta.url),'utf8')
  const chat='https://www.doubao.com/chat/42'
  for(const scenario of ['stale','healthy','navigated','active','lostWake','reloadFailed']){
    let listener,claimed=false,reloads=0,wakes=0
    const state={},tab={id:2,windowId:1,url:chat},events={addListener(){}}
    const chrome={runtime:{id:'ext',onMessage:{addListener(fn){listener=fn}}},
      storage:{local:{get:async()=>({doubaoChat:chat})},onChanged:events,
        session:{get:async()=>({...state}),set:async data=>Object.assign(state,data),remove:async key=>delete state[key]}},
      tabs:{onRemoved:events,query:async()=>[tab],
        get:async()=>({...tab,active:scenario==='active',url:scenario==='navigated'?chat+'9':chat}),
        reload:async id=>{
          assert.equal(id,2)
          assert.equal(state['doubao-2'].token,'job-token')
          reloads++
          if(scenario==='reloadFailed')throw Error('closed')
        },
        sendMessage:async(_,msg)=>{
          if(msg.doubao==='wake')wakes++
          if(msg.doubao==='ping'&&!['healthy','lostWake'].includes(scenario)||msg.doubao==='wake'&&scenario==='lostWake')throw Error('no receiver')
          return {ok:true,chat}
        }}}
    vm.runInNewContext(source,{chrome,URL,AbortSignal,setTimeout,clearTimeout,
      fetch:async(_,opts)=>({ok:true,json:async()=>{
        if(!claimed&&JSON.parse(opts.body).op==='poll'){claimed=true;return {token:'job-token',active:true}}
        return {active:true}
      }})})
    const poll=()=>new Promise(resolve=>listener({doubao:'poll',chat,client:'a',generate:true},
      {id:'ext',frameId:0,tab:{id:1,windowId:1},url:'http://127.0.0.1:3196/'},resolve))
    await poll()
    await poll()
    assert.equal(reloads,['stale','reloadFailed'].includes(scenario)?1:0,scenario)
    assert.equal(wakes,['healthy','lostWake'].includes(scenario)?1:0,scenario)
    assert.equal(!!state['doubao-2'],['healthy','stale'].includes(scenario),scenario)
  }
})

test('only a settled redirect of a newly opened unsent chat invalidates the saved address',async()=>{
  const script=await readFile(new URL('../extension/hig-likes/doubao/worker.js',import.meta.url),'utf8')
  const chat='https://www.doubao.com/chat/42',root='https://www.doubao.com/chat'
  for(const scenario of ['deleted','auto','manual','loading','submitted','valid']){
    const data={'doubao-2':{token:'123',owner:1,client:'a',chat,cold:scenario!=='manual',reserved:scenario==='submitted'}}
    if(scenario==='auto')data['doubao-2'].auto=true
    const local={doubaoChat:chat},events={addListener(){}},ops=[]
    let listen,updated,wake,clock=100
    const storage=obj=>({get:async()=>({...obj}),set:async values=>Object.assign(obj,values),remove:async k=>delete obj[k]})
    const chrome={runtime:{id:'ext',onMessage:{addListener(fn){listen=fn}}},
      tabs:{onRemoved:events,onUpdated:{addListener(fn){updated=fn}},get:async()=>({url:scenario==='valid'?chat:root,status:scenario==='loading'?'loading':'complete'}),sendMessage:async(_,msg)=>{ops.push(msg.doubao);return null}},
      storage:{session:storage(data),local:storage(local),onChanged:events}}
    vm.runInNewContext(script,{chrome,URL,AbortSignal,Date:{now:()=>clock},setTimeout:(fn,ms)=>ms===600?(wake=fn):setTimeout(fn,ms),clearTimeout,
      fetch:async(_,opts)=>{ops.push(JSON.parse(opts.body).op);return {ok:true,json:async()=>({active:true})}}})
    const poll=()=>new Promise(resolve=>listen({doubao:'poll',client:'a',chat},
      {id:'ext',frameId:0,tab:{id:1},url:'http://127.0.0.1:3196/'},resolve))
    await updated(2,{url:root},{url:root})
    clock+=599
    await poll()
    assert.equal(local.doubaoChat,chat)
    clock++
    if(scenario==='auto'){
      await wake()
      assert.ok(ops.includes('next'))
    }
    const checked=await poll()
    if(scenario==='auto')assert.equal(checked.bind,'123')
    assert.equal(local.doubaoChat,['auto','deleted'].includes(scenario)?null:chat,scenario)
    if(scenario==='auto'){
      assert.equal(data['binding:a'].reuseTab,2)
      assert.equal((await poll()).bind,'123')
      local.doubaoChat=root+'/99'
      chrome.tabs.query=async()=>[{id:9,url:local.doubaoChat}]
      chrome.tabs.sendMessage=async()=>({ok:true,chat:local.doubaoChat})
      await poll()
      assert.equal(data['doubao-9'].token,'123')
      assert.equal(data['doubao-9'].chat,root+'/99')
      assert.equal(data['binding:a'],undefined)
    }
    assert.equal(ops.includes('fail'),scenario==='deleted',scenario)
  }
})

test('only an explicit generation can start setup for an unbound job, once and from its owner',async()=>{
  const source=await readFile(new URL('../extension/hig-likes/doubao/worker.js',import.meta.url),'utf8')
  let listener,claimed=false
  const state={},events={addListener(){}},ops=[]
  const storage={get:async()=>({...state}),set:async v=>Object.assign(state,v),remove:async k=>delete state[k]}
  const chrome={runtime:{id:'ext',onMessage:{addListener(fn){listener=fn}}},
    tabs:{onRemoved:events},storage:{local:storage,session:storage,onChanged:events}}
  vm.runInNewContext(source,{chrome,URL,AbortSignal,fetch:async(_,opts)=>{
    const {op}=JSON.parse(opts.body)
    ops.push(op)
    const result={active:true}
    if(op==='poll'&&!claimed){claimed=true;result.token='abcdef123456-xyz'}
    return {ok:true,json:async()=>result}
  }})
  const ask=(doubao,run,id=1)=>new Promise(resolve=>listener({doubao,client:'a',generate:true,run},
    {id:'ext',frameId:0,tab:{id},url:'http://127.0.0.1:3196/'},resolve))
  const {bind}=await ask('poll')
  assert.equal(bind,'abcdef123456')
  assert.equal((await ask('createBinding',bind,2)).ok,undefined)
  assert.equal((await ask('createBinding',bind)).ok,true)
  assert.equal((await ask('createBinding',bind)).ok,undefined)
  await ask('cancelBinding',bind)
  assert.equal(state['binding:a'],undefined)
  assert.equal(ops.at(-1),'cancel')
})

test('unbound canvas stays quiet until generation, counts down once and honours cancellation',async()=>{
  const source=await readFile(new URL('../extension/hig-likes/doubao/canvas.js',import.meta.url),'utf8')
  for(const cancel of [true,false]){
    const window=new EventTarget(),timers=new Map(),calls=[],cards=[]
    const tick=()=>new Promise(resolve=>setImmediate(resolve))
    const document={documentElement:{dataset:{}},body:{append:e=>cards.push(e)},
      createElement:()=>({style:{},append(...children){this.children=children},remove(){}})}
    const chrome={runtime:{id:'ext',onMessage:{addListener(){}},async sendMessage(m){
      calls.push(m.doubao||m.higBinding)
      return m.doubao==='poll'?{active:true,bind:'abc'}:{ok:true}
    }},storage:{local:{get:async()=>({doubaoChat:null,doubaoNotice:'已删除'})},onChanged:{addListener(){}}}}
    vm.runInNewContext(source,{chrome,document,window,Event,location:{hostname:'localhost',port:'3196'},sessionStorage:{higDoubaoClient:'a'},
      setTimeout(fn,ms){timers.set(fn,ms);return fn},clearTimeout:key=>timers.delete(key)})
    await tick()
    assert.equal(cards.length,0)
    assert.deepEqual(calls,[])
    window.dispatchEvent(new Event('hig-doubao-start'))
    await tick()
    assert.equal(cards.length,1)
    const second=async()=>{
      const [fn]=[...timers].find(([,ms])=>ms===1000)
      timers.delete(fn)
      fn()
      await tick()
    }
    await second()
    assert.deepEqual(calls,['poll'])
    if(cancel)await cards[0].children[2].onclick({isTrusted:true})
    else await second()
    assert.deepEqual(calls,cancel?['poll','cancelBinding']:['poll','createBinding','create'])
    assert.ok(![...timers.values()].includes(1000))
  }
})
