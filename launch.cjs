const {spawn}=require('node:child_process')
const path=require('node:path')
const url='http://127.0.0.1:3196'
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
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
 const browser=spawn('explorer.exe',[url],{windowsHide:true,stdio:'ignore'})
 browser.on('error',()=>{console.error('请在浏览器打开 '+url);process.exitCode=1})
 browser.unref()
}
launch().catch(e=>{console.error(e.message);process.exitCode=1})
