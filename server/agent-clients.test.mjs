import test from 'node:test'
import assert from 'node:assert/strict'
import {cliFailure,withAuthRetry} from './src/agentClients.js'

test('CodeBuddy stdout errors can have a successful process exit',()=>{
  const error=cliFailure('workbuddy',0,'401 Authentication required. Please use /login (private details)','')
  assert.match(error.message,/重新登录/)
  assert.doesNotMatch(error.message,/private details/)
  assert.match(cliFailure('workbuddy',0,'429 quota exceeded','').message,/额度/)
  assert.equal(cliFailure('workbuddy',0,'{"reply":"401 Authentication required"}',''),undefined)
  assert.equal(cliFailure('codex',0,'HIG_OK','login warning'),undefined)
  assert.match(cliFailure('trae',1,'','login_blocked').message,/会员/)
})

test('one fresh CLI attempt on explicit WorkBuddy 401 only',async()=>{
  const auth=cliFailure('workbuddy',0,'401 Authentication required. Please use /login','')
  let calls=0
  assert.equal(await withAuthRetry(()=>{if(++calls===1)throw auth;return 'ok'}),'ok')
  assert.equal(calls,2)
  calls=0
  await assert.rejects(withAuthRetry(()=>{calls++;throw auth}),/重新登录/)
  assert.equal(calls,2)
  for(const failure of [cliFailure('workbuddy',1,'','timeout'),cliFailure('workbuddy',0,'429 quota',''),cliFailure('codex',1,'401 Authentication required','')]){
    calls=0
    await assert.rejects(withAuthRetry(()=>{calls++;throw failure}))
    assert.equal(calls,1)
  }
})

import {clientEnv,hasSiteMismatch} from './src/agentClients.js'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {PassThrough} from 'node:stream'
import {EventEmitter} from 'node:events'
import {buddyProfile,buddyEnv,acpLogin,loginBuddy,loginPending} from './src/buddyAuth.js'
import {createBuddyWorker,waitForBuddyRestore} from './src/buddySession.js'

test('canvas login isolates subsequent WorkBuddy commands without altering the parent',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'hig-profile-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const dir=path.join(root,'profile'), base={CODEBUDDY_CONFIG_DIR:'shared'}
  assert.deepEqual(clientEnv('workbuddy',false,base,dir),base)
  assert.equal(clientEnv('workbuddy',true,base,dir).CODEBUDDY_CONFIG_DIR,dir)
  assert.equal(clientEnv('workbuddy',false,base,dir).CODEBUDDY_CONFIG_DIR,dir)
  assert.deepEqual(clientEnv('codex',false,base,dir),base)
  assert.equal(base.CODEBUDDY_CONFIG_DIR,'shared')
  fs.writeFileSync(path.join(dir,'hig-chat-one__id.log'),'session site mismatch')
  assert.equal(hasSiteMismatch(root,'hig-chat-two'),false)
  assert.equal(hasSiteMismatch(root,'hig-chat-one'),true)
  const failure=cliFailure('workbuddy',0,'401 Authentication required','private session site mismatch')
  assert.equal(failure.retryAuth,false)
  assert.match(failure.message,/腾讯拒绝续期/)
  assert.doesNotMatch(failure.message,/站点与会话不一致/)
  assert.doesNotMatch(failure.message,/private/)
})

test('each login selects its own CLI auth file and scrubs inherited account overrides',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hig-independent-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  assert.equal(buddyProfile(dir),null)
  const marker=path.join(dir,'canvas-login.json')
  fs.writeFileSync(marker,'bad')
  assert.equal(buddyProfile(dir).id,'invalid')
  const account={site:'cn',id:'1a234567-2345-4321-a123-123456789abc'}
  fs.writeFileSync(marker,JSON.stringify(account))
  assert.deepEqual(buddyProfile(dir),account)
  const base={PATH:'test',CODEBUDDY_AUTH_TOKEN:'hidden',CODEBUDDY_API_KEY:'hidden',CODEBUDDY_AUTH_FILE_PATH:'shared',CODEBUDDY_BASE_URL:'other'}
  const env=buddyEnv(buddyProfile(dir),base,dir)
  assert.equal(env.CODEBUDDY_CONFIG_DIR,dir)
  assert.equal(env.CODEBUDDY_AUTH_FILE_PATH,path.join(dir,'canvas-'+account.id+'.info'))
  assert.equal(base.CODEBUDDY_AUTH_FILE_PATH,'shared')
  assert.doesNotMatch(JSON.stringify(env),/hidden|other|shared/)
  assert.notEqual(env.CODEBUDDY_AUTH_FILE_PATH,buddyEnv({id:'catalog'},base,dir).CODEBUDDY_AUTH_FILE_PATH)
})

function mockCli(handle){
  const c=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),exitCode:null,killed:false})
  c.kill=()=>{c.killed=true;c.exitCode=1;c.emit('close')}
  c.send=msg=>c.stdout.write(JSON.stringify(msg)+'\n')
  c.stdin.on('data',data=>queueMicrotask(()=>handle(JSON.parse(data),c)))
  return c
}

test('login selects the requested site, refuses shared sessions, and closes timed out prompts',async()=>{
  for(const site of ['cn','global']){
    const methods=[]
    const child=mockCli(({id,method,params},c)=>{
      methods.push(method)
      if(method==='authenticate')assert.equal(params.methodId,site==='cn'?'internal':'external')
      c.send({id,result:id===1?{authMethods:[{id:'internal'},{id:'external'}]}:{}})
    })
    await acpLogin(child,site)
    assert.deepEqual(methods,['initialize','_codebuddy.ai/getUserInfo','authenticate'])
    child.kill()
  }
  const shared=mockCli(({id},c)=>{
    assert.ok(id<3)
    c.send({id,result:id===1?{authMethods:[{id:'internal'}]}:{userInfo:{}}})
  })
  await assert.rejects(acpLogin(shared,'cn'),/共享账号/)
  assert.equal(shared.killed,true)
  const waiting=mockCli(()=>{})
  await assert.rejects(acpLogin(waiting,'cn',10),/超时/)
  assert.equal(waiting.killed,true)
})

test('ACP reuses initialization only, does not mix replies, tools or reasoning between sessions',async()=>{
  let count=0,init=0,denied=0
  const child=mockCli(({id,method,params,result},c)=>{
    if(method==='initialize'){init++;return c.send({id,result:{}})}
    if(method==='session/new')return c.send({id,result:{sessionId:'turn'+(++count),models:{currentModelId:'glm'}}})
    if(!method){if(result?.outcome?.outcome==='cancelled')denied++;return}
    assert.equal(method,'session/prompt')
    assert.equal(params.prompt[0].text,'input'+count)
    c.send({id:900,method:'session/request_permission'})
    const chunk=(sessionId,sessionUpdate,text)=>c.send({method:'session/update',params:{sessionId,update:{sessionUpdate,content:{type:'text',text}}}})
    chunk('other','agent_message_chunk','wrong')
    chunk(params.sessionId,'agent_thought_chunk','hidden')
    chunk(params.sessionId,'agent_message_chunk','reply')
    chunk(params.sessionId,'agent_message_chunk',String(count))
    c.send({id,result:{stopReason:'end_turn'}})
  })
  const worker=createBuddyWorker(child,'test')
  for(const i of [1,2])assert.deepEqual(await worker.turn('input'+i,'glm'),{text:'reply'+i,model:'glm'})
  assert.deepEqual([init,count,denied],[1,2,2])
  worker.close()
})

test('ACP cancels pending work, fails closed on account errors, and hides raw diagnostics',async()=>{
  const child=mockCli(()=>{})
  const worker=createBuddyWorker(child,'test')
  const controller=new AbortController()
  const turn=worker.turn('test','','',controller.signal)
  controller.abort()
  await assert.rejects(turn,/已停止/)
  assert.ok(child.killed)
  const fail=createBuddyWorker(mockCli(({id},c)=>c.send({id,error:{code:-32000,message:'other details'}})),'test')
  await assert.rejects(fail.turn('test'),e=>/重新登录/.test(e.message)&&!e.message.includes('other details'))
  fail.close()
})

test('browser authorization is single-flight and switches the profile only after CLI persistence',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hig-buddy-login-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  // A dummy ACP CLI never contacts a provider and writes only an empty fixture.
  const command=[process.execPath,'-e',`
    require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
      const {id}=JSON.parse(line)
      if(id===3 && process.argv[1]==='persist')require('node:fs').writeFileSync(process.env.CODEBUDDY_AUTH_FILE_PATH,'fixture')
      const result=id===1?{authMethods:[{id:'internal'},{id:'external'}]}:{}
      console.log(JSON.stringify({id,result}))
    })`,'--']
  const login=loginBuddy([...command,'persist'],'cn',dir)
  assert.equal(loginPending(dir),true)
  await assert.rejects(loginBuddy(command,'cn',dir),/授权页/)
  await login
  const profile=buddyProfile(dir)
  assert.equal(profile.site,'cn')
  assert.equal(loginPending(dir),false)
  await assert.rejects(loginBuddy([...command,'cancel'],'global',dir),/未保存独立登录/)
  await assert.rejects(loginBuddy(command,'invalid',dir),/有效站点/)
  assert.deepEqual(buddyProfile(dir),profile)
  assert.equal(loginPending(dir),false)
})

test('ACP permits reconnect only for a worker lost before a prompt write',async()=>{
  for(const stage of ['session/new','session/prompt']){
    let prompts=0
    const child=mockCli(({method,id},c)=>{
      if(method==='session/prompt')prompts++
      if(method===stage)return c.kill()
      c.send({id,result:{sessionId:'isolated'}})
    })
    const worker=createBuddyWorker(child,'test')
    await assert.rejects(worker.turn('test'),e=>e.disconnected&&!!e.beforePrompt===(prompts===0))
    assert.equal(worker.closed,true)
  }
})

test('session model mismatch stops before sending and releases a closable session',async()=>{
  const methods=[]
  const child=mockCli(({method,id},c)=>{
    methods.push(method)
    if(method==='initialize')c.send({id,result:{agentCapabilities:{sessionCapabilities:{close:{}}}}})
    if(method==='session/new')c.send({id,result:{sessionId:'isolated',models:{currentModelId:'other'}}})
  })
  const worker=createBuddyWorker(child,'test')
  await assert.rejects(worker.turn('test','glm'),/指定模型/)
  assert.deepEqual(methods,['initialize','session/new','session/close'])
  worker.close()
})

test('only cold startup waits for CLI rotation and honours cancellation',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hig-buddy-restore-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const file=path.join(dir,'fixture')
  fs.writeFileSync(file,'')
  assert.equal(waitForBuddyRestore(file),undefined)
  const restore=waitForBuddyRestore(file,Date.now()+60000)
  await assert.rejects(restore(AbortSignal.abort()),/abort/i)
  fs.utimesSync(file,new Date(),new Date(Date.now()+5000))
  await restore()
})
