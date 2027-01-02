import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ArrowUp,Check,ChevronDown,ChevronRight,Copy,Folder,FolderOpen,Link2,MessageSquareText,MessagesSquare,PanelLeftClose,Pin,Plus,Search,Trash2,X} from 'lucide-react'
import {api} from '../../services/api'
import {useStudioStore as studio} from '../../store/studioStore'
import {addEntry, type Entry,type Source} from '../../store/production'
import {film,focus,togglePane,useFilm} from './layout'

export function Projects(){
  const id=studio(s=>s.projectId)
  const name=studio(s=>s.projectName)
  const allPages=studio(s=>s.canvases)
  const showTests=useFilm(s=>s.showTests)
  const pages=allPages.filter(c=>!c.testOnly||showTests)
  const active=studio(s=>s.activeCanvasId)
  const [rows,set]=useState<{id:string;name:string;pages:{id:string;name:string}[]}[]>([])
  const [search,find]=useState(false)
  const [query,filter]=useState('')
  const [create,show]=useState(false)
  const [busy,wait]=useState(false)
  const [error,fail]=useState('')
  const [collapsed,collapse]=useState(()=>sessionStorage.getItem('fm.collapsedProject')===id)
  const list=useRef<HTMLDivElement>(null)
  const restored=useRef(false)
  useLayoutEffect(()=>{
    if(restored.current||!rows.length||!list.current)return
    restored.current=true
    list.current.scrollTop=Number(sessionStorage.getItem('fm.projectScroll'))||0
    list.current.querySelector('[aria-current="page"]')?.scrollIntoView({block:'nearest'})
  },[rows])
  useEffect(()=>{
    let live=true
    const refresh=()=>fetch('/api/projects/home',{cache:'no-store'}).then(r=>r.json()).then(r=>{
      if(!live)return
      const order:string[]=JSON.parse(localStorage.getItem('fm.order')||'[]')
      const all:typeof rows=r.projects
      for(const row of all)if(!order.includes(row.id))order.push(row.id)
      localStorage.setItem('fm.order',JSON.stringify(order))
      set(all.sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id)))
    }).catch(err=>{if(live)fail(err.message)})
    refresh()
    window.addEventListener('hig-archive',refresh)
    return ()=>{live=false;window.removeEventListener('hig-archive',refresh)}
  },[id])
  async function change(action:'create'|'switch',target:string){
    if(busy||!target.trim())return
    const s=studio.getState()
    wait(true)
    fail('')
    try{
      if(s.saveStatus!=='saved'&&!await s.saveToServer(true))throw Error('项目尚未保存，请稍后重试')
      await api.changeProject({currentId:s.projectId,action,...(action==='create'?{name:target.trim()}:{id:target})})
      sessionStorage.removeItem('fm.collapsedProject')
      sessionStorage.setItem('fm.projectScroll',String(list.current?.scrollTop||0))
      await s.bootstrap(true)
      film({choice:null,popup:null,mobile:null})
    }catch(err){fail((err as Error).message)}
    finally{wait(false)}
  }
  const match=(s:string)=>s.toLowerCase().includes(query.trim().toLowerCase())
  return <section className="fm-pane fm-projects">
    <header><strong>我的项目</strong>
      <button title="搜索项目" onClick={()=>{find(!search);filter('')}}><Search/></button>
      <button title="创建项目" onClick={()=>show(!create)}><Plus/></button>
      <button title="收起项目" onClick={()=>togglePane('projects')}><PanelLeftClose/></button>
    </header>
    {search&&<input autoFocus placeholder="搜索项目或画布" value={query} onChange={e=>filter(e.target.value)}/>}
    {create&&<form onSubmit={e=>{e.preventDefault();change('create',String(new FormData(e.currentTarget).get('name')))}}><input autoFocus name="name" required maxLength={80} placeholder="新项目名称"/><button title="确认新建" disabled={busy}><Check/></button></form>}
    {error&&<p className="fm-error">{error}</p>}
    <div className="fm-scroll" ref={list}>
      {rows.map(row=>{
        const current=row.id===id
        const label=current?name:row.name
        const children=current?pages:row.pages
        if((!current&&localStorage.getItem('archive:'+row.id))||(!match(label)&&!children.some(c=>match(c.name))))return null
        const open=current&&!collapsed
        return <div key={row.id}>
          <button className="fm-row" aria-expanded={open} aria-current={current?'page':undefined} title={label} disabled={busy} onClick={()=>{
            if(!current)return void change('switch',row.id)
            collapse(open)
            if(open)sessionStorage.setItem('fm.collapsedProject',id)
            else sessionStorage.removeItem('fm.collapsedProject')
          }}>
            {open?<ChevronDown/>:<ChevronRight/>}{open?<FolderOpen/>:<Folder/>}<b>{label}</b>
          </button>
          {open&&children.filter(c=>match(c.name)||match(label)).map(c=>
            <button key={c.id} className="fm-row fm-page" title={c.name} aria-current={current&&c.id===active} disabled={busy} onClick={()=>{
              if(c.id!==active){studio.getState().switchCanvas(c.id);film({choice:null})}
              film({mobile:null})
            }}><span>{c.name}</span></button>)}
          {open&&allPages.some(c=>c.testOnly)&&<button className="fm-row fm-page" onClick={()=>film({showTests:!showTests,choice:null})}>{showTests?'隐藏测试画布':'查看测试画布'}</button>}
        </div>
      })}
    </div>
  </section>
}

const names={user:'我',assistant:'Hig 助手',codex:'Codex',activity:'画布动态'}
const time=new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
function Message({entry}:{entry:Entry}){
  const [copied,set]=useState(false)
  const [remove,ask]=useState(false)
  const date=Date.parse(entry.at)
  function change(deleting=false){
    const data=studio.getState().production
    studio.setState({production:{...data,entries:deleting?data.entries.filter(e=>e.id!==entry.id):
      data.entries.map(e=>e.id===entry.id?{...e,pinned:!e.pinned}:e)}})
  }
  return <article data-role={entry.role}>
    <div className="fm-byline">
      {entry.role==='codex'&&<img src="/hig-icons/icon-openai.svg" alt=""/>}
      <b>{names[entry.role]}</b><time>{Number.isFinite(date)&&time.format(date)}</time>
      {entry.pinned&&<Pin/>}
    </div>
    <p>{entry.text}</p>
    {!!entry.links.length&&<div className="fm-links">{entry.links.map((l,i)=>
      <button title={'定位到 '+l.title} key={i} onClick={()=>focus(l)}><Link2/><span>{l.title}</span></button>)}</div>}
    <div className="fm-msg-actions">
      {remove?<><button className="fm-error" onClick={()=>change(true)}>确认删除记录</button><button onClick={()=>ask(false)}>取消</button></>:<>
        <button title={entry.pinned?'取消标记':'标记重点'} aria-pressed={!!entry.pinned} onClick={()=>change()}><Pin/></button>
        <button title="复制记录" onClick={async()=>{try{await navigator.clipboard.writeText(entry.text);set(true);setTimeout(()=>set(false),1500)}catch{studio.getState().pushToast('复制失败，请手动选择正文','error')}}}>{copied?<Check/>:<Copy/>}</button>
        <button title="删除记录" onClick={()=>ask(true)}><Trash2/></button>
      </>}
    </div>
  </article>
}

export function Journal({link}:{link?:(Source & {title:string})}){
  const data=studio(s=>s.production)
  const key='hig.production.draft.'+studio(s=>s.projectId)
  const mode=useFilm(s=>s.mode)
  const [role,as]=useState<'user'|'codex'>('user')
  const [text,write]=useState(()=>sessionStorage.getItem(key)||'')
  const [composing,compose]=useState(!!text)
  const [pin,only]=useState(false)
  const [search,find]=useState(false)
  const [query,filter]=useState('')
  const [attachment,attach]=useState<typeof link>()
  const [error,fail]=useState('')
  const scroll=useRef<HTMLDivElement>(null)
  const entries=data.entries.filter(e=>(!pin||e.pinned)&&(e.text+' '+e.links.map(l=>l.title).join(' ')).toLowerCase().includes(query.toLowerCase().trim()))
  useEffect(()=>{if(scroll.current&&!query)scroll.current.scrollTop=scroll.current.scrollHeight},[data.entries.length,query,pin])
  function log(){
    if(!text.trim())return
    try{
      studio.setState({production:addEntry(studio.getState().production,role,text,attachment?[attachment]:[])})
      write('');sessionStorage.removeItem(key);attach(undefined);fail('');filter('');only(false);compose(false)
    }catch(err){fail((err as Error).message)}
  }
  return <section className="fm-pane fm-chat">
    <header><MessagesSquare/><strong>关键对话</strong>
      <button title="搜索记录" aria-pressed={search} onClick={()=>{find(!search);filter('')}}><Search/></button>
      <button title="只看重点" aria-pressed={pin} onClick={()=>only(!pin)}><Pin/></button>
      <button title="收起对话" onClick={()=>togglePane('chat')}><X/></button>
    </header>
    {search&&<input autoFocus placeholder="搜索对话或节点" value={query} onChange={e=>filter(e.target.value)}/>}
    <div className="fm-scroll" ref={scroll}>
      {!entries.length?<div className="fm-empty"><MessageSquareText/>
        {pin||query?'没有匹配的记录':<><b>暂无对话</b><p>Codex 归档的创作决策和镜头修改意见会显示在这里。</p><button onClick={()=>film({popup:'mcp'})}>查看 MCP 用法</button></>}
      </div>:entries.map(e=><Message key={e.id} entry={e}/>)}
    </div>
    {!composing?<footer><button onClick={()=>compose(true)}><Plus/>补充记录</button></footer>:<div className="fm-compose">
      {error&&<p className="fm-error">{error}</p>}
      {attachment&&<button title="取消关联" onClick={()=>attach(undefined)}><Link2/><span>{attachment.title}</span><X/></button>}
      <textarea autoFocus rows={3} maxLength={32000} placeholder="摘录对话或记录决定…" value={text}
        onChange={e=>{write(e.target.value);sessionStorage.setItem(key,e.target.value)}}
        onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.nativeEvent.isComposing)log()}}/>
      <div>
        <select aria-label="发言人" value={role} onChange={e=>as(e.target.value==='user'?'user':'codex')}><option value="user">我</option><option value="codex">Codex</option></select>
        <button disabled={!link} title={link?'关联「'+link.title+'」':mode==='canvas'?'请先选中节点':'请先预览文件'} aria-pressed={!!attachment} onClick={()=>attach(attachment?undefined:link)}><Link2/>关联</button>
        <button className="fm-strong" title="保存记录 (Ctrl+Enter)" disabled={!text.trim()} onClick={log}><ArrowUp/>记录</button>
        <button title="收起输入" onClick={()=>compose(false)}><X/></button>
      </div>
    </div>}
  </section>
}
