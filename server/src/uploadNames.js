// Multipart filename bytes may be presented as Latin-1 by the form parser.
// Decode only a lossless UTF-8 sequence. Preserve Unicode and legacy names.
export function uploadName(name){
  if(typeof name!=='string'||/[^\x00-\xff]/.test(name)||!/[^\x00-\x7f]/.test(name))return name
  const bytes=Buffer.from(name,'latin1')
  const decoded=bytes.toString('utf8')
  return Buffer.from(decoded).equals(bytes)&&!decoded.includes('\uFFFD')?decoded:name
}

export function repairUploadTitles(project,aliases){
  if(!aliases.size||!project)return
  for(const page of [project,...project.canvases||[]]){
    for(const node of page.nodes||[]){
      const names=aliases.get(node.mediaUrl||node.audioData?.url)
      if(!names)continue
      const {old,name}=names
      if(node.title===old||node.title===old.slice(0,20))node.title=name.slice(0,20)
      if(node.audioData?.name===old)node.audioData.name=name
    }
  }
}

export function repairUploadNames(db){
  const aliases=new Map()
  for(const a of db.assets||[]){
    if(a.source!=='upload'||!a.url)continue
    const old=a.name,name=uploadName(old)
    if(old===name)continue
    a.name=name
    aliases.set(a.url,{old,name})
  }
  if(aliases.size)for(const p of [db.project,...db.otherProjects||[]])repairUploadTitles(p,aliases)
  return aliases
}
