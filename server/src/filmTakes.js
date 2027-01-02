// A working take can move forward without changing a signed-off file, a pinned
// input, a test canvas or a node which has since switched to another take.
export function followEdit(project,urls,take,kind){
  const changes=[]
  for(const page of project.canvases){
    if(page.testOnly)continue
    for(const node of page.nodes){
      const from=kind==='audio'?node.audioData?.url||node.mediaUrl:node.mediaUrl
      if(node.kind!==kind||!urls.has(from)||from===take.url||node.lockedContent||['queued','running'].includes(node.status))continue
      const versions=[...(node.versions||[])]
      if(!versions.some(v=>v.url===from))versions.push({url:from,duration:node.duration,resolution:node.resolution})
      if(!versions.some(v=>v.url===take.url))versions.push(take)
      const patch={versions,mediaUrl:take.url,cloudImport:undefined,lastFrameUrl:undefined}
      if(take.resolution)patch.resolution=take.resolution
      if(take.duration)patch.duration=take.duration
      if(node.audioData)patch.audioData={...node.audioData,url:take.url,duration:take.duration??node.audioData.duration,
        trimStart:0,trimEnd:take.duration??node.audioData.duration,peaks:[]}
      Object.assign(node,patch)
      changes.push({canvasId:page.id,nodeId:node.id,from})
    }
  }
  return changes
}
