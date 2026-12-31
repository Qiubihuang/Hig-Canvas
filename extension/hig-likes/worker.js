importScripts('match.js')
let running=false
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(sender.id!==chrome.runtime.id||sender.frameId!==0||!sender.url||!Array.isArray(msg.records))return
  const url=new URL(sender.url)
  if(url.origin!=='https://higgsfield.ai'||!HigMatch.page(url.pathname))return
  if(running){reply({ok:false});return}
  running=true
  processCards(msg).then(reply,async()=>{
    await chrome.storage.local.set({status:{at:Date.now(),offline:true}})
    reply({ok:false})
  }).finally(()=>{running=false})
  return true
})
async function processCards({records,recognized,collection,total,uuid}){
  const {auto=false,attempts={}}=await chrome.storage.local.get(['auto','attempts'])
  const response=await fetch('http://127.0.0.1:3196/api/hig-like-bridge',{
    method:'POST',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(26000),
    headers:{'Content-Type':'application/json','X-Hig-Bridge':'1'},
    body:JSON.stringify({records,auto,recognized,collection,total,uuid})
  })
  if(!response.ok)throw Error('画布未连接')
  const result=await response.json()
  const now=Date.now()
  for(const id of Object.keys(attempts))if(now-attempts[id]>86400000)delete attempts[id]
  for(const r of records)if(r.liked)delete attempts[r.id]
  const apply=auto&&(await chrome.storage.local.get('auto')).auto&&result.apply.find(id=>
    records.some(r=>r.id===id&&r.liked===false)&&!attempts[id])
  if(apply)attempts[apply]=now
  const status={at:now,total,uuid,recognized,buttons:records.length,matched:result.matched,pending:result.pending,
    liked:records.filter(r=>r.liked).length}
  await chrome.storage.local.set({status,attempts})
  return {ok:true,apply}
}
