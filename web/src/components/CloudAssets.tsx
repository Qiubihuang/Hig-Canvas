import { AssetGrid, AssetCaption, assetFrame } from './AssetGrid'
import {memo,useSyncExternalStore,useMemo,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {Check,Download,Plus,Folder,FolderPlus,Trash2,Undo2} from 'lucide-react'
import {Cloud,Loader2,Maximize2,Minimize2,Play,Heart,RefreshCw,Search,X} from 'lucide-react'
import {useStudioStore} from '../store/studioStore'
import {emptyMediaSize,mediaSize,sourceSize} from '../videoSize'
import {Music,MoreHorizontal} from 'lucide-react'
import {api} from '../services/api'
import {PreviewTile,previewUrl} from './PreviewTile'
import {useAssetView} from './useAssetView'
import type {AssetItem,CanvasNode} from '../types/canvas'

type Media='image'|'video'|'audio'
type Entry={asset?:AssetItem,pins?:CanvasNode['pinnedRefUrls'],frame?:string,reference?:string,webLiked?:boolean,pending?:boolean,local?:boolean,remote?:boolean,aspect?:CanvasNode["aspect"],resolution?:string,id:string,type:Media,name:string,model:string,prompt:string,preview:string,hdPreview?:string,saved:boolean,duration?:number,createdAt:string}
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
  if(!a.hfJobId)return a.source==='upload'&&a.type==='image'?{modelPreset:''}:{}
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
  if(row.asset){
    const a=row.asset
    const overrides:Partial<CanvasNode>={title:a.name.slice(0,30),prompt:a.prompt||'',...cloudPatch(a)}
    if(a.type==='audio')overrides.audioData={url:a.url,name:a.name,duration:a.duration||0,sampleRate:32000,channels:2,peaks:a.peaks||[],trimStart:0,trimEnd:a.duration||0,volumeDb:0}
    else Object.assign(overrides,{mediaUrl:a.url,status:'completed',resolution:a.resolution,duration:a.duration,...cloudSize(row)})
    return {kind:a.type,x:x-140,y:y-110,overrides}
  }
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
    if(node.kind==='audio')continue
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

function SelectionBar({selection,rows,move,restore}:{move:(items:Entry[])=>void,restore:boolean,selection:CloudSelection,rows:Entry[]}){
  const count=useSyncExternalStore(selection.subscribeCount,selection.count)
  if(!count)return <p className="mb-2 flex h-8 items-center px-1">Shift 连选 · Ctrl 加选 / 减选</p>
  return <div className="sticky top-0 z-10 mb-2 flex h-8 items-center gap-2 rounded-lg bg-[#222] px-2 text-xs text-white">
    <span className="mr-auto tabular-nums">已选 {count} 项</span>
    <button className="flex items-center gap-1 hover:text-white" onClick={()=>move(selection.items(rows))}>
      {restore?<><Undo2 size={13}/>恢复</>:<><Trash2 size={13}/>移入垃圾桶</>}
    </button>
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
  const audio=row.type==='audio'
  const videoPreview=!row.asset&&row.type==='video'?diskPreview(row,'video'):undefined
  const [src,setSrc]=useState(()=>videoPreview||(row.type==='image'?row.frame||smallImage(row):row.preview))
  const [busy,setBusy]=useState(!row.saved)
  const [error,setError]=useState('')
  const [attempt,retry]=useState(0)
  const [ratio,setRatio]=useState(1)
  const video=row.type==='video'
  const hd=!audio&&!video&&largeImage(row)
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
    if(audio||videoPreview||row.saved&&!hd)return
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
          href={row.asset?.url??(row.saved&&row.preview.startsWith('/media/')?row.preview:'/media/hf-job-'+row.id+(video?'.mp4':'.webp')+'?original=1')}
          aria-label={audio?'下载音频':video?'下载原视频':'下载原图'} title={audio?'下载音频':video?'下载原视频':'下载原图'}
          download={row.asset?.name||(row.name||'Higgsfield')+'-'+row.id.slice(0,8)+(video?'.mp4':'.png')}>
          <Download size={16}/><Loader2 size={15} className="animate-spin"/>
        </a>
        <button type="button" aria-label="添加到画布" disabled={active.has(row.id)} onClick={()=>{placeCloudBatch([row]);close()}}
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
          {!audio&&!video&&<canvas ref={still} aria-hidden="true" className="pointer-events-none rounded-lg"
            style={{gridArea:'1/1',width:'min(96cqw, '+98*ratio+'cqh)',maxHeight:'98cqh',objectFit:'contain'}}/>}
          {audio?<audio controls autoPlay src={row.preview} className="w-[90%] max-w-lg [color-scheme:dark]"/>:video&&play?<video src={src} controls autoPlay playsInline className="rounded-lg" style={{maxWidth:'96cqw',maxHeight:'98cqh'}}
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
    onMouseEnter={()=>{if(row.type==='video'){setPlaying(true);setFailed(false)}}} onMouseLeave={()=>{if(row.type==='video')setPlaying(false)}}>
    {failed?'暂无预览':show&&(
      row.type==='video'&&(stream||playing)?
        <video src={videoPreview||(stream?row.preview:row.reference||row.preview)} draggable={false} muted loop playsInline preload="metadata" className="h-full w-full object-cover"
          key={String(playing)} autoPlay={playing} onMouseEnter={e=>void e.currentTarget.play().catch(()=>{})} onMouseLeave={e=>e.currentTarget.pause()} onError={()=>setFailed(true)}/>:
        image&&<img src={image} draggable={false} decoding="async" className="h-full w-full object-cover" alt="" referrerPolicy="no-referrer"
          onError={()=>{
            if(cached.startsWith('blob:')){
              void imageCache('hig-thumbnails-v1').then(cache=>cache?.delete(src)).catch(()=>{})
              setCached(src)
            }else setFailed(true)
          }}/>)}
  </div>
})

// A drawer can shrink when preview opens. Hold the first click briefly so
// both clicks land on the same thumbnail, even in the expanded library.
function useAssetClicks(){
  const pending=useRef<number>()
  const cancel=()=>window.clearTimeout(pending.current)
  useLayoutEffect(()=>cancel,[])
  return {cancel,preview(fn:()=>void,detail:number){
    cancel()
    if(detail===0)fn()
    else pending.current=window.setTimeout(fn,240)
  }}
}

function AudioThumb({src,previewing}:{src:string,previewing:boolean}){
  const player=useRef<HTMLAudioElement>(null)
  const [blocked,setBlocked]=useState(false)
  function stop(){
    const audio=player.current
    if(audio){audio.pause();audio.currentTime=0}
  }
  useLayoutEffect(()=>{if(previewing)stop()},[previewing])
  return <span className="absolute inset-0 grid place-items-center text-zinc-400"
    onMouseEnter={()=>{
      if(previewing)return
      const audio=player.current!
      void audio.play().then(()=>setBlocked(false)).catch(e=>{if(e.name!=='AbortError')setBlocked(true)})
    }} onMouseLeave={stop} onDragStart={stop}>
    <Music size={24}/>
    <audio ref={player} src={src} loop preload="none"/>
    {blocked&&<span className="absolute bottom-3 text-[11px]">点击试听</span>}
  </span>
}

type CardActions={
  cancel:()=>void
  add:(row:Entry)=>void
  menu?:(a:AssetItem,e:React.MouseEvent)=>void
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
          onDragEnd={()=>{dragged=undefined}} onDragStart={e=>{actions.current.cancel();actions.current.drag(row,e)}}
          onClick={e=>{
            actions.current.cancel()
            if(e.detail>1&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey)return
            actions.current.click(row,e)
          }}
          onDoubleClick={e=>{
            e.stopPropagation()
            if(e.shiftKey||e.ctrlKey||e.metaKey)return
            actions.current.cancel()
            actions.current.add(row)
          }}
          aria-label={'预览 · '+row.name+' · '+(row.prompt||'无原始提示词').slice(0,48)}
          className="block w-full min-w-0 text-left">
          <div className={assetFrame}>
            {row.type==='audio'?<AudioThumb src={row.preview} previewing={previewing}/>:row.asset?<PreviewTile url={row.preview} name={row.name} video={row.type==='video'}/>:<Thumb key={row.preview} row={row}/>}
            {selected&&<span className="pointer-events-none absolute inset-0 rounded-xl bg-cyan-300/5 ring-2 ring-inset ring-cyan-300">
              <span className="absolute left-2 top-2 grid h-5 min-w-5 place-items-center rounded-full bg-cyan-300 px-1 text-[11px] font-semibold text-black"><Check size={13} strokeWidth={3}/></span>
            </span>}
            {row.type==='video'&&<span className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] tabular-nums text-white"><Play size={10}/>{row.duration?row.duration+'s':''}</span>}
            {busy&&<span className="absolute inset-0 flex items-center justify-center gap-1 bg-black/60 text-white"><Loader2 size={14} className="animate-spin"/>导入中</span>}
          </div>
          <AssetCaption title={row.prompt||row.asset?.name||'无原始提示词'} subtitle={row.asset?.cloudModel||row.name}/>
        </button>
        {row.asset&&<button type="button" title="更多操作" className="absolute right-2 top-11 grid h-7 w-7 place-items-center rounded-full bg-black/65 text-white opacity-0 group-hover:opacity-100 focus:opacity-100" onClick={e=>actions.current.menu?.(row.asset!,e)}><MoreHorizontal size={15}/></button>}
        <LikeButton liked={liked} saving={saving} toggle={()=>actions.current.like(row)}/>
  </div>
})

export const CloudAssets=memo(function CloudAssets({expanded,setExpanded}:{expanded:boolean,setExpanded:(value:boolean)=>void}){
  const [preview,setPreview]=useState<Entry>()
  const [type,setType]=useAssetView('cloud',['image','video','likes'] as const,'image')
  type Library={folders:string[],places:Record<string,string>,trash:string[]}
  const key='hig.local.library.v1'
  const [library,setLibrary]=useState<Library>(()=>{
    try{const data=JSON.parse(localStorage.getItem(key)||'null')
      if(Array.isArray(data?.folders)&&Array.isArray(data.trash)&&data.places)return data
    }catch{}
    return {folders:['其他'],places:{},trash:[]}
  })
  const [folder,setFolder]=useState('')
  const [folderRows,setFolderRows]=useState<Entry[]>([])
  const [folderError,setFolderError]=useState('')
  const [over,setOver]=useState('')
  const trash=useMemo(()=>new Set(library.trash),[library])
  const inTrash=folder==='垃圾桶'
  const view=folder?'folder.'+folder:type
  function saveLibrary(next:Library){
    try{localStorage.setItem(key,JSON.stringify(next));setLibrary(next);return true}
    catch{setFolderError('浏览器存储空间不足，分类未保存');return false}
  }
  const [expired,setExpired]=useState(new Set<string>())
  const syncingTrash=useRef(false)
  async function syncTrash(add:string[],restore:string[]){
    const result=await request<{trash:string[],expired:string[]}>({add,restore},undefined,'trash')
    setExpired(new Set(result.expired))
    return result.trash
  }
  useEffect(()=>{
    let active=true
    async function refreshTrash(){
      if(syncingTrash.current)return
      syncingTrash.current=true
      try{
        const legacy=localStorage.getItem(key+'.migrated')?[]:library.trash
        const ids=await syncTrash(legacy,[])
        if(active){
          localStorage.setItem(key+'.migrated','1')
          setLibrary(old=>({...old,trash:ids}))
        }
      }catch{if(active)setFolderError('垃圾桶同步失败，请检查画布服务')}
      finally{syncingTrash.current=false}
    }
    const first=setTimeout(refreshTrash,0)
    const timer=setInterval(refreshTrash,300000)
    return ()=>{active=false;clearTimeout(first);clearInterval(timer)}
  },[])
  async function move(items:Entry[],target:string){
    const places={...library.places},deleted=new Set(trash)
    for(const {id} of items){
      if(target==='垃圾桶')deleted.add(id)
      else{
        deleted.delete(id)
        if(target==='恢复')continue
        if(target)places[id]=target
        else delete places[id]
      }
    }
    if(syncingTrash.current){setFolderError('垃圾桶同步中，请稍后重试');return}
    syncingTrash.current=true
    try{
      const ids=await syncTrash([...deleted].filter(id=>!trash.has(id)),[...trash].filter(id=>!deleted.has(id)))
      if(saveLibrary({...library,places,trash:ids})){setFolderError('');clearSelection()}
    }catch{setFolderError('操作未确认，请检查画布服务')}
    finally{syncingTrash.current=false}
  }
  function dropTarget(target:string){
    return {
      onDragOver(e:React.DragEvent){
        if(!dragged)return
        e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='copy';setOver(target)
      },
      onDragLeave(){setOver('')},
      onDrop(e:React.DragEvent){
        if(!dragged)return
        e.preventDefault();e.stopPropagation()
        move(dragged.items,target==='恢复'&&!inTrash?'':target);dragged=undefined;setOver('')
      }
    }
  }
  useEffect(()=>{
    setFolderError('')
    if(!folder){setFolderRows([]);return}
    const ids=inTrash?library.trash:Object.keys(library.places).filter(id=>library.places[id]===folder&&!trash.has(id))
    const c=new AbortController()
    if(ids.length)void request<Entry[]>({folderIds:ids},c.signal).then(result=>{
      if(!c.signal.aborted)setFolderRows(result)
    }).catch(()=>{if(!c.signal.aborted)setFolderError('分类读取失败，请检查工作区')})
    return ()=>c.abort()
  },[folder,library,trash,inTrash])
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
    if(!folder&&type==='likes')return favorites.filter(row=>!trash.has(row.id))
    const entries=new Map<string,Entry>()
    if(folder)for(const row of [...folderRows,...favorites])entries.set(row.id,row)
    for(const row of list?.items||[])if(folder||row.type===type)entries.set(row.id,row)
    // The local library can outlive the provider's recent history window.
    for(const a of assets){
      if(a.type==='audio'||!a.hfJobId||(!folder&&a.type!==type)||entries.has(a.hfJobId)||!a.url.startsWith('/media/'))continue
      entries.set(a.hfJobId,{id:a.hfJobId,type:a.type,name:a.name,model:a.cloudModel||a.source,
        preview:a.url,saved:true,createdAt:a.createdAt,prompt:a.prompt||'',aspect:a.cloudAspect,
        duration:a.duration,resolution:a.resolution})
    }
    const result=Array.from(entries.values()).filter(r=>inTrash?trash.has(r.id)&&!expired.has(r.id):
      !trash.has(r.id)&&(library.places[r.id]||'')===folder)
    return folder?result.sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)):result
  },[type,list,assets,favorites,library,trash,folder,folderRows,inTrash,expired])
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
  const clicks=useAssetClicks()
  const actions=useRef<CardActions>(null!)
  useLayoutEffect(()=>{
    actions.current={
      cancel:clicks.cancel,
      add(row){clearSelection();placeCloudAsset(row.type,row.id,undefined,row)},
      like:toggleLike,
      click(row,e){
        const ctrl=e.ctrlKey||e.metaKey
        if(!e.shiftKey&&!ctrl){
          selection.clear()
          const frame=e.currentTarget.querySelector<HTMLImageElement>('img')?.currentSrc
          clicks.preview(()=>setPreview(preview?.id===row.id?undefined:{...row,frame}),e.detail)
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
  useLayoutEffect(clearSelection,[type,query,folder])
  useEffect(()=>{const reset=()=>setOver('');window.addEventListener('dragend',reset);return ()=>window.removeEventListener('dragend',reset)},[])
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
  useLayoutEffect(()=>{restored.current=false},[view])
  useLayoutEffect(()=>{
    if(restored.current||!rows?.length||!scroller.current||query||loading)return
    if(!folder&&type!=='likes'&&list?.items[0]?.type!==type)return
    restored.current=true
    try{scroller.current.scrollTop=Number(sessionStorage.getItem('hig.assets.scroll.'+view))||0}catch{}
  },[type,rows?.length,list,query,loading,view,folder])
  const Expand=expanded?Minimize2:Maximize2
  return <>
    {preview&&drawer&&index>=0&&<CloudPreview key={preview.id} drawer={drawer} row={preview} close={()=>setPreview(undefined)}
      liked={likes.get(preview.id)} saving={saving.has(preview.id)} toggle={()=>void toggleLike(preview)}/>}
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-xs text-zinc-400">
      {(['image','video','likes'] as const).map(t=><button key={t} {...(folder&&t!=='likes'?dropTarget('恢复'):{})} aria-pressed={!folder&&type===t}
        className="flex items-center gap-1 rounded-lg px-1 py-2 hover:text-white aria-pressed:text-white"
        onClick={()=>{setFolder('');setQuery('');setType(t)}}>
        {t==='image'?'图片':t==='video'?'视频':<><Heart size={13} className="cloud-heart"/>喜爱</>}
      </button>)}
      {library.folders.map(name=><button key={name} {...dropTarget(name)} aria-pressed={folder===name}
        title={'拖入素材归类 · '+name}
        className={'flex items-center gap-1 rounded-lg px-1.5 py-2 hover:bg-white/5 aria-pressed:text-white '+(over===name?'bg-cyan-300/15 text-cyan-200':'')}
        onClick={()=>{setFolder(name);setQuery('')}}>
        <Folder size={14}/><span className="max-w-24 truncate">{name}</span>
      </button>)}
      <button title="新建分类" aria-label="新建分类" className="p-1 hover:text-white" onClick={()=>{
        const name=prompt('新建本机分类')?.trim()
        if(!name)return
        if(name.length>24||[...library.folders,'图片','视频','喜爱','垃圾桶','恢复'].includes(name))return setFolderError('请使用不重复的分类名称，最多 24 个字')
        if(saveLibrary({...library,folders:[...library.folders,name]}))setFolderError('')
      }}><FolderPlus size={15}/></button>
      <div className="ml-auto flex shrink-0 items-center gap-3">
      <button className="hover:text-white" title={folder?'刷新分类':type==='likes'?'同步官网项目喜爱':'刷新生成记录'} disabled={loading||(type==='likes'&&syncing)}
        onClick={()=>{if(folder){setLibrary({...library});return}if(type!=='likes')void load(list?.count,true);if(!syncing)void readLikes(true)}}>
        <RefreshCw size={14} className={loading||checking||(type==='likes'&&syncing)?'animate-spin':''}/>
      </button>
      <button title={expanded?'收起':'展开'} onClick={()=>setExpanded(!expanded)}><Expand size={15}/></button>
      <span className="h-4 w-px bg-white/10" aria-hidden="true"/>
      <button {...dropTarget('垃圾桶')} aria-pressed={inTrash} title="垃圾桶 · 10 天后清理本机缓存，不删除官网素材"
        className={'flex items-center gap-1 rounded-lg px-2 py-2 hover:bg-white/5 aria-pressed:text-white '+(over==='垃圾桶'?'bg-rose-400/15 text-rose-300':'')}
        onClick={()=>{setFolder('垃圾桶');setQuery('')}}>
        <Trash2 size={14}/>垃圾桶
      </button>
      </div>
    </div>
    <label className="mx-3 mb-3 flex items-center gap-2 rounded-xl bg-white/[.055] px-3 py-2 text-zinc-400">
      <Search size={14}/><input className="min-w-0 flex-1 bg-transparent text-xs text-white outline-none" placeholder="搜索已加载的提示词、模型" value={query} onChange={e=>setQuery(e.target.value)}/>
    </label>
    <div key={view} ref={scroller} onScroll={e=>{
      if(restored.current&&!query&&rows?.length){
        try{sessionStorage.setItem('hig.assets.scroll.'+view,String(e.currentTarget.scrollTop))}catch{}
      }
    }} className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 text-xs text-zinc-400">
      {folderError&&<p role="alert">{folderError}</p>}
      {folder&&<div className="mb-2 flex gap-2 text-[11px]">
        {inTrash?'10 天内可恢复。到期清理本机缓存，保留已保存和项目引用的文件。':'拖回图片或视频标签可移出分类。'}
        {!inTrash&&<button className="ml-auto shrink-0 hover:text-white" onClick={()=>{
          if(!confirm('移除分类？素材将回到图片或视频列表，文件保留。'))return
          const places=Object.fromEntries(Object.entries(library.places).filter(([,v])=>v!==folder))
          if(saveLibrary({...library,places,folders:library.folders.filter(n=>n!==folder)}))setFolder('')
        }}>移除分类</button>}
      </div>}
      {!folder&&error&&<div className="py-6 text-center">{error}<button className="ml-2 text-white" onClick={()=>void load(24,true)}>重试</button>
        <button className="mx-auto mt-3 flex items-center gap-1 text-white" onClick={()=>useStudioStore.getState().setSidebarTab('cloud')}><Cloud size={14}/>连接 Higgsfield</button></div>}
      {!folder&&type==='likes'&&<p className="mb-3 px-1 text-[11px] leading-5 text-zinc-400">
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
      {!error&&!loading&&!rows?.length&&!(type==='likes'&&(syncing||likeError))&&<p className="py-12 text-center">{query?'没有匹配项':folder?'暂无素材':type==='likes'?'暂无喜爱，点击素材右上角的爱心添加':'最近记录中没有已完成的素材'}</p>}
      {!!rows?.length&&<SelectionBar selection={selection} rows={rows} restore={inTrash} move={items=>move(items,inTrash?'恢复':'垃圾桶')}/>}
      <AssetGrid onClear={clearSelection}>
        {rows?.map(row=><CloudCard key={row.id} row={row} actions={actions}
          selection={selection} previewing={preview?.id===row.id}
          liked={favoriteState(likes.get(row.id)).filled} saving={saving.has(row.id)} busy={active.has(row.id)}/>)}
      </AssetGrid>
      {pageError&&<p role="alert" className="pt-3 text-center text-amber-300">{pageError}</p>}
      {type!=='likes'&&!query.trim()&&rows.length<source.length
        ?<button className="w-full py-4 hover:text-white" onClick={()=>setLimit(n=>n+24)}>加载更多 · 本地 {source.length-rows.length}</button>
        :loading?<p className="py-6 text-center">正在读取 Higgsfield…</p>
        :!folder&&list?.more?<button className="w-full py-4 hover:text-white" onClick={()=>void load(list.count+24)}>{pageError?'重试':'从 Hig 读取更早素材'}</button>
        :null}
      {!folder&&type!=='likes'&&list&&!loading&&!query.trim()&&<div className="py-3 text-center text-xs leading-5 text-zinc-400">
        {list.recovery&&<p role="status">已补回 {list.recovery.added} 条图片或视频{list.recovery.failed?' · '+list.recovery.failed+' 条暂未读取，可重试':''}</p>}
        <button className="my-2 rounded-lg bg-white/[.07] px-3 py-2 text-zinc-200 hover:bg-white/[.12]" onClick={()=>void load(list.count,false,true)}>
          补回官网历史{list.pending?' · 待查 '+list.pending:''}
        </button>
        <p>保持画布开启，在已安装喜爱同步扩展的 Hig 官网素材页向下浏览，再点此补回较早的图片和视频。</p>
      </div>}
    </div>
  </>
})

export function LocalAssetGrid({groups,batch,setBatch,menu}:{
  groups:[string,AssetItem[]][],batch:string[]|null,setBatch:(ids:string[])=>void,menu:CardActions['menu']
}){
  const root=useRef<HTMLDivElement>(null)
  const [selection]=useState(()=>new CloudSelection())
  const [preview,setPreview]=useState<string>()
  const [saving,setSaving]=useState('')
  const rows=useMemo(()=>groups.flatMap(([,items])=>items.map((a):Entry=>({
    id:a.id,asset:a,type:a.type,name:a.name,model:a.cloudModel||'',preview:a.url,prompt:a.prompt||'',
    saved:true,duration:a.duration,createdAt:a.createdAt,resolution:a.resolution,aspect:a.cloudAspect
  }))),[groups])
  const current=rows.find(r=>r.id===preview)
  const clicks=useAssetClicks()
  const actions=useRef<CardActions>(null!)
  function clear(){selection.clear();setPreview(undefined);if(batch)setBatch([])}
  async function like(row:Entry){
    if(saving)return
    setSaving(row.id)
    try{await api.toggleAssetSaved(row.id);await useStudioStore.getState().refreshAssets()}
    catch{useStudioStore.getState().pushToast('保存失败，请重试','error')}
    finally{setSaving('')}
  }
  useLayoutEffect(()=>{
    selection.retain(rows)
    if(batch){
      const ids=new Set(batch)
      for(const r of rows)selection.change(r.id,ids.has(r.id))
      setPreview(undefined)
    }else if(!current)setPreview(undefined)
  },[rows,batch])
  useLayoutEffect(()=>{
    actions.current={like,menu,cancel:clicks.cancel,
      add(row){clear();placeCloudAsset(row.type,row.id,undefined,row)},
      click(row,e){
        const ctrl=e.ctrlKey||e.metaKey
        if(batch||ctrl||e.shiftKey){
          selection.select(rows,row.id,e.shiftKey,ctrl||!!batch,preview)
          if(batch)setBatch(selection.items(rows).map(r=>r.id))
          setPreview(undefined)
        }else{
          selection.clear()
          clicks.preview(()=>setPreview(preview===row.id?undefined:row.id),e.detail)
        }
      },
      drag(row,e){
        setPreview(undefined)
        dragged={source:row,items:selection.has(row.id)?selection.items(rows):[row],clear}
        e.dataTransfer.effectAllowed='copy'
        e.dataTransfer.setData(cloudMime,JSON.stringify({id:row.id,type:row.type}))
      }
    }
  })
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if(e.defaultPrevented||document.querySelector('dialog[open],[data-asset-menu]'))return
      if(e.key==='Escape'&&(current||selection.count())){e.stopImmediatePropagation();e.preventDefault();clear();return}
      if(!current||!['ArrowLeft','ArrowRight'].includes(e.key)||(e.target as Element)?.closest?.('input,textarea,select,video,audio,[contenteditable=true]'))return
      e.preventDefault();e.stopImmediatePropagation()
      const next=rows[rows.indexOf(current)+(e.key==='ArrowLeft'?-1:1)]
      if(next)setPreview(next.id)
    }
    window.addEventListener('keydown',key,true)
    return ()=>window.removeEventListener('keydown',key,true)
  },[current,rows,batch])
  useLayoutEffect(()=>{if(current)root.current?.querySelector('[data-preview-selected]')?.scrollIntoView({block:'nearest'})},[current])
  const drawer=root.current?.closest('[data-sidebar-drawer]')
  let i=0
  return <div ref={root} className="space-y-4 text-xs text-zinc-400">
    {current&&drawer&&<CloudPreview key={current.id} drawer={drawer} row={current} close={()=>setPreview(undefined)}
      liked={current.asset?.saved?{...current,local:true}:undefined} saving={saving===current.id} toggle={()=>void like(current)}/>}
    {!batch&&<LocalSelectionBar selection={selection} rows={rows} manage={setBatch}/>}
    {groups.map(([date,items])=><section key={date}>
      <div className="mb-2 font-medium tabular-nums">{date}</div>
      <AssetGrid onClear={clear}>{items.map(a=><CloudCard key={a.id} row={rows[i++]} actions={actions}
        selection={selection} previewing={preview===a.id} liked={!!a.saved} saving={saving===a.id} busy={false}/>)}</AssetGrid>
    </section>)}
  </div>
}

function LocalSelectionBar({selection,rows,manage}:{selection:CloudSelection,rows:Entry[],manage:(ids:string[])=>void}){
  const count=useSyncExternalStore(selection.subscribeCount,selection.count)
  if(!count)return <p>Shift 连选 · Ctrl 加选 / 减选</p>
  return <div className="sticky top-0 z-10 flex items-center gap-2 rounded-lg bg-[#222] p-2 text-white">
    <span className="mr-auto">已选 {count} 项</span>
    <button onClick={()=>manage(selection.items(rows).map(r=>r.id))}>管理</button>
    <button onClick={()=>{placeCloudBatch(selection.items(rows));selection.clear()}}>＋ 添加到画布</button>
    <button aria-label="取消选择" onClick={selection.clear}><X size={14}/></button>
  </div>
}
