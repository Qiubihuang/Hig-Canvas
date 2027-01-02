// Only check isolated local data. No app startup, external tools or cloud requests.
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {restoreBackup,destination} from '../server/src/storageBackup.js'
import {readState} from '../server/src/studioState.js'
import {storageReport} from '../server/src/storageRoutes.js'
import {AssetStore} from '../server/src/assetStore.js'

const root=path.resolve(process.env.HIG_DATA_DIR||fileURLToPath(new URL('../server/data/',import.meta.url)))
const testBase=path.join(root,'recovery-drills')
fs.mkdirSync(testBase,{recursive:true})
assert.equal(path.relative(testBase,fs.realpathSync.native(testBase)),'')
const temp=fs.mkdtempSync(path.join(testBase,'drill-'))
const out=path.join(temp,'data')
let complete=false
try{
  const restored=restoreBackup(destination(root),out,process.argv[2])
  const expected=readState(out)
  delete process.env.SAMPLE_VIDEO_DIR
  const store=new AssetStore(out,{indexed:true})
  try{
    const report=await storageReport(store,'verify')
    assert.equal(report.errorCount,0)
    assert.equal(store.vault.sql.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
    const aliases=store.vault.sql.prepare('SELECT name FROM aliases').all()
    for(const {name} of aliases){
      const file=store.vault.resolve(name)
      assert.ok(file.startsWith(path.join(out,'media')+path.sep))
    }
    assert.deepEqual(store.db.project,expected.project)
    assert.deepEqual(store.db.otherProjects,expected.otherProjects)
    console.log(JSON.stringify({restored,objects:report.checked,projects:report.projects,addresses:aliases.length,errors:report.errors,links:store.vault.scopes().links.length}))
    complete=true
  }finally{store.vault.close()}
}finally{
  if(complete&&path.dirname(temp)===testBase&&path.basename(temp).startsWith('drill-')&&!path.relative(temp,fs.realpathSync.native(temp)))fs.rmSync(temp,{recursive:true,force:true})
}
