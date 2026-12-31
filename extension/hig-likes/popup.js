const input=document.querySelector('#auto')
async function render(){
  const {auto,status:s}=await chrome.storage.local.get({auto:true,status:null})
  input.checked=!!auto
  document.querySelector('#status').textContent=!s?'请打开官网素材页或图片、视频生成页':
    s.offline?'未连接画布，请启动本机服务':
    '上次检查 '+new Date(s.at).toLocaleTimeString()+'\n页面素材 '+s.total+' · 含编号 '+s.uuid+'\n识别素材 '+s.recognized+' · 爱心 '+s.buttons+' · 匹配 '+s.matched+
      '\n页面已喜爱 '+s.liked+' · 画布待同步 '+s.pending
}
input.onchange=()=>chrome.storage.local.set({auto:input.checked})
chrome.storage.onChanged.addListener(render)
render()
