import fs from 'node:fs'
import path from 'node:path'
import {checkRoot,projectPath,verifyFile} from './filmStorage.js'
import {fingerprint} from './mediaReuse.js'

// Only durable locations can become dependencies. Never adopt a render cache,
// a compatibility junction, an old delivery or an arbitrary file in the project.
const inputs=/^(refs?|references?|originals?|plates?|参考图?|原件|底图)$/i
const skip=/^(?:\.|~|(?:cache|temp|tmp|node_modules|__pycache__|proxy|proxies|preview|previews|缓存|临时|外部编辑)$)/i
const format=file=>path.extname(file).toLowerCase().replace(/^\.jpeg$/,'.jpg')
export async function reusableFile(lib,cat,hash,ext,bytes){
  const project=checkRoot(lib)
  const registered=(cat.byHash.get(hash)||[]).find(r=>format(r.file)===format('x'+ext))
  if(registered){
    await verifyFile(projectPath(lib.root,registered.file),hash)
    return registered.file
  }
  const claimed=new Set([...cat.byId.values()].flatMap(r=>[r.file,...(r.copies||[]).map(c=>c.file)]))
  const roots=project.numbering==='compact'?['01_素材库','03_镜头制作','02_三维预演']:['03_素材库','05_镜头制作','04_三维预演']
  for(const base of roots){
    const dirs=[base]
    for(const dir of dirs){
      const folder=projectPath(lib.root,dir,true)
      if(!fs.existsSync(folder))continue
      const list=await fs.promises.readdir(folder,{withFileTypes:true})
      const eligible=base===roots[0]||dir.split('/').some(s=>inputs.test(s))
      for(const entry of list.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){
        if(skip.test(entry.name)||entry.isSymbolicLink())continue
        const rel=dir+'/'+entry.name
        if(entry.isDirectory()){dirs.push(rel);continue}
        if(!eligible||!entry.isFile()||claimed.has(rel)||format(rel)!==format('x'+ext))continue
        const file=path.join(folder,entry.name)
        const stat=await fs.promises.lstat(file).catch(err=>{if(err.code!=='ENOENT')throw err})
        if(!stat?.isFile()||stat.size!==bytes)continue
        if(await fingerprint(projectPath(lib.root,rel))!==hash)continue
        await verifyFile(projectPath(lib.root,rel),hash)
        return rel
      }
    }
  }
}
