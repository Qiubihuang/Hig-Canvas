import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'
const result=await build({stdin:{contents:"export * from './tidyCanvas';export * from './groupLayout'",
  resolveDir:fileURLToPath(new URL('../src/',import.meta.url))},bundle:true,write:false,format:'esm'})
const {tidyCanvas,groupBox}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'))
function fixture(spec){
  const nodes=[],groups=[]
  for(const [id,x,y,count] of spec){
    const nodeIds=[]
    for(let i=0;i<count;i++){
      const key=id+i
      nodeIds.push(key)
      nodes.push({id:key,x:x+i%4*640,y:y+Math.floor(i/4)*440-i%3*7,width:320,height:180})
    }
    groups.push({id,nodeIds})
  }
  return {nodes,groups}
}
function boxes({nodes,groups}){
  return groups.map(g=>groupBox(nodes.filter(n=>g.nodeIds.includes(n.id)),{...g,collapsed:false}))
}
test('five-group canvas compacts to three columns with aligned frames and grids',()=>{
  const {nodes,groups}=fixture([['a',180,180,6],['b',182,1385,7],['c',180,2896,4],['d',2029,1385,11],['e',5790,1226,11]])
  const result=tidyCanvas(nodes,groups,[])
  const [a,b,c,d,e]=boxes(result)
  assert.equal(a.x,b.x)
  assert.equal(b.x,c.x)
  assert.equal(b.y,d.y)
  assert.equal(d.y,e.y)
  assert.equal(b.y-a.y-a.height,88)
  assert.equal(c.y-b.y-b.height,88)
  assert.equal(e.x-d.x-d.width,128)
  assert.ok(d.x>b.x+b.width)
  for(const [i,g] of groups.entries()){
    const cards=result.nodes.filter(n=>g.nodeIds.includes(n.id))
    assert.equal(new Set(cards.map(n=>n.x)).size,[3,3,2,4,4][i])
    assert.deepEqual(cards.slice(0,2).map(n=>n.y),[cards[0].y,cards[0].y])
    assert.equal(cards[1].x-cards[0].x,356)
  }
  assert.deepEqual(tidyCanvas(result.nodes,result.groups,[]),result)
})
test('locked group remains intact and other frames avoid it including folded members',()=>{
  const {nodes,groups}=fixture([['a',100,100,4],['b',1100,100,6]])
  nodes[0].lockedPosition=true
  groups[1].collapsed=true
  const result=tidyCanvas(nodes,groups,[])
  assert.deepEqual(result.nodes.slice(0,4),nodes.slice(0,4))
  const [a,b]=boxes(result)
  assert.ok(b.y>=a.y+a.height+80)
  assert.equal(result.groups[1].collapsed,true)
})
test('loose sources form a grid with downstream nodes placed to the right',()=>{
  const {nodes}=fixture([['n',0,0,10]])
  nodes[0].height=510
  nodes[0].width=530
  const result=tidyCanvas(nodes,[],[{sourceId:'n0',targetId:'n9'}]).nodes
  assert.equal(new Set(result.slice(0,9).map(n=>n.x)).size,3)
  assert.ok(result[9].x>result[2].x+result[2].width)
  assert.ok(result[3].y>result[0].y+510)
  assert.ok(result[1].x>result[0].x+530)
})
test('offset middle frame follows aligned neighbors beyond the old 184-unit threshold',()=>{
  const {nodes,groups}=fixture([['a',100,100,6],['b',100,740,4],['c',100,1500,7],
    ['story',1500,990,11],['video',3600,740,11]])
  const packed=tidyCanvas(nodes,groups,[])
  // Repeat from the compacted layout too, with the middle frame nudged down.
  for(const input of [{nodes,groups},{...packed,nodes:packed.nodes.map(n=>n.id.startsWith('story')?{...n,y:n.y+250}:n)}]){
    const result=tidyCanvas(input.nodes,input.groups,[])
    const [a,b,c,d,e]=boxes(result)
    assert.equal(b.y,d.y)
    assert.equal(d.y,e.y)
    assert.ok(b.y>=a.y+a.height+88 && c.y>=b.y+b.height+88)
    assert.ok(d.x>=b.x+b.width+128 && e.x>=d.x+d.width+128)
    assert.deepEqual(tidyCanvas(result.nodes,result.groups,[]),result)
  }
})
test('a locked obstruction moves both neighbors together, keeping their tops flush',()=>{
  const {nodes,groups}=fixture([['a',100,120,6],['b',1600,140,6]])
  nodes.push({id:'lock',x:1500,y:120,width:320,height:180,lockedPosition:true})
  const [a,b]=boxes(tidyCanvas(nodes,groups,[]))
  assert.equal(a.y,b.y)
  assert.ok(b.y>=120+180+88)
})
test('small vertically separate frames keep their own rows',()=>{
  const {nodes,groups}=fixture([['a',100,100,2],['b',1200,650,2]])
  const [a,b]=boxes(tidyCanvas(nodes,groups,[]))
  assert.ok(b.y>a.y)
})

function assertCompact(result, edges){
  const frames=boxes(result)
  const reached=new Set([frames[0]])
  for(const a of reached) for(const b of frames){
    if(a===b) continue
    const dx=Math.max(b.x-a.x-a.width,a.x-b.x-b.width)
    const dy=Math.max(b.y-a.y-a.height,a.y-b.y-b.height)
    assert.ok(dx>=128 || dy>=88,'frame clearance')
    if(dx<=224 && dy<=144) reached.add(b)
  }
  assert.equal(reached.size,frames.length,'no detached islands')
  assert.deepEqual(tidyCanvas(result.nodes,result.groups,edges),result)
}

test('staggered reference stack and 11 linked shots survive scatter, reversal and overlap',()=>{
  const edges=Array.from({length:11},(_,i)=>({sourceId:'s'+i,targetId:'v'+i}))
  for(const offsets of [
    [[677,228],[421,836],[575,1443],[1736,575],[3953,836]],
    [[8000,-2500],[0,840],[5400,10400],[4700,0],[1000,-4500]],
    Array(5).fill([0,0])
  ]){
    const {nodes,groups}=fixture(['a','b','c','s','v'].map((id,i)=>[id,...offsets[i],[6,4,7,11,11][i]]))
    for(const n of nodes) if(/^[ac]/.test(n.id)) n.width=179
    const result=tidyCanvas(nodes,groups,edges)
    const [a,b,c,story,video]=boxes(result)
    assert.equal(a.x,b.x)
    assert.equal(c.x,b.x)
    assert.equal(story.y,b.y)
    assert.equal(video.y,b.y)
    assert.equal(story.x-b.x-b.width,128)
    assert.equal(video.x-story.x-story.width,128)
    assertCompact(result,edges)
  }
})

test('crossed branches follow input order and loose cards stay in the dependency chain',()=>{
  const {nodes,groups}=fixture([['a',2100,0,3],['b',2000,4500,3],['c',-400,1900,3],['d',-400,0,3]])
  nodes.push({id:'end',x:-500,y:-100,width:320,height:180})
  const edges=[['a0','c0'],['b0','d0'],['c0','end'],['d0','end']].map(([sourceId,targetId])=>({sourceId,targetId}))
  const result=tidyCanvas(nodes,groups,edges)
  const [a,b,c,d]=boxes(result)
  assert.ok(a.y<b.y && c.y<d.y)
  assert.ok(c.x>=a.x+a.width+128 && result.nodes.at(-1).x>d.x+d.width)
  assertCompact(result,edges)
})

test('a cycle does not put its downstream group first or modify edges',()=>{
  const {nodes,groups}=fixture([['end',0,0,4],['a',0,0,6],['b',0,0,2]])
  const edges=[['a0','b0'],['b1','a1'],['b0','end0']].map(([sourceId,targetId])=>Object.freeze({sourceId,targetId}))
  const result=tidyCanvas(nodes,groups,Object.freeze(edges))
  const [end,,b]=boxes(result)
  assert.ok(end.x>b.x)
  assertCompact(result,edges)
})

test('unrelated strips and coincident frames reflow to multiple rows and columns',()=>{
  for(const dx of [0,10000]){
    const {nodes,groups}=fixture(Array.from({length:12},(_,i)=>['g'+i+'-',dx*i,0,4]))
    const result=tidyCanvas(nodes,groups,[])
    const rects=boxes(result)
    assert.ok(new Set(rects.map(f=>f.x)).size>1)
    assert.ok(new Set(rects.map(f=>f.y)).size>1)
    assertCompact(result,[])
  }
})

test('mixed frame sizes and disconnected branches keep spacing and stable coordinates',()=>{
  let seed=451
  const random=n=>Math.floor(n*(seed=seed*16807%2147483647)/2147483647)
  for(let trial=0;trial<80;trial++){
    const {nodes,groups}=fixture(Array.from({length:3+random(12)},(_,i)=>
      ['g'+i+'-',random(20000)-10000,random(12000)-6000,2+random(12)]))
    for(const n of nodes){n.x+=.789;n.y+=.0876;n.width=160+random(235);n.height=130+random(160)}
    const edges=[]
    for(let i=1;i<groups.length;i++){
      if(random(3)) edges.push({sourceId:groups[random(i)].nodeIds[0],targetId:groups[i].nodeIds[0]})
    }
    assertCompact(tidyCanvas(nodes,groups,edges),edges)
  }
})
