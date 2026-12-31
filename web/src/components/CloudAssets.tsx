import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {Plus} from 'lucide-react'
import {Cloud,Loader2,Maximize2,Minimize2,Play,Heart,RefreshCw,Search,X} from 'lucide-react'
import {useStudioStore} from '../store/studioStore'
import {emptyMediaSize,mediaSize,sourceSize} from '../videoSize'
import {useAssetView} from './useAssetView'
import type {AssetItem,CanvasNode} from '../types/canvas'

type Media='image'|'video'
type Entry={reference?:string,webLiked?:boolean,pending?:boolean,local?:boolean,remote?:boolean,aspect?:CanvasNode["aspect"],resolution?:string,id:string,type:Media,name:string,model:string,prompt:string,preview:string,hdPreview?:string,saved:boolean,duration?:number,createdAt:string}
type Listing={items:Entry[],more:boolean,count:number,cached?:boolean}
const cloudImages=new Map<string,{thumb:string,hd:string}>()

export function useCloudImage(url?:string){
  const image=url&&cloudImages.get(url)
  const [decoded,setDecoded]=useState<{url:string,src:string}>()
  useEffect(()=>{
    if(!image||!url)return
    let cancelled=false,src=''
    void loadHdPreview(image.hd).then(async blob=>{
      if(cancelled)return
      src=URL.createObjectURL(blob)
      const next=new Image()
      next.src=src
      await next.decode()
      if(!cancelled)setDecoded({url,src})
    }).catch(()=>{/* Keep the thumbnail when the CDN is unavailable. */})
    return ()=>{cancelled=true;if(src)URL.revokeObjectURL(src)}
  },[url,image])
  return image&&(decoded?.url===url?decoded?.src:image.thumb)
}
const checkedThisPage=new Set<Media>()

export function favoriteState(liked?:Pick<Entry,'local'|'remote'|'webLiked'>){
  const fromSite=!!(liked?.remote||liked?.webLiked)
  const action=fromSite
    ? (liked?.local?'取消本机喜爱，保留官网喜爱':'官网已喜爱，点击同时加入本机喜爱')
    : (liked?.local?'取消本机喜爱':'添加到本机喜爱')
  return {filled:fromSite||!!liked?.local,fromSite,action}
}
export const cloudMime='application/x-hig-history'
const active=new Set<string>()
const changed='hig-cloud-asset-state'
async function request<T>(body:object,signal?:AbortSignal,route="assets"):Promise<T>{
  const r=await fetch('/api/higgsfield/'+route,{method:'POST',signal,
    headers:{'Content-Type':'application/json','X-Hig-Assets':'1'},body:JSON.stringify(body)})
  const data=await r.json().catch(()=>null)
  if(!r.ok||!data)throw Error(data?.error||'请更新并重启画布服务')
  return data
}
export function cloudPatch(a:AssetItem):Partial<CanvasNode>{
  if(!a.hfJobId)return {}
  return {prompt:a.prompt||'',...(a.cloudModel?{modelPreset:a.cloudModel}:{}),
    ...(a.cloudAspect?{aspect:a.cloudAspect}:{}),
    ...(a.type==='video'&&a.duration?{clipDuration:a.duration}:{})}
}
const transfers=new Map<string,Promise<AssetItem>>()
const previews=new Map<string,string>()
let dragged:Entry|undefined

// A preview owns no canvas node. A drop can join the same in-flight download.
export function cacheCloudAsset(type:Media,id:string){
  const key=type+':'+id
  const existing=transfers.get(key)
  if(existing)return existing
  const task=request<AssetItem>({type,id})
  transfers.set(key,task)
  const finish=(asset?:AssetItem)=>{
    transfers.delete(key)
    if(asset)void useStudioStore.getState().refreshAssets()
    window.dispatchEvent(new CustomEvent(changed,{detail:asset?{id,url:asset.url,resolution:asset.resolution}:null}))
  }
  task.then(finish,()=>finish())
  return task
}

export function placeCloudAsset(type:Media,id:string,at?:{x:number,y:number},row=dragged){
  if(!row||type!==row.type||id!==row.id||active.has(id))return
  const s=useStudioStore.getState()
  const x=at?.x??(window.innerWidth/2-s.panX)/s.zoom+(s.nodes.length%4)*28
  const y=at?.y??(window.innerHeight/2-s.panY)/s.zoom+(s.nodes.length%4)*24
  if(s.sidebarExpanded)s.setSidebarExpanded(false)
  const local=row.saved&&row.preview.startsWith('/media/')
  const mediaUrl=local?row.preview:row.reference
  if(type==='image'&&!mediaUrl)previews.set(id,row.preview)
  if(type==='image'&&!local&&mediaUrl&&row.hdPreview){
    if(cloudImages.size>=300)cloudImages.delete(cloudImages.keys().next().value!)
    cloudImages.set(mediaUrl,{thumb:row.preview,hd:row.hdPreview})
  }
  const node=s.addNode(type,x-140,y-110,{
    title:(row.name||'Higgsfield').slice(0,30),prompt:row.prompt||'',modelPreset:row.model,
    aspect:row.aspect||'Auto',resolution:row.resolution,duration:row.duration,
    ...(type==='video'&&row.duration?{clipDuration:row.duration}:{}),
    ...emptyMediaSize(row.aspect),
    ...(mediaUrl?{mediaUrl,status:'completed',progress:100}:{cloudImport:{id},status:'idle'})
  })
  if(!mediaUrl)void finishImport(node)
  else if(!local)void saveOffline(node).catch(()=>{/* The node offers retry on failure. */})
}

async function saveOffline(node:CanvasNode){
  const ref=node.mediaUrl
  const id=ref?.match(/^\/media\/hf-job-([a-f0-9-]{36})\.(webp|mp4)$/i)?.[1]
  if(!id||!ref||(node.kind!=='image'&&node.kind!=='video'))return
  const {projectId,activeCanvasId}=useStudioStore.getState()
  const asset=await cacheCloudAsset(node.kind,id)
  useStudioStore.setState(s=>{
    if(s.projectId!==projectId)return s
    const current=s.activeCanvasId===activeCanvasId
    const nodes=current?s.nodes:s.canvases.find(c=>c.id===activeCanvasId)?.nodes
    const target=nodes?.find(n=>n.id===node.id&&n.mediaUrl===ref)
    if(!nodes||!target)return s
    const next=nodes.map(n=>n!==target?n:{...n,mediaUrl:asset.url,resolution:asset.resolution||n.resolution})
    return current?{nodes:next}:{canvases:s.canvases.map(c=>c.id===activeCanvasId?{...c,nodes:next}:c)}
  })
}

export function OfflineCopy({node}:{node:CanvasNode}){
  const [failed,setFailed]=useState(false)
  const [attempt,retry]=useState(0)
  useEffect(()=>{
    let live=true
    const run=()=>{
      setFailed(false)
      void saveOffline(node).catch(()=>{if(live)setFailed(true)})
    }
    run()
    window.addEventListener('online',run)
    return ()=>{live=false;window.removeEventListener('online',run)}
  },[node.id,node.mediaUrl,attempt])
  return failed?<button type="button" className="absolute bottom-2 left-2 rounded-md bg-black/70 px-2 py-1 text-xs text-white"
    onMouseDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();retry(n=>n+1)}}>离线保存失败 · 重试</button>:null
}

async function finishImport(node:CanvasNode){
  const id=node.cloudImport?.id
  if(!id||node.mediaUrl||!['image','video'].includes(node.kind))return
  const {projectId,activeCanvasId}=useStudioStore.getState()
  const patch=(asset?:AssetItem,error?:string)=>{
    useStudioStore.setState(s=>{
      if(s.projectId!==projectId)return s
      const current=s.activeCanvasId===activeCanvasId
      const nodes=current?s.nodes:s.canvases.find(c=>c.id===activeCanvasId)?.nodes
      const target=nodes?.find(n=>n.id===node.id)
      if(!nodes||!target||target.cloudImport?.id!==id)return s
      const size=sourceSize(asset?.resolution)
      const changes:Partial<CanvasNode>=target.mediaUrl?{cloudImport:undefined}:asset?{
        cloudImport:undefined,mediaUrl:asset.url,resolution:asset.resolution,duration:asset.duration,
        status:'completed',...(size?mediaSize(size.w,size.h):{})
      }:{cloudImport:{id,error}}
      const next=nodes.map(n=>n===target?{...n,...changes}:n)
      return current?{nodes:next}:{canvases:s.canvases.map(c=>c.id===activeCanvasId?{...c,nodes:next}:c)}
    })
  }
  active.add(id)
  window.dispatchEvent(new CustomEvent(changed))
  try{
    patch(await cacheCloudAsset(node.kind as Media,id))
  }catch(e){patch(undefined,e instanceof Error?e.message:'下载失败')}
  finally{
    previews.delete(id)
    if(active.delete(id))window.dispatchEvent(new CustomEvent(changed))
  }
}

export function ImportSurface({node}:{node:CanvasNode}){
  const id=node.cloudImport?.id
  const error=node.cloudImport?.error
  const preview=id&&previews.get(id)
  useEffect(()=>{
    // Also reattach after reload or undo. Active downloads share the same request.
    if(id&&!error)void finishImport(node)
  },[id,error,node.id])
  return <div className="generation-surface">
    {preview&&<img alt="" draggable={false} src={preview} referrerPolicy="no-referrer" className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-50"/>}
    <span className="generation-label flex items-center gap-2" role="status">
      {error?'导入失败':<><Loader2 size={13} className="animate-spin"/>下载中…</>}
    </span>
    {error&&id&&<button type="button" className="generation-cancel" title={error}
      onMouseDown={e=>e.stopPropagation()} onClick={e=>{
        e.stopPropagation()
        useStudioStore.getState().updateNode(node.id,{cloudImport:{id}})
      }}>重新下载</button>}
  </div>
}
const previewRequests=new Map<string,Promise<Blob>>()
export function loadHdPreview(url:string){
  const pending=previewRequests.get(url)
  if(pending)return pending
  const task=(async()=>{
    const cache=await window.caches?.open('hig-image-preview-v1').catch(()=>undefined)
    const cached=await cache?.match(url).catch(()=>undefined)
    if(cached)return cached.blob()
    const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(18000)})
    if(!response.ok||!response.headers.get('content-type')?.startsWith('image/'))throw Error('高清预览不可用')
    const blob=await response.blob()
    if(cache){
      try{
        await cache.put(url,new Response(blob))
        const keys=await cache.keys()
        for(const old of keys.slice(0,Math.max(0,keys.length-200)))await cache.delete(old)
      }catch{/* Storage limits must not prevent viewing. */}
    }
    return blob
  })().finally(()=>previewRequests.delete(url))
  previewRequests.set(url,task)
  return task
}

function LikeButton({liked,saving,toggle,overlay=false}:{liked?:Entry,saving:boolean,toggle:()=>void,overlay?:boolean}){
  const {filled,action}=favoriteState(liked)
  return <button type="button" aria-pressed={filled} aria-label={action} title={action} disabled={saving}
    onClick={toggle} className={'cloud-like grid h-7 w-7 shrink-0 place-items-center rounded-full text-white transition-colors focus-visible:opacity-100 '+
      (overlay?'bg-white/10 hover:bg-white/20':'absolute right-2 top-2 bg-black/60 '+(filled?'':'opacity-70 group-hover:opacity-100'))}>
    {saving?<Loader2 size={14} className="animate-spin"/>:<Heart size={16} fill={filled?'currentColor':'none'}/>}
  </button>
}

function CloudPreview({row,close,drawer,liked,saving,toggle}:{row:Entry,close:()=>void,drawer:Element,liked?:Entry,saving:boolean,toggle:()=>void}){
  const panel=useRef<HTMLDivElement>(null)
  const [src,setSrc]=useState(row.preview)
  const [busy,setBusy]=useState(!row.saved)
  const [error,setError]=useState('')
  const [attempt,retry]=useState(0)
  const [ratio,setRatio]=useState(1)
  const video=row.type==='video'
  const hd=!video&&!row.saved&&row.hdPreview
  const poster=video&&/\.(jpg|png|webp|jpeg)(\?|$)/i.test(row.preview)
  const [play,setPlay]=useState(row.saved)
  const playing=useRef(false)
  useLayoutEffect(()=>{
    const update=()=>{
      const rect=drawer.getBoundingClientRect()
      if(panel.current)Object.assign(panel.current.style,{left:rect.right+3+'px',top:rect.top+'px',height:rect.height+'px'})
    }
    const observer=new ResizeObserver(update)
    observer.observe(drawer)
    window.addEventListener('resize',update)
    update()
    return ()=>{observer.disconnect();window.removeEventListener('resize',update)}
  },[drawer])
  useEffect(()=>{
    if(row.saved&&!attempt)return
    let closed=false
    setBusy(true);setError('')
    if(hd){
      let objectUrl=''
      void loadHdPreview(hd).then(async blob=>{
        if(closed)return
        const image=new Image()
        objectUrl=URL.createObjectURL(blob)
        image.src=objectUrl
        await image.decode()
        if(!closed){setSrc(objectUrl);setBusy(false)}
      }).catch(()=>{
        if(!closed){setBusy(false);setError('高清预览失败')}
        void window.caches?.open('hig-image-preview-v1').then(c=>c.delete(hd)).catch(()=>{})
      })
      return ()=>{closed=true;if(objectUrl)URL.revokeObjectURL(objectUrl)}
    }
    // Prefer a single download for short clips. Stream longer clips without
    // restarting playback when the local copy becomes available.
    const timer=video&&!poster?window.setTimeout(()=>{playing.current=true;setPlay(true)},900):undefined
    void cacheCloudAsset(row.type,row.id).then(async asset=>{
      if(closed)return
      if(!video){
        const image=new Image()
        image.src=asset.url
        await image.decode()
      }
      if(closed)return
      if(!playing.current)setSrc(asset.url)
      setPlay(true)
      setBusy(false)
    }).catch(()=>{
      if(closed)return
      setBusy(false);setError('缓存失败')
      if(video&&!poster)setPlay(true)
    }).finally(()=>window.clearTimeout(timer))
    return ()=>{closed=true;window.clearTimeout(timer)}
  },[row,attempt,video,poster,hd])
  return createPortal(<div ref={panel} role="dialog" aria-label={row.name+'预览'} data-keep-agent=""
    className="cloud-preview fixed right-[3px] z-[55] overflow-hidden rounded-2xl border border-white/10 bg-[#151515] text-white"
    onKeyDown={e=>e.stopPropagation()}
    onMouseDown={e=>e.stopPropagation()} onWheel={e=>e.stopPropagation()}>
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 px-3 py-3 text-xs">
        <LikeButton liked={liked} saving={saving} toggle={toggle} overlay/>
        <button type="button" disabled={active.has(row.id)} onClick={()=>{placeCloudAsset(row.type,row.id,undefined,row);close()}}
          className="flex h-8 shrink-0 items-center gap-1 rounded-lg bg-white/10 px-2.5 hover:bg-white/20 disabled:opacity-50">
          <Plus size={15}/>添加到画布
        </button>
        <span className="ml-2 min-w-0 truncate">{row.name}</span>
        <span className="mr-auto truncate text-zinc-400">{row.resolution}</span>
        {error?<button onClick={()=>{playing.current=false;retry(n=>n+1)}}>{error} · 重试</button>
          :busy&&<span role="status" className="flex items-center gap-2 text-zinc-400"><Loader2 size={13} className="animate-spin"/>{video?'缓存中':hd?'加载高清预览':'加载原图'}</span>}
        <button aria-label="关闭预览" onClick={close} className="rounded-lg p-2 hover:bg-white/10"><X size={17}/></button>
      </div>
      <div className="min-h-0 flex-1">
        <div className="grid h-full w-full place-items-center" style={{containerType:'size'}}
          onClick={e=>{if(e.target===e.currentTarget)close()}}>
          {video&&play?<video src={src} controls autoPlay playsInline className="rounded-lg" style={{maxWidth:'96cqw',maxHeight:'98cqh'}}
            onError={()=>{playing.current=false;setError('播放失败')}}/>:
            (!video||poster)&&<img src={src} alt={row.name} referrerPolicy="no-referrer" draggable={false}
              onLoad={e=>setRatio(e.currentTarget.naturalWidth/e.currentTarget.naturalHeight)}
              className="cursor-zoom-out rounded-lg" style={{width:'min(96cqw, '+98*ratio+'cqh)',maxHeight:'98cqh',objectFit:'contain'}}
              onClick={close} onError={()=>{if(!busy)setError('预览失败')}}/>}
        </div>
      </div>
      <div className="mx-auto w-full max-w-3xl px-6 py-4 text-center text-xs leading-5 text-zinc-300">
        <p className="max-h-20 overflow-auto whitespace-pre-wrap break-words">{row.prompt}</p>
      </div>
    </div>
  </div>,document.body)
}
function Thumb({row}:{row:Entry}){
  const ref=useRef<HTMLDivElement>(null)
  const [show,setShow]=useState(false)
  const [failed,setFailed]=useState(false)
  useEffect(()=>{
    const observer=new IntersectionObserver(([e])=>setShow(e.isIntersecting),{rootMargin:'120px'})
    observer.observe(ref.current!)
    return ()=>observer.disconnect()
  },[])
  const props={src:row.preview,draggable:false,className:'h-full w-full object-cover',onError:()=>setFailed(true)}
  return <div ref={ref} className="absolute inset-0 flex items-center justify-center text-xs text-zinc-500">
    {failed?'暂无预览':show&&(row.type==='video'&&!/\.(jpg|png|webp|jpeg)(\?|$)/i.test(row.preview)
      ?<video {...props} muted playsInline preload="metadata" onMouseEnter={e=>void e.currentTarget.play().catch(()=>{})} onMouseLeave={e=>e.currentTarget.pause()}/>
      :<img {...props} alt="" referrerPolicy="no-referrer"/>)}
  </div>
}
export function CloudAssets({expanded,toggle}:{expanded:boolean,toggle:()=>void}){
  const [preview,setPreview]=useState<Entry>()
  const [type,setType]=useAssetView('cloud',['image','video','likes'] as const,'image')
  const [likes,setLikes]=useState<Map<string,Entry>>(new Map())
  const [bridge,setBridge]=useState<{at:number,auto:boolean,matched:number}>()
  const [syncing,setSyncing]=useState(false)
  const [likeError,setLikeError]=useState('')
  const [saving,setSaving]=useState<Set<string>>(new Set())
  const changes=useRef(0)
  const likeController=useRef<AbortController>()
  async function readLikes(refresh=false,quiet=false){
    likeController.current?.abort()
    const c=new AbortController()
    likeController.current=c
    setLikeError('')
    if(!quiet)setSyncing(true)
    try{
      for(const action of quiet?['read']:refresh?['sync']:['read','sync']){
        const rev=changes.current
        const result=await request<{items:Entry[],synced:number,bridge?:typeof bridge}>({action},c.signal,'likes')
        if(c.signal.aborted)return
        setBridge(result.bridge)
        if(rev===changes.current)setLikes(new Map(result.items.map(r=>[r.id,r])))
        else if(action==='sync'){void readLikes();return}
        if(Date.now()-result.synced<15*60*1000)break
      }
    }catch(e){if(!c.signal.aborted)setLikeError(e instanceof Error?e.message:'未能同步项目喜爱')}
    finally{if(!c.signal.aborted)setSyncing(false)}
  }
  useEffect(()=>{void readLikes();return ()=>likeController.current?.abort()},[])
  useEffect(()=>{
    const check=()=>{if(!document.hidden&&!syncing&&!saving.size)void readLikes(false,true)}
    window.addEventListener('focus',check)
    const timer=window.setInterval(check,15000)
    return ()=>{window.removeEventListener('focus',check);window.clearInterval(timer)}
  },[syncing,saving])
  async function toggleLike(row:Entry){
    const liked=!likes.get(row.id)?.local
    changes.current++
    setSaving(v=>new Set(v).add(row.id))
    try{
      await request({action:'set',id:row.id,type:row.type,liked},undefined,'likes')
      setLikes(prev=>{
        const next=new Map(prev)
        const current=prev.get(row.id)
        next.delete(row.id)
        if(!liked&&!current?.remote&&!current?.webLiked)return next
        return new Map([[row.id,{...row,...current,local:liked,pending:liked&&!current?.webLiked&&!current?.remote}],...next] as [string,Entry][])
      })
    }catch(e){useStudioStore.getState().pushToast(e instanceof Error?e.message:'喜爱保存失败','error')}
    finally{
      changes.current++
      setSaving(v=>{const next=new Set(v);next.delete(row.id);return next})
    }
  }
  const [query,setQuery]=useState('')
  const [list,setList]=useState<Listing>()
  const [loading,setLoading]=useState(false)
  const [checking,setChecking]=useState(false)
  const [error,setError]=useState('')
  const [,redraw]=useState(0)
  const controller=useRef<AbortController>()
  async function load(count=24,refresh=false){
    if(type==='likes')return
    controller.current?.abort()
    const c=new AbortController()
    controller.current=c
    setLoading(true);setChecking(false);setError('')
    try{
      const result=await request<Listing>({type,count,refresh},c.signal)
      if(c.signal.aborted)return
      setList(result)
      if(!result.cached)checkedThisPage.add(type)
      if(!refresh&&count===24&&!checkedThisPage.has(type)){
        setLoading(false);setChecking(true)
        const latest=await request<Listing>({type,count,refresh:true},c.signal)
        if(c.signal.aborted)return
        checkedThisPage.add(type)
        setList(latest)
      }
    }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:'加载失败')}
    finally{if(!c.signal.aborted){setLoading(false);setChecking(false)}}
  }
  useEffect(()=>{
    setList(undefined);setQuery('');setError('');setLoading(false);setChecking(false)
    if(type!=='likes')void load()
    const update=(event:Event)=>{
      redraw(n=>n+1)
      const file=(event as CustomEvent).detail
      if(file){
        setLikes(prev=>{
          const row=prev.get(file.id)
          return row?new Map(prev).set(file.id,{...row,saved:true,preview:file.url,resolution:file.resolution||row.resolution}):prev
        })
        setList(l=>l&&({...l,items:l.items.map(r=>r.id===file.id?{...r,saved:true,preview:file.url,resolution:file.resolution||r.resolution}:r)}))
      }
    }
    window.addEventListener(changed,update)
    return ()=>{controller.current?.abort();window.removeEventListener(changed,update)}
  },[type])
  const source=type==='likes'?[...likes.values()]:list?.items
  const rows=source?.filter(r=>(r.prompt+' '+r.name+' '+r.model).toLowerCase().includes(query.trim().toLowerCase()))
  const scroller=useRef<HTMLDivElement>(null)
  const drawer=scroller.current?.closest('[data-sidebar-drawer]')
  const index=preview&&rows?rows.findIndex(r=>r.id===preview.id):-1
  useLayoutEffect(()=>{
    if(!preview)return
    if(index<0){setPreview(undefined);return}
    scroller.current?.querySelector('[data-preview-selected]')?.scrollIntoView({block:'nearest'})
  },[preview,index])
  useEffect(()=>{
    if(!preview)return
    const navigate=(e:KeyboardEvent)=>{
      if(e.defaultPrevented||e.isComposing||e.altKey||e.ctrlKey||e.metaKey||document.querySelector('dialog[open]'))return
      if(e.key==='Escape'){
        e.preventDefault();e.stopImmediatePropagation();setPreview(undefined);return
      }
      if((e.key!=='ArrowLeft'&&e.key!=='ArrowRight')||!rows?.length||index<0)return
      if(e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable=true],video'))return
      e.preventDefault();e.stopImmediatePropagation()
      const next=rows[index+(e.key==='ArrowLeft'?-1:1)]
      if(next)setPreview(next)
    }
    window.addEventListener('keydown',navigate,true)
    return ()=>window.removeEventListener('keydown',navigate,true)
  },[preview,index,rows])
  const restored=useRef(false)
  useLayoutEffect(()=>{restored.current=false},[type])
  useLayoutEffect(()=>{
    if(restored.current||!rows?.length||!scroller.current||query||loading)return
    if(type!=='likes'&&list?.items[0]?.type!==type)return
    restored.current=true
    try{scroller.current.scrollTop=Number(sessionStorage.getItem('hig.assets.scroll.'+type))||0}catch{}
  },[type,rows?.length,list,query,loading])
  const Expand=expanded?Minimize2:Maximize2
  return <>
    {preview&&drawer&&index>=0&&<CloudPreview key={preview.id} drawer={drawer} row={preview} close={()=>setPreview(undefined)}
      liked={likes.get(preview.id)} saving={saving.has(preview.id)} toggle={()=>void toggleLike(preview)}/>}
    <div className="flex items-center gap-4 px-4 py-3 text-xs text-zinc-400">
      {(['image','video'] as const).map(t=><button key={t} aria-pressed={type===t} className={type===t?'text-white':'hover:text-white'} onClick={()=>setType(t)}>{t==='image'?'图片':'视频'}</button>)}
      <button aria-pressed={type==='likes'} className={'flex items-center gap-1 '+(type==='likes'?'text-white':'hover:text-white')} onClick={()=>setType('likes')}>
        <Heart size={13} className="cloud-heart" fill={type==='likes'?'currentColor':'none'}/>喜爱
      </button>
      <button className="ml-auto hover:text-white" title={type==='likes'?'同步官网项目喜爱':'刷新生成记录'} disabled={loading||(type==='likes'&&syncing)}
        onClick={()=>{if(type!=='likes')void load(list?.count,true);if(!syncing)void readLikes(true)}}>
        <RefreshCw size={14} className={loading||checking||(type==='likes'&&syncing)?'animate-spin':''}/>
      </button>
      <button title={expanded?'收起':'展开'} onClick={toggle}><Expand size={15}/></button>
    </div>
    <label className="mx-3 mb-3 flex items-center gap-2 rounded-xl bg-white/[.055] px-3 py-2 text-zinc-400">
      <Search size={14}/><input className="min-w-0 flex-1 bg-transparent text-xs text-white outline-none" placeholder="搜索已加载的提示词、模型" value={query} onChange={e=>setQuery(e.target.value)}/>
    </label>
    <div key={type} ref={scroller} onScroll={e=>{
      if(restored.current&&!query&&rows?.length){
        try{sessionStorage.setItem('hig.assets.scroll.'+type,String(e.currentTarget.scrollTop))}catch{}
      }
    }} className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 text-xs text-zinc-400">
      {error&&<div className="py-6 text-center">{error}<button className="ml-2 text-white" onClick={()=>void load(24,true)}>重试</button>
        <button className="mx-auto mt-3 flex items-center gap-1 text-white" onClick={()=>useStudioStore.getState().setSidebarTab('cloud')}><Cloud size={14}/>连接 Higgsfield</button></div>}
      {type==='likes'&&<p className="mb-3 px-1 text-[11px] leading-5 text-zinc-400">
        {bridge&&Date.now()-bridge.at<65000
          ? (bridge.auto?'扩展已连接 · 自动点赞':'扩展已连接 · 只读')+' · 识别 '+bridge.matched+' 项'
          :'本机喜爱 · 官网项目只读 · 扩展未连接'}
        <a className="ml-2 text-zinc-200 hover:text-white" href="https://higgsfield.ai/zh/asset/favorite" target="_blank" rel="noreferrer">官网收藏 ↗</a>
        {syncing&&<span className="block">正在同步官网项目…</span>}
        {likeError&&<button className="block text-left hover:text-white" onClick={()=>void readLikes(true)}>{likeError} · 重试</button>}
      </p>}
      {!error&&!loading&&!rows?.length&&!(type==='likes'&&(syncing||likeError))&&<p className="py-12 text-center">{query?'没有匹配项':type==='likes'?'暂无喜爱，点击素材右上角的爱心添加':'最近记录中没有已完成的素材'}</p>}
      {!!rows?.length&&<p className="mb-3 px-1">单击预览 · 拖入画布添加节点</p>}
      <div className="grid gap-3" style={{gridTemplateColumns:'repeat(auto-fill,minmax(min(132px,100%),1fr))'}}>
        {rows?.map(row=>{
          const liked=likes.get(row.id)
          return <div key={row.id} className="group relative min-w-0">
          <button draggable data-preview-selected={preview?.id===row.id||undefined} aria-pressed={preview?.id===row.id}
          onDragEnd={()=>{dragged=undefined}} onDragStart={e=>{setPreview(undefined);dragged=row;e.dataTransfer.effectAllowed='copy';e.dataTransfer.setData(cloudMime,JSON.stringify({id:row.id,type:row.type}))}}
          onClick={()=>setPreview(preview?.id===row.id?undefined:row)}
          aria-label={'预览 · '+row.name+' · '+(row.prompt||'无原始提示词').slice(0,48)}
          className="block w-full min-w-0 text-left">
          <div className="relative aspect-square overflow-hidden rounded-xl bg-white/[.05] ring-1 ring-inset ring-white/10 group-hover:ring-white/40">
            <Thumb key={row.preview} row={row}/>
            {row.type==='video'&&<span className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] tabular-nums text-white"><Play size={10}/>{row.duration?row.duration+'s':''}</span>}
            {active.has(row.id)&&<span className="absolute inset-0 flex items-center justify-center gap-1 bg-black/60 text-white"><Loader2 size={14} className="animate-spin"/>导入中</span>}
          </div>
          <div className="mt-1.5 truncate text-[11px] leading-4 text-zinc-300">{row.prompt||'无原始提示词'}</div>
          <div className="mt-0.5 truncate text-[10px] leading-[14px] text-zinc-400">{row.name}</div>
        </button>
        <LikeButton liked={liked} saving={saving.has(row.id)} toggle={()=>void toggleLike(row)}/>
        </div>})}
      </div>
      {loading?<p className="py-6 text-center">正在读取 Higgsfield…</p>:list?.more&&<button className="w-full py-4 hover:text-white" onClick={()=>void load(Math.min(200,list.count+24))}>加载更多</button>}
    </div>
  </>
}
