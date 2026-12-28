import React,{useState,useEffect} from 'react'
import {createPortal} from 'react-dom'
import {Camera,Video,Focus,Aperture,ChevronUp,ChevronDown,X,Star,Grid2X2,Search} from 'lucide-react'
import {looks,wheels,cue} from '../data/looks'
import type {PresetSelection} from '../types/canvas'
const keys=['style','palette','composition','rhythm','camera'] as const
const titles=['风格','配色','构图','节奏','相机']

function Preview({i,j,playing}:{i:number,j:number,playing:boolean}){
 const animated=i===0||i===3
 const name=keys[i]+j+'.webp'
 const [hover,setHover]=useState(false)
 const animate=animated&&(playing||hover)&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches
 return <div className="look-art" onPointerEnter={()=>setHover(true)} onPointerLeave={()=>setHover(false)}>
   <img draggable={false} loading="lazy" decoding="async" alt={looks[i][j]} src={'/direction/'+(animated?'still-':'')+name}/>
   {animate&&<img key={name} draggable={false} decoding="async" alt="" src={'/direction/'+name}/>}
 </div>
}
function equipment(column:number,index:number){
 if(!index||column===2)return null
 return '/direction/camera'+([0,9,0,19][column]+index-1)+'.webp'
}
export function LookBar({value,save,video}:{value:PresetSelection,save:(v:PresetSelection)=>void,video:boolean}){
 const [panel,set]=useState(-1)
 const i=Math.max(0,panel), title=titles[i],k=keys[i]
 const [wheel,turn]=useState([0,0,0,0]),[pick,select]=useState(0),[search,find]=useState(''),[grid,tile]=useState(false),[tab,show]=useState(0)
 const [fav,store]=useState<string[]>(()=>JSON.parse(localStorage.higgFav||'[]'))
 const [recent,remember]=useState<string[]>(()=>JSON.parse(localStorage.higgRecent||'[]'))
 const close=()=>set(-1)
 useEffect(()=>{if(panel<0)return;const key=(e:KeyboardEvent)=>{if(e.key==='Escape')close()};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[panel])
 function open(n:number){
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
   save({...value,[k]:v});close()
 }
 return <div className="look-row">
 {titles.map((name,n)=>!video&&n===3?null:<button key={name} className={value[keys[n]]?'chosen':''} onClick={()=>open(n)} title={value[keys[n]]||name}>
 <img src={'/direction/icon'+n+'.png'} width={42} height={33} alt="" draggable={false}/><span>{value[keys[n]]||name}</span></button>)}
 {panel>=0&&createPortal(<div className="look-mask fixed inset-0" onMouseDown={e=>{e.stopPropagation();if(e.target===e.currentTarget)close()}} onClick={e=>e.stopPropagation()} onWheel={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
 <section className="look-dialog" role="dialog" aria-label={title+'设置'} onKeyDown={e=>{if(e.key==='Escape')close()}}>
 <header><b>{i===4?'相机设置':'影视指导'}</b><button onClick={close}><X size={16}/></button></header>
 {i===4?<><div className="viewfinder"><div style={{filter:'blur('+[0,1.1,.4,0][wheel[3]]+'px)',transform:'scale('+[1,1,1.03,1.08,1.14,1.25,1.45,1.7][wheel[2]]+')'}}/><aside>16:9　 {labels[2]}　 {labels[3]}　 ISO Auto　 WB 5600K　 BAT 100%</aside></div>
 <div className="wheels">{[Camera,Video,Focus,Aperture].map((Icon,j)=><div key={j} onWheel={e=>step(j,Math.sign(e.deltaY))}>
 <button disabled={!wheel[j]} onClick={()=>step(j,-1)}><ChevronUp size={16}/></button>
 <label>{equipment(j,wheel[j])?<img className="equipment" alt="" src={equipment(j,wheel[j])!}/>:<Icon size={27}/> }{labels[j]}<select aria-label={['相机','镜头','焦距','光圈'][j]} value={wheel[j]} onChange={e=>step(j,Number(e.target.value)-wheel[j])}>{wheels[j].map((v,m)=><option key={v} value={m}>{v}</option>)}</select></label>
 <button disabled={wheel[j]===wheels[j].length-1} onClick={()=>step(j,1)}><ChevronDown size={16}/></button>
 <b>{['相机','镜头','焦距','光圈'][j]}</b></div>)}</div></>:<>
 <nav>{[('我的'+title),i===0?'影视风格':'官方'+title,...(i===0?['最近使用']:[])].map((name,j)=><button key={name} aria-selected={tab===[1,0,2][j]} onClick={()=>show([1,0,2][j])}>{name}</button>)}<Search size={15}/><input placeholder={'搜索'+title} value={search} onChange={e=>find(e.target.value)}/><button title="视图" onClick={()=>tile(!grid)}><Grid2X2 size={17}/>{grid?'画廊':'宫格'}</button></nav>
 <main className={grid?'look-grid':'look-gallery'}>{!list.length?'暂无匹配的预设':(grid?list:[-1,0,1].map(d=>list[(list.findIndex(x=>x.j===current)+d+list.length)%list.length])).map(({name,j},m)=><article key={grid?name:m} aria-selected={j===current} onClick={()=>select(j)}>
 <Preview i={i} j={j} playing={!grid&&m===1}/><div>{name}<button title="收藏" onClick={e=>{e.stopPropagation();const a=fav.includes(name)?fav.filter(x=>x!==name):[...fav,name];store(a);localStorage.higgFav=JSON.stringify(a)}}><Star size={15} fill={fav.includes(name)?'#ffda79':'none'}/></button></div></article>)}</main>
 {current!==undefined&&<aside>{!grid&&<button onClick={()=>shift(-1)}>‹</button>}{cue(i,current,looks[i][current])}{!grid&&<button onClick={()=>shift(1)}>›</button>}</aside>}</>}
 <footer><button onClick={()=>{save({...value,[k]:undefined});close()}}>重置</button>{i!==4&&<button onClick={close}>取消</button>}<button disabled={i!==4&&current===undefined} onClick={confirm}>{i===4?'确认':'确定'}</button></footer>
 </section></div>,document.body)}
 </div>
}
