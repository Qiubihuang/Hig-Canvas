import {useEffect,useRef,useState,type ReactNode} from 'react'
import {Archive,ArrowDown,ArrowUp,Check,Copy,Download,FileJson,Film,Scissors,Trash2,X} from 'lucide-react'
import {useStudioStore as studio} from '../../store/studioStore'
import {approve,sameSource,sourceKey,type FinalFile,type Item} from '../../store/production'
import {originalUrl} from '../PreviewTile'
import {Thumb} from './FilmFiles'
import {StorageSettings} from './FilmStorage'
import {film,newCut,review} from './layout'

export function Modal({title,children,close,reader=false}:{title:string;children:ReactNode;close:()=>void;reader?:boolean}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const el=ref.current!
    el.showModal()
    return ()=>el.close()
  },[])
  return <dialog className={'fm fm-modal'+(reader?' fm-reader':'')} aria-label={title} ref={ref}
    onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===ref.current)close()}}>
    <div><header><strong>{title}</strong><button title="关闭" onClick={close}><X/></button></header>
      {children}
    </div>
  </dialog>
}

export type Edit={item:Item;url:string;file?:never}|{file:FinalFile;item?:never;url?:never}
export function Approval({edit,close}:{edit:Edit;close:()=>void}){
  const data=studio(s=>s.production)
  const {file,item}=edit
  const old=file||data.files.find(f=>item&&(sameSource(f,item)||item.node.archiveKey&&f.assetKey===item.node.archiveKey))
  const [title,name]=useState(old?.title||item?.node.title||'')
  const [folder,group]=useState(old?.folder||item?.folder||'')
  const [error,fail]=useState('')
  const url=file?.url||edit.url!
  const version=file?.version||item!.takes.findIndex(v=>v.url===url)+1
  function save(){
    const current=studio.getState().production
    try{
      if(current.files.find(f=>sameSource(f,(item||file)!)||item?.node.archiveKey&&item.node.archiveKey===f.assetKey)!==old)throw Error('定稿已变更，请重新打开')
      const next=item?approve(current,item,url,folder,title):{...current,files:current.files.map(f=>
        f===file?{...file,title:title.trim(),folder:folder.trim()}:f)}
      studio.setState({production:next})
      if(item)review({nodeId:item.nodeId,canvasId:item.canvasId,url})
      close()
    }catch(err){fail((err as Error).message)}
  }
  return <Modal title={file?'管理定稿':old?'替换定稿':'设为定稿'} close={close}>
    <form className="fm-approval" onSubmit={e=>{e.preventDefault();save()}}>
      <div className="fm-summary"><Thumb kind={file?.kind||item!.kind} url={url}/>
        <div><b>{old&&!file?'V'+old.version+' → ':''}V{version}</b><p>更改定稿不会删除画布中的版本。</p></div>
      </div>
      <label>文件名<input autoFocus required value={title} maxLength={200} onChange={e=>name(e.target.value)}/></label>
      <label>分类<input list="film-folders" required maxLength={80} value={folder} onChange={e=>group(e.target.value)}/></label>
      <datalist id="film-folders">{Array.from(new Set([...data.files.map(f=>f.folder),'角色','场景','道具','分镜图片','分镜视频','声音','成片'])).map(k=><option key={k}>{k}</option>)}</datalist>
      {error&&<p className="fm-error">{error}</p>}
      <footer>
        {file&&<button type="button" onClick={()=>{
          studio.setState(s=>({production:{...s.production,files:s.production.files.filter(f=>f!==file)}}))
          close()
        }}><Trash2/>取消定稿</button>}
        <button type="button" onClick={close}>返回</button>
        <button type="submit" className="fm-strong" disabled={!title.trim()||!folder.trim()}><Check/>{file?'保存':old?'确认替换':'确认定稿'}</button>
      </footer>
    </form>
  </Modal>
}

export function archiveRequest(instruction:string){
  instruction+=' 若有制片 2.0 项目，使用制片工具 hig-plan 生成 exchange 引用清单。按选用、真实输入及重要同系版本筛选，排除纯测试，先 dryRun 再提交，不按批次新建画布。'
  // Long-running production chats may have cached a tool list from before archiving.
  if(!['localhost','127.0.0.1'].includes(location.hostname))return instruction
  const origin=location.port==='5173'?'http://127.0.0.1:3196':location.origin
  return instruction+'\n如当前会话缺少归档工具或 documents 字段，可通过本机 Hig MCP 地址 '+origin+'/api/mcp/endpoint 查询 tools/list 并用 tools/call 调用同名工具。'
}

export function Access(){
  const mcp=studio(s=>s.mcpEditing)
  const [copied,set]=useState(false)
  const [instructionCopied,setInstructionCopied]=useState(false)
  const instruction='用 Hig MCP 整理这次影片制作。先读取 hig_archive_guide 归档规范，用 hig_list_productions 核对项目，再用 hig_archive_project 建档或追加交付。将已有剧本、策划与形式、设计与风格、制作规范和反馈意见归入 documents，注明来源和处理状态，未确认的意见单独保留。按角色、环境、物体分类，生成和后期分节点从左到右连线，按回执填写模型和参数，记录来源、提示词、关键对话及镜头关联。保留迭代版本，只有我明确确认过的版本才设 finalVersion。完成后核对资料和定稿数量。'
  const address=(location.port==='5173'?'http://127.0.0.1:3196':location.origin)+'/api/mcp/endpoint'
  return <div className="fm-body">
    <StorageSettings/>
    <b>项目归档</b>
    <p>只需启动 Hig 服务。Codex 可通过 hig_archive_project 建立项目、整理版本、标注定稿并写入关键对话。归档不需要打开画布。</p>
    <div className="fm-endpoint"><code>{address}</code><button title="复制 MCP 地址" onClick={async()=>{try{await navigator.clipboard.writeText(address);set(true)}catch{set(false)}}}>{copied?<Check/>:<Copy/>}</button></div>
    <b>在 Codex 中可以这样说</b>
    <p className="fm-quote">{archiveRequest(instruction)}</p>
    <button onClick={async()=>{try{await navigator.clipboard.writeText(archiveRequest(instruction));setInstructionCopied(true)}catch{studio.getState().pushToast('请手动选择上方指令','info')}}}>{instructionCopied?<Check/>:<Copy/>}{instructionCopied?'已复制':'复制归档指令'}</button>
    <label className="fm-permission">另外允许 MCP 实时编辑当前画布
      <input type="checkbox" checked={mcp} onChange={e=>studio.setState({mcpEditing:e.target.checked})}/>
    </label>
    <p>实时编辑允许本机客户端读取和修改当前节点、对话记录与定稿，切换画布后关闭。</p>
  </div>
}


export function Cut(){
  const editors=studio(s=>s.nodes).filter(n=>n.kind==='editor')
  const pages=studio(s=>s.canvases)
  const files=studio(s=>s.production.files).filter(f=>!pages.find(c=>c.id===f.canvasId)?.testOnly)
  const [order,sort]=useState(()=>files.filter(f=>f.kind==='video'&&f.folder!=='成片'))
  const [audio,select]=useState<FinalFile[]>([])
  const tracks=files.filter(f=>f.kind==='audio')
  function move(i:number,d:number){
    const next=order.slice()
    next.splice(i+d,0,...next.splice(i,1))
    sort(next)
  }
  return <div className="fm-body">
    {editors.length>0&&<><b>继续剪辑</b>
      {editors.map(e=><button className="fm-row" key={e.id} onClick={()=>{film({popup:null});studio.getState().setExpandedPanelNode(e.id)}}><Scissors/><span>{e.title}</span><small>{e.editorData?.clips.length||0} 个片段</small></button>)}</>}
    <b>用定稿新建时间线</b>
    {!order.length?<p>请先将视频镜头设为定稿。</p>:order.map((f,i)=><div key={sourceKey(f)} className="fm-clip">
      <small>{String(i+1).padStart(2,'0')}</small><Thumb kind={f.kind} url={f.url}/><span>{f.title}</span><small>V{f.version}</small>
      <button title="上移" disabled={!i} onClick={()=>move(i,-1)}><ArrowUp/></button>
      <button title="下移" disabled={i===order.length-1} onClick={()=>move(i,1)}><ArrowDown/></button>
      <button title="本次不使用" onClick={()=>sort(order.filter(x=>x!==f))}><X/></button>
    </div>)}
    {tracks.map(f=><label className="fm-clip" key={sourceKey(f)}>
      <input type="checkbox" checked={audio.includes(f)} onChange={e=>select(e.target.checked?[...audio,f]:audio.filter(x=>x!==f))}/>{f.title}
    </label>)}
    <footer>
      <button className="fm-strong" disabled={!order.length} onClick={()=>newCut([...order,...audio])}><Film/>新建剪辑</button></footer>
  </div>
}

export function ExportFiles(){
  const pages=studio(s=>s.canvases)
  const data={files:studio(s=>s.production.files).filter(f=>!pages.find(c=>c.id===f.canvasId)?.testOnly)}
  const title=studio(s=>s.projectName)
  const [error,fail]=useState('')
  async function backup(){
    const s=studio.getState()
    if(s.saveStatus!=='saved'&&!await s.saveToServer(true)){fail('请先保存工程再导出');return}
    const a=document.createElement('a')
    a.href='/api/backup/export-zip'
    a.download=''
    a.click()
  }
  function manifest(){
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([JSON.stringify({project:title,files:data.files},null,2)],{type:'application/json'}))
    a.download=title+'-定稿清单.json'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),10000)
  }
  return <div className="fm-body">
    <button className="fm-row" onClick={()=>film({popup:'editor'})}><Scissors/>剪辑并导出成片</button>
    <button className="fm-row" onClick={manifest} disabled={!data.files.length}><FileJson/>导出定稿清单 · JSON</button>
    <button className="fm-row" onClick={backup}><Archive/>备份完整工程与素材 · ZIP</button>
    {error&&<p className="fm-error">{error}</p>}
    {!!data.files.length&&<b>下载定稿</b>}
    {data.files.map(f=><a key={sourceKey(f)} className="fm-clip" href={originalUrl(f.url)} download>
      <Thumb kind={f.kind} url={f.url}/><span>{f.title}</span><small>V{f.version}</small><Download/>
    </a>)}
  </div>
}
