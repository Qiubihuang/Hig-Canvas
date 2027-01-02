import fs from 'node:fs'
import path from 'node:path'

// One digit per level. Existing objects never have to move when a bucket fills.
// Counts only influence the placement of new names, never resolution of old names.
const counts=new Map()
export const bucketLimit=2048
export function bucketFile(root,key,name,{write=false,flat=false,legacy=true}={}){
  if(!/^[0-9a-f]{4}/i.test(key)||!name||/[/\\:\0]/.test(name)||name==='.'||name==='..')throw Error('存储名称无效')
  const prefix=key.slice(0,4).toLowerCase()
  let dir=path.join(root,prefix[0])
  const first=path.join(dir,name)
  if(fs.existsSync(first))return first
  if(legacy){
    const deep=path.join(root,key.slice(0,2),key.slice(2,4),name)
    if(fs.existsSync(deep))return deep
    if(flat&&fs.existsSync(path.join(root,name)))return path.join(root,name)
  }
  for(let depth=1;depth<4;depth++){
    const child=path.join(dir,prefix[depth])
    if(fs.existsSync(child)){
      dir=child
      const file=path.join(dir,name)
      if(fs.existsSync(file))return file
      continue
    }
    if(!write)break
    if(!counts.has(dir)){
      let count=0
      if(fs.existsSync(dir))for(const f of fs.readdirSync(dir,{withFileTypes:true}))if(f.isFile())count++
      counts.set(dir,count)
    }
    if(counts.get(dir)<bucketLimit){
      counts.set(dir,counts.get(dir)+1)
      break
    }
    dir=child
  }
  return path.join(dir,name)
}
export function mediaFile(dir,hash,ext,write=false){
  if(!/^[a-f0-9]{64}$/.test(hash)||!/^\.[a-z0-9]{1,10}$/.test(ext))throw Error('无效媒体标识')
  return bucketFile(path.join(dir,'managed'),hash,hash+ext,{write})
}
