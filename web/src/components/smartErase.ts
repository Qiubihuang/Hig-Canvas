import {clamp,drawSource} from './imageEditGeometry'
import type {Box, Edit, Mask, Point, Repair} from './imageEditGeometry'

// The preview and the full-resolution request use exactly the same paths.
export function drawMasks(ctx:CanvasRenderingContext2D,masks:Mask[]){
  ctx.save()
  ctx.fillStyle=ctx.strokeStyle='#ff4769'
  ctx.lineCap=ctx.lineJoin='round'
  for(const m of masks){
    ctx.globalCompositeOperation=m.kind==='subtract'?'destination-out':'source-over'
    ctx.beginPath()
    if('box' in m){
      const {x,y,w,h}=m.box
      if(m.kind==='ellipse')ctx.ellipse(x+w/2,y+h/2,w/2,h/2,0,0,2*Math.PI)
      else ctx.rect(x,y,w,h)
    }else{
      const [a,...rest]=m.points
      ctx.moveTo(a.x,a.y)
      for(const p of rest)ctx.lineTo(p.x,p.y)
      if(m.kind!=='polygon'){
        ctx.lineWidth=m.size
        if(!rest.length)ctx.lineTo(a.x+.01,a.y)
        ctx.stroke()
        continue
      }
    }
    ctx.fill('evenodd')
  }
  ctx.restore()
}

export function nearPoint(a:Point,b:Point,scale:number,px=8){
  return Math.hypot(a.x-b.x,a.y-b.y)*scale<=px
}
export function canClose(points:Point[]){
  const [a,b]=points
  return points.length>=3&&points.some(c=>(b.x-a.x)*(c.y-a.y)!==(b.y-a.y)*(c.x-a.x))
}

// Expand the selection for sampling, within the current crop. Shrink only the
// context margin on very large images. Never resample the user's pixels.
export function sampleBox(crop:Box,masks:Mask[]):Box{
  let x=Infinity,y=Infinity,r=-Infinity,b=-Infinity
  function add(p:Point,pad=0){
    x=Math.min(x,Math.floor(p.x-pad));y=Math.min(y,Math.floor(p.y-pad))
    r=Math.max(r,Math.ceil(p.x+pad));b=Math.max(b,Math.ceil(p.y+pad))
  }
  for(const m of masks){
    if(m.kind==='subtract')continue
    if('box' in m){
      add(m.box);add({x:m.box.x+m.box.w,y:m.box.y+m.box.h})
    }else for(const p of m.points)add(p,'size' in m?m.size/2:0)
  }
  if(r<=x||b<=y)throw Error('请先选中待消除的区域')
  const margin=clamp(Math.max(r-x,b-y),128,512)
  for(let pad=margin;pad>=1;pad=Math.floor(pad/2)){
    const left=Math.max(crop.x,x-pad),top=Math.max(crop.y,y-pad)
    const w=Math.min(crop.x+crop.w,r+pad)-left,h=Math.min(crop.y+crop.h,b+pad)-top
    if(w<32||h<32)throw Error('修复需要至少 32 × 32 像素的图片')
    if(w*h<=9*1024*1024&&Math.max(w,h)<=16384)return {x:left,y:top,w,h}
  }
  throw Error('选区跨度过大，请分几次消除')
}

function surface(w:number,h:number){
  const canvas=document.createElement('canvas')
  canvas.width=w;canvas.height=h
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  if(!ctx)throw Error('无法创建修复图层')
  return ctx
}

async function requestFill(body:ArrayBuffer,signal:AbortSignal){
  const response=await fetch('/api/local-edit/erase',{method:'POST',body,signal,
    headers:{'Content-Type':'application/octet-stream'}})
  const type=response.headers.get('content-type')||''
  if(type.includes('json'))throw Error((await response.json()).error||'智能消除失败')
  if(!response.ok||!type.includes('application/octet-stream'))
    throw Error('智能消除接口不可用，请重启画布服务')
  const rgb=new Uint8Array(await response.arrayBuffer())
  if(rgb.length!==(body.byteLength-8)/4*3)throw Error('修复结果不完整')
  return rgb
}

export async function eraseSelection(img:HTMLImageElement,edit:Edit,signal:AbortSignal):Promise<Repair>{
  const {x,y,w,h}=sampleBox(edit.crop,edit.masks)
  const ctx=surface(w,h)
  ctx.translate(-x,-y)
  drawMasks(ctx,edit.masks)
  const mask=ctx.getImageData(0,0,w,h).data
  ctx.clearRect(x,y,w,h)
  drawSource(ctx,img,edit)
  const pixels=ctx.getImageData(0,0,w,h)
  const body=new ArrayBuffer(8+w*h*4)
  const header=new DataView(body)
  header.setUint32(0,w,true);header.setUint32(4,h,true)
  const frame=new Uint8Array(body,8)
  frame.set(pixels.data)
  let left=w,top=h,right=-1,bottom=-1
  for(let i=0;i<w*h;i++){
    const a=i*4+3
    // Transparent black isn't a usable texture source. Flag 1 excludes it from both sets.
    frame[a]=!pixels.data[a]?1:mask[a]?255:0
    if(frame[a]!==255)continue
    const u=i%w,v=Math.floor(i/w)
    left=Math.min(left,u);top=Math.min(top,v);right=Math.max(right,u);bottom=Math.max(bottom,v)
  }
  if(right<0)throw Error('选区内没有可修复的像素，请重新选择')
  const rgb=await requestFill(body,signal)
  // Store only the selected pixels. drawSource applies coverage via source-atop.
  for(let i=0;i<w*h;i++){
    const j=i*4
    pixels.data[j+3]=frame[j+3]===255?mask[j+3]:0
    if(!pixels.data[j+3])continue
    pixels.data[j]=rgb[i*3]
    pixels.data[j+1]=rgb[i*3+1]
    pixels.data[j+2]=rgb[i*3+2]
  }
  const patch=surface(right-left+1,bottom-top+1)
  patch.putImageData(pixels,-left,-top)
  return {x:x+left,y:y+top,turns:edit.turns,image:patch.canvas}
}
