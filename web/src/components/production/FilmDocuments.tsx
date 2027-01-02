import {useMemo,useRef,useState} from 'react'
import {ArrowLeft,BookOpen,ChevronRight,Copy,FileText,Link2,Maximize2,MessagesSquare,Palette,ScrollText,Search,SlidersHorizontal,X} from 'lucide-react'
import {useStudioStore as studio} from '../../store/studioStore'
import {docCategories,docStates,type FilmDocument} from '../../store/production'
import {canvasDocuments,documentIndex,matchesDocument} from '../../store/filmDocuments'
import {focus,togglePane} from './layout'
import {archiveRequest,Modal} from './FilmDialogs'
import './documents.css'

const icons={script:ScrollText,plan:FileText,design:Palette,standard:SlidersHorizontal,feedback:MessagesSquare}
const categories=Object.keys(docCategories) as FilmDocument['category'][]
const date=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit'})

async function copy(text:string,success:string){
  try{
    await navigator.clipboard.writeText(text)
    studio.getState().pushToast(success,'success')
  }catch{studio.getState().pushToast('复制失败，请检查浏览器剪贴板权限','error')}
}
function copyRequest(){
  const {projectName,projectId,production}=studio.getState()
  const archive=production.archive
  const identity=archive?'沿用 projectKey '+archive.key:'如该项目尚未建档，请指定上述 projectId 并分配稳定的 projectKey'
  const instruction='请将本次制作资料归档至 Hig 项目「'+projectName+'」（projectId '+projectId+'）。先读 hig_archive_guide，再用 hig_list_productions 核对项目和已有资料。'+identity+'。按现有内容整理剧本、策划与形式、设计与风格、制作规范和反馈意见。保留剧本正文，反馈注明来源、处理状态和相关镜头，未确认的意见不要写成标准。仅对新增或变更的资料调用 hig_archive_project 的 documents 字段，修订沿用资料 key，使用新 batchId。不要重新生成或导入素材。归档后回读核对。'
  void copy(archiveRequest(instruction),'已复制，可以粘贴到制作项目的 Codex 对话中')
}

function Status({doc}:{doc:FilmDocument}){
  return doc.status?<small className="fm-doc-status" data-status={doc.status}>{docStates[doc.status]}</small>:null
}

function DocumentText({text}:{text:string}){
  // Render only text and a small set of document conventions. Never load remote content.
  return <div className="fm-doc-text">{text.split(/\r?\n/).map((line,i)=>{
    const heading=line.match(/^#{1,4}\s+(.+)/)
    if(heading)return <h3 key={i}>{heading[1]}</h3>
    if(!line.trim())return <div className="fm-doc-break" key={i}/>
    const bullet=/^\s*[-*]\s+/.test(line)
    return <p key={i} className={bullet?'fm-doc-bullet':undefined}>
      {line.replace(/^\s*[-*]\s+/,'').split(/(\*\*[^*]+\*\*)/g).map((s,j)=>j%2?<strong key={j}>{s.slice(2,-2)}</strong>:s)}
    </p>
  })}</div>
}

function DocumentBody({doc,leave}:{doc:FilmDocument;leave:()=>void}){
  const stamp=doc.at&&Date.parse(doc.at)
  return <article className="fm-doc-body">
    <div className="fm-doc-meta">
      <Status doc={doc}/>
      {doc.source&&<span>{doc.source}</span>}
      {typeof stamp==='number'&&Number.isFinite(stamp)&&<time>{date.format(stamp)}</time>}
    </div>
    <h2>{doc.title}</h2>
    <DocumentText text={doc.text}/>
    {!!doc.links.length&&<div className="fm-links">
      {doc.links.map((link,i)=><button key={i} title={'定位到 '+link.title} onClick={()=>{
        leave()
        focus(link,{keepZoom:true})
      }}><Link2/><span>{link.title}</span></button>)}
    </div>}
  </article>
}

export function FilmDocuments(){
  const documents=studio(s=>s.production.documents)
  const pages=studio(s=>s.canvases)
  const nodes=studio(s=>s.nodes)
  const active=studio(s=>s.activeCanvasId)
  const rows=useMemo(()=>documentIndex(documents,canvasDocuments(pages,active,nodes)),[documents,pages,active,nodes])
  const [search,toggleSearch]=useState(false)
  const [query,find]=useState('')
  const [id,select]=useState('')
  const [version,choose]=useState(0)
  const [wide,expand]=useState(false)
  const index=useRef<HTMLDivElement>(null)
  const selected=rows.find(row=>row.id===id)
  const doc=selected?.revisions.find(d=>d.version===version)||selected?.current
  const filtered=rows.filter(row=>matchesDocument(row.current,query))
  const back=()=>{select('');choose(0);expand(false)}
  const content=doc&&<DocumentBody doc={doc} leave={()=>expand(false)}/>
  return <section className="fm-pane fm-documents" aria-label="项目资料">
    <header>
      {doc?<button title="返回资料目录" onClick={back}><ArrowLeft/></button>:<BookOpen/>}
      <strong>{doc?docCategories[doc.category]:'项目资料'}</strong>
      {doc?<><button title="复制正文" onClick={()=>copy(doc.text,'已复制正文')}><Copy/></button>
        <button title="展开阅读" onClick={()=>expand(true)}><Maximize2/></button></>:
        !!rows.length&&<button title="搜索资料" aria-pressed={search} onClick={()=>{toggleSearch(!search);find('')}}><Search/></button>}
      <button title="收起资料" onClick={()=>togglePane('chat')}><X/></button>
    </header>
    {!doc&&search&&<input autoFocus aria-label="搜索资料" placeholder="搜索正文、来源或镜头" value={query} onChange={e=>{
      find(e.target.value)
      if(index.current)index.current.scrollTop=0
    }}/>}
    <div className="fm-scroll fm-doc-index" ref={index} hidden={!!doc}>
      {!rows.length?<div className="fm-empty"><BookOpen/><b>暂无项目资料</b>
        <p>将下方指令发给制作项目的 Codex，整理已有剧本、策划、设计、规范和反馈。</p></div>:
        !filtered.length?<div className="fm-empty">没有匹配的资料<button onClick={()=>find('')}>清除搜索</button></div>:
        categories.map(category=>{
          const group=filtered.filter(r=>r.current.category===category)
          const Icon=icons[category]
          if(!group.length)return null
          return <section key={category}>
            <h3><Icon/>{docCategories[category]}<small>{group.length}</small></h3>
            {group.slice().reverse().map(({id,current:d})=>
              <button className="fm-doc-row" key={id} onClick={()=>{select(id);choose(0)}}>
                <span className="fm-doc-label"><b>{d.title}</b><Status doc={d}/><ChevronRight/></span>
                <span className="fm-doc-excerpt">{d.text.replace(/^#{1,4}\s+/gm,'').replace(/\*\*/g,'')}</span>
                {d.category==='feedback'&&d.source&&<small>{d.source}</small>}
              </button>)}
          </section>
        })}
    </div>
    {doc&&selected&&<>
      <div className="fm-scroll fm-doc-page" key={doc.version}>{content}</div>
      {selected.revisions.length>1&&<footer><label>版本</label>
        <select aria-label="资料版本" value={version} onChange={e=>choose(Number(e.target.value))}>
          <option value={0}>最新 · V{selected.current.version}</option>
          {selected.revisions.slice(0,-1).reverse().map(d=>
            <option key={d.version} value={d.version}>V{d.version} · {d.status&&docStates[d.status]}</option>)}
        </select>
      </footer>}
      {wide&&<Modal title={docCategories[doc.category]+' · V'+doc.version} close={()=>expand(false)} reader>
        <div className="fm-scroll">{content}</div>
      </Modal>}
    </>}
    {!doc&&<footer><button title="复制当前项目的 Codex 归档指令" onClick={copyRequest}><Copy/>复制资料归档指令</button></footer>}
  </section>
}
