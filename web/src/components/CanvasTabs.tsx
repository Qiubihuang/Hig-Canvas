import {useEffect,useRef,useState} from 'react'
import {List,MoreHorizontal,Plus,X} from 'lucide-react'
import {useStudioStore as useStore} from '../store/studioStore'
import {dragCanvas,moveCanvas} from './canvasTabOrder'
import {film,useFilm} from './production/layout'

type Anchor={id:string;left:number;top:number}
const icon=<img src="/hig-icons/focus.svg" width={13} height={13} draggable={false} alt=""/>
export function CanvasTabs(){
 const pages=useStore(s=>s.canvases),active=useStore(s=>s.activeCanvasId)
 const key='closed-pages:'+useStore(s=>s.projectId)
 const [closed,hide]=useState<string[]>(()=>{try{return JSON.parse(localStorage.getItem(key)||'[]')}catch{return []}})
 const [list,show]=useState(false)
 const [menu,setMenu]=useState<Anchor|null>(null)
 const [rename,edit]=useState('')
 const [deleting,remove]=useState('')
 const root=useRef<HTMLDivElement>(null)
 const tabs=useRef<HTMLDivElement>(null)
 const stopDrag=useRef<(()=>void)|undefined>(undefined)
 const moved=useRef(false)
 const state=useStore.getState
 const showTests=useFilm(s=>s.showTests)
 const available=pages.filter(c=>c.id===active||showTests||!c.testOnly)
 const visible=available.filter(c=>c.id===active||!closed.includes(c.id))
 const target=pages.find(c=>c.id===menu?.id)
 function dismiss(){show(false);setMenu(null);edit('');remove('')}
 function remember(ids:string[]){hide(ids);try{localStorage.setItem(key,JSON.stringify(ids))}catch{}}
 useEffect(()=>()=>stopDrag.current?.(),[])
 function reorder(from:string,to:string){
   useStore.setState(s=>{
     const canvases=moveCanvas(s.canvases,from,to)
     return canvases===s.canvases?s:{canvases}
   })
 }
 function handle(id:string,vertical=false){
   return {
     'aria-current':id===active,
     onPointerDown:(e:React.PointerEvent<HTMLButtonElement>)=>{
       if(!e.isPrimary||e.button!==0)return
       stopDrag.current?.()
       moved.current=false
       stopDrag.current=dragCanvas(e,vertical,()=>{
         moved.current=true
         setMenu(null)
         if(!vertical)show(false)
       },reorder)
     },
     onClick:(e:React.MouseEvent)=>{
       if(moved.current&&e.detail>0)return
       open(id)
     },
     onKeyDown:(e:React.KeyboardEvent<HTMLButtonElement>)=>{
       if(!e.altKey)return
       const delta=e.key===(vertical?'ArrowUp':'ArrowLeft')?-1:e.key===(vertical?'ArrowDown':'ArrowRight')?1:0
       if(!delta)return
       e.preventDefault()
       e.stopPropagation()
       const items=vertical?pages:visible
       const next=items[items.findIndex(p=>p.id===id)+delta]
       if(next){
         const el=e.currentTarget
         reorder(id,next.id)
         requestAnimationFrame(()=>{el.focus({preventScroll:true});el.scrollIntoView({block:'nearest',inline:'nearest'})})
       }
     }
   }
 }
 useEffect(()=>{
   if(closed.includes(active))remember(closed.filter(id=>id!==active))
   tabs.current?.querySelector('[data-active=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
 },[active])
 useEffect(()=>{
   if(!list&&!menu&&!deleting&&!rename)return
   function outside(e:PointerEvent){if(!root.current?.contains(e.target as Node))dismiss()}
   function escape(e:KeyboardEvent){if(e.key==='Escape'){e.stopPropagation();if(e.target instanceof HTMLInputElement)e.target.value=e.target.defaultValue;dismiss()}}
   document.addEventListener('pointerdown',outside,true)
   window.addEventListener('keydown',escape,true)
   window.addEventListener('resize',dismiss)
   return ()=>{document.removeEventListener('pointerdown',outside,true);window.removeEventListener('keydown',escape,true);window.removeEventListener('resize',dismiss)}
 },[list,menu,deleting,rename])
 function more(id:string,el:HTMLElement,side=false){
   const r=(side?el.parentElement!:el).getBoundingClientRect()
   if(!side)show(false)
   setMenu(menu?.id===id?null:{id,left:Math.max(4,Math.min(innerWidth-185,side?(r.right+188<innerWidth?r.right+7:r.left-186):r.left)),top:Math.max(4,Math.min(innerHeight-154,side?r.top:r.bottom+4))})
 }
 function open(id:string){dismiss();remember(closed.filter(v=>v!==id));state().switchCanvas(id)}
 function close(id:string){
   dismiss()
   const i=visible.findIndex(c=>c.id===id)
   if(i<0)return
   if(id===active){
     const next=visible[i+1]||visible[i-1]
     if(!next){window.dispatchEvent(new Event('studio-home'));return}
     state().switchCanvas(next.id)
   }
   remember([...closed,id])
 }
 function input(id:string,name:string){
   return <input autoFocus aria-label="画布名称" className="min-w-0 flex-1 select-text rounded bg-black/30 px-1 text-white outline-none" maxLength={80} defaultValue={name}
    onFocus={e=>e.target.select()} onKeyDown={e=>{e.stopPropagation();if(e.key==='Enter'&&!e.nativeEvent.isComposing)e.currentTarget.blur()}}
    onBlur={e=>{
      const value=e.target.value.trim()
      if(value&&value!==name){
        if(pages.some(c=>c.id!==id&&c.name.trim().toLowerCase()===value.toLowerCase()))state().pushToast('画布名称已存在','info')
        else useStore.setState(s=>({canvases:s.canvases.map(c=>c.id===id?{...c,name:value}:c)}))
      }
      edit('')
    }}/>
 }
 return <div ref={root} className="flex min-w-0 items-center gap-1 text-xs font-semibold">
  <div className="relative">
   <button title="全部画布" aria-expanded={list} className={'grid h-7 w-7 place-items-center rounded-lg text-neutral-400 hover:bg-white/10 '+(list?'bg-white/[.06]':'')} onClick={()=>{show(!list);setMenu(null)}}><List size={14}/></button>
   {list&&<div className="hc-pop absolute top-[34px] w-[220px] max-h-[72vh] overflow-auto p-2" onScroll={()=>setMenu(null)}>
     <div className="px-1 pb-2 pt-0.5 text-neutral-500">全部画布</div>
     {pages.some(c=>c.testOnly)&&<button className="hc-row w-full text-neutral-400" onClick={()=>film({showTests:!showTests,choice:null})}>{showTests?'隐藏测试画布':'查看测试画布'}</button>}
     {available.map(c=><div key={c.id} data-page={c.id} className={'hc-row '+(menu?.id===c.id||c.id===active?'bg-white/[.14]':'')}>
       {rename===c.id?input(c.id,c.name):<button title={c.name} className="flex min-w-0 flex-1 items-center gap-2 self-stretch pl-2.5" {...handle(c.id,true)}>{icon}<span className="truncate">{c.name}</span></button>}
       <button className="grid h-7 w-8 place-items-center" title="画布操作" onClick={e=>more(c.id,e.currentTarget,true)}><MoreHorizontal size={16}/></button>
     </div>)}
   </div>}
  </div>
  <div ref={tabs} className="hig-tabs" onScroll={()=>{if(!list)setMenu(null)}} onWheel={e=>{if(e.deltaY)e.currentTarget.scrollLeft+=e.deltaY}}>
    {visible.map(c=><div key={c.id} className="hig-tab" data-page={c.id} data-active={c.id===active}>
     {rename===c.id&&!list?input(c.id,c.name):<button title={c.name} {...handle(c.id)}
       onContextMenu={e=>{e.preventDefault();more(c.id,e.currentTarget)}}
       onAuxClick={e=>{if(e.button===1)close(c.id)}}
       onDoubleClick={()=>{if(!moved.current)edit(c.id)}}>{icon}<span>{c.name}</span></button>}
     {c.id===active&&<button title="画布操作" onClick={e=>more(c.id,e.currentTarget)}><MoreHorizontal size={16}/></button>}
     <button title="关闭画布" onClick={()=>close(c.id)}><X size={13}/></button>
    </div>)}
  </div>
  <button title="新建画布" className="rounded p-1.5 text-neutral-400 hover:bg-white/10" onClick={()=>{dismiss();state().createCanvas()}}><Plus size={17}/></button>
  {target&&menu&&<div className="hc-pop hc-actions fixed w-[180px] p-1" style={{left:menu.left,top:menu.top}}>
    <button onClick={()=>{edit(target.id);setMenu(null)}}>重命名画布</button>
    <button onClick={()=>{dismiss();state().createCanvas(target.id)}}>复制画布</button>
    <button disabled={!visible.includes(target)} onClick={()=>close(target.id)}>关闭画布</button>
    <button className="text-[#fa5139]" disabled={pages.length===1} title={pages.length===1?'至少保留一张画布':''} onClick={()=>{dismiss();remove(target.id)}}>删除画布</button>
  </div>}
  {deleting&&<div className="fixed inset-0 z-50 grid place-items-center bg-black/50" onClick={dismiss}><div className="hc-pop w-80 p-5 text-sm" onClick={e=>e.stopPropagation()}>
   <p className="break-words">将「{pages.find(c=>c.id===deleting)?.name}」移入画布回收站？</p>
   <div className="mt-5 flex justify-end gap-5"><button onClick={dismiss}>取消</button><button className="text-red-400" onClick={()=>{state().deleteCanvas(deleting);dismiss()}}>删除画布</button></div>
  </div></div>}
 </div>
}
