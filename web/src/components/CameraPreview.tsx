import React,{useEffect,useState} from 'react'
import {wheels} from '../data/looks'

const defaults=[5,6,4,2]
function previewKey(wheel:number[]){
 return wheel.map((index,col)=>{
   const label=wheels[col][index||defaults[col]]
   if(label==='Cooke Panchro')return 'cooke_speed_panchro'
   return label.toLowerCase().replace('k-35','k35').replace('1.8x','18x')
     .replace('ƒ/','f_').replace(/[ .-]/g,'_')
 }).join('_')
}
export function CameraPreview({wheel}:{wheel:number[]}){
 const key=previewKey(wheel)
 const [photo,setPhoto]=useState('/direction/view.webp')
 const [failed,setFailed]=useState(false)
 useEffect(()=>{
   let live=true
   const img=new Image()
   img.referrerPolicy='no-referrer'
   const remote='https://libtv-res.liblib.art/camera_v2/'+key+'.png?x-oss-process=image/resize,m_fill,w_750,h_422/format,webp/ignore-error,1'
   let fallback=false
   setFailed(false)
   const timer=setTimeout(()=>{
     img.onload=()=>{if(live)setPhoto(img.src)}
     img.onerror=()=>{
       if(!live)return
       // Older local servers can return the HTML app shell for a missing image.
       if(!fallback){
         fallback=true
         img.src=remote
         return
       }
       setFailed(true)
     }
     img.src='/direction/view-'+key+'.webp'
   },85)
   return ()=>{live=false;clearTimeout(timer)}
 },[key])
 return <div className="viewfinder">
   <img key={photo} src={photo} draggable={false} alt="相机取景预览"/>
   {failed&&<small>预览加载失败，当前显示上一张图</small>}
   <aside>
    <b>16:9</b><span>{wheels[2][wheel[2]]}</span><span>{wheels[3][wheel[3]]}</span>
    <span><i>ISO</i> Auto</span><span><i>WB</i> 5600K</span><span><i>BAT</i> 100%</span>
   </aside>
 </div>
}
