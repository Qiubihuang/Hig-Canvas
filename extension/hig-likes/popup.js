const el=id=>document.getElementById(id)
const local=chrome.storage.local
async function render(){
  const {auto,status:s,doubaoChat}=await local.get({auto:true,status:null,doubaoChat:null})
  el('auto').checked=auto
  el('pending').textContent=s?.pending>0?s.pending+' 项待同步':''
  el('status').textContent=!s?'尚未同步收藏':s.offline?'上次同步时画布离线':
    '上次检查 '+new Date(s.at).toLocaleString()+' · 匹配 '+s.matched+' 项'
  el('binding').textContent=doubaoChat?'已绑定':'未绑定'
  el('binding').style.color=''
  el('chat').textContent=doubaoChat?'豆包对话 '+doubaoChat.split('/').pop():'请打开要绑定的豆包对话'
  el('unlink').hidden=!doubaoChat
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true})
  const chat=tab?.url?.match(/^https:\/\/www\.doubao\.com\/chat\/\d+(?=[/?#]|$)/)?.[0]
  el('bind').hidden=!chat||chat===doubaoChat
  el('bind').textContent=doubaoChat?'改绑当前对话':'绑定当前对话'
  el('bind').onclick=async()=>{
    if(!chat)return
    try{
      await local.set({doubaoChat:chat,doubaoNotice:null})
      if((await local.get('doubaoChat')).doubaoChat!==chat)throw Error()
      await render()
      el('binding').textContent='✓ 绑定成功'
      el('binding').style.color='var(--blue)'
      setTimeout(render,3000)
    }catch{el('binding').textContent='保存失败，请重试'}
  }
  el('open').hidden=!!(chat||doubaoChat)
  el('check').textContent=''
  if(document.querySelector('details').open&&chat&&chat===doubaoChat)
    el('check').textContent=await chrome.tabs.sendMessage(tab.id,{doubao:'inspect'}).catch(()=>null)||'请刷新豆包页面'
}
el('create').onclick=async()=>{
  el('create').disabled=true
  try{
    const r=await chrome.runtime.sendMessage({higBinding:'create'})
    if(r?.error)el('creation').textContent=r.error
  }finally{el('create').disabled=false}
}
el('auto').onchange=e=>local.set({auto:e.target.checked})
el('unlink').onclick=()=>local.remove('doubaoChat')
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==='local'&&(changes.auto||changes.doubaoChat||changes.status))render()
})
document.querySelector('details').ontoggle=render
render()
fetch('http://127.0.0.1:3196/api/health',{cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(2000)})
  .then(r=>r.json()).then(data=>data.ok&&data.service==='Qiyu Studio Server').catch(()=>false)
  .then(ok=>{
    el('health').textContent=ok?'画布在线':'画布离线'
    el('health').classList.toggle('online',ok)
  })
