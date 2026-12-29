import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
import {runClient} from './agentClients.js'

const root=fileURLToPath(new URL('../../',import.meta.url))
const running=new Set()
let lastOpen=0
export async function openAssistantSetup(id){
  if(process.platform!=='win32'||!['codex','workbuddy','trae'].includes(id))throw Error('请在 Windows 画布目录打开 assistant.cmd')
  if(Date.now()-lastOpen<3000)throw Error('请稍候，设置窗口正在打开')
  lastOpen=Date.now()
  const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  // Start an independent console with a real keyboard, even from the hidden server.
  const child=spawn(ps,['-NoProfile','-NonInteractive','-Command',
    "$ErrorActionPreference='Stop'; Start-Process -FilePath $env:ComSpec -WorkingDirectory (Get-Location).Path -ArgumentList '/d','/c','assistant.cmd','"+id+"'"],
    {cwd:root,shell:false,windowsHide:true,stdio:'ignore'})
  await new Promise((resolve,reject)=>{
    child.once('error',reject)
    child.once('close',code=>code===0?resolve():reject(Error('无法打开设置窗口，请双击 assistant.cmd')))
  })
  return '请在弹出的终端完成设置，再点击测试对话。'
}
export async function testAssistant(id,model,effort){
  if(running.has(id))throw Error('正在测试，请稍候')
  running.add(id)
  try{
    const r=await runClient(id,[{role:'user',content:'只返回 {"reply":"HIG_OK"}'}],[],AbortSignal.timeout(60000),model,effort)
    if(!r.text.includes('HIG_OK'))throw Error('未收到预期回复，请检查命令行登录和额度')
    return '测试通过 · '+r.provider
  }finally{running.delete(id)}
}