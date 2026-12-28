import {useEffect,useState,useSyncExternalStore} from 'react'

type Price={credits:number,time:number}
const cache=new Map<string,Price>()
const pending=new Map<string,Promise<Price>>()
const lifetime=24*60*60*1000
const storageKey='higg.unitPrices.v1'
const listeners=new Set<()=>void>()
let revision=0
function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
function valid(p:Price){
 const age=Date.now()-p?.time
 return age>=0&&age<lifetime&&Number.isFinite(p?.credits)&&p.credits>=0
}
try{
 for(const [key,p] of JSON.parse(localStorage.getItem(storageKey)||'[]')){
   if(typeof key==='string'&&valid(p))cache.set(key,p)
 }
}catch{/* In-memory cache remains available when storage is disabled. */}
export function clearPrices(){
 revision++
 cache.clear()
 pending.clear()
 try{localStorage.removeItem(storageKey)}catch{}
 listeners.forEach(fn=>fn())
}
function savedPrice(key:string){
 const p=cache.get(key)
 return p&&valid(p)?p:undefined
}
export async function requestPrice(payload:unknown){
 const res=await fetch('/api/higgsfield/estimate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})
 const data=await res.json()
 if(!res.ok||!Number.isFinite(data.credits)||data.credits<0)throw Error(data.error||'未取得积分价格')
 return {credits:Number(data.credits),time:Date.now()}
}
function quote(key:string){
 const saved=savedPrice(key)
 if(saved)return Promise.resolve(saved)
 const existing=pending.get(key)
 if(existing)return existing
 const session=revision
 const task=requestPrice(JSON.parse(key)).then(price=>{
   if(session!==revision)throw Error('登录已变化，请重新估价')
   for(const [k,p] of cache)if(!valid(p))cache.delete(k)
   if(cache.size>=300)cache.delete(cache.keys().next().value!)
   cache.set(key,price)
   try{localStorage.setItem(storageKey,JSON.stringify([...cache]))}catch{}
   return price
 }).finally(()=>{if(session===revision)pending.delete(key)})
 pending.set(key,task)
 return task
}
export function useCreditQuote(payload:any,count:number,enabled:boolean){
 // Send only pricing controls. Never upload drafts, reference paths or user prompts automatically.
 const {modelPreset,kind,aspect,resolution,duration,nativeAudio,hfOptions}=payload
 const reference=!!(payload.firstFrameUrl||payload.lastFrameUrl||payload.refVideoUrl||payload.refImageUrls.length)
 const session=useSyncExternalStore(subscribe,()=>revision)
 const options=Object.fromEntries(Object.entries(hfOptions||{}).filter(([k])=>!reference||!['mode','extension_mode'].includes(k)).sort(([a],[b])=>a.localeCompare(b)))
 const key=JSON.stringify({modelPreset,kind,aspect,resolution,duration,nativeAudio,hfOptions:options,prompt:'mountains'})
 const [state,set]=useState<{key:string,session:number,error?:string}>()
 const price=enabled?savedPrice(key):undefined
 useEffect(()=>{
   if(!enabled)return
   if(price){
     const expiry=setTimeout(()=>set({key,session}),Math.max(1,price.time+lifetime-Date.now()))
     return ()=>clearTimeout(expiry)
   }
   let live=true
   const load=()=>{
     quote(key).then(()=>{if(live)set({key,session})},e=>{if(live)set({key,session,error:e.message})})
   }
   let timer:ReturnType<typeof setTimeout>|undefined
   if(pending.has(key)||savedPrice(key))load()
   else timer=setTimeout(load,2000)
   return ()=>{live=false;clearTimeout(timer)}
 },[key,enabled,session,price])
 const current=enabled&&state?.key===key&&state.session===session?state:undefined
 return {error:price?undefined:current?.error,reference,total:price?Number((price.credits*count).toFixed(4)):undefined}
}
