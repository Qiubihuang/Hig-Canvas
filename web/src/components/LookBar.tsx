import {CameraPreview} from './CameraPreview'
import React,{useState,useEffect} from 'react'
import {createPortal} from 'react-dom'
import {RotateCcw,Camera,Video,Focus,Aperture,ChevronUp,ChevronDown,X,Star,Grid2X2,Search} from 'lucide-react'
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
 <label><div key={wheel[j]} className="dial-value">{j===2&&wheel[j]?<strong>{parseInt(labels[j])}</strong>:equipment(j,wheel[j])?<img className="equipment" alt="" src={equipment(j,wheel[j])!}/>:<Icon size={27}/> }{j===2&&wheel[j]?'mm':labels[j]}</div><select aria-label={['相机','镜头','焦距','光圈'][j]} value={wheel[j]} onChange={e=>step(j,Number(e.target.value)-wheel[j])}>{wheels[j].map((v,m)=><option key={v} value={m}>{v}</option>)}</select></label>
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
