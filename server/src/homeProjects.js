// Only send card metadata; never transfer complete graphs or prompts to the homepage.
export function homeProjects(store,query=''){
  const terms=String(query).trim().toLowerCase().split(/\s+/).filter(Boolean)
  return [store.db.project||{},...(store.db.otherProjects||[])].map((p,i)=>{
    const name=p.projectName||'未命名项目'
    const pages=p.canvases?.length?p.canvases:[{id:'canvas-1',name:'画布 1',nodes:p.nodes}]
    return {
      id:i?p.projectId:store.currentProjectId(),name,updatedAt:p.updatedAt,activeCanvasId:p.activeCanvasId||pages[0].id,
      pages:pages.map(c=>{
        const nodes=c.nodes||[]
        const text=terms.length?[name,c.name,...nodes.map(n=>[n.title,n.prompt].join(' '))].join(' ').toLowerCase():''
        const cover=nodes.find(n=>n.kind==='image'&&n.mediaUrl)?.mediaUrl ||
          nodes.find(n=>n.lastFrameUrl)?.lastFrameUrl || nodes.find(n=>n.kind==='video'&&n.mediaUrl)?.mediaUrl
        return {id:c.id,name:c.name,count:nodes.length,cover:cover?.startsWith('/')?cover:undefined,
          match:terms.every(t=>text.includes(t))}
      })
    }
  })
}
