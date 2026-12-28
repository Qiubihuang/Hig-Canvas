type Point = {x:number,y:number}
type Box = Point & {id:string,width:number,height:number,lockedPosition?:boolean}

// Treat each row as a unit so avoiding a fixed card preserves alignment.
export function clearFixed(nodes:Box[], positions:Map<string,Point>, byColumn=false){
  const fixed=nodes.filter(n=>n.lockedPosition||!positions.has(n.id))
  for(const n of fixed) positions.delete(n.id)
  if(!fixed.length)return
  const rows=new Map<number,Box[]>()
  for(const n of nodes){
    const p=positions.get(n.id)
    if(!p)continue
    const key=byColumn?p.x:p.y
    if(!rows.has(key))rows.set(key,[])
    rows.get(key)!.push(n)
  }
  const blocks=[...fixed].sort((a,b)=>a.y-b.y)
  let bottom=-Infinity
  for(const [,row] of [...rows].sort(([a],[b])=>a-b)){
    if(byColumn)bottom=-Infinity
    for(const group of byColumn?row.sort((a,b)=>positions.get(a.id)!.y-positions.get(b.id)!.y).map(n=>[n]):[row]){
      let y=Math.max(bottom,positions.get(group[0].id)!.y)
      for(const b of blocks){
        if(group.some(n=>{
          const x=positions.get(n.id)!.x
          return x<b.x+b.width+32&&x+n.width+32>b.x&&y<b.y+b.height+72&&y+n.height+72>b.y
        }))y=b.y+b.height+72
      }
      for(const n of group)positions.get(n.id)!.y=y
      bottom=y+Math.max(...group.map(n=>n.height))+72
    }
  }
}

export function wireLane(nodes:Box[],src:Box,dst:Box){
  return wireRoute(nodes,src,dst)?.lane
}

export function wireRoute(nodes:Box[],src:Box,dst:Box){
  const x=src.x+src.width+6, end=dst.x-6
  const y=src.y+24+src.height/2, finish=dst.y+24+dst.height/2
  const forward=end>x
  const offset=forward?Math.min(18,(end-x)/3):18
  const left=x+offset,right=end-offset
  const lo=Math.min(left,right),hi=Math.max(left,right)
  const blocks=nodes.filter(n=>n.x-8<hi&&n.x+n.width+8>lo)
  const mid=(y+finish)/2
  if(forward&&!blocks.some(n=>n.y-10<Math.max(y,finish)&&n.y+n.height+34>Math.min(y,finish)))return
  // Only boundaries of merged occupied intervals can be the closest clear lane.
  const intervals=blocks.map(n=>[n.y-16,n.y+n.height+40]).sort((a,b)=>a[0]-b[0])
  const spans:number[][]=[]
  for(const pair of intervals){
    const prev=spans[spans.length-1]
    if(prev&&prev[1]>=pair[0])prev[1]=Math.max(prev[1],pair[1])
    else spans.push(pair)
  }
  const candidates=spans.flat()
  if(!spans.some(([a,b])=>a<mid&&mid<b))candidates.push(mid)
  const hits=(px:number,py:number,lane:number)=>blocks.some(n=>
    n.x-6<px&&px<n.x+n.width+6&&n.y-8<Math.max(py,lane)&&n.y+n.height+32>Math.min(py,lane))
  const ordered=candidates.sort((a,b)=>Math.abs(a-mid)-Math.abs(b-mid))
  const lane=ordered.find(v=>!hits(left,y,v)&&!hits(right,finish,v))
  if(lane!==undefined)return {left,right,lane}

  // If a vertical leg is blocked, slide the bend along its port's clear corridor.
  const corridor=(port:number,py:number,sign:number)=>{
    let extent=Infinity
    for(const n of nodes){
      if(n.y-8>=py||n.y+n.height+32<=py)continue
      const near=sign>0?n.x-8-port:port-n.x-n.width-8
      const far=near+n.width+16
      if(far>2)extent=Math.min(extent,near)
    }
    if(extent<4)return []
    const distances=new Set([Math.min(offset,extent),4])
    for(const n of nodes){
      const d=sign>0?n.x+n.width+12-port:port-n.x+12
      if(d>4&&d<=extent)distances.add(d)
    }
    return [...distances].sort((a,b)=>a-b).slice(0,16).map(d=>port+sign*d)
  }
  const starts=corridor(x,y,1), ends=corridor(end,finish,-1)
  const clearLeg=(px:number,py:number,v:number)=>!nodes.some(n=>
    n.x-6<px&&px<n.x+n.width+6&&n.y-8<Math.max(py,v)&&n.y+n.height+32>Math.min(py,v))
  const outside=[Math.min(...nodes.map(n=>n.y))-16,Math.max(...nodes.map(n=>n.y+n.height))+40]
  for(const v of [...ordered.slice(0,6),...outside]){
    const l=starts.find(px=>clearLeg(px,y,v))
    if(l===undefined)continue
    const r=ends.find(px=>clearLeg(px,finish,v))
    if(r===undefined)continue
    if(!nodes.some(n=>n.x-6<Math.max(l,r)&&n.x+n.width+6>Math.min(l,r)&&n.y-8<v&&n.y+n.height+32>v))
      return {left:l,right:r,lane:v}
  }
}

/** Return world-space corrections. The next frame starts at the unsnapped pointer. */
export function alignCards(nodes:Box[], ids:string[], hidden:Set<string>, dx:number, dy:number, zoom:number){
 const moving=new Set(ids)
 const picked=nodes.filter(n=>moving.has(n.id)&&!n.lockedPosition)
 if(!picked.length)return {}
 const left=Math.min(...picked.map(n=>n.x))+dx, top=Math.min(...picked.map(n=>n.y))+dy+24
 const right=Math.max(...picked.map(n=>n.x+n.width))+dx,bottom=Math.max(...picked.map(n=>n.y+n.height))+dy+24
 const xs=[left,right,(left+right)/2],ys=[top,bottom,(top+bottom)/2]
 let x:number|undefined,y:number|undefined,ox=6/zoom,oy=6/zoom
 for(const n of nodes){
   if(moving.has(n.id)||hidden.has(n.id))continue
   const tx=[n.x,n.x+n.width,n.x+n.width/2],ty=[n.y+24,n.y+24+n.height,n.y+24+n.height/2]
   for(const [a,b] of pairs){
     const u=tx[a]-xs[b],v=ty[a]-ys[b]
     if(Math.abs(u)<Math.abs(ox)){ox=u;x=tx[a]}
     if(Math.abs(v)<Math.abs(oy)){oy=v;y=ty[a]}
   }
 }
 return {x,y,ox:x===undefined?0:ox,oy:y===undefined?0:oy}
}
const pairs=[[0,0],[1,1],[2,2],[0,1],[1,0]]
