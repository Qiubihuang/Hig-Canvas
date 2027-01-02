const extensions={image:/\.(png|jpe?g|webp|gif|avif)$/i,video:/\.(mp4|mov|webm|mkv|m4v)$/i,audio:/\.(wav|mp3|flac|aac|m4a|ogg)$/i}
export const kindOf=name=>Object.keys(extensions).find(k=>extensions[k].test(name))
const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[\s_.-]/g,'')
export function matchFiles(nodes,files){
  const guesses=nodes.map(n=>{
    const same=files.filter(f=>f.kind===n.kind)
    const ids=same.filter(f=>n.resource&&f.name.includes(n.resource))
    const hits=ids.length?ids:same.filter(f=>norm(f.name.replace(/\.[^.]+$/,''))===norm(n.title))
    return hits.length===1?hits[0]:null
  })
  return guesses.map(f=>f&&guesses.filter(g=>g===f).length===1?f:null)
}
export function convert(d){
  if(d?.format!=='dreamina-octo-canvas'||d.formatVersion!==4||!/^[-\w]{1,100}$/.test(d.source?.projectId||''))throw Error('需要即梦画布 v4 复制数据')
  const objects=new Map(d.objects.map(o=>[o.sourceObjectId,o]))
  if(objects.size!==d.objects.length||objects.size>1000)throw Error('节点重复或过多')
  const nodes=[]
  for(const o of objects.values()){
    if(o.kind==='group')continue
    if(!Object.hasOwn(extensions,o.kind))throw Error('暂不支持节点类型 '+o.kind)
    const f=o.fields,key=o.sourceObjectId,title=f.title||key
    let {x,y}=o.relativeGeometry,parent=o.sourceParentObjectId
    const groups=[],seen=new Set()
    while(parent){
      const g=objects.get(parent)
      if(!g||g.kind!=='group'||seen.has(parent))throw Error('分组层级异常')
      seen.add(parent)
      x+=g.relativeGeometry.x;y+=g.relativeGeometry.y
      groups.unshift(g.fields.name||parent)
      parent=g.sourceParentObjectId
    }
    if(!Number.isFinite(x)||!Number.isFinite(y))throw Error('无效坐标')
    const draft=f.generationDraft
    const prompt=draft?.parts?.map(p=>p.text||'').join('').trim()||''
    const info=['即梦 '+d.source.projectId,'来源 '+(f.source||'未注明'),'资源 '+(f.resourceId||'未注明')]
    if(draft)info.push('生成草稿，未经回执核实 '+JSON.stringify(draft.contentSettings||{}))
    nodes.push({key,title,kind:o.kind,resource:f.resourceId,folder:groups.join(' / ')||'未分组',
      x:Math.round(x)+100,y:Math.round(y)+100,description:info.join('\n'),prompt,inputs:[]})
  }
  if(!nodes.length||nodes.length>500)throw Error('每批需要 1 至 500 个媒体节点')
  const index=new Map(nodes.map(n=>[n.key,n]))
  for(const edge of d.edges){
    const to=index.get(edge.targetObjectId)
    if(!to||!index.has(edge.sourceObjectId)||edge.kind!=='reference')throw Error('存在无法对应的连线，请复制完整选区')
    to.inputs.push(edge.sourceObjectId)
  }
  return nodes
}
export async function digest(bytes){
  const hash=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')
}
export async function batchKey(nodes,hashes){
  const rows=nodes.map((n,i)=>[n.key,n.title,n.folder,n.x,n.y,n.description,n.prompt,[...n.inputs].sort(),hashes[i]])
  rows.sort((a,b)=>a[0]<b[0]?-1:1)
  return (hashes.length?'media-':'structure-')+await digest(new TextEncoder().encode(JSON.stringify(rows)))
}
