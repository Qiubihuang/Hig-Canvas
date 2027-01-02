import type {CanvasNode,NodeGroup} from './types/canvas'
import {getAllowedContextTypes} from './data/presets'
import type {NodeKind} from './types/canvas'

export function downstreamInputs(nodes:CanvasNode[],kind:NodeKind){
  return nodes.filter(n=>n.material
    ? kind==='video'||(kind==='image'&&n.material.key!=='rhythm')
    : getAllowedContextTypes(n.kind,'downstream').has(kind))
}

// Keep slightly offset cards on the same row, independently of selection order.
export function readingOrder(nodes:CanvasNode[]){
  const ordered:CanvasNode[]=[]
  let row:CanvasNode[]=[]
  let bottom=-Infinity
  const flush=()=>ordered.push(...row.sort((a,b)=>a.x-b.x||a.y-b.y))
  for(const n of [...nodes].sort((a,b)=>a.y-b.y||a.x-b.x)){
    if(n.y>=bottom){flush();row=[];bottom=n.y+n.height/2}
    row.push(n)
    bottom=Math.min(bottom,n.y+n.height/2)
  }
  flush()
  return ordered
}

// The backdrop participates in a multi-selection only when the entire group is selected.
export function groupDragIds(members:CanvasNode[], selected:Set<string>, selection:string[]) {
  return members.every(n=>selected.has(n.id)) ? selection : members.map(n=>n.id)
}

export function exactGroup(groups:NodeGroup[],ids:string[]){
  if(ids.length<2)return
  const selected=new Set(ids)
  return groups.find(g=>g.nodeIds.length===selected.size&&g.nodeIds.every(id=>selected.has(id)))
}
// Node y includes the 24px title above the media card.
export const groupPadding = [36, 66 - 24, 36, 36]
export function groupBox(nodes:CanvasNode[],group?:NodeGroup){
  const [left,top,right,bottom]=group ? group.padding ?? groupPadding : [54,32,54,34]
  const x=Math.min(...nodes.map(n=>n.x))-left
  const y=Math.min(...nodes.map(n=>n.y))-top
  const width=Math.max(...nodes.map(n=>n.x+n.width))+right-x
  const height=Math.max(...nodes.map(n=>n.y+n.height+24))+bottom-y
  return {x,y,width:group?.collapsed?360:width,height:group?.collapsed?100:height}
}
export function regroup(nodes:CanvasNode[],groups:NodeGroup[],drop:Set<string>,add?:NodeGroup){
  const next=groups.map(g=>({...g,nodeIds:g.nodeIds.filter(id=>!drop.has(id))})).filter(g=>g.nodeIds.length>1)
  if(add)next.push(add)
  const owner=new Map(next.flatMap(g=>g.nodeIds.map(id=>[id,g.id] as const)))
  return {groups:next,nodes:nodes.map(n=>{
    const groupId=owner.get(n.id)
    return n.groupId===groupId||(!groupId&&!n.groupId)?n:{...n,groupId:groupId??null}
  })}
}

export function arrangeMembers(nodes:CanvasNode[],layout:'grid'|'row'|'column',group?:NodeGroup){
  const pos=new Map<string,{x:number,y:number}>()
  const cols=layout==='row'?nodes.length:layout==='column'?1:Math.ceil(Math.sqrt(nodes.length))
  const widths=Array(cols).fill(0)
  nodes.forEach((n,i)=>{widths[i%cols]=Math.max(widths[i%cols],n.width)})
  const [padX,padY]=group?.padding??groupPadding
  const left=Math.min(...nodes.map(n=>n.x))-padX+groupPadding[0]
  let y=Math.min(...nodes.map(n=>n.y))-padY+groupPadding[1]
  for(let i=0;i<nodes.length;i+=cols){
    let x=left
    const row=nodes.slice(i,i+cols)
    row.forEach((n,j)=>{pos.set(n.id,{x,y});x+=widths[j]+36})
    y+=Math.max(...row.map(n=>n.height))+24+36
  }
  return pos
}
