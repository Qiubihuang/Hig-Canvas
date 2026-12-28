// World coordinates: zoom affects the whole canvas, never the source resolution.
export const MEDIA_EDGE=231
export function mediaSize(w:number,h:number){
 // Keep the short edge fixed. Truncate the long edge to match the 410 × 231 default.
 if(!(w>0&&h>0))return {width:410,height:MEDIA_EDGE}
 return w>=h
   ? {width:Math.floor(MEDIA_EDGE*w/h),height:MEDIA_EDGE}
   : {width:MEDIA_EDGE,height:Math.floor(MEDIA_EDGE*h/w)}
}
export function emptyMediaSize(aspect?:string){
 const [w,h]=(aspect||'').split(':').map(Number)
 return mediaSize(w,h)
}
export function sourceSize(resolution?:string){
 const match=resolution?.match(/(\d+)\s*[×xX*]\s*(\d+)/)
 if(!match)return
 const w=Number(match[1]),h=Number(match[2])
 if(w&&h)return {w,h}
}
export function videoSize(resolution?:string){
 const dims=sourceSize(resolution)
 if(!dims)return {}
 const {w,h}=dims
 const aspect:import('./types/canvas').CanvasNode['aspect']=(['9:16','1:1','16:9','21:9'] as const).find(r=>{
   const [x,y]=r.split(':').map(Number)
   return Math.abs(w/h-x/y)<0.01
 })||'Auto'
 return {...mediaSize(w,h),aspect}
}

export function imageResolution(file:File):Promise<string|undefined>{
 const url=URL.createObjectURL(file)
 return new Promise(resolve=>{
   const img=new Image()
   const done=(value?:string)=>{URL.revokeObjectURL(url);resolve(value)}
   img.onload=()=>done(img.naturalWidth+'×'+img.naturalHeight)
   img.onerror=()=>done()
   img.src=url
 })
}

export function videoResolution(file:File):Promise<string|undefined>{
 const url=URL.createObjectURL(file)
 return new Promise(resolve=>{
   const video=document.createElement('video')
   const done=(value?:string)=>{
     clearTimeout(timer)
     video.onloadedmetadata=video.onerror=null
     video.removeAttribute('src')
     URL.revokeObjectURL(url)
     resolve(value)
   }
   const timer=setTimeout(()=>done(),2500)
   video.preload='metadata'
   video.onloadedmetadata=()=>done(video.videoWidth&&video.videoHeight?video.videoWidth+'×'+video.videoHeight:undefined)
   video.onerror=()=>done()
   video.src=url
 })
}
