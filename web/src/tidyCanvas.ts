import type {CanvasEdge, CanvasNode, NodeGroup} from './types/canvas'
import {arrangeMembers, groupBox} from './groupLayout'

type Rect = ReturnType<typeof groupBox>
const gapX = 128
const gapY = 88 // Includes the title above the next group.
const maxGapX = 224
const maxGapY = 144

// A few pixels of vertical jitter should not change the reading order of a row.
function readingOrder(nodes: CanvasNode[]) {
  const sorted = [...nodes].sort((a,b) => a.y-b.y || a.x-b.x)
  const result: CanvasNode[] = []
  for (let i=0; i<sorted.length;) {
    const start = i++
    const tolerance = Math.min(80, sorted[start].height/2)
    while (i<sorted.length && sorted[i].y-sorted[start].y <= tolerance) i++
    result.push(...sorted.slice(start,i).sort((a,b) => a.x-b.x))
  }
  return result
}

// All offsets inside a tile are local. Only the original bounds are hints;
// no distance measured on the old canvas becomes an output gutter.
type Frame = Rect & {cards: {id:string,x:number,y:number}[]}
type Tile = {origin:Rect, width:number, height:number, frames:Frame[]}

function grid(nodes: CanvasNode[], group?: NodeGroup):Tile {
  // Use a local origin so fractional drag coordinates do not affect
  // packing decisions or accumulate rounding errors on repeated runs.
  const cards=readingOrder(nodes).map(n=>({...n,x:0,y:0}))
  const offsets=arrangeMembers(cards,'grid')
  for(const card of cards) Object.assign(card,offsets.get(card.id))
  // Reserve the expanded footprint so reopening a collapsed group is safe.
  const expanded = group && {...group,collapsed:false}
  const box = groupBox(cards,expanded && {...expanded,padding:undefined})
  const width=Math.ceil(box.width), height=Math.ceil(box.height)
  return {origin:groupBox(nodes,expanded),width,height,frames:[{
    x:0,y:0,width,height,cards:cards.map(n=>({id:n.id,x:n.x-box.x,y:n.y-box.y}))
  }]}
}

const stackHeight=(column:Tile[])=>column.reduce((h,t)=>h+t.height+gapY,-gapY)
const stackWidth=(column:Tile[])=>Math.max(...column.map(t=>t.width))
const byTop=(a:Tile,b:Tile)=>a.origin.y-b.origin.y || a.origin.x-b.origin.x

// Use the tallest stack as a ruler. A short neighboring stack can align to
// its middle row without inheriting empty cells above or below that row.
function pack(columns:Tile[][]):Tile {
  if (columns.length===1 && columns[0].length===1) return columns[0][0]
  const heights=columns.map(stackHeight)
  const height=Math.max(...heights)
  const ruler=columns[heights.indexOf(height)]
  let cursor=0
  const anchors=ruler.map(tile=>{
    const top=cursor
    cursor+=tile.height+gapY
    return top
  })
  const frames:Frame[]=[]
  let width=0
  columns.forEach((column,i)=>{
    let room=height-heights[i]
    let y=0
    const stack:Frame[]=[]
    column.forEach((tile,j)=>{
      const limit=(j ? Math.min(maxGapY-gapY,room) : room)
      const preferred=j ? y : room/2
      let best=Infinity, snap=y
      for(const anchor of anchors){
        if(anchor<y || anchor>y+limit) continue
        const score=Math.abs(anchor-preferred)
        if(score<best){best=score;snap=anchor}
      }
      // A short branch of a pipeline can leave an empty corner in the
      // bounding box. Close vertical gaps using the actual frame edges.
      if(j){
        let contact=-Infinity
        for(const a of stack) for(const b of tile.frames){
          if(a.x+a.width+gapX>b.x && b.x+b.width+gapX>a.x)
            contact=Math.max(contact,a.y+a.height-b.y)
        }
        snap=Math.max(contact+gapY,Math.min(snap,contact+maxGapY))
      }
      room-=snap-y
      y=snap
      for(const f of tile.frames) stack.push({...f,y:y+f.y})
      y+=tile.height+gapY
    })

    // Never pull a downstream stage back over its inputs. If two uneven
    // profiles would be too far apart, slide the stack vertically to meet
    // the nearest exposed edge, keeping all its internal alignments.
    const x=i ? width+gapX : 0
    let shift=i ? Infinity : 0
    for(const a of frames) for(const b of stack){
      if(x+b.x-a.x-a.width>maxGapX) continue
      if(a.y+a.height+maxGapY>=b.y && b.y+b.height+maxGapY>=a.y){
        shift=0
      }else if(Math.abs(a.y-b.y)<Math.abs(shift)){
        shift=a.y-b.y
      }
    }
    for(const f of stack) frames.push({...f,x:x+f.x,y:f.y+shift})
    width=x+stackWidth(column)
  })
  const top=Math.min(...frames.map(f=>f.y))
  for(const f of frames) f.y-=top
  const packedHeight=Math.max(...frames.map(f=>f.y+f.height))
  const tiles=columns.flat()
  const x=Math.min(...tiles.map(t=>t.origin.x))
  // Left edges of stacked pipelines always share a lane. A median of
  // branch positions could invert their order after compacting a corner.
  const y=columns[0][0].origin.y
  return {origin:{x,y,width,height:packedHeight},width,height:packedHeight,frames}
}

// First try to recover the user's vertical stacks. If they make a long
// strip or waste a lot of space, compare compact alternatives at several
// stack heights. Sorting by width keeps similarly sized grids together.
function spatialColumns(tiles:Tile[]) {
  // A dominant workflow and several small disconnected reference grids
  // often arrive scattered across the board. Keep the workflow intact and
  // give the references their own stack if the result fits a wide view.
  const flows=tiles.filter(t=>t.frames.length>1)
  if(flows.length===1 && tiles.length>=3){
    const main=flows[0]
    const side=tiles.filter(t=>t!==main).sort(byTop)
    const w=stackWidth(side)
    const ratio=(w+gapX+main.width)/Math.max(main.height,stackHeight(side))
    if(w<=main.width*.7 && ratio>=1 && ratio<=3.1){
      const trailing=side.every(t=>t.origin.x>=main.origin.x+main.width)
      return trailing ? [[main],side] : [side,[main]]
    }
  }
  const columns:Tile[][]=[]
  for(const tile of [...tiles].sort((a,b)=>a.origin.x-b.origin.x)){
    const col=columns[columns.length-1]
    const first=col?.[0]
    if(first && tile.origin.x-first.origin.x<=.55*Math.min(first.width,tile.width)){
      col.push(tile)
    }else columns.push([tile])
  }
  for(const col of columns) col.sort(byTop)
  if(tiles.length===2 && columns.length===2 && tiles.every(t=>t.frames.length===1)){
    const [a,b]=[...tiles].sort(byTop)
    if(b.origin.y>=a.origin.y+a.height+gapY) return [[a,b]]
  }
  if(tiles.length<3) return columns
  // A coherent layout is more useful than a denser one with different
  // neighbors. Reflow only sparse, very tall or very wide arrangements.
  const w=columns.reduce((sum,col)=>sum+stackWidth(col)+gapX,-gapX)
  const h=Math.max(...columns.map(stackHeight))
  const area=tiles.reduce((sum,t)=>sum+t.width*t.height,0)
  if(w/h>=.8 && w/h<=3.1 && area>=w*h*.4) return columns

  function cost(cols:Tile[][]) {
    const w=cols.reduce((sum,col)=>sum+stackWidth(col)+gapX,-gapX)
    const h=Math.max(...cols.map(stackHeight))
    // Penalize very narrow or panoramic bounds in addition to wasted area.
    return w*h*Math.max(1,w/h/2.65,h/w*1.12)
  }
  let best=columns, score=cost(columns)
  const sorted=[...tiles].sort((a,b)=>b.width-a.width || b.height-a.height)
  const ideal=Math.sqrt(tiles.reduce((s,t)=>s+(t.width+gapX)*(t.height+gapY),0)/1.8)
  for(const factor of [.75,1,1.25,1.5,2]) {
    const limit=ideal*factor
    const stacks:{items:Tile[],height:number}[]=[]
    for(const t of sorted){
      const fit=stacks.find(s=>s.height+gapY+t.height<=limit)
      if(fit){fit.items.push(t);fit.height+=gapY+t.height}
      else stacks.push({items:[t],height:t.height})
    }
    const candidate=stacks.map(s=>s.items.sort(byTop))
    const next=cost(candidate)*1.15 // Retain the original if improvement is marginal.
    if(next<score){best=candidate;score=next}
  }
  return best.sort((a,b)=>Math.min(...a.map(t=>t.origin.x))-Math.min(...b.map(t=>t.origin.x)))
}

// Collapse each group to one vertex. Rank dependencies before using spatial
// hints so even a reversed or completely overlapping pipeline runs left to right.
function pipelines(groups:Tile[], loose:CanvasNode[], edges:CanvasEdge[]) {
  const count=groups.length+loose.length
  const owner=new Map<string,number>()
  groups.forEach((g,i)=>g.frames[0].cards.forEach(n=>owner.set(n.id,i)))
  loose.forEach((n,i)=>owner.set(n.id,groups.length+i))
  const graph=Array.from({length:count},()=>({
    outputs:new Set<number>(),pending:new Set<number>(),depth:0,placed:false
  }))
  for(const edge of edges){
    const a=owner.get(edge.sourceId), b=owner.get(edge.targetId)
    if(a===undefined || b===undefined || a===b || graph[a].outputs.has(b)) continue
    graph[a].outputs.add(b)
    graph[b].pending.add(a)
  }
  const ready=graph.map((_,i)=>i).filter(i=>!graph[i].pending.size)
  let fallback=0
  for(let i=0;i<count;i++){
    // Grouping can introduce cycles. Walk back to an actual cycle so
    // downstream cards aren't chosen as roots just because they came first.
    if(i===ready.length){
      while(graph[fallback].placed) fallback++
      let id=fallback
      const path=new Set<number>()
      while(!path.has(id)){
        path.add(id)
        id=graph[id].pending.values().next().value!
      }
      ready.push(id)
    }
    const v=graph[ready[i]]
    v.placed=true
    for(const id of v.outputs){
      const next=graph[id]
      if(next.placed) continue
      next.depth=Math.max(next.depth,v.depth+1)
      next.pending.delete(ready[i])
      if(!next.pending.size) ready.push(id)
    }
  }

  // Loose cards at one depth share a grid. Connecting them here also handles
  // paths which go from a group through a loose card into another group.
  const looseByDepth=new Map<number,number[]>()
  loose.forEach((_,i)=>{
    const id=groups.length+i
    const depth=graph[id].depth
    if(!looseByDepth.has(depth)) looseByDepth.set(depth,[])
    looseByDepth.get(depth)!.push(id)
  })
  const tiles=[...groups]
  const vertex=graph.map((_,i)=>i)
  for(const ids of looseByDepth.values()){
    for(const id of ids) vertex[id]=tiles.length
    tiles.push(grid(ids.map(id=>loose[id-groups.length])))
  }
  const neighbors=tiles.map(()=>new Set<number>())
  const depth=tiles.map(()=>0)
  graph.forEach((v,i)=>{
    const a=vertex[i]
    depth[a]=v.depth
    for(const j of v.outputs){
      const b=vertex[j]
      neighbors[a].add(b)
      neighbors[b].add(a)
    }
  })
  const seen=new Set<number>()
  const result:Tile[]=[]
  for(let i=0;i<tiles.length;i++){
    if(seen.has(i)) continue
    const component=new Set([i])
    const ranks=new Map<number,number[]>()
    for(const id of component){
      seen.add(id)
      for(const n of neighbors[id]) component.add(n)
      const d=depth[id]
      if(!ranks.has(d)) ranks.set(d,[])
      ranks.get(d)!.push(id)
    }
    // Keep branches in the same vertical order as their inputs. Nodes
    // sharing the same predecessors retain the user's top-to-bottom order.
    const lanes=new Map<number,number>()
    const columns:Tile[][]=[]
    for(const [,ids] of [...ranks].sort(([a],[b])=>a-b)){
      const center=new Map<number,number>()
      for(const id of ids){
        const parents=[...neighbors[id]].filter(n=>lanes.has(n))
        center.set(id,parents.length ? parents.reduce((s,n)=>s+lanes.get(n)!,0)/parents.length : .5)
      }
      ids.sort((a,b)=>center.get(a)!-center.get(b)! || byTop(tiles[a],tiles[b]))
      ids.forEach((id,j)=>lanes.set(id,(j+.5)/ids.length))
      columns.push(ids.map(id=>tiles[id]))
    }
    result.push(pack(columns))
  }
  return result
}

export function tidyCanvas(nodes: CanvasNode[], groups: NodeGroup[], edges: CanvasEdge[]) {
  const free = new Map(nodes.map(n => [n.id,n]))
  const fixed: Rect[] = []
  const blocks: Tile[] = []
  const nextGroups = groups.map(g => {
    const members: CanvasNode[] = []
    for (const id of g.nodeIds) {
      const n=free.get(id)
      if (n) { members.push(n); free.delete(id) }
    }
    if (!members.length) return g
    // Moving only the unlocked part would stretch a frame across other groups.
    if (members.some(n => n.lockedPosition)) {
      fixed.push(groupBox(members,{...g,collapsed:false}))
      return g
    }
    blocks.push(grid(members,g))
    return {...g,layout:'grid' as const,padding:undefined}
  })
  for (const n of free.values()) {
    if (n.lockedPosition) { fixed.push(groupBox([n])); free.delete(n.id) }
  }
  const tiles=pipelines(blocks,[...free.values()],edges)
  if(!tiles.length) return {nodes,groups:nextGroups}
  const {frames}=pack(spatialColumns(tiles))

  // Each locked rectangle forbids a vertical interval for the whole layout.
  // Pick the first free origin, preserving all internal gaps and alignments.
  const left=80
  let top=100
  const intervals:{start:number,end:number}[]=[]
  for(const f of frames) for(const b of fixed){
    if(left+f.x<b.x+b.width+gapX && left+f.x+f.width+gapX>b.x)
      intervals.push({start:b.y-f.y-f.height-gapY,end:b.y+b.height+gapY-f.y})
  }
  for(const {start,end} of intervals.sort((a,b)=>a.start-b.start)){
    if(start>=top) break
    top=Math.max(top,end)
  }
  const positions=new Map<string,{x:number,y:number}>()
  for(const f of frames) for(const n of f.cards){
    positions.set(n.id,{x:left+f.x+n.x,y:top+f.y+n.y})
  }
  return {groups:nextGroups,nodes:nodes.map(n => positions.has(n.id)?{...n,...positions.get(n.id)!}:n)}
}
