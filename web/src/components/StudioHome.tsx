import {Trash2,FolderPlus,SquarePlus,FolderClosed,MoreHorizontal} from 'lucide-react'
import {api} from '../services/api'
import {previewUrl} from './PreviewTile'
import {useEffect,useRef,useState,useMemo} from 'react';
import {House,Layers,Images,Folder,Plus,LayoutGrid,Scissors,Workflow,Cloud,Settings,FolderOpen,ArrowUp,Clapperboard,Search,ArrowRight,Sparkles,Image as ImageIcon,Film,ChevronDown,Check} from 'lucide-react';
import {useStudioStore} from '../store/studioStore';

const links=[
 ['首页',House,null],['节点列表',Layers,'nodes'],['素材广场',Images,'plaza'],['资产库',Folder,'assets'],['添加节点',Plus,'add'],['全部功能',LayoutGrid,'tools'],
 ['剪辑器',Scissors,'editor'],['Higgsfield',Cloud,'cloud'],['系统设置',Settings,'api']
] as const;
const tile='flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/[.07] bg-[#1b1b1d] hover:bg-[#222225] hover:border-white/[.16] hover:shadow-[0_14px_34px_rgba(0,0,0,0.45)] transition';
const quick='flex items-center gap-2 rounded-lg border border-white/[.08] bg-white/[.025] px-3 py-2 text-zinc-300 hover:bg-white/[.07]';
export function StudioHome({enter}:{enter:()=>void}){
 const canvases=useStudioStore(s=>s.canvases);
 const activeId=useStudioStore(s=>s.activeCanvasId);
 const nodes=useStudioStore(s=>s.nodes);
 const online=useStudioStore(s=>s.comfy.connected);
 const jobs=useStudioStore(s=>s.queueJobs.filter(j=>j.status==="running"||j.status==="queued").length);
 const file=useRef<HTMLInputElement>(null);
 const [idea,setIdea]=useState('');
 const [query,setQuery]=useState('');
 const [kind,setKind]=useState<'image'|'video'>('image');
 const [kindOpen,setKindOpen]=useState(false);
 const kindMenuRef=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(!kindOpen)return;
  const onDown=(e:MouseEvent)=>{
   if(kindMenuRef.current&&!kindMenuRef.current.contains(e.target as Node))setKindOpen(false);
  };
  window.addEventListener('mousedown',onDown);
  return ()=>window.removeEventListener('mousedown',onDown);
 },[kindOpen]);
 const state=useStudioStore.getState;
 type Page={id:string;name:string;cover?:string;count:number;match:boolean}
 type Project={updatedAt?:string;id:string;name:string;activeCanvasId:string;pages:Page[]}
 const projectId=useStudioStore(s=>s.projectId)
 const projectName=useStudioStore(s=>s.projectName)
 const [remote,setRemote]=useState<Project[]>([])
 const [mode,setMode]=useState<'projects'|'create'|'archive'>('projects')
 const [loading,setLoading]=useState(true)
 const [loadError,setLoadError]=useState(false)
 const [reload,setReload]=useState(0)
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const [draft,setDraft]=useState<string|null>(null)
 useEffect(()=>{
   const controller=new AbortController()
   setLoading(true)
   const timer=setTimeout(async()=>{
     try{
       const response=await fetch('/api/projects/home?q='+encodeURIComponent(query.trim()),{signal:controller.signal,cache:'no-store'})
       if(!response.ok)throw Error()
       const data=await response.json()
       if(!Array.isArray(data.projects))throw Error()
       if(!controller.signal.aborted){setRemote(data.projects);setLoadError(false)}
     }catch{if(!controller.signal.aborted)setLoadError(true)}
     finally{if(!controller.signal.aborted)setLoading(false)}
   },query?180:0)
   return ()=>{clearTimeout(timer);controller.abort()}
 },[query,reload,projectId])
 const projects=useMemo(()=>{
   const terms=query.trim().toLowerCase().split(/\s+/)
   const current:Project={updatedAt:remote.find(p=>p.id===projectId)?.updatedAt,id:projectId,name:projectName,activeCanvasId:activeId,pages:canvases.map(c=>{
     const list=c.id===activeId?nodes:c.nodes
     const text=query?[projectName,c.name,...list.map(n=>n.title+' '+n.prompt)].join(' ').toLowerCase():''
     return {id:c.id,name:c.name,count:list.length,match:terms.every(t=>text.includes(t)),
       cover:list.find(n=>n.kind==='image'&&n.mediaUrl)?.mediaUrl||list.find(n=>n.lastFrameUrl)?.lastFrameUrl||list.find(n=>n.kind==='video'&&n.mediaUrl)?.mediaUrl}
   })}
   const pinned=(id:string)=>Number(!!localStorage.getItem('pin:'+id))
   return [current,...remote.filter(p=>p.id!==projectId)].sort((a,b)=>pinned(b.id)-pinned(a.id))
 },[remote,projectId,projectName,activeId,canvases,nodes,query])
 const archived=(p:Project)=>!!localStorage.getItem('archive:'+p.id)
 const visible=projects.filter(p=>!archived(p)&&p.pages.some(c=>c.match))
 const archive=projects.filter(p=>archived(p)&&p.pages.some(c=>c.match))
 const [folder,setFolder]=useState('')
 const [folders,setFolders]=useState<string[]>(()=>JSON.parse(localStorage.getItem('hig.folders')||'[]'))
 const [moving,move]=useState('')
 const [creatingFolder,setCreatingFolder]=useState(false)
 const [trash,setTrash]=useState<{id:string;name:string}[]|null>(null)
 const folderOf=(id:string)=>localStorage.getItem('hig.folder:'+id)||''
 function addFolder(){
   const name=draft?.trim()
   if(!name)return
   if(folders.includes(name)){setError('已有同名文件夹');return}
   const next=[...folders,name]
   localStorage.setItem('hig.folders',JSON.stringify(next));setFolders(next);setDraft(null);setCreatingFolder(false)
 }
 async function recycle(id?:string){
   try{
     if(id){
       const result=await fetch('/api/local/trash',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'projects',id})})
       if(!result.ok)throw Error()
       setReload(n=>n+1)
     }
     const r=await fetch('/api/local/trash')
     if(!r.ok)throw Error()
     setTrash((await r.json()).projects)
   }catch{setTrash(null);setError('回收站暂不可用，请稍后重试。')}
 }
 const cards=(mode==='archive'?archive:visible.filter(p=>query.trim()||folderOf(p.id)===folder)).map(p=>({p,c:p.pages.find(c=>c.match&&c.id===p.activeCanvasId)||p.pages.find(c=>c.match)!}))
 function newProject(){
   setCreatingFolder(false)
   const names=new Set(projects.map(p=>p.name))
   let name='未命名项目'
   for(let i=2;names.has(name);i++)name='未命名项目 '+i
   setDraft(name);setError('')
 }
 async function select(p?:Project,c?:Page){
   if(busy)return
   setBusy(true);setError('')
   try{
     const before=state()
     if(!p||p.id!==before.projectId){
       if(before.saveStatus!=='saved'&&!await before.saveToServer(true))throw Error('当前项目还未保存，请稍后重试。')
       await api.changeProject({action:p?'switch':'create',id:p?.id,currentId:before.projectId,name:draft?.trim()})
       await state().bootstrap(true)
       if(p?state().projectId!==p.id:state().projectId===before.projectId)throw Error('加载项目失败，请刷新页面。')
     }
     if(!p&&folder)localStorage.setItem('hig.folder:'+state().projectId,folder)
     if(c)state().switchCanvas(c.id)
     open()
   }catch(e){setError((e as Error).message);setBusy(false)}
 }
 function open(){
   localStorage.setItem('visit-'+state().activeCanvasId,String(Date.now()));
   enter();
 }
 function start(){state().createCanvas();open()}
 function importFiles(files:File[]){
   if(!files.length)return;
   start();
   requestAnimationFrame(()=>window.dispatchEvent(new CustomEvent('studio-import',{detail:files})));
 }
 function navigate(tab:typeof links[number][2]){
   if(!tab)return;
   open();
   if(tab==='editor')state().setEditorDockOpen(true);
   else if(tab==='api')window.dispatchEvent(new Event('studio-api-settings'));
   else useStudioStore.setState({activeSidebarTab:tab,sidebarExpanded:true});
 }
 return <div data-studio-home className="fixed inset-0 z-[250] flex bg-[#121212] text-[13px] text-zinc-100"

 onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'){if(busy)return;if(trash){setTrash(null);return}if(moving){move('');return}if(draft!==null){setDraft(null);setError('');return}if(kindOpen){setKindOpen(false);return}setMode('projects');setFolder('')}}} onWheel={e=>e.stopPropagation()}
 onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();importFiles(Array.from(e.dataTransfer.files))}}>
 {busy&&<div className="absolute inset-0 z-50 grid place-items-center bg-black/60">正在打开项目…</div>}
 <aside className="flex w-16 shrink-0 flex-col gap-0.5 overflow-auto border-r border-white/[.07] p-2 md:w-[236px]">
 <div className="mb-4 flex h-10 items-center gap-2 px-2 text-base font-bold"><img alt="" src="/hig-icons/icon-libtv.svg" className="w-6"/><span className="hidden md:block">Hig画布</span></div>
 {([['创作',SquarePlus,'create'],['项目',FolderClosed,'projects'],['资产',FolderOpen,'assets'],['全部功能',LayoutGrid,'tools']] as const).map(([name,Icon,id])=>
 <button key={id} title={name} onClick={()=>{if(id==='create'||id==='projects'){setMode(id);setFolder('');setQuery('')}else navigate(id)}} className={'flex h-8 items-center gap-2 rounded-lg px-2.5 text-left font-medium hover:bg-white/5 '+(mode===id?'bg-[#202020]':'')}><Icon size={15}/><span className="hidden md:inline">{name}</span></button>)}
 <div className="mt-auto"/>
 <button className="flex items-center gap-2 p-2 text-zinc-400 hover:text-white" title="继续当前项目" onClick={open}><ArrowRight size={15}/><span className="hidden truncate md:inline">继续 · {projectName}</span></button>
 <button className="flex items-center gap-2 p-2 text-zinc-400 hover:text-white" title="系统设置" onClick={()=>navigate('api')}><Settings size={15}/><span className="hidden md:inline">系统设置</span></button></aside>
 <main className="min-w-0 flex-1 overflow-auto"><div className="mx-auto max-w-[1464px] px-6 pb-12 pt-14 lg:px-8">
 {mode==='create'?<div className="space-y-4">
 <div className="grid min-h-40 gap-4 sm:grid-cols-[2.7fr_1fr]">
 <button className={tile+' group py-5'} onClick={newProject}><Plus size={40} className="rounded-xl border border-white/[.08] bg-white/[.04] p-2 text-zinc-200 group-hover:text-sky-300"/>新建项目</button>
 <button className={tile+' group py-5'} onClick={()=>file.current?.click()}><FolderOpen size={30} strokeWidth={1.6} className="text-zinc-300 group-hover:text-emerald-400"/>导入到当前项目<span className="text-xs text-zinc-400">在新画布中打开</span></button>
 <input hidden type="file" multiple ref={file} accept="image/*,video/*,.txt,.md,.pdf,.docx,.xlsx,.xls,.csv" onChange={e=>importFiles(Array.from(e.target.files||[]))}/>
 </div>
 <div className="flex items-center gap-2 text-xs text-zinc-400"><Folder size={14}/>当前项目 <button className="max-w-[50%] truncate text-zinc-100 hover:text-sky-300" onClick={open}>{projectName}</button><button className={quick+' ml-auto'} onClick={start}><Plus size={14}/>新建画布</button></div>
 <section className="rounded-2xl border border-white/[.07] bg-[#1b1b1d] p-4">
 <form className="flex items-center gap-3 rounded-xl border border-white/10 bg-[#141416] px-4 py-3 focus-within:border-sky-400/45" onSubmit={e=>{e.preventDefault();if(!idea.trim())return;start();state().addNode(kind,220,170,{prompt:idea.trim()})}}>
 <Sparkles size={18} className="text-sky-300"/><input className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-zinc-500" placeholder="写下创意，在新画布里开始创作" value={idea} onChange={e=>setIdea(e.target.value)}/>
 <div ref={kindMenuRef} className="relative shrink-0">
  <button
   type="button"
   aria-label="节点类型"
   aria-haspopup="listbox"
   aria-expanded={kindOpen}
   onClick={()=>setKindOpen(v=>!v)}
   className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium outline-none transition-colors ${
    kindOpen
     ?'border-sky-400/50 bg-sky-500/15 text-sky-200'
     :'border-white/[.09] bg-white/[.04] text-zinc-200 hover:border-white/[.18] hover:bg-white/[.08]'
   }`}
  >
   {kind==='image'?<ImageIcon size={13} className="text-sky-300"/>:<Film size={13} className="text-violet-300"/>}
   <span>{kind==='image'?'图片':'视频'}</span>
   <ChevronDown size={13} className={`text-zinc-400 transition-transform duration-150 ${kindOpen?'rotate-180 text-sky-300':''}`}/>
  </button>
  {kindOpen&&(
   <div
    role="listbox"
    aria-label="选择节点类型"
    className="absolute right-0 top-[calc(100%+8px)] z-30 w-40 rounded-xl border border-white/[.10] bg-[#1c1c20]/95 p-1.5 shadow-[0_16px_40px_rgba(0,0,0,0.65)] backdrop-blur-xl"
   >
    {([
     {id:'image' as const,label:'图片',desc:'文生图 / 参考出图',Icon:ImageIcon,accent:'text-sky-300'},
     {id:'video' as const,label:'视频',desc:'文生视频 / 首尾帧',Icon:Film,accent:'text-violet-300'},
    ]).map(opt=>{
     const active=kind===opt.id;
     return (
      <button
       key={opt.id}
       type="button"
       role="option"
       aria-selected={active}
       onClick={()=>{setKind(opt.id);setKindOpen(false)}}
       className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
        active
         ?'bg-sky-500/[.16] text-white'
         :'text-zinc-300 hover:bg-white/[.07] hover:text-white'
       }`}
      >
       <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${active?'bg-sky-400/20':'bg-white/[.05]'}`}>
        <opt.Icon size={13} className={opt.accent}/>
       </span>
       <span className="min-w-0 flex-1">
        <span className="block text-xs font-medium leading-tight">{opt.label}</span>
        <span className="mt-0.5 block text-[10px] leading-tight text-zinc-400">{opt.desc}</span>
       </span>
       {active&&<Check size={13} className="shrink-0 text-sky-300"/>}
      </button>
     );
    })}
   </div>
  )}
 </div>
 <button title="创建节点" disabled={!idea.trim()} className="rounded-full bg-zinc-100 p-2 text-black disabled:bg-white/10 disabled:text-zinc-500"><ArrowUp size={16}/></button></form>
 <div className="mt-3 flex flex-wrap gap-2 text-xs"><button className={quick} onClick={()=>{start();state().setExpandedPanelNode(state().addNode('script',220,170).id)}}><Clapperboard size={15}/>剧本拆分</button>
 <button className={quick} onClick={()=>navigate('assets')}><Images size={15}/>打开资产库</button>
 <button className={quick} onClick={()=>navigate('cloud')}><Cloud size={15}/>Higgsfield</button>
 <button className={quick} onClick={()=>navigate('editor')}><Scissors size={15}/>剪辑器</button></div></section>
 </div>:<>
 <div className="mb-4 flex flex-wrap items-center gap-2">
 <button className="text-base font-semibold" onClick={()=>{setMode('projects');setFolder('');setQuery('')}}>画布项目</button>
 {folder&&<span className="text-zinc-400">/　{folder}</span>}
 {projects.some(archived)&&<button className="ml-3 text-sm text-zinc-400" onClick={()=>{setMode(mode==='archive'?'projects':'archive');setFolder('')}}>{mode==='archive'?'返回项目':'已归档'}</button>}
 <label className="ml-auto flex h-8 w-[200px] items-center gap-2 rounded-lg bg-[#202020] px-3 text-neutral-400"><Search size={15}/><input type="search" className="min-w-0 flex-1 bg-transparent outline-none" placeholder="搜索项目" onKeyDown={e=>{
 e.stopPropagation()
 if(e.nativeEvent.isComposing)return
 if(e.key==='Escape')setQuery('')
 if(e.key==='Enter'&&!loading&&cards.length&&query.trim())void select(cards[0].p,cards[0].c)
 }} value={query} onChange={e=>setQuery(e.target.value)}/></label>
 <button className={quick} onClick={()=>recycle()}><Trash2 size={15}/>回收站</button>
 {!folder&&mode==='projects'&&<button className={quick} onClick={()=>{setError('');setCreatingFolder(true);setDraft('新建文件夹')}}><FolderPlus size={15}/>新建文件夹</button>}
 </div>
 {loadError&&<p className="text-amber-300">未能读取全部项目，请确认已重启画布服务。 <button onClick={()=>setReload(n=>n+1)}>重试</button></p>}
 {error&&draft===null&&<p role="alert" className="text-amber-300">{error}</p>}
 <div className="grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
 {!query&&mode==='projects'&&<button className="group self-start text-left font-semibold" onClick={newProject}><div className="grid aspect-video place-items-center rounded-xl border border-dashed border-white/15 bg-[#222] text-neutral-400 group-hover:bg-[#292929] group-hover:text-white"><Plus size={28} strokeWidth={1.4}/></div><div className="mt-2 px-1">新建项目</div></button>}
 {!query&&!folder&&mode==='projects'&&folders.map(name=><button key={name} className="self-start text-left" onClick={()=>setFolder(name)}><div className="grid aspect-video place-items-center rounded-xl bg-[#202020] hover:bg-[#292929]"><Folder size={42} className="text-zinc-500"/></div><div className="mt-2 truncate font-semibold">{name}</div><span className="text-xs text-neutral-400">{visible.filter(p=>folderOf(p.id)===name).length} 个项目</span></button>)}
 {cards.map(({p,c})=>{
 const thumb=(x:Page)=>localStorage.getItem('cover:'+x.id)||x.cover
 const cover=thumb(c)||p.pages.map(thumb).find(Boolean)
 return <div key={p.id} className="group relative min-w-0">
 <button title={p.name+' · '+p.pages.length+' 张画布'} disabled={loading&&!!query} className="w-full text-left" onClick={()=>select(p,c)}>
 <div className="relative grid aspect-video place-items-center overflow-hidden rounded-xl border border-white/10 bg-[#202020] group-hover:border-white/30">
 {cover?<img src={previewUrl(cover)||cover} alt="" onError={e=>{if(e.currentTarget.getAttribute('src')!==cover)e.currentTarget.src=cover}} loading="lazy" className="absolute h-full w-full object-cover"/>:<Layers size={30} className="text-zinc-600"/>}
 <span className="absolute bottom-2 left-2 rounded bg-black/60 px-2 py-1 text-xs opacity-0 group-hover:opacity-100">{p.pages.length} 张画布</span></div>
 <div className="mt-2 truncate px-1 font-semibold">{p.name}</div>
 <div className="mt-1 px-1 text-xs text-zinc-400">{p.updatedAt?new Date(p.updatedAt).toLocaleDateString('sv-SE'):'未编辑'}</div></button>
 <button title="项目操作" className="absolute right-2 top-2 rounded-md bg-black/70 p-1.5 opacity-0 focus:opacity-100 group-hover:opacity-100" onClick={()=>move(p.id)}><MoreHorizontal size={16}/></button></div>})}</div>
 <p className="mt-16 text-center text-xs text-neutral-500">{loading?'正在读取项目…':!cards.length&&query?'没有匹配项目':'没有更多了'}</p>
 </>}
 {(trash||moving)&&<div className="fixed inset-0 z-40 grid place-items-center bg-black/60" onClick={()=>{setTrash(null);move('')}}><section className="max-h-[70vh] w-80 overflow-auto rounded-xl border border-white/10 bg-[#202020] p-4" onClick={e=>e.stopPropagation()}>
 {trash?<><h2 className="mb-3 font-semibold">项目回收站</h2>{!trash.length&&<p>暂无已删除的项目</p>}{trash.map(p=><button key={p.id} className="flex w-full justify-between p-2 hover:bg-white/10" onClick={()=>recycle(p.id)}>{p.name}<span>恢复</span></button>)}</>:<>
 <h2 className="mb-3 font-semibold">移动到</h2>{['',...folders].map(name=><button key={name} className="block w-full truncate rounded p-2 text-left hover:bg-white/10" onClick={()=>{localStorage.setItem('hig.folder:'+moving,name);move('')}}>{name||'项目根目录'}</button>)}
 <button className="mt-2 w-full border-t border-white/10 p-2 text-left" onClick={()=>{const k='archive:'+moving;if(localStorage.getItem(k))localStorage.removeItem(k);else localStorage.setItem(k,'1');move('')}}>{localStorage.getItem('archive:'+moving)?'取消归档':'归档项目'}</button>
 </>}</section></div>}
 {draft!==null&&<div className="fixed inset-0 z-40 grid place-items-center bg-black/60" onMouseDown={e=>{if(e.target===e.currentTarget){setDraft(null);setError('')}}}>
 <form role="dialog" aria-label={creatingFolder?"新建文件夹":"新建项目"} className="w-[380px] max-w-[90vw] space-y-4 rounded-2xl border border-white/10 bg-[#202020] p-5" onSubmit={e=>{e.preventDefault();if(draft.trim()){if(creatingFolder)addFolder();else void select()}}}>
 <h2>{creatingFolder?'新建文件夹':'新建项目'}</h2><input autoFocus onFocus={e=>e.target.select()} maxLength={80} className="w-full rounded-lg bg-black/30 p-3 select-text" value={draft} onChange={e=>setDraft(e.target.value)}/>
 {error&&<p className="text-amber-300">{error}</p>}
 <div className="flex justify-end gap-4"><button type="button" onClick={()=>{setDraft(null);setError('')}}>取消</button><button disabled={busy||!draft.trim()} className="rounded-lg bg-white px-4 py-2 text-black">{creatingFolder?'创建':'创建并打开'}</button></div></form></div>}
 </div></main></div>
}
