import {spawn} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createInterface} from 'node:readline'
import {setTimeout as wait} from 'node:timers/promises'
import {buddyProfile,loginPending} from './buddyAuth.js'

// Never propagate an ACP server's raw error or stderr to the UI or check file.
function rpcError(error){
  const message=String(error?.message||'')
  if(error?.code===-32000||/\b401\b|authentication required|not logged in|please (?:log in|use \/login)|请.*登录/i.test(message)){
    return Error('腾讯未接受当前授权，请在助手设置中重新登录 WorkBuddy。')
  }
  if(/429|quota|额度/i.test(message))return Error('请检查腾讯账号额度。')
  if(/invalid model|model not found|unsupported model|模型不可用/i.test(message))return Error('请更换 WorkBuddy 模型。')
  return Error('WorkBuddy 会话出错，请检查网络和腾讯 CLI 版本后重试。')
}

// One worker owns the CLI refresh timer. Each call gets a fresh ACP session
// and only sees the history explicitly provided by the canvas.
export function createBuddyWorker(child,cwd,restore){
  let current,seq=0,sessionId,reply='',closed=false,ready=false,canCloseSession=false
  const lines=createInterface({input:child.stdout})
  function close(reason=Error('WorkBuddy 进程已退出，请重试。')){
    if(closed)return
    closed=true
    lines.close()
    current?.reject(reason)
    current=null
    if(child.exitCode===null&&!child.killed)child.kill()
  }
  function send(payload){child.stdin.write(JSON.stringify({jsonrpc:'2.0',...payload})+'\n')}
  function rpc(method,params){
    return new Promise((resolve,reject)=>{
      if(closed)return reject(Error('WorkBuddy 进程已退出，请重试。'))
      current={id:++seq,resolve,reject}
      send({id:seq,method,params})
    })
  }
  function disconnected(){
    const reason=Error('WorkBuddy 进程已退出，请重试。')
    reason.disconnected=true
    close(reason)
  }
  child.once('error',disconnected)
  child.once('close',disconnected)
  child.stdin.on('error',disconnected)
  lines.on('line',line=>{
    if(closed)return
    let msg
    try{msg=JSON.parse(line)}catch{return}
    if(msg?.method){
      if(msg.id!=null){
        // The canvas never grants tools, filesystem or terminal access.
        if(msg.method==='session/request_permission')send({id:msg.id,result:{outcome:{outcome:'cancelled'}}})
        else send({id:msg.id,error:{code:-32601,message:'Unsupported client method'}})
      }else if(msg.method==='session/update'&&sessionId&&msg.params?.sessionId===sessionId){
        const update=msg.params.update
        if(update?.sessionUpdate==='agent_message_chunk'&&update.content?.type==='text'){
          reply+=update.content.text
          if(reply.length>2000000)close(Error('WorkBuddy 回复过长，请缩短任务。'))
        }
      }
      return
    }
    if(!current||msg?.id!==current.id)return
    const call=current
    current=null
    if(msg.error||!msg.result)call.reject(rpcError(msg.error))
    else call.resolve(msg.result)
  })
  return {
    close,get closed(){return closed},
    async turn(input,model,effort,signal){
      signal?.throwIfAborted()
      const abort=()=>close(Error('已停止 WorkBuddy 对话。'))
      const timer=setTimeout(()=>close(Error('WorkBuddy 响应超时，请检查网络。')),180000)
      signal?.addEventListener('abort',abort,{once:true})
      let submitted=false
      try{
        if(!ready){
          const init=await rpc('initialize',{protocolVersion:1,clientCapabilities:{},clientInfo:{name:'hig-canvas',version:'2.1.0'}})
          canCloseSession=!!init.agentCapabilities?.sessionCapabilities?.close
          // The CLI can acknowledge initialize before the login restored on
          // disk has finished rotating. Check only the timestamp, never bytes.
          if(restore)await restore(signal)
          ready=true
        }
        const session=await rpc('session/new',{cwd,mcpServers:[]})
        if(!session.sessionId)throw Error('腾讯 CLI 未创建会话，请更新后重试。')
        sessionId=session.sessionId
        const option=id=>session.configOptions?.find(c=>c.id===id)?.currentValue
        const actual=session.models?.currentModelId||option('model')
        if(model&&actual&&actual!==model)throw Error('WorkBuddy 未选中指定模型，请检查模型权限。')
        if(effort&&option('thought_level')&&effort!==option('thought_level'))throw Error('WorkBuddy 未应用所选思考强度，请重新选择。')
        submitted=true
        const result=await rpc('session/prompt',{sessionId,prompt:[{type:'text',text:input}]})
        if(result.stopReason!=='end_turn'||!reply.trim())throw Error('WorkBuddy 未返回完整回复，请检查模型和网络。')
        return {text:reply.trim(),model:actual||model}
      }catch(error){
        if(error.disconnected&&!submitted)error.beforePrompt=true
        throw error
      }finally{
        clearTimeout(timer)
        signal?.removeEventListener('abort',abort)
        if(canCloseSession&&sessionId&&!closed)send({id:++seq,method:'session/close',params:{sessionId}})
        sessionId=null
        reply=''
      }
    }
  }
}

let active,queue=Promise.resolve(),persistent=false
export function enableBuddyReuse(){
  persistent=true
  process.once('exit',()=>stopBuddy())
}
export function stopBuddy(){
  active?.worker.close()
  active=undefined
}
export function buddyBusy(){return !!active?.busy}

export function waitForBuddyRestore(file,now=Date.now()){
  const modified=()=>fs.statSync(file,{throwIfNoEntry:false})?.mtimeMs
  const before=modified()
  if(!before||now-before<30000)return
  return async signal=>{
    // A refresh failure can coexist with a valid access session. Always let
    // the CLI decide once the bounded startup window has elapsed.
    for(let i=0;i<20&&modified()===before;i++)await wait(200,undefined,{signal})
  }
}

export function runBuddy(command,env,profile,input,model,effort,signal){
  async function attempt(){
    signal?.throwIfAborted()
    if(loginPending())throw Error('请先完成浏览器中的腾讯授权。')
    if(buddyProfile()?.id!==profile.id)throw Error('腾讯账号已变更，请确认后重新发送。')
    const key=JSON.stringify([profile.id,model,effort,command])
    if(active?.key!==key||active.worker.closed){
      stopBuddy()
      const restore=waitForBuddyRestore(env.CODEBUDDY_AUTH_FILE_PATH)
      const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'hig-chat-'))
      const [exe,...args]=command
      if(model)args.push('--model',model)
      if(effort)args.push('--effort',effort)
      const child=spawn(exe,[...args,'--acp','--tools','','--strict-mcp-config','--permission-mode','dontAsk','--no-session-persistence'],
        {cwd,env,shell:false,windowsHide:true,stdio:['pipe','pipe','ignore']})
      child.once('close',()=>fs.rm(cwd,{recursive:true,force:true,maxRetries:2},()=>{}))
      active={key,worker:createBuddyWorker(child,cwd,restore),busy:false}
    }
    const instance=active
    instance.busy=true
    try{
      return await instance.worker.turn(input,model,effort,signal)
    }catch(error){
      instance.worker.close()
      throw error
    }finally{
      instance.busy=false
      if(!persistent)stopBuddy()
    }
  }
  // An idle child may have exited while the server was asleep. Reconnect
  // only before the first prompt write, never replay an accepted request.
  const run=queue.then(attempt).catch(error=>{
    if(error.beforePrompt&&!signal?.aborted)return attempt()
    throw error
  })
  queue=run.catch(()=>{})
  return run
}
