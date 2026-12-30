import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
import {resolveCli,runClient} from './agentClients.js'
import {loginBuddy} from './buddyAuth.js'
import {buddyBusy,stopBuddy} from './buddySession.js'

const root=fileURLToPath(new URL('../../',import.meta.url))
const running=new Set()
let lastOpen=0
export async function openAssistantSetup(id,site){
  if(process.platform!=='win32'||!['codex','workbuddy','trae'].includes(id))throw Error('请在 Windows 画布目录打开 assistant.cmd')
  if(Date.now()-lastOpen<3000)throw Error('请稍候，设置窗口正在打开')
  lastOpen=Date.now()
  if(id==='workbuddy'){
    const command=resolveCli(id)
    if(command&&!command.some(p=>p.endsWith('codebuddy-lite-wb.mjs'))){
      if(buddyBusy())throw Error('请等待当前 WorkBuddy 回复完成后再切换账号。')
      stopBuddy()
      await loginBuddy(command,site)
      return '腾讯授权已保存。可直接对话，或点「验证连接」测试当前模型。'
    }
  }
  const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  // Start an independent console with a real keyboard, even from the hidden server.
  const child=spawn(ps,['-NoProfile','-NonInteractive','-Command',
    "$ErrorActionPreference='Stop'; Start-Process -FilePath $env:ComSpec -WorkingDirectory (Get-Location).Path -ArgumentList '/d','/c','assistant.cmd','"+id+"'"],
    {cwd:root,shell:false,windowsHide:true,stdio:'ignore'})
  await new Promise((resolve,reject)=>{
    child.once('error',reject)
    child.once('close',code=>code===0?resolve():reject(Error('无法打开设置窗口，请双击 assistant.cmd')))
  })
  return id==='workbuddy'
    ? '请按终端提示安装腾讯 CLI，再选择账号所在站点。'
    : '在弹出的终端完成登录后，回到这里验证连接。'
}
export async function openMacAssistantSetup(){
  if(Date.now()-lastOpen<3000)throw Error('请稍候，设置窗口正在打开')
  lastOpen=Date.now()
  const terminal=spawn('/usr/bin/open',['-a','Terminal',path.join(root,'assistant.command')],{stdio:'ignore'})
  await new Promise((resolve,reject)=>{
    terminal.once('error',reject)
    terminal.once('close',code=>code===0?resolve():reject(Error('请双击 assistant.command')))
  })
  return '在终端选择对应助手并登录，然后回到这里验证连接。'
}

export async function testAssistant(id,model,effort){
  if(running.has(id))throw Error('正在测试，请稍候')
  running.add(id)
  try{
    const r=await runClient(id,[{role:'user',content:'只返回 {"reply":"HIG_OK"}'}],[],AbortSignal.timeout(60000),model,effort,true)
    return '测试通过 · '+r.provider
  }finally{running.delete(id)}
}
