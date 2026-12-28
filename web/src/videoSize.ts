export function videoSize(resolution?:string){
 const match=resolution?.match(/(\d+)\s*[×xX*]\s*(\d+)/)
 if(!match)return {}
 const w=Number(match[1]),h=Number(match[2])
 if(!w||!h)return {}
 const width=Math.round(Math.min(400,440*w/h))
 const aspect:import('./types/canvas').CanvasNode['aspect']=(['9:16','1:1','16:9','21:9'] as const).find(r=>{
   const [x,y]=r.split(':').map(Number)
   return Math.abs(w/h-x/y)<0.01
 })||'Auto'
 return {width,height:Math.round(width*h/w),aspect}
}

