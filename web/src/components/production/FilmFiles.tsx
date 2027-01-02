import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {AudioLines,Check,ChevronDown,ChevronRight,Clapperboard,Crosshair,Download,FileImage,Film,Folder,FolderOpen,ListFilter,ListOrdered,Maximize,Minus,PencilLine,Plus,Scan,Search,X} from 'lucide-react'
import {PreviewTile,originalUrl} from '../PreviewTile'
import {RevealFile} from '../RevealFile'
import {FileOrigin,useFileStatus} from './FilmStorage'
import {gridFiles,kinds,sameSource,sourceKey,type FinalFile,type Item,type MediaKind,type Source,type Take} from '../../store/production'
import {useStudioStore as studio} from '../../store/studioStore'
import {film,focus,review,togglePane,useFilm} from './layout'
import {takePatch} from '../../store/production'

export const symbols={image:FileImage,video:Film,audio:AudioLines}
export function Thumb({kind,url}:{kind:MediaKind;url?:string}){
  const Icon=symbols[kind]
  return <span className="fm-thumb">
    {!url||kind==='audio'?<Icon/>:<PreviewTile key={url} url={url} video={kind==='video'}/>}
  </span>
}

function Filter({value,onChange}:{value:string;onChange:(kind:string)=>void}){
  return <div className="fm-segment">
    {Object.entries({all:'全部',...kinds}).map(([k,v])=><button key={k} aria-pressed={k===value} onClick={()=>onChange(k)}>{v}</button>)}
  </div>
}
function AssetDescription({text}:{text:string}){
  const ref=useRef<HTMLParagraphElement>(null)
  const [more,setMore]=useState(false)
  const [full,setFull]=useState(false)
  useLayoutEffect(()=>{
    const p=ref.current!
    const measure=()=>{
      const overflow=p.scrollHeight>3*parseFloat(getComputedStyle(p).lineHeight)+1
      setMore(overflow)
      if(!overflow)setFull(false)
    }
    const observer=new ResizeObserver(measure)
    observer.observe(p)
    measure()
    return ()=>observer.disconnect()
  },[text])
  return <div className="fm-description">
    <p ref={ref} data-full={full}>{text}</p>
    {more&&<button aria-expanded={full} onClick={()=>setFull(!full)}>{full?'收起':'展开'}</button>}
  </div>
}

export function Files({current,onEdit,items,finals,test}:{items:Item[];finals:FinalFile[];test:boolean;current?:Source;onEdit:(f:FinalFile)=>void}){
  const mode=useFilm(s=>s.mode)
  const nav=mode==='canvas'
  const indexed=new Map<string,FinalFile>()
  for(const f of finals)indexed.set(f.assetKey||sourceKey(f),f)
  const drafts=new Map<string,FinalFile>()
  for(const i of items){
    const key=i.node.archiveKey||sourceKey(i)
    const last=i.takes.find(v=>v.url===i.node.mediaUrl)||i.takes[i.takes.length-1]
    if(!last||finals.some(f=>sameSource(f,i)))continue
    const selected=current&&sameSource(current,i)
    const previous=drafts.get(key)
    if(!selected&&(indexed.has(key)||(previous&&current&&sameSource(previous,current))))continue
    drafts.set(key,{...last,assetKey:i.node.archiveKey,canvasId:i.canvasId,nodeId:i.nodeId,title:i.node.title,kind:i.kind,folder:i.folder,
      version:i.takes.indexOf(last)+1,approvedAt:'',description:i.node.brief})
  }
  const files=[...finals,...drafts.values()]
  const [q,find]=useState('')
  const [type,filter]=useState('all')
  const [filters,toggle]=useState(false)
  const [closed,fold]=useState<string[]>([])
  const [scale,zoom]=useState(100)
  const [search,show]=useState(false)

  const matches=(f:FinalFile)=>(type==='all'||f.kind===type)&&(!q||[f.title,f.folder,f.assetKey,...(items.find(i=>sameSource(i,f))?.takes||[]).map(v=>[v.tool,v.prompt,v.modelName,v.modelPreset,v.series,v.filmVersion].join(' '))].join(' ').toLowerCase().includes(q.toLowerCase().trim()))
  const list=files.filter(matches)
  const active=(f:FinalFile)=>!!current&&sameSource(f,current)
  const elements=new Map<string,FinalFile[]>()
  const shots=new Map<string,{title:string;files:FinalFile[]}>()
  const others=new Map<string,FinalFile[]>()
  const path=['storyboard']
  for(const f of files){
    if(!active(f)&&!matches(f))continue
    const name=f.title.trim()
    const prefix=name.match(/^(?:镜头|shot|s)?\s*(\d+)(?=[\s._·-]|[^\dA-Za-z]|$)/i)
    const keyId=f.assetKey?.match(/^(?:shot|s)[-_]?(\d+)(?:[-_]|$)/i)?.[1]
    const shot=keyId||prefix?.[1]
    if(keyId||/镜头|分镜|后期|shots?\b/i.test(f.folder)||(f.kind==='video'&&shot)){
      const title=name.slice(prefix?.[0].length||0).replace(/^[\s._·-]+/,'').split(/\s*·\s*|\s+V\d+\b/i)[0]||name
      const k=shot?String(Number(shot)).padStart(2,'0'):title
      if(active(f))path.push('shots','shot:'+k)
      if(!matches(f))continue
      const row=shots.get(k)||{title,files:[]}
      row.files.push(f)
      shots.set(k,row)
    }else{
      const group=f.kind==='image'?elements:others
      if(active(f))path.push(...(group===elements?['elements','group:'+f.folder]:['other:'+f.folder]))
      if(!matches(f))continue
      group.set(f.folder,[...group.get(f.folder)||[],f])
    }
  }
  const panel=useRef<HTMLElement>(null)
  useLayoutEffect(()=>{
    if(!current)return
    if(!list.some(active)&&files.some(active)){
      find('')
      filter('all')
    }
    if(mode!=='grid')fold(prev=>prev.some(k=>path.includes(k))?prev.filter(k=>!path.includes(k)):prev)
    const frame=requestAnimationFrame(()=>{
      panel.current?.querySelector('[data-active="true"]')?.scrollIntoView({block:'nearest',inline:'nearest'})
    })
    return ()=>cancelAnimationFrame(frame)
  },[mode,current?.canvasId,current?.nodeId])
  function branch(label:string,key:string,children:React.ReactNode,number?:string){
    const open=!closed.includes(key)
    return <div className="fm-branch" key={key}>
      <button className="fm-row" aria-expanded={open} title={label} onClick={()=>fold(open?[...closed,key]:closed.filter(k=>k!==key))}>
        {open?<ChevronDown/>:<ChevronRight/>}{number&&<em>{number}</em>}{key==='shots'?<ListOrdered/>:open?<FolderOpen/>:<Folder/>}<b>{label}</b>
      </button>
      {open&&<div className="fm-children">{children}</div>}
    </div>
  }
  function file(f:FinalFile){
    const key=sourceKey(f)
    const edit=!test&&f.approvedAt&&<button className="fm-rename" title="编辑定稿信息" onClick={()=>onEdit(f)}><PencilLine/></button>
    const tags=items.find(i=>sameSource(i,f))?.takes||[]
    const count=tags.length>1?<small title="在预览中查看历史版本">×{tags.length}</small>:null
    const pending=test||!f.approvedAt?<small className="fm-pending">{test?'测试':'待审'}</small>:null
    if(mode==='list')return <article key={key} className="fm-asset" data-active={active(f)}>
      <div className="fm-asset-title">
        <button onClick={()=>review(f)} title={f.title}>{f.title}</button>
        {count}{pending}{edit}
      </div>
      {f.description&&<AssetDescription text={f.description}/>}
      <button className="fm-sample" onClick={()=>review(f)} title={f.title+' · '+kinds[f.kind]} aria-label={'预览 '+f.title}>
        <Thumb kind={f.kind} url={f.url}/>
      </button>
    </article>
    return <div className="fm-file" key={sourceKey(f)} data-active={active(f)}>
      <button className="fm-open" title={f.title+' · V'+f.version} onClick={()=>nav?focus(f,{keepZoom:true}):review(f)}>
        <Thumb kind={f.kind} url={f.url}/>
        <span>{f.title}</span>
        {count}{pending}
      </button>
      {nav&&edit}
    </div>
  }
  return <section ref={panel} className={'fm-pane fm-files fm-'+mode}>
    <header><FolderOpen/><strong>{nav?'导航栏':'项目文件'}</strong><small className="fm-totals">{test?'测试 '+files.length:'定稿 '+finals.length+' · 待审 '+drafts.size}</small>
      {!nav&&<button title="搜索项目文件" aria-pressed={search} onClick={()=>{show(!search);find('')}}><Search/></button>}
      <button title="筛选文件类型" aria-pressed={filters||type!=='all'} onClick={()=>{toggle(!filters);if(filters)filter('all')}}><ListFilter/></button>
      <button title="收起项目文件" onClick={()=>togglePane('files')}><X/></button>
    </header>
    {(nav||search)&&<label className="fm-search"><Search/><input placeholder="搜索当前画布" value={q} onChange={e=>find(e.target.value)}/></label>}
    {filters&&<Filter value={type} onChange={filter}/>}
    {!list.length?<div className="fm-empty"><FolderOpen/>
      {files.length?<><b>没有匹配的文件</b><button onClick={()=>{filter('all');find('')}}>清除筛选</button></>:
        <b>当前画布还没有素材</b>}
    </div>:<div className="fm-scroll" style={{'--tile':scale*1.16+'px'} as React.CSSProperties}>
      {mode==='grid'?<div className="fm-tiles">{gridFiles(list).map(file)}</div>:
        branch('Storyboard','storyboard',<>
          {elements.size>0&&branch('Elements','elements',Array.from(elements,([name,rows])=>branch(name,'group:'+name,rows.map(file))))}
          {shots.size>0&&branch('Shots','shots',Array.from(shots).sort(([a],[b])=>a.localeCompare(b,'zh',{numeric:true})).map(([key,row],index)=>
            branch(row.title,'shot:'+key,row.files.sort((a,b)=>a.title.localeCompare(b.title,'zh',{numeric:true})).map(file),
              /^\d+$/.test(key)?key:String(index+1).padStart(2,'0'))))}
          {Array.from(others,([name,rows])=>branch(name,'other:'+name,rows.map(file)))}
        </>)}
    </div>}
    {!!files.length&&!nav&&<footer>
      <div style={{marginLeft:'auto'}}>
        <button title="缩小缩略图" disabled={scale<=60} onClick={()=>zoom(scale-20)}><Minus/></button>
        <button title="重置缩略图" onClick={()=>zoom(100)}>{scale}%</button>
        <button title="放大缩略图" disabled={scale>=200} onClick={()=>zoom(scale+20)}><Plus/></button>
      </div>
    </footer>}
  </section>
}

function resumePreview(video:HTMLVideoElement){
  if(!video.paused)return
  void video.play().catch(err=>{
    if(err.name!=='NotAllowedError'||!video.isConnected)return
    video.muted=true
    void video.play().catch(()=>{})
  })
}

export function LargeMedia({url,kind,title}:{url:string;kind:MediaKind;title:string}){
  const video=useRef<HTMLVideoElement>(null)
  const choice=useFilm(s=>s.choice)
  useEffect(()=>{
    if(choice&&video.current)resumePreview(video.current)
  },[choice,url])
  const [broken,fail]=useState(false)
  return broken?<div className="fm-empty"><b>无法加载媒体</b><button onClick={()=>fail(false)}>重试</button></div>:
    kind==='audio'?<><AudioLines/><audio controls src={url} onError={()=>fail(true)}/></>:
    kind==='video'?<video ref={video} controls playsInline disablePictureInPicture preload="metadata" src={url}
      onMouseEnter={e=>resumePreview(e.currentTarget)} onError={()=>fail(true)}/>:
    <img alt={title} src={url} onError={()=>fail(true)}/>
}

type Props={
  item?:Item
  related:Item[]
  take?:Take
  final?:FinalFile
  onApprove:()=>void
  onEdit:(f:FinalFile)=>void
}

export function Preview({item,take,final,related,onApprove,onEdit}:Props){
  const container=useRef<HTMLDivElement>(null)
  const approved=!!final&&final.url===take?.url
  const info=useFileStatus(take?.url)
  const test=studio(s=>s.canvases.find(c=>c.id===(item?.canvasId||final?.canvasId))?.testOnly)
  const currentVersion=item?.takes.findIndex(v=>v.url===item.node.mediaUrl)??-1
  const offline=!!info?.state&&info.state!=='online'&&info.state!=='managed'
  const previewUrl=offline&&info?.proxy?take?.url+'?proxy=1':offline&&info?.thumbnail?'/api/v2/preview?url='+encodeURIComponent(take?.url||''):take?.url
  const title=approved?final.title:item?.node.title
  const kind=item?.kind||final?.kind
  const strip=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const selected=strip.current?.querySelector('button[aria-pressed=true]')
    selected?.scrollIntoView({block:'nearest',inline:'nearest'})
  },[take?.url,item?.nodeId])
  return <section className="fm-pane fm-preview">
    <header><Scan/><strong>预览</strong>
      {item&&related.length>1&&<select aria-label="交付批次" value={sourceKey(item)}
        onChange={e=>{
          const target=related.find(i=>sourceKey(i)===e.target.value)
          if(target)review(studio.getState().production.files.find(f=>sameSource(f,target))||target)
        }}>
        {related.map(i=><option key={sourceKey(i)} value={sourceKey(i)}>{i.canvasName}</option>)}
      </select>}
      {take&&<RevealFile nodeId={item?.nodeId} url={take.url} size={15}/>}
      {take&&<button title="全屏预览" onClick={()=>container.current?.requestFullscreen()}><Maximize/></button>}
    </header>
    {kind&&take?<><div ref={container} className="fm-screen" onDoubleClick={()=>{if(kind==='image')document.fullscreenElement?document.exitFullscreen():container.current?.requestFullscreen()}}>
      <LargeMedia key={previewUrl} url={previewUrl||take.url} kind={offline&&!info?.proxy&&info?.thumbnail?'image':kind} title={title||''}/>
    </div>
    <div className="fm-info">
      <div><b title={title}>{title}</b>
        <small>{[item?.canvasName||'独立定稿',kinds[kind],take.tool,take.modelName||take.modelPreset||(!take.filmVersion&&item?.node.modelPreset),take.aspect||(!take.filmVersion&&item?.node.aspect),take.resolutionTier||(!take.filmVersion&&item?.node.resolutionTier),take.resolution,take.duration?Number(take.duration).toFixed(1)+' 秒':''].filter(Boolean).join(' · ')}</small>
      </div>
      {test?<span>测试</span>:approved?<span><Check/>已定稿</span>:final&&<span>已定稿 V{final.version}</span>}
    </div>
    <FileOrigin key={take.url} url={take.url} info={info} video={kind==='video'}/>
    {(take.prompt||item?.node.brief||final?.description||!!take.settings)&&<details key={take.url} className="fm-detail">
      <summary>制作说明{take.prompt?'与提示词':''}</summary>
      <p>{item?.node.brief||final?.description}</p>
      {!!take.settings&&<p>{JSON.stringify(take.settings,null,2)}</p>}
      {take.prompt&&take.prompt!==(item?.node.brief||final?.description)&&<p>{take.prompt}</p>}
    </details>}
    {item&&<div className="fm-versions" ref={strip}>
      {item.takes.map((v,i)=><button key={v.url} title={'预览 V'+(i+1)} aria-pressed={v.url===take.url} onClick={()=>review({canvasId:item.canvasId,nodeId:item.nodeId,url:v.url})}>
        <Thumb kind={kind} url={v.url}/><small>V{i+1}{v.url===final?.url&&<Check/>}</small>
      </button>)}
    </div>}
    <footer>
      {item&&<button title="在画布中定位和迭代" onClick={()=>focus(item)}><Crosshair/>定位画布</button>}
      {item&&!offline&&!item.node.lockedContent&&item.node.kind!=='editor'&&currentVersion>=0&&item.takes[currentVersion]?.url!==take.url&&
        <button disabled={!!item.node.activeJobId} title="仅切换此节点的素材，保留定稿" onClick={()=>{
          if(studio.getState().activeCanvasId!==item.canvasId)studio.getState().switchCanvas(item.canvasId)
          const state=studio.getState(),node=state.nodes.find(n=>n.id===item.nodeId)
          if(state.activeCanvasId===item.canvasId&&node&&!node.lockedContent)state.updateNode(node.id,takePatch(node,take))
        }}>使用此版</button>}
      {!offline&&<a href={originalUrl(take.url)} download title="下载当前版本"><Download/></a>}
      {!test&&currentVersion>=0&&final&&currentVersion+1!==final.version&&<small>画布使用 V{currentVersion+1}</small>}
      {test?null:approved?<button onClick={()=>onEdit(final)}><PencilLine/>管理定稿</button>:
        <button disabled={offline} onClick={onApprove}><Check/>{final?'替换定稿':'设为定稿'}</button>}
    </footer></>:<div className="fm-empty">
      <Clapperboard/><b>{item?.node.title||'等待项目素材'}</b>
      {item?<><p>{item.node.statusMessage||'此节点尚无媒体'}</p><button onClick={()=>focus(item)}>查看画布</button></>:
        <><p>让 Codex 将制作结果和关键对话归档到 Hig，即可在这里回看。</p><button onClick={()=>film({popup:'mcp'})}>查看归档方式</button></>}
    </div>}
  </section>
}
