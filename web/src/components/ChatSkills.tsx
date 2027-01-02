import {useEffect,useRef,useState} from 'react'
import {Check,Search,Star,Upload,X} from 'lucide-react'
import type {PromptSkillItem} from '../types/canvas'

const categories=['推荐','专业影视','商业广告','短剧漫剧','动漫游戏','音乐MV','自媒体创作','通用技能','发现']
function category(s:PromptSkillItem){
  const key=s.id+' '+s.name
  if(/commercial|广告|商业/.test(key))return 2
  if(/manju|短剧|漫剧|女频|男频/.test(key))return 3
  if(/game|anime|动漫|游戏/.test(key))return 4
  if(/music|音乐|MV/.test(key))return 5
  if(/social|^mg_|短视频/.test(key))return 6
  if(/film|storyboard|shot|action|表演|镜头|电影/.test(key))return 1
  return 7
}
function saved(key:string):string[]{
  try{const ids=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(ids)?ids:[]}catch{return []}
}
const builtins=new Set(["action_impact_frames", "cinematic_film_director", "commercial_portrait_consistency", "continuity_check", "facial_acting", "game_scene", "guofeng_anime_aesthetics", "mg_bauhaus", "mg_caption", "mg_cel", "mg_collage", "mg_flat_vector", "mg_glass", "mg_hud", "mg_isometric", "mg_line_art", "mg_liquid", "mg_morph", "mg_pixel", "mg_render", "mg_sticker", "mg_synthwave", "music_cut", "shot_language", "social_hook", "storyboard_cinema_h3", "storyboard_commercial_tvc", "storyboard_manju_fast", "storyboard_wuxia_action"])
export function skillSource(id=''){
  if(id.startsWith('adil_'))return 'Adil'
  if(id.startsWith('local_web_'))return 'LibTV'
  return builtins.has(id)&&!saved('hig.mySkills').includes(id)?'内置':'私人'
}

export function SkillCover({id=''}:{id?:string}){
  const article=/^adil_(\d+)_/.exec(id)?.[1]
  const src=article&&!['30','31','42','43','45','48'].includes(article)
    ? '/adil-covers/'+article+'.webp'
    : /^mg_|music|shot|action|facial|portrait|anime|game/.test(id)&&!article
      ? '/direction/still-style'+Array.from(id).reduce((v,x)=>v+x.charCodeAt(0),0)%16+'.webp' : ''
  return <span className="skill-cover">
    {src?<img loading="lazy" alt="" src={src} onError={e=>e.currentTarget.hidden=true}/>:null}
    <span>{id?skillSource(id):'Skill'}</span>
  </span>
}
export function ChatSkills({embedded=false,action,refresh,items,selected,choose,close,upload}:{embedded?:boolean,action?:string,refresh:()=>Promise<unknown>,items:PromptSkillItem[],selected:string[],choose:(id:string)=>void,close:()=>void,upload:()=>void}){
  const ref=useRef<HTMLDialogElement>(null)
  const [tab,page]=useState(0),[cat,filter]=useState(0),[q,search]=useState('')
  const [stars,star]=useState(()=>saved('hig.skillStars'))
  const mine=saved('hig.mySkills')
  useEffect(()=>{if(embedded)return;const el=ref.current!;el.showModal();return ()=>el.close()},[embedded])
  const [source,setSource]=useState(()=>{
    try{return Number(localStorage.getItem('hig.skillSource'))||0}catch{return 0}
  })
  const [online,setOnline]=useState(false)
  const [space,setSpace]=useState(()=>localStorage.getItem('hig.testSpace')||'')
  const [results,setResults]=useState<{name:string,description:string,skillRefId:string,version:string}[]>([])
  const [keyword,setKeyword]=useState('')
  async function requestCatalog(ref?:string){
    const query=ref?keyword:q.trim()
    if(!query){setNotice('先在搜索框输入关键词');return}
    if(ref&&!/^\d+$/.test(space)){setNotice('请输入测试画布链接中的 spaceId 数字');return}
    if(ref&&!window.confirm('获取「'+results.find(x=>x.skillRefId===ref)?.name+'」？优先使用本地缓存。未命中将在空间 '+space+' 发起最多 6 次纯文字对话，可能消耗积分。对话版可能有遗漏。'))return
    setSyncing(true);setNotice(ref?'正在检查缓存并获取技能，请保持窗口打开…':'正在搜索 LibTV…')
    try{
      const response=await fetch('/api/prompt-skills/libtv-online',{method:'POST',headers:{'Content-Type':'application/json','X-Hig-Sync':'1'},body:JSON.stringify({query,ref,space,confirm:!!ref})})
      const data=await response.json()
      if(!response.ok)throw Error(data.error)
      if(ref){
        await refresh()
        localStorage.setItem('hig.testSpace',space)
        setOnline(false);search('');filter(0);page(0)
        setNotice(data.name+' · '+data.status+' · '+data.rounds+' 轮对话')
      }else{
        setKeyword(query);setResults(data.items);setOnline(true)
        setNotice(data.items.length?'找到 '+data.items.length+' 项，最多显示 20 项':'未找到相关技能')
      }
    }catch(e){setNotice(e instanceof Error?e.message:'请求失败')}
    finally{setSyncing(false)}
  }
  const [syncing,setSyncing]=useState(false)
  const [notice,setNotice]=useState('')
  const origin=(id:string)=>id.startsWith('adil_')?4:id.startsWith('local_web_')?1:mine.includes(id)||!builtins.has(id)?2:3
  const labels=['全部','LibTV','私人','内置','Adil']
  function switchSource(i:number){
    setOnline(false);setSource(i);filter(0);search('');page(0);setNotice('')
    try{localStorage.setItem('hig.skillSource',String(i))}catch{}
  }
  async function sync(){
    setSyncing(true)
    try{
      const res=await fetch('/api/prompt-skills/libtv-desktop',{method:'POST',headers:{'X-Hig-Sync':'1'}})
      if(!res.ok)throw Error()
      const rows:{status:string,name:string,reason?:string}[]=await res.json()
      await refresh()
      const skipped=rows.filter(r=>r.status==='跳过')
      setNotice(!rows.length?'桌面端和默认下载目录均未发现技能包。其他目录请用「导入 LibTV」。':
        '已检查 '+rows.length+' 项，新增或更新 '+rows.filter(r=>['已新增','已更新'].includes(r.status)).length+' 项'+(skipped.length?'，跳过 '+skipped.length+' 项 · '+skipped[0].name+' '+skipped[0].reason:''))
    }catch{setNotice('同步失败，请检查本地服务和技能目录。')}
    finally{setSyncing(false)}
  }
  const list=items.filter(s=>(!source||origin(s.id)===source)&&(!tab||stars.includes(s.id))&&
    (!cat||category(s)===cat||(cat===8&&!selected.includes(s.id)&&!stars.includes(s.id)))&&
    (s.name+s.description+s.id).toLowerCase().includes(q.trim().toLowerCase()))
  if(!cat)list.sort((a,b)=>Number(b.id.startsWith('mg_'))*-1+Number(a.id.startsWith('mg_')))
  const content = (
    <div className="skill-browser flex h-full flex-col gap-4 p-5 sm:p-7">
      <div className="flex flex-wrap items-center gap-4 text-sm font-semibold">{['技能','收藏'].map((name,i)=><button key={name} className={tab===i?'text-white':'text-zinc-400 hover:text-white'} onClick={()=>{page(i);filter(0);search('')}}>{name}</button>)}
        <a className="ml-auto text-xs text-zinc-400 hover:text-white" href="/skill-import.html" target="_blank" rel="noopener">导入 LibTV</a><button onClick={upload} className=" flex items-center gap-1 text-xs text-zinc-400 hover:text-white"><Upload size={14}/>导入私人技能</button>
        {!embedded&&<button aria-label="关闭技能库" onClick={close}><X size={17}/></button>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="技能来源" className="flex flex-wrap gap-1 rounded-xl bg-black/25 p-1">
          {labels.map((label,i)=><button key={label} aria-pressed={source===i} onClick={()=>switchSource(i)}
            className="rounded-lg px-3 py-1.5 text-xs text-zinc-400 transition-colors hover:text-white aria-pressed:bg-[#353535] aria-pressed:text-white">
            {label}<span className="ml-1.5 text-[11px] tabular-nums opacity-60">{items.filter(s=>(!i||origin(s.id)===i)&&(!tab||stars.includes(s.id))).length}</span>
          </button>)}
        </div>
        {!embedded&&source===1&&<button title="读取 LibTV 桌面端技能和用户 Downloads 下的 LibTV-*.json" disabled={syncing} onClick={sync} className="rounded-lg bg-white/5 px-3 py-2 text-xs hover:bg-white/10 disabled:opacity-50">{syncing?'同步中…':'同步桌面端与下载包'}</button>}
        {!embedded&&source===1&&<button disabled={syncing} onClick={()=>requestCatalog()} className="rounded-lg bg-white px-3 py-2 text-xs text-black disabled:opacity-50">搜 LibTV 在线库</button>}
        {online&&<button className="text-xs" onClick={()=>{setOnline(false);setNotice('')}}>返回本地</button>}
        {source===1&&notice&&<span role="status" className="text-xs text-zinc-400">{notice}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="skill-categories flex flex-wrap gap-1">{categories.map((c,i)=><button key={c} onClick={()=>filter(i)} aria-pressed={cat===i} className="rounded-full px-3 py-2 text-xs font-medium text-zinc-400 hover:text-white aria-pressed:bg-white/10 aria-pressed:text-white">{c}</button>)}</div>
        <label className="ml-auto flex items-center gap-2 rounded-xl bg-white/[.055] px-3 py-2 text-zinc-400"><Search size={15}/><input placeholder="搜索技能…" value={q} onChange={e=>search(e.target.value)} className="w-40 bg-transparent text-sm text-white outline-none"/></label>
      </div>
      <div className="skill-grid grid min-h-0 grid-cols-1 content-start gap-4 overflow-y-auto pr-1 md:grid-cols-2" style={{scrollbarWidth:'thin',colorScheme:'dark'}}>
        {online&&<div className="col-span-full flex flex-wrap items-center gap-3 text-xs text-zinc-400">测试空间
          <input className="rounded-lg bg-white/10 p-2 text-white" placeholder="spaceId 或画布链接" value={space} onChange={e=>setSpace(e.target.value.match(/spaceId=(\d+)/)?.[1]||e.target.value.trim())}/>
          使用本机 Codex 的 LibTV 授权 · 仅在确认获取后对话
        </div>}
        {online&&results.map(item=><article key={item.skillRefId} className="rounded-2xl border border-white/10 p-4">
          <button disabled={syncing} onClick={()=>requestCatalog(item.skillRefId)} className="float-right rounded-lg bg-white/10 px-3 py-2 text-xs hover:bg-white/20 disabled:opacity-40">获取</button>
          <strong className="text-sm">{item.name}</strong><span className="ml-2 text-xs text-zinc-500">{item.version}</span>
          <p className="mt-2 line-clamp-3 text-xs leading-5 text-zinc-400">{item.description}</p>
        </article>)}
        {!online&&!list.length&&<div className="col-span-full py-16 text-center text-sm text-zinc-400">{source===2&&!items.some(s=>origin(s.id)===2)?'导入本机的 .md、.txt 或 .json 技能文件':tab===1&&!stars.length?'点击星标收藏常用技能':'没有匹配的技能'}</div>}
        {!online&&list.map((s)=>{
          const active=selected.includes(s.id),fav=stars.includes(s.id)
          return <article key={s.id} className="relative">
            <button title={action ? s.name + " · 双击" + action : s.name} aria-pressed={active} onClick={e=>{if(!embedded||!e.detail)choose(s.id)}}
              onDoubleClick={()=>{if(embedded)choose(s.id)}} className="flex h-[118px] w-full items-stretch gap-3 rounded-[20px] border border-white/10 p-1 text-left transition-colors hover:bg-white/[.055] aria-pressed:border-white/50">
              <SkillCover id={s.id}/>
              <span className="flex min-w-0 flex-1 flex-col py-2 pr-2">
                <strong className="truncate text-sm">{s.name}</strong>
                <span className="mt-1 line-clamp-2 text-xs leading-5 text-zinc-400">{s.description||s.name}</span>
                <span className="mt-auto flex items-center gap-1 text-xs text-zinc-400">{active?<><Check size={13}/>已引用</>:action || (categories[category(s)] || '技能')}</span>
              </span>
            </button>
            <button aria-label={(fav?'取消收藏':'收藏')+s.name} aria-pressed={fav} className="absolute bottom-2 right-3 rounded-lg p-2 text-zinc-400 hover:bg-white/10 aria-pressed:text-amber-300" onClick={()=>{
              const next=fav?stars.filter(id=>id!==s.id):[...stars,s.id]
              star(next);localStorage.setItem('hig.skillStars',JSON.stringify(next))
            }}><Star size={15} fill={fav?'currentColor':'none'}/></button>
          </article>
        })}
      </div>
    </div>
  )
  if(embedded)return <section className="plaza-skills" onKeyDown={e=>e.stopPropagation()}>{content}</section>
  return <dialog ref={ref} data-keep-agent="" onCancel={close} onKeyDown={e=>e.stopPropagation()}
    onClick={e=>{if(e.target===ref.current)close()}}
    className="m-auto h-[88vh] w-[min(1120px,95vw)] overflow-hidden rounded-3xl border border-white/10 bg-[#171717] p-0 text-zinc-100 shadow-2xl backdrop:bg-black/60">
    {content}
  </dialog>
}
