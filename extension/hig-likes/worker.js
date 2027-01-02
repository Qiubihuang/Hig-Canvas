importScripts('match.js','doubao/worker.js','doubao/binding.js')
// An extension update invalidates the isolated world in already-open tabs.
// Reattach only the local bridge, preserving the editor and canvas in memory.
chrome.runtime.onInstalled.addListener(async()=>{
  const tabs=await chrome.tabs.query({url:['http://127.0.0.1/*','http://localhost/*']})
  await Promise.allSettled(tabs.map(async tab=>{
    if(tab.discarded||!/^http:\/\/(127\.0\.0\.1|localhost):3196\//.test(tab.url||''))return
    await chrome.scripting.executeScript({target:{tabId:tab.id},files:['doubao/canvas.js']})
  }))
})
let queue=Promise.resolve()
const latestClicks=new Map()
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(sender.id!==chrome.runtime.id||sender.frameId!==0||!sender.url||!Array.isArray(msg.records))return
  const url=new URL(sender.url)
  if(url.origin!=='https://higgsfield.ai'||!HigMatch.page(url.pathname))return
  if(msg.manual)latestClicks.set(msg.manual.id,msg.manual.at)
  queue=queue.then(()=>processCards(msg)).then(reply,async()=>{
    await chrome.storage.local.set({status:{at:Date.now(),offline:true}})
    reply({ok:false})
  }).catch(()=>{})
  return true
})
async function processCards({records,historyIds,recognized,collection,total,uuid,visible,manual,observedAt}){
  const {auto,attempts,outbox}=await chrome.storage.local.get({auto:true,attempts:{},outbox:{}})
  if(manual&&manual.at>(outbox[manual.id]?.at||0)){
    outbox[manual.id]=manual
    await chrome.storage.local.set({outbox})
  }
  const batch=Object.values(outbox).slice(0,100)
  for(const event of batch){delete outbox[event.id];outbox[event.id]=event}
  const response=await fetch('http://127.0.0.1:3196/api/hig-like-bridge',{
    method:'POST',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(26000),
    headers:{'Content-Type':'application/json','X-Hig-Bridge':'1'},
    body:JSON.stringify({records,historyIds,observedAt,manual:batch,auto,recognized,collection,total,uuid,visible:auto?visible:[]})
  })
  if(!response.ok)throw Error('画布未连接')
  const result=await response.json()
  const now=Date.now()
  for(const event of result.ack||[])if(outbox[event.id]?.at===event.at){
    delete outbox[event.id]
    if(latestClicks.get(event.id)===event.at)latestClicks.delete(event.id)
  }
  await chrome.storage.local.set({outbox})
  if(manual)return {ok:true}
  for(const id of Object.keys(attempts))if(!attempts[id]?.time||now-attempts[id].time>86400000)delete attempts[id]
  const enabled=auto&&(await chrome.storage.local.get({auto:true})).auto
  const action=enabled&&result.actions?.find(a=>!latestClicks.has(a.id)&&attempts[a.id]?.at!==a.at&&
    records.some(r=>r.control&&r.id===a.id&&r.liked!==a.liked))
  if(action)attempts[action.id]={at:action.at,time:now}
  const status={at:now,total,uuid,recognized,buttons:records.length,matched:result.matched,pending:result.pending,
    liked:records.filter(r=>r.liked).length}
  await chrome.storage.local.set({status,attempts})
  return {ok:true,action,reveal:enabled&&!action&&result.reveal?.[0]}
}
