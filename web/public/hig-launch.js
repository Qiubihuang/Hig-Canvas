// Never cache the application, project data, media or API responses.
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()))
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('fetch',event=>{
  const request=event.request
  if(request.mode!=='navigate'||request.method!=='GET')return
  const url=new URL(request.url)
  if(url.origin!==self.location.origin||!['/','/index.html'].includes(url.pathname))return
  event.respondWith(fetch(request).catch(()=>new Response(page,{
    headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}
  })))
})

const page=`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Hig 画布</title>
<style>
*{box-sizing:border-box}body{margin:0;display:grid;place-items:center;min-height:100vh;background:radial-gradient(#ffffff0b 1px,transparent 1px) center/22px 22px,#151515;color:#eee;font:14px/1.7 system-ui,sans-serif;text-align:center}
main{max-width:420px;padding:24px}svg{color:#50d6e8}h1{font-size:24px;letter-spacing:.02em;margin:12px 0 4px}p{color:#aaa;margin:0 0 24px}
a{display:inline-block;padding:10px 32px;border-radius:12px;background:#eee;color:#151515;font-weight:600;text-decoration:none}a:hover{background:white}a[aria-disabled=true]{opacity:.55;pointer-events:none}
small{display:block;margin-top:20px;color:#999}
</style><main>
<svg width="44" height="44" viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="14" height="14" rx="4"/><rect x="27" y="26" width="14" height="14" rx="4"/><path d="M17 11C36 11 8 33 27 33"/></svg>
<h1>Hig 画布</h1><p role="status">本地服务尚未启动</p>
<a href="higcanvas://start">启动画布</a>
<small>首次使用请允许浏览器打开本地程序</small>
</main><script>
const start=document.querySelector('a'),hint=document.querySelector('small'),msg=document.querySelector('p')
let waiting=false
async function check(){
 try{
  const res=await fetch('/api/health',{cache:'no-store',signal:AbortSignal.timeout(2000)})
  const data=await res.json()
  if(data.ok&&data.service==='Qiyu Studio Server'){location.reload();return true}
 }catch{}
}
start.onclick=async e=>{
 if(waiting){e.preventDefault();return}
 waiting=true
 start.setAttribute('aria-disabled','true')
 msg.textContent='等待本地服务启动…'
 const until=Date.now()+35000
 while(Date.now()<until){
  await new Promise(resolve=>setTimeout(resolve,800))
  if(await check())return
 }
 waiting=false
 start.removeAttribute('aria-disabled')
 msg.textContent='尚未连接，可再次启动'
 hint.textContent='若没有弹出确认框，请在画布目录运行「启用书签启动.cmd」，或双击「启动画布.cmd」。'
}
check()
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!waiting)check()})
</script></html>`
