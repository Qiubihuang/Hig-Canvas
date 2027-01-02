import fs from 'node:fs/promises'
import path from 'node:path'

const [action,id]=process.argv.slice(2)
const root='http://127.0.0.1:3196'
try{
  if(!action)throw Error('用法：node tools/archive-film.mjs <manifest.json> 或 --list [projectId]')
  const info=await fetch(root+'/api/health',{redirect:'error'}).then(r=>r.json())
  if(info.service!=='Qiyu Studio Server')throw Error('3196 端口不是 Hig 服务')
  const list=action==='--list'
  const args=list?{projectId:id}:JSON.parse((await fs.readFile(action,'utf8')).replace(/^\uFEFF/,''))
  if(!list){
    for(const asset of args.assets||[])for(const version of asset.versions||[]){
      const file=version.path
      if(typeof file==='string'&&!path.isAbsolute(file))version.path=path.resolve(path.dirname(action),file)
    }
  }
  const name=list?'hig_list_productions':'hig_archive_project'
  const reply=await fetch(root+'/api/mcp/endpoint',{method:'POST',redirect:'error',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})}).then(r=>r.json())
  if(reply.error)throw Error(reply.error.message)
  console.log(JSON.stringify(JSON.parse(reply.result.content[0].text),null,2))
}catch(error){
  console.error(error.cause?.code==='ECONNREFUSED'?'请先启动 Hig 画布服务':error.message)
  process.exitCode=1
}
