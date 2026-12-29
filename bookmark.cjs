// Register a fixed command for this Windows user. Never interpolate a URL.
const {execFileSync}=require('node:child_process')
const path=require('node:path')
const fs=require('node:fs')
if(process.platform!=='win32')throw Error('Windows only')
const root='HKCU\\Software\\Classes\\higcanvas'
const reg=(...args)=>execFileSync(path.join(process.env.SystemRoot,'System32','reg.exe'),args,{stdio:'pipe'})
const add=(key,value,data)=>reg('add',key,...(value?['/v',value]:['/ve']),'/t','REG_SZ','/d',data,'/f')
let exists=false
try{reg('query',root);exists=true}catch{}
if(exists)reg('query',root,'/v','HigCanvasLauncher')
if(process.argv[2]==='--remove'){
 if(exists)reg('delete',root,'/f')
 console.log('已取消当前用户的画布启动关联。')
}else{
 const file=path.join(__dirname,'launch.cjs')
 if(!fs.existsSync(file)||!fs.existsSync(path.join(__dirname,'web/dist/hig-launch.js')))throw Error('请先完成画布安装或更新。')
 const quote=s=>"'"+s.replaceAll("'","''")+"'"
 const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
 const command='"'+ps+'" -NoProfile -NonInteractive -WindowStyle Hidden -Command "& '+quote(process.execPath)+' '+quote(file)+' --bookmark"'
 add(root,'','URL:Hig Canvas')
 add(root,'HigCanvasLauncher','1')
 add(root,'URL Protocol','')
 add(root+'\\shell\\open\\command','',command)
 console.log('已启用。请先启动一次画布，在常用浏览器打开 http://127.0.0.1:3196/ 并按 Ctrl+D 收藏。')
}
