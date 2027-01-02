import {materialMime} from '../data/material'
import React,{useState} from 'react'
import {Search,Maximize2,Star,SlidersHorizontal,Camera} from 'lucide-react'
import {LookBar,Preview,useFavorites} from './LookBar'
import {VIDEO_PRESET_CATEGORIES,type PresetCategory} from '../data/presets'
import type {PresetSelection} from '../types/canvas'

type Props={
 category:PresetCategory
 value:PresetSelection
 apply:(name:string)=>void
 addMaterial:(name:string)=>void
 spawn?:'image'|'video'
 choose:(kind:'image'|'video')=>void
}
export function PlazaLooks({category,value,apply,spawn,choose,addMaterial}:Props){
 const timer=React.useRef<number>()
 React.useEffect(()=>()=>window.clearTimeout(timer.current),[category])
 const [mine,setMine]=useState(false),[search,find]=useState<string|null>(null)
 const [wide,setWide]=useState(false)
 const {fav,toggle}=useFavorites()
 const i=VIDEO_PRESET_CATEGORIES.indexOf(category)
 const current=value[category.key]
 const cards=category.options.map((item,j)=>({...item,j})).filter(x=>
   (!mine||fav.includes(x.label))&&x.label.includes(search?.trim()||''))
 return <LookBar value={value} video save={v=>{
   const next=v[category.key]
   if(next!==current&&(next||current))apply((next||current)!)
 }} trigger={open=><section className="material-list">
   {i===4?<button className="relative w-full overflow-hidden rounded-2xl" onClick={()=>open(i)}>
     <img src="/direction/view.webp" alt="相机设置" className="aspect-video w-full object-cover"/>
     <span className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-black/60 p-3 text-xs"><Camera size={16}/>{current||'设置相机、镜头、焦距和光圈'}</span>
   </button>:<>
   <header>
    <button aria-pressed={mine} onClick={()=>setMine(true)}>我的</button>
    <button aria-pressed={!mine} onClick={()=>setMine(false)}>{i===0?'影视风格':'官方'+category.label}</button>
    <button style={{marginLeft:'auto'}} aria-label="搜索" onClick={()=>find(search===null?'':null)}><Search size={14}/></button>
    <button aria-label="切换缩略图大小" aria-pressed={wide} onClick={()=>setWide(!wide)}><SlidersHorizontal size={14}/></button>
    <button onClick={()=>open(i)}><Maximize2 size={13}/>展开</button>
   </header>
   {search!==null&&<input autoFocus placeholder={'搜索'+category.label} value={search} onChange={e=>find(e.target.value)} className="mb-3 w-full rounded-lg bg-white/5 p-2 text-xs"/>}
   <div className={'library-grid '+(wide?'library-grid-wide':'')}>
    {cards.map(({label,j,promptToken})=><article key={label}>
      <button draggable onDragStart={e=>{
        e.dataTransfer.effectAllowed='copy'
        e.dataTransfer.setData(materialMime,JSON.stringify({key:category.key,label}))
      }} aria-pressed={current===label} title={promptToken+' · 拖到空白处创建素材，拖到节点上直接应用'} onClick={e=>{
        window.clearTimeout(timer.current)
        if(!e.detail)apply(label)
        else if(e.detail===1)timer.current=window.setTimeout(()=>apply(label),240)
      }} onDoubleClick={()=>{window.clearTimeout(timer.current);addMaterial(label)}}>
        <Preview i={i} j={j} playing={false}/><span>{label}</span>
      </button>
      <button aria-label={'收藏'+label} aria-pressed={fav.includes(label)} onClick={()=>toggle(label)}><Star size={13} fill={fav.includes(label)?'currentColor':'none'}/></button>
    </article>)}
   </div>
   {!cards.length&&<p className="py-8 text-center text-xs text-zinc-500">{search?'没有匹配的素材':'点击星标收藏到这里'}</p>}
   </>}
   {i!==4&&<p className="mt-4 text-[11px] leading-5 text-zinc-500">拖到画布创建素材，连到{i===3?'视频':'图片或视频'}节点使用。也可直接拖到节点上。</p>}
   {spawn&&i===4&&<div className="mt-4 flex gap-2 text-xs text-zinc-500">应用到新节点{(['image','video'] as const).map(k=>
     <button key={k} className="aria-pressed:text-white" aria-pressed={spawn===k} onClick={()=>choose(k)}>{k==='image'?'图片':'视频'}</button>)}</div>}
 </section>}/>
}
