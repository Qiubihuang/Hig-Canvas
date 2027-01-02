import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {backup,checkBackup,destination,restoreBackup} from '../server/src/storageBackup.js'
import {atomicWrite} from '../server/src/studioState.js'

const root=path.resolve(process.env.HIG_DATA_DIR||fileURLToPath(new URL('../server/data/',import.meta.url)))
const [mode,arg,id,customRepo]=process.argv.slice(2)
const repo=customRepo&&mode==='restore'?path.resolve(customRepo):destination(root)
try{
  let result
  if(mode==='backup'||mode==='enable'){
    result=backup(root,repo)
    if(mode==='enable')atomicWrite(path.join(root,'backup-settings.json'),JSON.stringify({daily:true}))
  }else if(mode==='verify')result=checkBackup(repo,arg)
  else if(mode==='restore'&&arg)result=restoreBackup(repo,path.resolve(arg),id==='latest'?undefined:id)
  else throw Error('请选择 backup、enable、verify 或 restore 新目录 [编号] [备份目录]')
  console.log(JSON.stringify({repo,...result}))
}catch(e){console.error(e.message);process.exitCode=1}
