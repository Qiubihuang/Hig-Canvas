import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import {createInterface} from 'node:readline/promises'
import {loginBuddy} from './server/src/buddyAuth.js'
import {resolveCli,agentClients} from './server/src/agentClients.js'
import {testAssistant} from './server/src/assistantSetup.js'
import path from 'node:path'
import os from 'node:os'

async function ask(text){
  const rl=createInterface({input:process.stdin,output:process.stdout})
  try{return (await rl.question(text)).trim()}finally{rl.close()}
}
function run([file,...args],cwd=os.homedir(),env=process.env){
  const r=spawnSync(file,args,{stdio:'inherit',cwd,shell:false,env})
  if(r.error)throw r.error
  return r.status===0
}
async function main(){
  const clients=agentClients()
  console.log('Hig画布 · 对话助手设置（仅安装你选择的工具）')
  if(!process.argv[2])clients.forEach((c,i)=>console.log(i+1,c.label,c.installed?'已检测到':'未安装'))
  const key=process.argv[2]||clients[Number(await ask('选择助手编号，回车退出 > '))-1]?.id
  if(!clients.some(c=>c.id===key))return
  let cmd=resolveCli(key)
  const bundled=key==='workbuddy'&&cmd?.some(p=>p.endsWith('codebuddy-lite-wb.mjs'))
  if(!cmd||bundled){
    if(key==='trae'){
      if(process.platform==='darwin')throw Error('请按官方指南安装 TRAE CLI 后重试 https://docs.trae.cn/cli_get-started-with-trae-cli')
      if((await ask('安装 TRAE 官方 CLI 到当前用户？[y/N] ')).toLowerCase()!=='y')return
      const modern=path.join(process.env.ProgramFiles,'PowerShell','7','pwsh.exe')
      const ps=fs.existsSync(modern)?modern:path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
      if(!run([ps,'-NoProfile','-Command',`$ErrorActionPreference='Stop'; $p=Join-Path $env:TEMP ([guid]::NewGuid().ToString()+'.ps1'); try { Invoke-WebRequest -UseBasicParsing https://trae.cn/trae-cli/install.ps1 -OutFile $p; if ((Get-FileHash -LiteralPath $p).Hash -ne '4C6DDC980E74445F73E85FA14F7AC52DE54E36B5D3403310D176F57A95E1249F'){throw 'Installer changed. Please use the official TRAE installation guide.'}; & ([scriptblock]::Create([IO.File]::ReadAllText($p))) -KeepExistingCommands -NoAutoUpdate } finally { if(Test-Path -LiteralPath $p){Remove-Item -LiteralPath $p} }`]))throw Error('请参考 https://docs.trae.cn/cli_get-started-with-trae-cli')
    }else{
      const pkg=key==='codex'?'@openai/codex':'@tencent-ai/codebuddy-code'
      if((await ask('将独立命令行 '+pkg+' 安装到画布 runtime/chat-clients？[y/N] ')).toLowerCase()!=='y')return
      if(!run([...(process.platform==='darwin'?['npm']:[path.join(process.env.SystemRoot,'System32','cmd.exe'),'/d','/c','npm.cmd']),'install','--prefix','runtime/chat-clients','--no-audit','--no-fund','--ignore-scripts',pkg],process.cwd()))throw Error('请检查 Node.js、npm 和网络连接')
    }
    cmd=resolveCli(key)
    if(!cmd||cmd.some(p=>p.endsWith('codebuddy-lite-wb.mjs')))throw Error('未找到独立 CLI，请检查安装结果')
  }
  const action=process.argv[2]?'1':await ask('1 登录或检查账号   2 测试对话（使用少量额度）   回车退出 > ')
  if(action==='2'){console.log(await testAssistant(key));return}
  if(action!=='1')return
  if(key==='workbuddy'){
    const choice=await ask('1 微信登录（国内站）   2 Google / GitHub（国际站）   回车退出 > ')
    if(!['1','2'].includes(choice))return
    console.log('请在腾讯官方页面完成授权。3 分钟后自动取消。')
    await loginBuddy(cmd,choice==='1'?'cn':'global')
    console.log('已保存画布专用登录，可以关闭此窗口。')
    return
  }
  if(run([...cmd,'login','status']))return
  if(key==='trae'&&run([...cmd,'login','--from-app']))return
  run([...cmd,'login'])
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
