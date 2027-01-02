import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import runtime from '../platform.cjs'

const url='http://127.0.0.1:3196/'
test('Windows keeps the native npm, hf and browser launch commands',()=>{
  const win=runtime.platformFor('win32')
  assert.deepEqual(win.npm,['cmd.exe','/d','/c','npm.cmd'])
  assert.equal(win.hf,'hf.exe')
  assert.equal(win.vendor,'tools/node_modules/@higgsfield/cli/vendor/hf.exe')
  const [ps,...args]=win.browser(url)
  assert.match(ps,/\\WindowsPowerShell\\v1\.0\\powershell\.exe$/)
  assert.deepEqual(args,['-NoProfile','-NonInteractive','-Command',
    "$ErrorActionPreference='Stop'; Start-Process -FilePath '"+url+"'"])
})

test('macOS uses native commands and the Unix vendor binary',()=>{
  const mac=runtime.platformFor('darwin')
  assert.deepEqual(mac.npm,['npm'])
  assert.equal(mac.hf,'hf')
  assert.equal(mac.vendor,'tools/node_modules/@higgsfield/cli/vendor/hf')
  assert.deepEqual(mac.browser(url),['/usr/bin/open',url])
})

test('Finder launchers have Unix line endings and resolve their own directory',()=>{
  const root=new URL('../',import.meta.url)
  const scripts=readdirSync(root).filter(name=>name.endsWith('.command'))
  assert.ok(scripts.includes('启动画布.command'))
  for(const file of [...scripts,'mac-env.sh']){
    const body=readFileSync(new URL(file,root),'utf8')
    assert.ok(!body.includes('\r'),file)
    if(file.endsWith('.command'))assert.ok(body.startsWith('#!/bin/bash\nset -e\nsource "$(dirname "$0")/mac-env.sh"\n'),file)
  }
})
