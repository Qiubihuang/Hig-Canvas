// All geometry uses pixels in the current rotation. Resizing the dialog only
// changes the preview scale, never the coordinates used for the final PNG.
export type Point = {x:number; y:number}
export type Box = Point & {w:number; h:number}
export type Shape = {kind:'rect'|'ellipse'; box:Box; color:string; filled:boolean}
export type Mark = Shape | {kind:'pen'; points:Point[]; color:string}
export type Mask = {kind:'rect'|'ellipse';box:Box} | {kind:'polygon';points:Point[]} |
  {kind:'brush'|'subtract';points:Point[];size:number}
// A repair only stores its changed rectangle, in the orientation at the time of filling.
export type Repair = Point & {turns:number;image:HTMLCanvasElement}
export type Edit = {
  width:number; height:number; turns:number; crop:Box; marks:Mark[]; grid:string
  masks:Mask[]; repairs:Repair[]
}
export const grids=['2×2','3×3','4×4','5×5','1×3','3×1']

export function initialEdit(width:number,height:number,grid=''):Edit {
  return {width,height,turns:0,crop:{x:0,y:0,w:width,h:height},marks:[],grid,masks:[],repairs:[]}
}

export function rotateEdit(edit:Edit):Edit {
  const {width,height,turns,crop,marks}=edit
  const rotate=({x,y,w,h}:Box)=>({x:height-y-h,y:x,w:h,h:w})
  const turn=({x,y}:Point)=>({x:height-y,y:x})
  return {...edit,width:height,height:width,turns:(turns+1)%4,crop:rotate(crop),
    masks:edit.masks.map(m=>'box' in m?{...m,box:rotate(m.box)}:{...m,points:m.points.map(turn)}),
    marks:marks.map(mark=>mark.kind==='pen'
      ? {...mark,points:mark.points.map(turn)}
      : {...mark,box:rotate(mark.box)})}
}

export const clamp=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(n,hi))
export function between(a:Point,b:Point):Box {
  return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(b.x-a.x),h:Math.abs(b.y-a.y)}
}
export function adjustBox(box:Box,edge:string,dx:number,dy:number,bounds:Box):Box {
  const {x,y,w,h}=box
  const right=bounds.x+bounds.w,bottom=bounds.y+bounds.h
  if(edge==='move')return {...box,x:clamp(x+dx,bounds.x,right-w),y:clamp(y+dy,bounds.y,bottom-h)}
  const left=edge.includes('w')?clamp(x+dx,bounds.x,x+w-1):x
  const top=edge.includes('n')?clamp(y+dy,bounds.y,y+h-1):y
  const r=edge.includes('e')?clamp(x+w+dx,x+1,right):x+w
  const b=edge.includes('s')?clamp(y+h+dy,y+1,bottom):y+h
  return {x:left,y:top,w:r-left,h:b-top}
}

export function hitShape(marks:Mark[],p:Point){
  for(let i=marks.length-1;i>=0;i--){
    const m=marks[i]
    if(m.kind==='pen')continue
    const {x,y,w,h}=m.box
    const u=(p.x-x)*2/w-1,v=(p.y-y)*2/h-1
    if(m.kind==='ellipse'?u*u+v*v<=1:Math.max(Math.abs(u),Math.abs(v))<=1)return i
  }
  return -1
}

export function tiles({crop,grid}:Edit):Box[]{
  const [rows,cols]=grid?grid.split('×').map(Number):[1,1]
  const x=(i:number)=>crop.x+Math.round(crop.w*i/cols)
  const y=(i:number)=>crop.y+Math.round(crop.h*i/rows)
  return Array.from({length:rows*cols},(_,i)=>{
    const c=i%cols,r=Math.floor(i/cols)
    return {x:x(c),y:y(r),w:x(c+1)-x(c),h:y(r+1)-y(r)}
  })
}

function orient(ctx:CanvasRenderingContext2D,turns:number,width:number,height:number){
  if(turns===1)ctx.translate(width,0)
  if(turns===2)ctx.translate(width,height)
  if(turns===3)ctx.translate(0,height)
  ctx.rotate(turns*Math.PI/2)
}

export function drawSource(ctx:CanvasRenderingContext2D,img:HTMLImageElement,edit:Edit,original=false){
  ctx.save()
  orient(ctx,edit.turns,edit.width,edit.height)
  ctx.drawImage(img,0,0)
  ctx.restore()
  if(original)return
  for(const {x,y,turns,image} of edit.repairs){
    ctx.save()
    orient(ctx,(edit.turns-turns+4)%4,edit.width,edit.height)
    // Patch opacity is selection coverage. Keep the source image's alpha
    // and avoid clearing a fractional rectangle at non-100% preview zoom.
    ctx.globalCompositeOperation='source-atop'
    ctx.drawImage(image,x,y)
    ctx.restore()
  }
}

export function drawMarks(ctx:CanvasRenderingContext2D,edit:Edit){
  ctx.lineJoin='round'
  ctx.lineCap='round'
  ctx.lineWidth=Math.max(1,Math.round(Math.min(edit.width,edit.height)*.008))
  for(const mark of edit.marks){
    ctx.fillStyle=ctx.strokeStyle=mark.color
    ctx.beginPath()
    if(mark.kind==='pen'){
      const [start,...points]=mark.points
      ctx.moveTo(start.x,start.y)
      if(!points.length)ctx.lineTo(start.x+.01,start.y)
      for(const p of points)ctx.lineTo(p.x,p.y)
      ctx.stroke()
    }else{
      const {x,y,w,h}=mark.box
      if(mark.kind==='ellipse')ctx.ellipse(x+w/2,y+h/2,w/2,h/2,0,0,2*Math.PI)
      else ctx.rect(x,y,w,h)
      if(mark.filled)ctx.fill()
      else ctx.stroke()
    }
  }
}
