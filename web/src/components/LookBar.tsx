import {CameraPreview} from './CameraPreview'
import React,{useState,useEffect} from 'react'
import {createPortal} from 'react-dom'
import {Check,RotateCcw,Camera,Video,Focus,Aperture,ChevronUp,ChevronDown,X,Star,Grid2X2,Search} from 'lucide-react'
import {looks,wheels,cue} from '../data/looks'
import type {PresetSelection} from '../types/canvas'
const keys=['style','palette','composition','rhythm','camera'] as const
const titles=['风格','配色','构图','节奏','相机']

export function useFavorites(){
 const [fav,store]=useState<string[]>(()=>JSON.parse(localStorage.higgFav||'[]'))
 useEffect(()=>{
   const sync=()=>store(JSON.parse(localStorage.higgFav||'[]'))
   window.addEventListener('look-favorites',sync)
   window.addEventListener('storage',sync)
   return ()=>{window.removeEventListener('look-favorites',sync);window.removeEventListener('storage',sync)}
 },[])
 function toggle(name:string){
   localStorage.higgFav=JSON.stringify(fav.includes(name)?fav.filter(x=>x!==name):[...fav,name])
   window.dispatchEvent(new Event('look-favorites'))
 }
 return {fav,toggle}
}

export function Preview({i,j,playing}:{i:number,j:number,playing:boolean}){
 const animated=i===0||i===3
 const name=keys[i]+j+'.webp'
 const [hover,setHover]=useState(false)
 const animate=animated&&(playing||hover)&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches
 return <div className="look-art" onPointerEnter={()=>setHover(true)} onPointerLeave={()=>setHover(false)}>
   <img draggable={false} loading="lazy" decoding="async" alt={looks[i][j]} src={'/direction/'+(animated?'still-':'')+name}/>
   {animate&&<img key={name} draggable={false} decoding="async" alt="" src={'/direction/'+name}/>}
 </div>
}
function LookIcon({i,label}:{i:number,label?:string}){
 const j=label?looks[i].indexOf(label):-1
 if(j<0)return <img src={'/direction/icon'+i+'.png'} width={42} height={33} alt="" draggable={false}/>
 const file=(i===0||i===3?'still-':'')+keys[i]+j+'.webp'
 return <img className="look-selected-thumb" src={'/direction/'+file} alt="" draggable={false}/>
}
function equipment(column:number,index:number){
 if(!index||column===2)return null
 return '/direction/camera'+([0,9,0,19][column]+index-1)+'.webp'
}
const dialNames=['相机','镜头','焦距','光圈']
function CameraMenu({column,value,choose,children}:{
 column:number; value:number; choose:(index:number)=>void; children:React.ReactNode
}){
 const trigger=React.useRef<HTMLButtonElement>(null)
 const list=React.useRef<HTMLDivElement>(null)
 const [pos,place]=useState<React.CSSProperties|null>(null)
 const options=wheels[column]
 const name=dialNames[column]
 const id=React.useId()
 function open(){
   const rect=trigger.current!.getBoundingClientRect()
   const width=Math.min(innerWidth-20,Math.max(rect.width,column<2?238:156))
   const above=rect.top-16,below=innerHeight-rect.bottom-16
   const up=below<Math.min(324,options.length*36+14)&&above>below
   place({width,left:Math.max(10,Math.min(innerWidth-width-10,rect.left+(rect.width-width)/2)),
     maxHeight:Math.min(324,Math.max(80,up?above:below)),
     ...(up?{bottom:innerHeight-rect.top+6}:{top:rect.bottom+6})})
 }
 function close(){place(null);trigger.current?.focus({preventScroll:true})}
 React.useLayoutEffect(()=>{
   if(!pos)return
   list.current?.querySelector<HTMLButtonElement>('[aria-selected=true]')?.focus({preventScroll:true})
   const menu=list.current!
   const selected=menu.children[value] as HTMLElement
   menu.scrollTop=selected.offsetTop-(menu.clientHeight-selected.offsetHeight)/2
   const dismiss=(e:Event)=>{
     if(e.target instanceof Node&&(menu.contains(e.target)||trigger.current?.contains(e.target)))return
     place(null)
   }
   document.addEventListener('pointerdown',dismiss,true)
   window.addEventListener('resize',dismiss)
   document.addEventListener('scroll',dismiss,true)
   return ()=>{
     document.removeEventListener('pointerdown',dismiss,true)
     window.removeEventListener('resize',dismiss)
     document.removeEventListener('scroll',dismiss,true)
   }
 },[pos,value])
 return <>
   <button type="button" ref={trigger} className="camera-dial" aria-label={name+' · '+options[value]}
     aria-haspopup="listbox" aria-expanded={!!pos} aria-controls={pos?id:undefined}
     onClick={()=>pos?close():open()} onKeyDown={e=>{
       if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();open()}
     }}>{children}</button>
   {pos&&<div ref={list} id={id} role="listbox" aria-label={name} className="camera-menu" style={pos}
     onWheel={e=>e.stopPropagation()} onBlur={e=>{
       if(!e.currentTarget.contains(e.relatedTarget)&&e.relatedTarget!==trigger.current)place(null)
     }}
     onKeyDown={e=>{
       if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();return}
       const rows=Array.from(e.currentTarget.querySelectorAll('button'))
       const index=rows.indexOf(e.target as HTMLButtonElement)
       const next=({ArrowUp:index-1,ArrowDown:index+1,Home:0,End:rows.length-1} as Record<string,number>)[e.key]
       if(next!==undefined){e.preventDefault();rows[Math.max(0,Math.min(next,rows.length-1))].focus()}
     }}>
     {options.map((option,index)=>{
       const icon=equipment(column,index)
       return <button key={option} type="button" role="option" aria-selected={index===value}
         tabIndex={-1} onClick={()=>{choose(index);close()}}>
         {column<2&&(icon?<img src={icon} alt=""/>:<span className="camera-auto">A</span>)}
         {option}{index===value&&<Check size={15}/>}
       </button>
     })}
   </div>}
 </>
}
export function LookBar({value,save,video,trigger}:{trigger?:(open:(n:number)=>void)=>React.ReactNode,value:PresetSelection,save:(v:PresetSelection,key:typeof keys[number])=>void,video:boolean}){
 const [panel,set]=useState(-1)
 const i=Math.max(0,panel), title=titles[i],k=keys[i]
 const [wheel,turn]=useState([0,0,0,0]),[pick,select]=useState(0),[search,find]=useState(''),[grid,tile]=useState(false),[tab,show]=useState(0)
 const {fav,toggle}=useFavorites()
 const [recent,remember]=useState<string[]>(()=>JSON.parse(localStorage.higgRecent||'[]'))
 const close=()=>set(-1)
 useEffect(()=>{if(panel<0)return;const key=(e:KeyboardEvent)=>{if(e.key==='Escape')close()};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[panel])
 function open(n:number){
   remember(JSON.parse(localStorage.higgRecent||'[]'))
   set(n);find('');show(0);tile(n===1||n===2);select(Math.max(0,looks[n].indexOf(value[keys[n]]||'')))
   turn(wheels.map((w,j)=>Math.max(0,w.indexOf(value.camera?.split(' · ')[j]||''))))
 }
 const labels=wheel.map((v,j)=>wheels[j][v])
 function step(j:number,d:number){turn(old=>old.map((v,m)=>m===j?Math.max(0,Math.min(wheels[j].length-1,v+d)):v))}
 const list=looks[i].map((name,j)=>({name,j})).filter(({name})=>name.includes(search)&&(!tab||(tab===1?fav:recent).includes(name)))
 const current=list.some(x=>x.j===pick)?pick:list[0]?.j
 function shift(d:number){select(list[(list.findIndex(x=>x.j===current)+d+list.length)%list.length]?.j??0)}
 function confirm(){
   const v=i===4?(wheel.some(Boolean)?labels.join(' · '):undefined):looks[i][current]
   if(v&&i!==4){const a=[v,...recent.filter(x=>x!==v)];remember(a);localStorage.higgRecent=JSON.stringify(a)}
   save({...value,[k]:v},k);close()
 }
 return <>{trigger?trigger(open):<div className="look-row">
 {titles.map((name,n)=>{
   if(!video&&n===3)return null
   const key=keys[n],selected=value[key]
   const parts=n===4&&selected?selected.split(' · '):[]
   const text=parts.length?parts.filter(x=>x!=='Auto').join(' · '):selected
   return <div key={key} className="look-slot">
    <button type="button" aria-label={name} className={selected?'chosen':''} onClick={()=>open(n)}>
      <LookIcon i={n} label={selected}/><span>{text||name}</span>
    </button>
    {selected&&<>
      <button type="button" className="look-clear" aria-label={'清除'+name} onClick={()=>save({...value,[key]:undefined},key)}><X size={10}/></button>
      <div className="look-tip" role="tooltip">{parts.length?[Camera,Video,Focus,Aperture].map((Icon,j)=>
        <div key={j}><Icon size={14}/>{parts[j]||'Auto'}</div>):selected}</div>
    </>}
   </div>
 })}
 </div>}
 {panel>=0&&createPortal(<div className="look-mask fixed inset-0" onMouseDown={e=>{e.stopPropagation();if(e.target===e.currentTarget)close()}} onClick={e=>e.stopPropagation()} onWheel={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
 <section className="look-dialog" data-camera={i===4||undefined} role="dialog" aria-label={title+'设置'} onKeyDown={e=>{if(e.key==='Escape')close()}}>
 <header><b>{i===4?'相机设置':'影视指导'}</b>{i===4&&wheel.some(Boolean)&&<button className="camera-reset" onClick={()=>turn([0,0,0,0])}><RotateCcw size={14}/>全部重置</button>}<button aria-label="关闭" onClick={close}><X size={16}/></button></header>
 {i===4?<><CameraPreview wheel={wheel}/>
 <div className="wheels">{[Camera,Video,Focus,Aperture].map((Icon,j)=><div key={j} data-selected={wheel[j]>0} onWheel={e=>step(j,Math.sign(e.deltaY))}>
 <button aria-label={'上一项'+['相机','镜头','焦距','光圈'][j]} disabled={!wheel[j]} onClick={()=>step(j,-1)}><ChevronUp size={16}/></button>
 <CameraMenu column={j} value={wheel[j]} choose={m=>step(j,m-wheel[j])}><div key={wheel[j]} className="dial-value">{j===2&&wheel[j]?<strong>{parseInt(labels[j])}</strong>:equipment(j,wheel[j])?<img className="equipment" alt="" src={equipment(j,wheel[j])!}/>:<Icon size={27}/> }{j===2&&wheel[j]?'mm':labels[j]}</div></CameraMenu>
 <button aria-label={'下一项'+['相机','镜头','焦距','光圈'][j]} disabled={wheel[j]===wheels[j].length-1} onClick={()=>step(j,1)}><ChevronDown size={16}/></button>
 <b>{['相机','镜头','焦距','光圈'][j]}</b></div>)}</div></>:<>
 <nav>{[('我的'+title),i===0?'影视风格':'官方'+title,...(i===0?['最近使用']:[])].map((name,j)=><button key={name} aria-selected={tab===[1,0,2][j]} onClick={()=>show([1,0,2][j])}>{name}</button>)}<Search size={15}/><input placeholder={'搜索'+title} value={search} onChange={e=>find(e.target.value)}/><button title="视图" onClick={()=>tile(!grid)}><Grid2X2 size={17}/>{grid?'画廊':'宫格'}</button></nav>
 <main className={grid?'look-grid':'look-gallery'}>{!list.length?'暂无匹配的预设':(grid?list:[-1,0,1].map(d=>list[(list.findIndex(x=>x.j===current)+d+list.length)%list.length])).map(({name,j},m)=><article key={grid?name:m} aria-selected={j===current} onClick={()=>select(j)}>
 <Preview i={i} j={j} playing={!grid&&m===1}/><div>{name}<button title="收藏" onClick={e=>{e.stopPropagation();toggle(name)}}><Star size={15} fill={fav.includes(name)?'#ffda79':'none'}/></button></div></article>)}</main>
 {current!==undefined&&<aside>{!grid&&<button onClick={()=>shift(-1)}>‹</button>}{cue(i,current,looks[i][current])}{!grid&&<button onClick={()=>shift(1)}>›</button>}</aside>}</>}
 <footer>{i!==4&&<button onClick={()=>{save({...value,[k]:undefined},k);close()}}>重置</button>}{i!==4&&<button onClick={close}>取消</button>}<button disabled={i!==4&&current===undefined} onClick={confirm}>{i===4?'确认':'确定'}</button></footer>
 </section></div>,document.body)}
 </>
}
