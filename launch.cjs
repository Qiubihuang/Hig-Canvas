const {spawn}=require('node:child_process')
const path=require('node:path')
const url='http://127.0.0.1:3196'
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function stop(){
 const request=(route,options={})=>fetch(url+route,{redirect:'error',signal:AbortSignal.timeout(15000),...options})
 async function running(){
   try{
     const result=await request('/api/health')
     const info=await result.json()
     if(!result.ok || !info.ok || info.service!=='Qiyu Studio Server' ||
        !info.studioRoot || path.relative(__dirname,info.studioRoot)!=='')
       throw Error('端口 3196 上运行的不是本目录的画布，未关闭。')
     return true
   }catch(e){
     if(e.cause?.code==='ECONNREFUSED')return false
     throw e
   }
 }
 if(!await running())return console.log('画布服务已关闭。')
 const response=await request('/api/agent/tasks')
 const {tasks}=await response.json()
 if(!response.ok||!Array.isArray(tasks))throw Error('无法确认对话状态，未关闭服务。')
 if(tasks.some(t=>t.status==='running'))throw Error('还有助手正在回复，请等回复完成后再关闭。')
 const result=await request('/api/system/shutdown',{method:'POST',headers:{'X-Qiyu-Confirm':'shutdown'}})
 const data=await result.json()
 if(!result.ok||!data.ok)throw Error(data.error||'关闭请求未成功。')
 for(let i=0;i<25;i++){
   await sleep(400)
   if(!await running())return console.log('画布服务已安全关闭。')
 }
 throw Error('已请求关闭，但服务还未退出。')
}
async function ready(){
 let response
 try{response=await fetch(url+'/api/health',{signal:AbortSignal.timeout(2500)})}
 catch{return false}
 const health=await response.json().catch(()=>null)
 if(!health?.studioRoot || path.relative(__dirname,health.studioRoot)!=='')
   throw Error('端口 3196 被其他程序占用，请关闭占用程序后再试。')
 const home=await fetch(url+'/api/projects/home',{signal:AbortSignal.timeout(5000)})
 if(!home.ok)throw Error('旧版画布服务仍在运行。请关闭旧服务窗口后重新启动。')
 return true
}
async function launch(){
 process.chdir(__dirname)
 process.env.PORT='3196'
 let server
 if(!await ready()){
   server=spawn(process.execPath,['server/src/index.js'],{stdio:'inherit',windowsHide:true})
   server.once('error',e=>{console.error(e.message);process.exitCode=1})
   server.once('exit',(code,signal)=>{
     console.error('画布服务已退出',signal||code)
     process.exit(code||1)
   })
   const deadline=Date.now()+30000
   while(!await ready()){
     if(Date.now()>deadline)throw Error('服务启动超时，请检查上方错误。')
     await sleep(400)
   }
 }
 console.log('画布已启动 '+url+(server?'   关闭服务窗口即可退出':'   已连接到现有服务'))
 // A bookmark waits for readiness and navigates its own tab.
 if(process.argv[2]==='--bookmark')return
 // Ask Windows to open the registered HTTP handler and wait for the launch result.
 const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
 await new Promise((resolve,reject)=>{
   const browser=spawn(ps,['-NoProfile','-NonInteractive','-Command',
     "$ErrorActionPreference='Stop'; Start-Process -FilePath '"+url+"/'"],
     {windowsHide:true,stdio:'ignore',timeout:12000})
   browser.once('error',reject)
   browser.once('close',code=>code===0?resolve():reject(Error('无法启动默认浏览器')))
 }).catch(()=>{
   console.error('浏览器没有自动打开，请访问 '+url)
   process.exitCode=1
 })
}
const action=process.argv[2]==='--stop'?stop:launch
action().catch(e=>{console.error(e.message);process.exitCode=1})
