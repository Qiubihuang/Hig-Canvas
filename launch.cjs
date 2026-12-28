const {spawn}=require('node:child_process');
const url='http://127.0.0.1:3196';
async function ready(){
 try{return (await (await fetch(url+'/api/comfy/endpoints',{signal:AbortSignal.timeout(1500)})).json()).activeProvider==='higgsfield'}
 catch{return false}
}
async function launch(){
 if(!await ready()){
   const server=spawn(process.execPath,['server/src/index.js'],{stdio:'inherit',windowsHide:true})
   server.on('exit',code=>process.exit(code||0))
   while(!await ready()) await new Promise(r=>setTimeout(r,400))
 }
 console.log('画布已启动 '+url+'   关闭服务窗口即可退出')
 spawn('explorer.exe',[url],{windowsHide:true,stdio:'ignore'}).unref()
}
launch()
