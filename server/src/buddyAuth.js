import {spawn} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {randomUUID} from 'node:crypto'
import {createInterface} from 'node:readline'

export const buddyDir=path.join(os.homedir(),'.hig-canvas','codebuddy')
const marker=dir=>path.join(dir,'canvas-login.json')
const validSite=site=>site==='cn'||site==='global'

// The public CLI stores login separately from CODEBUDDY_CONFIG_DIR. Only
// pass an absolute path to the CLI. Never read or duplicate its credentials.
export function buddyProfile(dir=buddyDir){
  try{
    const {site,id}=JSON.parse(fs.readFileSync(marker(dir),'utf8'))
    if(validSite(site)&&typeof id==='string'&&/^[0-9a-f-]{36}$/.test(id))return {site,id}
  }catch(e){if(e.code==='ENOENT')return null}
  // A corrupt marker must not silently route a private prompt to a desktop account.
  return {site:null,id:'invalid'}
}

export function buddyEnv(profile,base=process.env,dir=buddyDir){
  const env={...base}
  if(fs.existsSync(dir))env.CODEBUDDY_CONFIG_DIR=dir
  if(profile){
    // No API-key fallback or inherited host from another assistant.
    for(const k of Object.keys(env)){
      if(/^(CODEBUDDY_(CONFIG_DIR|AUTH_FILE_PATH|ENABLE_HTTP_GATEWAY|AUTH_TOKEN|API_KEY|BASE_URL|AUTH_TOKEN_FILE_DESCRIPTOR|AUTH_SESSION_FILE_DESCRIPTOR|AUTH_SNAPSHOT_PATH|CREDENTIALS_IN_MEMORY|INTERNET_ENVIRONMENT|INTERNET_ENVIROMENT|CUSTOM_HEADERS)|ANTHROPIC_API_KEY|OPENAI_API_KEY|CODEX_API_KEY|CODEX_THREAD_ID|HIGGSFIELD_.*)$/i.test(k))delete env[k]
    }
    env.CODEBUDDY_CONFIG_DIR=dir
    env.CODEBUDDY_AUTH_FILE_PATH=path.join(dir,'canvas-'+profile.id+'.info')
    env.CODEBUDDY_ENABLE_HTTP_GATEWAY='0'
  }
  return env
}

export function acpLogin(child,site,timeout=180000){
  return new Promise((resolve,reject)=>{
    let done=false,expected=1
    const lines=createInterface({input:child.stdout})
    function finish(reason){
      if(done)return
      done=true
      clearTimeout(timer)
      lines.close()
      child.stdin.end()
      if(child.exitCode===null&&!child.killed){
        if(reason)child.kill()
        else {
          const stop=setTimeout(()=>{if(child.exitCode===null)child.kill()},2500)
          stop.unref()
          child.once('close',()=>clearTimeout(stop))
        }
      }
      if(reason)reject(Error(reason))
      else resolve()
    }
    const timer=setTimeout(()=>finish('授权超时，请重新打开腾讯授权页。'),timeout)
    const failed=()=>finish('腾讯登录进程已退出，请检查 CodeBuddy CLI 版本和网络。')
    child.once('error',failed)
    child.once('close',failed)
    child.stdin.on('error',failed)
    function send(id,method,params){
      expected=id
      child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n')
    }
    const methodId=site==='cn'?'internal':'external'
    lines.on('line',line=>{
      if(done)return
      let msg
      try{msg=JSON.parse(line)}catch{return}
      if(msg?.id!==expected||msg.method)return
      if(msg.error||!msg.result)return finish(expected===3?'腾讯未完成授权，请检查浏览器确认页。':'当前 CLI 不支持独立登录，请更新腾讯 CodeBuddy Code。')
      if(expected===1){
        if(!msg.result.authMethods?.some(m=>m.id===methodId&&(!m.type||m.type==='agent')))return finish('此 CLI 不支持所选登录方式。')
        send(2,'_codebuddy.ai/getUserInfo',{})
      }else if(expected===2){
        // ACP authenticate logs out an existing session. Refuse to run if
        // an older CLI silently reused the desktop profile.
        if(msg.result.userInfo)return finish('腾讯 CLI 仍在使用共享账号，已停止以保护桌面端登录。请更新 CLI。')
        send(3,'authenticate',{methodId})
      }else finish()
    })
    send(1,'initialize',{protocolVersion:1,clientCapabilities:{},clientInfo:{name:'hig-canvas',version:'2.1.0'}})
  })
}

let pending=false
export function loginPending(dir=buddyDir){
  if(pending)return true
  try{return Date.now()-fs.statSync(path.join(dir,'login.lock')).mtimeMs<=210000}
  catch{return false}
}
export async function loginBuddy(command,site='cn',dir=buddyDir){
  if(!validSite(site)||!command)throw Error('请选择有效站点并安装腾讯独立 CLI。')
  if(pending)throw Error('请在已打开的腾讯授权页继续。')
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  const lock=path.join(dir,'login.lock')
  if(fs.existsSync(lock)&&Date.now()-fs.statSync(lock).mtimeMs>210000)fs.unlinkSync(lock)
  try{fs.writeFileSync(lock,'',{flag:'wx',mode:0o600})}
  catch{throw Error('登录窗口已打开，请先完成授权或稍后重试。')}
  pending=true
  try{
    const next={site,id:randomUUID()}
    const env=buddyEnv(next,process.env,dir)
    const [exe,...cli]=command
    const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'hig-login-'))
    const child=spawn(exe,[...cli,'--acp','--tools','','--strict-mcp-config','--permission-mode','dontAsk'],
      {shell:false,windowsHide:true,cwd,env,stdio:['pipe','pipe','ignore']})
    child.once('close',()=>fs.rm(cwd,{recursive:true,force:true,maxRetries:2},()=>{}))
    await acpLogin(child,site)
    // Publish only after the CLI saved the new login. A cancelled flow
    // leaves the previously active profile intact.
    if(!fs.existsSync(env.CODEBUDDY_AUTH_FILE_PATH))throw Error('腾讯 CLI 未保存独立登录，已保留原账号。')
    const tmp=marker(dir)+'.tmp'
    fs.writeFileSync(tmp,JSON.stringify(next),{mode:0o600})
    fs.renameSync(tmp,marker(dir))
  }finally{
    pending=false
    try{fs.unlinkSync(lock)}catch{}
  }
}
