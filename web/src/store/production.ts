import type { CanvasNode, CanvasTabPage } from '../types/canvas'

export type MediaKind = 'image' | 'video' | 'audio'
export const kinds = { image:'图片', video:'视频', audio:'音频' }
export type Take = { url:string; duration?:number; resolution?:string; job?:string; at?:string; prompt?:string; tool?:string; modelPreset?:string; modelName?:string; aspect?:string; resolutionTier?:string; series?:string; filmVersion?:string;settings?:unknown }
export type Source = { canvasId:string; nodeId:string }
export type FinalFile = Source & Take & {
  assetKey?:string
  description?:string
  batchId?:string
  kind:MediaKind
  title:string
  folder:string
  version:number
  approvedAt:string
}
export type Entry = {
  batchId?:string
  id:string
  at:string
  role:'user'|'codex'|'assistant'|'activity'
  text:string
  pinned?:boolean
  links:(Source & {title:string})[]
}
export const docCategories={script:'剧本',plan:'策划与形式',design:'设计与风格',standard:'制作规范',feedback:'反馈意见'}
export const docStates={draft:'草稿',confirmed:'已确认',pending:'待确认',accepted:'已采纳',resolved:'已处理',declined:'未采纳'}
export type FilmDocument={
  key:string;category:keyof typeof docCategories;title:string;text:string
  source?:string;status?:keyof typeof docStates;at?:string;batchId?:string;version:number
  links:Entry['links']
}
export type Production = { files:FinalFile[]; entries:Entry[]; documents:FilmDocument[]; archive?:{key:string;batches:string[];storage?:{mode:string;unique:number}} }

export function takePatch(node:CanvasNode,take:Take):Partial<CanvasNode>{
  const from=node.audioData?.url||node.mediaUrl
  const versions=[...(node.versions||[])]
  if(from&&!versions.some(v=>v.url===from))versions.push({url:from,duration:node.duration,resolution:node.resolution})
  if(!versions.some(v=>v.url===take.url))versions.push(take)
  return {versions,mediaUrl:take.url,cloudImport:undefined,lastFrameUrl:versions.find(v=>v.url===take.url)?.frame||undefined,
    resolution:take.resolution||node.resolution,duration:take.duration??node.duration,
    ...(node.audioData?{audioData:{...node.audioData,url:take.url,peaks:[],duration:take.duration??node.audioData.duration,
      trimStart:0,trimEnd:take.duration??node.audioData.duration}}:{})}
}
const gridOrder:Record<MediaKind,number>={image:0,audio:1,video:2}
export function gridFiles(files:FinalFile[]){
  const time=(f:FinalFile)=>{
    const at=Date.parse(f.at||'')
    return Number.isFinite(at)?at:Infinity
  }
  return [...files].sort((a,b)=>gridOrder[a.kind]-gridOrder[b.kind]||time(a)-time(b)||0)
}
export type Item = Source & { node:CanvasNode; canvasName:string; kind:MediaKind; takes:Take[]; folder:string }
export const sameSource = (a:Source,b:Source) => a.canvasId===b.canvasId && a.nodeId===b.nodeId
export const sourceKey = (a:Source) => JSON.stringify([a.canvasId,a.nodeId])
export const mediaKind = (n:CanvasNode):MediaKind|undefined =>
  n.kind==='editor' && n.editorData?.exportedUrl ? 'video' :
  n.kind==='image'||n.kind==='video'||n.kind==='audio' ? n.kind : undefined

// Version numbers follow generation order, even if the active take is an older one.
export function takesOf(n:CanvasNode):Take[] {
  const byUrl = new Map<string,Take>()
  for(const v of n.versions||[]) if(v.url)byUrl.set(v.url,v)
  const url = n.kind==='editor'?n.editorData?.exportedUrl:n.kind==='audio'?n.audioData?.url||n.mediaUrl:n.mediaUrl
  if(url && !byUrl.has(url))byUrl.set(url,{url,resolution:n.resolution,
    duration:n.kind==='editor'?n.editorData?.exportedDuration:n.audioData?.duration||n.duration})
  return [...byUrl.values()]
}

export function projectItems(pages:CanvasTabPage[], activeId:string, nodes:CanvasNode[]):Item[]{
  return pages.flatMap(page=>(page.id===activeId?nodes:page.nodes).flatMap(node=>{
    const kind=mediaKind(node)
    if(!kind)return []
    const folder=node.archiveFolder||(node.kind==='editor'?'成片':({image:'美术资产',video:'分镜视频',audio:'声音'})[kind])
    return [{canvasId:page.id,canvasName:page.name,nodeId:node.id,node,kind,folder,takes:takesOf(node)}]
  }))
}

// All three file views share the live canvas. Project-level approval and export stay intact.
export function canvasLibrary(pages:CanvasTabPage[], activeId:string, nodes:CanvasNode[], files:FinalFile[]){
  const page=pages.find(c=>c.id===activeId)
  return {
    items:page?projectItems([page],activeId,nodes):[],
    finals:page?files.filter(f=>f.canvasId===activeId):[],
    test:!!page?.testOnly
  }
}

function usable(url:unknown) {
  return typeof url==='string' && /^(?:\/(?![\/\\])|https?:\/\/)/i.test(url)
}
export function readProduction(value:unknown):Production{
  const data=value as Production|undefined
  const source=(s:Source)=>s&&typeof s.canvasId==='string'&&typeof s.nodeId==='string'
  const files=Array.isArray(data?.files)?data.files.filter(f=>source(f)&&usable(f.url)&&
    ['image','video','audio'].includes(f.kind)&&typeof f.title==='string'&&typeof f.folder==='string'):[]
  const entries=Array.isArray(data?.entries)?data.entries.filter(e=>e&&typeof e.id==='string'&&
    typeof e.text==='string'&&['user','codex','assistant','activity'].includes(e.role)&&
    Array.isArray(e.links)&&e.links.every(l=>source(l)&&typeof l.title==='string')):[]
  const documents=Array.isArray(data?.documents)?data.documents.filter(d=>d&&typeof d.key==='string'&&
    typeof d.title==='string'&&typeof d.text==='string'&&typeof d.at==='string'&&
    (d.source===undefined||typeof d.source==='string')&&Number.isInteger(d.version)&&d.version>0&&
    typeof d.category==='string'&&Object.prototype.hasOwnProperty.call(docCategories,d.category)&&
    typeof d.status==='string'&&Object.prototype.hasOwnProperty.call(docStates,d.status)&&
    Array.isArray(d.links)&&d.links.every(l=>source(l)&&typeof l.title==='string')):[]
  const archive=data?.archive
  return {files,entries,documents,archive:archive&&typeof archive.key==='string'&&Array.isArray(archive.batches)?archive:undefined}
}

// Incoming archive batches are additive. Preserve unsaved work, selections and viewport on the open page.
export function mergeArchive(local:Production,pages:CanvasTabPage[],remote:Production,incoming:CanvasTabPage[]){
  const missing=new Set(remote.archive?.batches.filter(id=>!local.archive?.batches.includes(id)))
  if(!missing.size)return null
  const files=remote.files.filter(f=>f.batchId&&missing.has(f.batchId))
  const keys=new Set(files.map(f=>f.assetKey))
  return {
    canvases:[...pages,...incoming.filter(c=>c.archiveBatch&&missing.has(c.archiveBatch)&&!pages.some(p=>p.id===c.id))],
    production:{
      archive:remote.archive,
      documents:[...local.documents,...remote.documents.filter(d=>d.batchId&&missing.has(d.batchId))],
      entries:[...local.entries,...remote.entries.filter(e=>e.batchId&&missing.has(e.batchId))],
      files:[...local.files.filter(f=>!f.assetKey||!keys.has(f.assetKey)),...files]
    }
  }
}
export function addEntry(data:Production,role:Entry['role'],text:string,links:Entry['links']=[]):Production {
  if(typeof text!=='string'||!text.trim()||text.length>32000)throw Error('请填写 1 到 32000 字的记录')
  const entry:Entry={id:crypto.randomUUID(),at:new Date().toISOString(),role,text:text.trim(),links}
  return {...data,entries:[...data.entries,entry]}
}

// Snapshot the exact URL, never resolve a final through the node's mutable active media.
export function approve(data:Production,item:Item,url:string,folder?:string,title?:string):Production{
  const i=item.takes.findIndex(v=>v.url===url)
  if(i<0||!usable(url))throw Error('版本不存在或媒体尚未就绪')
  const old=data.files.find(f=>sameSource(f,item)||!!item.node.archiveKey&&f.assetKey===item.node.archiveKey)
  const name=title??old?.title??item.node.title
  const group=folder??old?.folder??item.folder
  if(typeof name!=='string'||typeof group!=='string'||!name.trim()||!group.trim()||name.length>200||group.length>80)
    throw Error('请填写文件名和分类，文件名最多 200 字，分类最多 80 字')
  const {duration,resolution,job,at,prompt,tool}=item.takes[i]
  const file:FinalFile={canvasId:item.canvasId,nodeId:item.nodeId,kind:item.kind,title:name.trim(),folder:group.trim(),
    url,duration,resolution,job,at,prompt,tool,version:i+1,approvedAt:new Date().toISOString(),
    assetKey:item.node.archiveKey,description:item.node.brief,batchId:old?.batchId}
  return {...data,files:old?data.files.map(f=>f===old?file:f):[...data.files,file]}
}

export function liveRecord(data:Production,canvasId:string,nodes:CanvasNode[],args:any):Production {
  const ids:unknown=args.nodeIds??[]
  if(!Array.isArray(ids)||ids.length>20)throw Error('最多关联 20 个节点')
  const links=ids.map(id=>{
    const n=nodes.find(n=>n.id===id)
    if(!n)throw Error('关联节点不存在')
    return {canvasId,nodeId:n.id,title:n.title}
  })
  let result=data
  if(args.userText!==undefined)result=addEntry(result,'user',args.userText,links)
  if(args.reply!==undefined)result=addEntry(result,'codex',args.reply,links)
  if(result===data)throw Error('请提供关键对话或决策')
  return result
}
