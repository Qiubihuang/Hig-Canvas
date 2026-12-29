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
  assert.match(failure.message,/站点/)
  assert.doesNotMatch(failure.message,/private/)
})
