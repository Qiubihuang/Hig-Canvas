import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'
import path from 'node:path'

const cwd=fileURLToPath(new URL('../',import.meta.url))
const port='33967'
const base='http://127.0.0.1:'+port
const child=spawn(process.execPath,['server/src/index.js'],{
  cwd,stdio:'inherit',env:{...process.env,PORT:port}
})
const request=route=>fetch(base+route,{signal:AbortSignal.timeout(3000),redirect:'error'})
try{
  let health
  for(let i=0;i<80;i++){
    assert.equal(child.exitCode,null,'server exited early')
    try{health=await request('/api/health');break}
    catch{await sleep(250)}
  }
  assert.ok(health?.ok,'health check failed')
  assert.equal(path.relative(cwd,(await health.json()).studioRoot),'')
  assert.ok((await request('/api/projects/home')).ok)
  const page=await request('/')
  assert.ok(page.ok)
  assert.match(await page.text(),/id="root"/)
  console.log('Canvas startup, project home and web UI passed')
}finally{
  if(child.exitCode===null)child.kill()
}
