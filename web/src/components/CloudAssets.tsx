import { AssetGrid, AssetCaption, assetFrame } from './AssetGrid'
import {memo,useSyncExternalStore,useMemo,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {Check,Download,Plus} from 'lucide-react'
import {Cloud,Loader2,Maximize2,Minimize2,Play,Heart,RefreshCw,Search,X} from 'lucide-react'
import {useStudioStore} from '../store/studioStore'
import {emptyMediaSize,mediaSize,sourceSize} from '../videoSize'
import {previewUrl} from './PreviewTile'
import {useAssetView} from './useAssetView'
import type {AssetItem,CanvasNode} from '../types/canvas'

type Media='image'|'video'
type Entry={pins?:CanvasNode['pinnedRefUrls'],frame?:string,reference?:string,webLiked?:boolean,pending?:boolean,local?:boolean,remote?:boolean,aspect?:CanvasNode["aspect"],resolution?:string,id:string,type:Media,name:string,model:string,prompt:string,preview:string,hdPreview?:string,saved:boolean,duration?:number,createdAt:string}
type Listing={pending?:number,recovery?:{added:number,failed:number},items:Entry[],more:boolean,count:number,cached?:boolean}
const cloudImages=new Map<string,{thumb:string,hd:string}>()

// On reload the project still has the job reference even if the cloud drawer
// has not been opened. Reuse the CDN preview from the preceding session.
let previousImages:Promise<Map<string,string>>|undefined
function previousImageIndex(){
  return previousImages??=(async()=>{
    const cache=await imageCache('hig-image-preview-v1')
    const index=new Map<string,string>()
    for(const key of await cache?.keys().catch(()=>[])||[]){
      const url=new URL(key.url)
      if(url.hostname!=='images.higgs.ai')continue
      const job=url.searchParams.get('url')?.match(/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/i)
      if(job)index.set(job[0],key.url)
    }
    return index
  })()
}

export function useCloudImage(url?:string,edge=0){
  const local=url?.startsWith('/media/')&&!url.startsWith('/media/hf-job-')&&previewUrl(url)
  // Subscribe to tier changes only. Zoom ticks inside a tier never render this node.
  const tier=useStudioStore(s=>{
    if(!local)return 0
    const pixels=edge*s.zoom*(window.devicePixelRatio||1)
    return pixels<=300?0:pixels<=1050?1:2
  })
  const [ready,setReady]=useState<{url:string,src:string}>()
  useEffect(()=>{
    if(!local||!url)return
    const target=tier===0?local:tier===1?local+'&large=1':local+'&large=1&hd=1'
    if(ready?.url===url?ready.src===target:target===local)return
    let live=true
    const timer=window.setTimeout(()=>{
      const img=new Image()
      img.src=target
      void img.decode().then(()=>{if(live)setReady({url,src:target})}).catch(()=>{})
    },tier===0?700:160)
    return ()=>{live=false;window.clearTimeout(timer)}
  },[local,url,tier,ready])
  const image=url?cloudImages.get(url):undefined
  const job=url?.match(/^\/media\/hf-job-([a-f0-9-]{36})\.webp$/i)?.[1]
  const [decoded,setDecoded]=useState<{url:string,src:string}>()
  useEffect(()=>{
    if(!url||!job)return
    const fallback=previewUrl(url,true)!
    let cancelled=false,src=''
    const show=async()=>{
      const hd=image?.hd||(await previousImageIndex()).get(job)||fallback
      if(cancelled)return
      const blob=await loadHdPreview(hd)
      if(cancelled)return
      src=URL.createObjectURL(blob)
      const next=new Image()
      next.src=src
      await next.decode()
      if(!cancelled)setDecoded({url,src})
    }
    void show().catch(()=>{if(!cancelled)setDecoded({url,src:fallback})})
    return ()=>{cancelled=true;if(src)URL.revokeObjectURL(src)}
  },[url,job,image])
  if(local)return ready&&ready.url===url?ready.src:local
  if(!job)return url?previewUrl(url,true)||url:undefined
  return decoded?.url===url?decoded?.src:image?.thumb
}
const checkedThisPage=new Set<Media>()

export function favoriteState(liked?:Pick<Entry,'local'|'remote'|'webLiked'>){
  const fromSite=!!(liked?.remote||liked?.webLiked)
  const filled=fromSite||!!liked?.local
  return {filled,fromSite,action:filled?'取消喜爱':'添加喜爱'}
}
export const cloudMime='application/x-hig-history'
const active=new Set<string>()
export const cloudAssetChanged='hig-cloud-asset-state'
const changed=cloudAssetChanged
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
let dragged:{source:Entry,items:Entry[],clear:()=>void}|undefined
let assetsChanged=false
let downloadTail:Promise<void>|undefined

// A preview owns no canvas node. A drop can join the same in-flight download.
export function cacheCloudAsset(type:Media,id:string){
  const key=type+':'+id
  const existing=transfers.get(key)
  if(existing)return existing
  const start=()=>request<AssetItem>({type,id})
  const task=downloadTail?downloadTail.then(start):start()
  transfers.set(key,task)
  const finish=(asset?:AssetItem)=>{
    transfers.delete(key)
    if(asset)assetsChanged=true
    if(downloadTail===tail){
      downloadTail=undefined
      if(assetsChanged)void useStudioStore.getState().refreshAssets()
      assetsChanged=false
    }
    window.dispatchEvent(new CustomEvent(changed,{detail:asset?{id,url:asset.url,resolution:asset.resolution}:null}))
  }
  const tail=task.then(finish,()=>finish()).catch(()=>{})
  downloadTail=tail
  return task
}

export function placeCloudAsset(type:Media,id:string,at?:{x:number,y:number},row?:Entry){
  if(!row||type!==row.type||id!==row.id||active.has(id))return
  const s=useStudioStore.getState()
  const x=at?.x??(window.innerWidth/2-s.panX)/s.zoom+(s.nodes.length%4)*28
  const y=at?.y??(window.innerHeight/2-s.panY)/s.zoom+(s.nodes.length%4)*24
  return placeCloudBatch([row],{x,y})[0]?.id
}

function cloudNode(row:Entry,x:number,y:number){
  const {type,id}=row
  const local=row.saved&&row.preview.startsWith('/media/')
  const mediaUrl=local?row.preview:row.reference
  if(type==='image'&&!mediaUrl)previews.set(id,row.preview)
  if(type==='image'&&!local&&mediaUrl&&row.hdPreview){
    if(cloudImages.size>=300)cloudImages.delete(cloudImages.keys().next().value!)
    cloudImages.set(mediaUrl,{thumb:row.preview,hd:row.hdPreview})
  }
  const overrides:Partial<CanvasNode>={
    title:(row.name||'Higgsfield').slice(0,30),prompt:row.prompt||'',modelPreset:row.model,
    aspect:row.aspect||'Auto',resolution:row.resolution,duration:row.duration,
    ...(type==='video'&&row.duration?{clipDuration:row.duration}:{}),
    ...(type==='image'&&row.pins?.length?{pinnedRefUrls:row.pins.map(pin=>({...pin})),imageMode:'edit' as const}:{}),
    ...cloudSize(row),
    ...(mediaUrl?{mediaUrl,status:'completed',progress:100}:{cloudImport:{id},status:'idle'})
  }
  return {kind:type,x:x-140,y:y-110,overrides}
}

function cloudSize(row:Entry){
  const size=sourceSize(row.resolution)
  return size?mediaSize(size.w,size.h):emptyMediaSize(row.aspect)
}

export function placeCloudBatch(items:Entry[],at?:{x:number,y:number}){
  const s=useStudioStore.getState()
  const origin=at??{x:(window.innerWidth/2-s.panX)/s.zoom,y:(window.innerHeight/2-s.panY)/s.zoom}
  const pending=items.filter(row=>!active.has(row.id))
  if(!pending.length)return []
  if(s.sidebarExpanded)s.setSidebarExpanded(false)
  const columns=Math.ceil(Math.sqrt(pending.length))
  let x=origin.x,y=origin.y,height=0
  const nodes=s.addNodes(pending.map((row,i)=>{
    if(i&&i%columns===0){x=origin.x;y+=height+84;height=0}
    const spec=cloudNode(row,x,y)
    const size=cloudSize(row)
    x+=size.width+56
    height=Math.max(height,size.height)
    return spec
  }))
  for(const node of nodes){
    if(!node.mediaUrl)void finishImport(node)
    else if(node.mediaUrl.startsWith('/media/hf-job-'))void saveOffline(node).catch(()=>{})
  }
  return nodes
}

export function dropCloudAssets(type:Media,id:string,at:{x:number,y:number}){
  if(!dragged||dragged.source.id!==id||dragged.source.type!==type)return
  const {items,clear}=dragged
  dragged=undefined
  placeCloudBatch(items,at)
  clear()
}

// One subscriber per card. A modifier click does not touch the grid, canvas or media.
export class CloudSelection {
  private ids=new Set<string>()
  private listeners=new Map<string,()=>void>()
  private countListener?:()=>void
  subscribeCount=(fn:()=>void)=>{
    this.countListener=fn
    return ()=>{this.countListener=undefined}
  }
  subscribe(id:string,fn:()=>void){
    this.listeners.set(id,fn)
    return ()=>{this.listeners.delete(id)}
  }
  count=()=>this.ids.size
  has=(id:string)=>this.ids.has(id)
  items=(rows:Entry[])=>rows.filter(row=>this.has(row.id))
  change(id:string,add:boolean){
    if(this.has(id)===add)return
    if(add)this.ids.add(id)
    else this.ids.delete(id)
    this.listeners.get(id)?.()
    this.countListener?.()
  }
  private anchor?:string
  select(rows:Entry[],id:string,shift:boolean,ctrl:boolean,preview?:string){
    if(!shift){
      if(preview&&preview!==id)this.change(preview,true)
      this.change(id,preview!==id&&!this.has(id))
      this.anchor=id
      return
    }
    const end=rows.findIndex(row=>row.id===id)
    if(end<0)return
    const start=Math.max(0,rows.findIndex(row=>row.id===(preview??this.anchor)))
    this.anchor=rows[start].id
    const next=ctrl?new Set(this.ids):new Set<string>()
    for(let i=Math.min(start,end);i<=Math.max(start,end);i++)next.add(rows[i].id)
    const prev=this.ids
    this.ids=next
    for(const key of prev)if(!next.has(key))this.listeners.get(key)?.()
    for(const key of next)if(!prev.has(key))this.listeners.get(key)?.()
    if(prev.size!==next.size)this.countListener?.()
  }
  clear=()=>{
    this.anchor=undefined
    if(!this.ids.size)return
    const removed=this.ids
    this.ids=new Set()
    for(const id of removed)this.listeners.get(id)?.()
    this.countListener?.()
  }
  retain(rows:Entry[]){
    if(!this.ids.size)return
    const present=new Set(rows.map(r=>r.id))
    for(const id of this.ids)if(!present.has(id))this.change(id,false)
  }
}

function SelectionBar({selection,rows}:{selection:CloudSelection,rows:Entry[]}){
  const count=useSyncExternalStore(selection.subscribeCount,selection.count)
  if(!count)return <p className="mb-2 flex h-8 items-center px-1">Shift 连选 · Ctrl 加选 / 减选</p>
  return <div className="sticky top-0 z-10 mb-2 flex h-8 items-center gap-2 rounded-lg bg-[#222] px-2 text-xs text-white">
    <span className="mr-auto tabular-nums">已选 {count} 项</span>
    <button className="flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 hover:bg-white/20"
      onClick={()=>{placeCloudBatch(selection.items(rows));selection.clear()}}><Plus size={13}/>添加到画布</button>
    <button aria-label="取消选择" title="取消选择 (Esc)" onClick={selection.clear} className="p-1 text-zinc-400 hover:text-white"><X size={14}/></button>
  </div>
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

const cachesByName=new Map<string,Promise<Cache|undefined>>()
function imageCache(name:string){
  let cache=cachesByName.get(name)
  if(!cache){
    cache=window.caches?.open(name).catch(()=>undefined)??Promise.resolve(undefined)
    cachesByName.set(name,cache)
  }
  return cache
}
function diskPreview(row:Entry,kind:'thumb'|'video'){
  return /^[a-f0-9-]{36}$/i.test(row.id)?'/api/higgsfield/cached/'+row.id+'/'+kind:undefined
}
export function loadHdPreview(url:string,thumb=false){
  const name=thumb?'hig-thumbnails-v1':'hig-image-preview-v1'
  const key=name+url
  const pending=previewRequests.get(key)
  if(pending)return pending
  const task=(async()=>{
    const cache=await imageCache(name)
    const cached=await cache?.match(url).catch(()=>undefined)
    if(cached)return cached.blob()
    const response=await fetch(url,{credentials:'omit',cache:'force-cache',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(18000)})
    if(!response.ok||!response.headers.get('content-type')?.startsWith('image/'))throw Error('预览不可用')
    const blob=await response.blob()
    if(cache&&blob.size<=(thumb?512*1024:3*1024*1024))
      void Promise.resolve(cache.put(url,new Response(blob))).catch(()=>{})
    return blob
  })().finally(()=>previewRequests.delete(key))
  previewRequests.set(key,task)
  return task
}

function smallImage(row:Entry){
  return row.saved?(previewUrl(row.preview)||row.preview):row.preview
}
function largeImage(row:Entry){
  if(row.saved){
    const local=previewUrl(row.preview)
    return local?local+'&large=1&hd=1':undefined
  }
  return row.hdPreview
}

function LikeButton({liked,saving,toggle,overlay=false}:{liked:boolean,saving:boolean,toggle:()=>void,overlay?:boolean}){
  const {filled,action}=favoriteState({local:liked})
  return <button type="button" aria-pressed={filled} aria-label={action} title={action} disabled={saving}
    onClick={toggle} className={'cloud-like grid h-7 w-7 shrink-0 place-items-center rounded-full text-white transition-colors focus-visible:opacity-100 '+
      (overlay?'bg-white/10 hover:bg-white/20':'absolute right-2 top-2 bg-black/60 '+(filled?'':'opacity-70 group-hover:opacity-100'))}>
    {saving?<Loader2 size={14} className="animate-spin"/>:<Heart size={16} fill={filled?'currentColor':'none'}/>}
  </button>
}

function CloudPreview({row,close,drawer,liked,saving,toggle}:{row:Entry,close:()=>void,drawer:Element,liked?:Entry,saving:boolean,toggle:()=>void}){
  const panel=useRef<HTMLDivElement>(null)
  const stage=useRef<HTMLDivElement>(null)
  const toolbar=useRef<HTMLDivElement>(null)
  const still=useRef<HTMLCanvasElement>(null)
  const videoPreview=row.type==='video'?diskPreview(row,'video'):undefined
  const [src,setSrc]=useState(()=>videoPreview||(row.type==='image'?row.frame||smallImage(row):row.preview))
  const [busy,setBusy]=useState(!row.saved)
  const [error,setError]=useState('')
  const [attempt,retry]=useState(0)
  const [ratio,setRatio]=useState(1)
  const video=row.type==='video'
  const hd=!video&&largeImage(row)
  const poster=video&&/\.(jpg|png|webp|jpeg)(\?|$)/i.test(row.preview)
  const [play,setPlay]=useState(row.saved||!!videoPreview)
  useEffect(()=>{void request({action:'touch',id:row.id},undefined,'cache').catch(()=>{})},[row.id])
  const playing=useRef(false)
  // Copy the decoded card before the portal's first paint. The card may later
  // unmount or revoke its blob URL while the HD version is still loading.
  useLayoutEffect(()=>{
    const canvas=still.current
    const thumb=drawer.querySelector<HTMLImageElement>('[data-preview-selected] img')
    if(!canvas||!thumb?.complete||!thumb.naturalWidth)return
    const scale=Math.min(1,480/Math.max(thumb.naturalWidth,thumb.naturalHeight))
    canvas.width=Math.max(1,Math.round(thumb.naturalWidth*scale))
    canvas.height=Math.max(1,Math.round(thumb.naturalHeight*scale))
    canvas.getContext('2d')?.drawImage(thumb,0,0,canvas.width,canvas.height)
    setRatio(thumb.naturalWidth/thumb.naturalHeight)
    if(!row.frame)setSrc(thumb.currentSrc||thumb.src)
  },[drawer,row.frame])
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
  useLayoutEffect(()=>{
    const media=stage.current?.querySelector('img,video')
    const bar=toolbar.current
    if(!media||!bar)return
    const align=()=>{
      const width=media.getBoundingClientRect().width
      bar.style.width=width?width+'px':'96%'
    }
    const observer=new ResizeObserver(align)
    observer.observe(media)
    align()
    return ()=>observer.disconnect()
  },[play])
  useEffect(()=>{
    if(videoPreview||row.saved&&!attempt&&!hd)return
    let closed=false
    setBusy(true);setError('')
    if(hd){
      let objectUrl=''
      const source=row.saved?Promise.resolve(hd):loadHdPreview(hd).then(blob=>{
        if(closed)return ''
        objectUrl=URL.createObjectURL(blob)
        return objectUrl
      })
      void source.then(async url=>{
        if(closed)return
        const image=new Image()
        image.src=url
        await image.decode()
        if(!closed){setSrc(url);setBusy(false)}
      }).catch(()=>{
        if(!closed){setBusy(false);setError('高清预览失败')}
        if(!row.saved)void window.caches?.open('hig-image-preview-v1').then(c=>c.delete(hd)).catch(()=>{})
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
      <div ref={toolbar} className="mx-auto flex w-[96%] items-center gap-2 py-3 text-xs" style={{minWidth:'min(96%, 206px)',containerType:'inline-size'}}>
        <LikeButton liked={favoriteState(liked).filled} saving={saving} toggle={toggle} overlay/>
        <a className="cloud-download grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/10 hover:bg-white/20"
          href={row.saved&&row.preview.startsWith('/media/')?row.preview:'/media/hf-job-'+row.id+(video?'.mp4':'.webp')+'?original=1'}
          aria-label={video?'下载原视频':'下载原图'} title={video?'下载原视频':'下载原图'}
          download={(row.name||'Higgsfield')+'-'+row.id.slice(0,8)+(video?'.mp4':'.png')}>
          <Download size={16}/><Loader2 size={15} className="animate-spin"/>
        </a>
        <button type="button" aria-label="添加到画布" disabled={active.has(row.id)} onClick={()=>{placeCloudAsset(row.type,row.id,undefined,row);close()}}
          className="flex h-8 shrink-0 items-center gap-1 rounded-lg bg-white/10 px-2.5 hover:bg-white/20 disabled:opacity-50">
          <Plus size={15}/><span className="cloud-add-label">添加到画布</span>
        </button>
        <span className="cloud-preview-name ml-2 min-w-0 truncate">{row.name}</span>
        <span className="mr-auto truncate text-zinc-400">{row.resolution}</span>
        {error?<button onClick={()=>{playing.current=false;retry(n=>n+1)}}>{error} · 重试</button>
          :busy&&<span role="status" className="flex items-center gap-2 text-zinc-400"><Loader2 size={13} className="animate-spin"/><span className="cloud-loading-label">{video?'缓存中':hd?'加载高清预览':'加载原图'}</span></span>}
        <button aria-label="关闭预览" onClick={close} className="shrink-0 rounded-lg p-2 hover:bg-white/10"><X size={17}/></button>
      </div>
      <div className="min-h-0 flex-1">
        <div ref={stage} className="grid h-full w-full place-items-center" style={{containerType:'size'}}
          onClick={e=>{if(e.target===e.currentTarget)close()}}>
          {!video&&<canvas ref={still} aria-hidden="true" className="pointer-events-none rounded-lg"
            style={{gridArea:'1/1',width:'min(96cqw, '+98*ratio+'cqh)',maxHeight:'98cqh',objectFit:'contain'}}/>}
          {video&&play?<video src={src} controls autoPlay playsInline className="rounded-lg" style={{maxWidth:'96cqw',maxHeight:'98cqh'}}
            onLoadedData={()=>setBusy(false)} onError={()=>{if(videoPreview&&src===videoPreview){setSrc(row.reference||row.preview);return}playing.current=false;setBusy(false);setError('播放失败')}}/>:
            (!video||poster)&&<img decoding="async" src={src} alt={row.name} referrerPolicy="no-referrer" draggable={false}
              onLoad={e=>{
                setRatio(e.currentTarget.naturalWidth/e.currentTarget.naturalHeight)
                if(still.current&&(!hd||!busy))still.current.hidden=true
              }}
              className="cursor-zoom-out rounded-lg" style={{gridArea:'1/1',width:'min(96cqw, '+98*ratio+'cqh)',maxHeight:'98cqh',objectFit:'contain'}}
              onClick={close} onError={()=>{if(!busy)setError('预览失败')}}/>}
        </div>
      </div>
      <div className="mx-auto w-full max-w-3xl px-6 py-4 text-center text-xs leading-5 text-zinc-300">
        <p className="max-h-20 overflow-auto whitespace-pre-wrap break-words">{row.prompt}</p>
      </div>
    </div>
  </div>,document.body)
}
// Observe once, ahead of the viewport. Scrolling back never unmounts a decoded thumbnail.
const revealThumb=new WeakMap<Element,()=>void>()
let nearViewport:IntersectionObserver|undefined
const Thumb=memo(function Thumb({row}:{row:Entry}){
  const ref=useRef<HTMLDivElement>(null)
  const [show,setShow]=useState(false)
  const [cached,setCached]=useState('')
  const [failed,setFailed]=useState(false)
  const [playing,setPlaying]=useState(false)
  const videoPreview=row.type==='video'?diskPreview(row,'video'):undefined
  const src=videoPreview?diskPreview(row,'thumb')!:smallImage(row)
  const stream=!videoPreview&&row.type==='video'&&!/\.(jpg|png|webp|jpeg)(\?|$)/i.test(src)
  const remote=!stream&&src.startsWith('https://')
  useEffect(()=>{
    const el=ref.current!
    const observer=nearViewport??=new IntersectionObserver(entries=>{
      for(const e of entries)if(e.isIntersecting){
        observer.unobserve(e.target)
        revealThumb.get(e.target)?.()
        revealThumb.delete(e.target)
      }
    },{rootMargin:'900px 0px'})
    revealThumb.set(el,()=>setShow(true))
    observer.observe(el)
    return ()=>{observer.unobserve(el);revealThumb.delete(el)}
  },[])
  useEffect(()=>{
    if(!show||!remote)return
    let live=true,url=''
    void loadHdPreview(src,true).then(blob=>{
      if(!live)return
      url=URL.createObjectURL(blob)
      setCached(url)
    }).catch(()=>{if(live)setCached(src)})
    return ()=>{live=false;if(url)URL.revokeObjectURL(url)}
  },[show,src,remote])
  const image=remote?cached:src
  return <div ref={ref} className="absolute inset-0 flex items-center justify-center text-xs text-zinc-500"
    onMouseEnter={()=>{if(row.type==='video')setPlaying(true)}} onMouseLeave={()=>{if(row.type==='video')setPlaying(false)}}>
    {failed?'暂无预览':show&&(
      row.type==='video'&&(stream||playing&&(row.saved||videoPreview))?
        <video src={videoPreview||row.preview} draggable={false} muted playsInline preload="metadata" className="h-full w-full object-cover"
          autoPlay={playing} onMouseEnter={e=>void e.currentTarget.play().catch(()=>{})} onMouseLeave={e=>e.currentTarget.pause()} onError={()=>setFailed(true)}/>:
        image&&<img src={image} draggable={false} decoding="async" className="h-full w-full object-cover" alt="" referrerPolicy="no-referrer"
          onError={()=>{
            if(cached.startsWith('blob:')){
              void imageCache('hig-thumbnails-v1').then(cache=>cache?.delete(src)).catch(()=>{})
              setCached(src)
            }else setFailed(true)
          }}/>)}
  </div>
})

type CardActions={
  like:(row:Entry)=>void
  click:(row:Entry,event:React.MouseEvent)=>void
  drag:(row:Entry,event:React.DragEvent)=>void
}
const CloudCard=memo(function CloudCard({row,actions,selection,previewing,liked,saving,busy}:{
  row:Entry,actions:React.MutableRefObject<CardActions>,selection:CloudSelection,previewing:boolean,liked:boolean,saving:boolean,busy:boolean
}){
  const subscription=useMemo(()=>({
    listen:(fn:()=>void)=>selection.subscribe(row.id,fn),
    read:()=>selection.has(row.id)
  }),[selection,row.id])
  const selected=useSyncExternalStore(subscription.listen,subscription.read)
  return <div className="group relative min-w-0" style={{contain:'layout paint'}}>
        <button draggable data-preview-selected={previewing||undefined} aria-pressed={selected||previewing}
          onDragEnd={()=>{dragged=undefined}} onDragStart={e=>actions.current.drag(row,e)}
          onClick={e=>actions.current.click(row,e)}
          aria-label={'预览 · '+row.name+' · '+(row.prompt||'无原始提示词').slice(0,48)}
          className="block w-full min-w-0 text-left">
          <div className={assetFrame}>
            <Thumb key={row.preview} row={row}/>
            {selected&&<span className="pointer-events-none absolute inset-0 rounded-xl bg-cyan-300/5 ring-2 ring-inset ring-cyan-300">
              <span className="absolute left-2 top-2 grid h-5 min-w-5 place-items-center rounded-full bg-cyan-300 px-1 text-[11px] font-semibold text-black"><Check size={13} strokeWidth={3}/></span>
            </span>}
            {row.type==='video'&&<span className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] tabular-nums text-white"><Play size={10}/>{row.duration?row.duration+'s':''}</span>}
            {busy&&<span className="absolute inset-0 flex items-center justify-center gap-1 bg-black/60 text-white"><Loader2 size={14} className="animate-spin"/>导入中</span>}
          </div>
          <AssetCaption title={row.prompt||'无原始提示词'} subtitle={row.name}/>
        </button>
        <LikeButton liked={liked} saving={saving} toggle={()=>actions.current.like(row)}/>
  </div>
})

export const CloudAssets=memo(function CloudAssets({expanded,setExpanded}:{expanded:boolean,setExpanded:(value:boolean)=>void}){
  const [preview,setPreview]=useState<Entry>()
  const [type,setType]=useAssetView('cloud',['image','video','likes'] as const,'image')
  const [likes,setLikes]=useState<Map<string,Entry>>(new Map())
  const [bridge,setBridge]=useState<{at:number,auto:boolean,matched:number}>()
  const [syncing,setSyncing]=useState(false)
  const [likeError,setLikeError]=useState('')
  const [saving,setSaving]=useState<Set<string>>(new Set())
  const [removals,setRemovals]=useState(0)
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
        const result=await request<{items:Entry[],pendingRemovals?:number,synced:number,bridge?:typeof bridge}>({action},c.signal,'likes')
        if(c.signal.aborted)return
        setBridge(result.bridge)
        if(rev===changes.current){
          setRemovals(result.pendingRemovals||0)
          setLikes(prev=>{
            // Preserve references for unchanged cards across background polling.
            const next=new Map<string,Entry>()
            for(const row of result.items){
              const old=prev.get(row.id)
              next.set(row.id,old&&Object.keys(old).length===Object.keys(row).length&&
                (Object.keys(row) as (keyof Entry)[]).every(key=>old[key]===row[key])?old:row)
            }
            return next
          })
        }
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
    const timer=window.setInterval(check,5000)
    return ()=>{window.removeEventListener('focus',check);window.clearInterval(timer)}
  },[syncing,saving])
  async function toggleLike(row:Entry){
    const desired=!favoriteState(likes.get(row.id)).filled
    changes.current++
    setSaving(v=>new Set(v).add(row.id))
    try{
      const {liked,pending,pendingRemovals}=await request<{liked:boolean,pending:boolean,pendingRemovals:number}>({action:'set',id:row.id,type:row.type,liked:desired,at:Date.now()},undefined,'likes')
      setRemovals(pendingRemovals||0)
      setLikes(prev=>{
        const next=new Map(prev)
        const current=prev.get(row.id)
        next.delete(row.id)
        if(!liked)return next
        return new Map([[row.id,{...row,...current,local:liked,pending}],...next] as [string,Entry][])
      })
    }catch(e){useStudioStore.getState().pushToast(e instanceof Error?e.message:'喜爱保存失败','error')}
    finally{
      changes.current++
      setSaving(v=>{const next=new Set(v);next.delete(row.id);return next})
    }
  }
  const [query,setQuery]=useState('')
  const [list,setList]=useState<Listing>()
  const assets=useStudioStore(s=>s.assets)
  const [limit,setLimit]=useState(48)
  const [pageError,setPageError]=useState('')
  const [loading,setLoading]=useState(false)
  const [checking,setChecking]=useState(false)
  const [error,setError]=useState('')
  const [,redraw]=useState(0)
  const controller=useRef<AbortController>()
  async function load(count=24,refresh=false,recover=false){
    if(type==='likes')return
    controller.current?.abort()
    const c=new AbortController()
    controller.current=c
    const paging=!!list&&!refresh&&count>list.count
    setPageError('')
    setLoading(true);setChecking(false);setError('')
    try{
      const result=await request<Listing>({type,count,refresh,recover},c.signal)
      if(c.signal.aborted)return
      if(paging||recover)setLimit(n=>n+24)
      setList(result)
      if(!result.cached){
        checkedThisPage.add(type)
        localStorage.setItem('hig.lastChecked.'+type,String(Date.now()))
      }
      if(!recover&&!refresh&&count===24&&!checkedThisPage.has(type)&&Date.now()-Number(localStorage.getItem('hig.lastChecked.'+type)||0)>300000){
        setLoading(false);setChecking(true)
        const latest=await request<Listing>({type,count,refresh:true},c.signal)
        if(c.signal.aborted)return
        checkedThisPage.add(type)
        localStorage.setItem('hig.lastChecked.'+type,String(Date.now()))
        setList(latest)
      }
    }catch(e){if(!c.signal.aborted)(paging?setPageError:setError)(e instanceof Error?e.message:'加载失败')}
    finally{if(!c.signal.aborted){setLoading(false);setChecking(false)}}
  }
  useEffect(()=>{
    setPageError('')
    try{setLimit(Math.max(48,Number(sessionStorage.getItem('hig.assets.limit.'+type))||48))}catch{setLimit(48)}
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
  const favorites=useMemo(()=>Array.from(likes.values()),[likes])
  useEffect(()=>{
    if(list&&list.items[0]?.type===type)try{sessionStorage.setItem('hig.assets.limit.'+type,String(limit))}catch{}
  },[limit,list,type])
  const source=useMemo(()=>{
    if(type==='likes')return favorites
    const entries=new Map<string,Entry>()
    for(const row of list?.items||[])if(row.type===type)entries.set(row.id,row)
    // The local library can outlive the provider's recent history window.
    for(const a of assets){
      if(!a.hfJobId||a.type!==type||entries.has(a.hfJobId)||!a.url.startsWith('/media/'))continue
      entries.set(a.hfJobId,{id:a.hfJobId,type,name:a.name,model:a.cloudModel||a.source,
        preview:a.url,saved:true,createdAt:a.createdAt,prompt:a.prompt||'',aspect:a.cloudAspect,
        duration:a.duration,resolution:a.resolution})
    }
    return Array.from(entries.values())
  },[type,list,assets,favorites])
  const rows=useMemo(()=>{
    const term=query.trim().toLowerCase()
    return term?source.filter(r=>(r.prompt+' '+r.name+' '+r.model).toLowerCase().includes(term))
      :type==='likes'?source:source.slice(0,limit)
  },[source,query,type,limit])
  const [selection]=useState(()=>new CloudSelection())
  function clearSelection(){
    selection.clear()
    setPreview(undefined)
  }
  const actions=useRef<CardActions>(null!)
  useLayoutEffect(()=>{
    actions.current={
      like:toggleLike,
      click(row,e){
        const ctrl=e.ctrlKey||e.metaKey
        if(!e.shiftKey&&!ctrl){
          selection.clear()
          const frame=e.currentTarget.querySelector<HTMLImageElement>('img')?.currentSrc
          setPreview(preview?.id===row.id?undefined:{...row,frame})
          return
        }
        selection.select(rows||[],row.id,e.shiftKey,ctrl,preview?.id)
        if(preview)setPreview(undefined)
      },
      drag(row,e){
        setPreview(undefined)
        dragged={source:row,items:selection.has(row.id)?selection.items(rows||[]):[row],clear:clearSelection}
        e.dataTransfer.effectAllowed='copy'
        e.dataTransfer.setData(cloudMime,JSON.stringify({id:row.id,type:row.type}))
      }
    }
  })
  useLayoutEffect(clearSelection,[type,query])
  useLayoutEffect(()=>{if(rows)selection.retain(rows)},[rows,selection])
  useEffect(()=>{
    const cancel=(event:KeyboardEvent)=>{
      if(!selection.count()||event.key!=='Escape'||event.defaultPrevented||document.querySelector('dialog[open]'))return
      event.preventDefault()
      event.stopImmediatePropagation()
      selection.clear()
    }
    window.addEventListener('keydown',cancel,true)
    return ()=>window.removeEventListener('keydown',cancel,true)
  },[selection])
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
      if(next){
        const card=scroller.current?.querySelectorAll('button[draggable=true]')[rows.indexOf(next)]
        setPreview({...next,frame:card?.querySelector('img')?.currentSrc})
      }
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
      <button title={expanded?'收起':'展开'} onClick={()=>setExpanded(!expanded)}><Expand size={15}/></button>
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
          ? (bridge.auto?'扩展已连接 · 双向同步':'扩展已连接 · 只读')+' · 识别 '+bridge.matched+' 项'
          :'本机喜爱 · 官网项目只读 · 扩展未连接'}
        {(removals>0||[...likes.values()].some(r=>r.pending))&&<span className="block">
          待同步 {removals+[...likes.values()].filter(r=>r.pending).length} 项 · {bridge?.auto&&Date.now()-bridge.at<65000?'请在官网「全部素材」中浏览对应卡片':'请开启扩展的双向同步并打开官网素材页'}
        </span>}
        <a className="ml-2 text-zinc-200 hover:text-white" href="https://higgsfield.ai/zh/asset/favorite" target="_blank" rel="noreferrer">官网收藏 ↗</a>
        {syncing&&<span className="block">正在同步官网项目…</span>}
        {likeError&&<button className="block text-left hover:text-white" onClick={()=>void readLikes(true)}>{likeError} · 重试</button>}
      </p>}
      {!error&&!loading&&!rows?.length&&!(type==='likes'&&(syncing||likeError))&&<p className="py-12 text-center">{query?'没有匹配项':type==='likes'?'暂无喜爱，点击素材右上角的爱心添加':'最近记录中没有已完成的素材'}</p>}
      {!!rows?.length&&<SelectionBar selection={selection} rows={rows}/>}
      <AssetGrid onClear={clearSelection}>
        {rows?.map(row=><CloudCard key={row.id} row={row} actions={actions}
          selection={selection} previewing={preview?.id===row.id}
          liked={favoriteState(likes.get(row.id)).filled} saving={saving.has(row.id)} busy={active.has(row.id)}/>)}
      </AssetGrid>
      {pageError&&<p role="alert" className="pt-3 text-center text-amber-300">{pageError}</p>}
      {type!=='likes'&&!query.trim()&&rows.length<source.length
        ?<button className="w-full py-4 hover:text-white" onClick={()=>setLimit(n=>n+24)}>加载更多 · 本地 {source.length-rows.length}</button>
        :loading?<p className="py-6 text-center">正在读取 Higgsfield…</p>
        :list?.more?<button className="w-full py-4 hover:text-white" onClick={()=>void load(list.count+24)}>{pageError?'重试':'从 Hig 读取更早素材'}</button>
        :null}
      {type!=='likes'&&list&&!loading&&!query.trim()&&<div className="py-3 text-center text-xs leading-5 text-zinc-400">
        {list.recovery&&<p role="status">已补回 {list.recovery.added} 条图片或视频{list.recovery.failed?' · '+list.recovery.failed+' 条暂未读取，可重试':''}</p>}
        <button className="my-2 rounded-lg bg-white/[.07] px-3 py-2 text-zinc-200 hover:bg-white/[.12]" onClick={()=>void load(list.count,false,true)}>
          补回官网历史{list.pending?' · 待查 '+list.pending:''}
        </button>
        <p>保持画布开启，在已安装喜爱同步扩展的 Hig 官网素材页向下浏览，再点此补回较早的图片和视频。</p>
      </div>}
    </div>
  </>
})
