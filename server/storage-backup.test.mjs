import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {AssetStore} from './src/assetStore.js'
import {backup,checkBackup,restoreBackup} from './src/storageBackup.js'
import {bucketFile,bucketLimit} from './src/storageLayout.js'
import {readState} from './src/studioState.js'
import {storageReport} from './src/storageRoutes.js'

function setup(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hig-recovery-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  return dir
}
test('a full bucket keeps its existing URLs and uses the next digit only for new files',t=>{
  const root=setup(t)
  const original=bucketFile(root,'ab10','original.png',{write:true})
  fs.mkdirSync(path.dirname(original))
  fs.writeFileSync(original,'ok')
  for(let i=1;i<bucketLimit;i++)bucketFile(root,'ab10',i+'.png',{write:true})
  const next=bucketFile(root,'ab10','new.png',{write:true})
  assert.equal(path.relative(root,next),path.join('a','b','new.png'))
  fs.mkdirSync(path.dirname(next))
  fs.writeFileSync(next,'new')
  assert.equal(bucketFile(root,'ab10','original.png'),original)
  assert.equal(bucketFile(root,'ab10','new.png'),next)
  const old=path.join(root,'ab','10','v1')
  fs.mkdirSync(path.dirname(old),{recursive:true})
  fs.writeFileSync(old,'legacy')
  assert.equal(bucketFile(root,'ab10','v1'),old)
})
test('independent backups reuse content, restore old revisions and detect damaged copies',async t=>{
  const dir=setup(t),root=path.join(dir,'source'),repo=path.join(dir,'backup')
  const s=new AssetStore(root,{indexed:true})
  const file=path.join(s.mediaDir,'file.png')
  fs.writeFileSync(file,'original pixels')
  await s.vault.adopt(file)
  s.commitProject(s.emptyProject('演练'))
  s.addAsset({name:'原图',url:'/media/file.png',source:'upload',type:'image'})
  const first=backup(root,repo)
  assert.equal(first.files,checkBackup(repo).files)
  // Pick from the first snapshot before other revisions add unrelated objects.
  const objects=path.join(repo,'objects')
  const any=fs.readdirSync(objects,{recursive:true}).find(r=>r.endsWith('.bin'))
  assert.ok(any)
  assert.equal(backup(root,repo).added,0)
  s.db.project.projectName='新版'
  s.save()
  const second=backup(root,repo)
  assert.ok(second.added<second.files)
  s.vault.close()
  const restored=path.join(dir,'restored')
  restoreBackup(repo,restored,first.id)
  assert.throws(()=>restoreBackup(repo,restored),/不存在/)
  const v=new AssetStore(restored)
  try{
    assert.equal(v.db.project.projectName,'演练')
    assert.equal(fs.readFileSync(v.resolveMediaPath('/media/file.png'),'utf8'),'original pixels')
    assert.equal((await storageReport(v,'verify')).errorCount,0)
    assert.equal(readState(root).project.projectName,'新版')
  }finally{v.vault.close()}
  fs.writeFileSync(path.join(objects,any),'broken')
  assert.throws(()=>checkBackup(repo,first.id),/校验失败/)
  assert.throws(()=>restoreBackup(repo,path.join(dir,'broken'),first.id),/不符|校验失败/)
  assert.equal(fs.existsSync(path.join(dir,'broken')),false)
})
