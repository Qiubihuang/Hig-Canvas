import {BookOpen,Columns3,FolderTree,LayoutGrid,List,MessagesSquare,PanelLeft,PanelsTopLeft,Scissors,Unplug,Upload,Workflow} from 'lucide-react'
import {useStudioStore as studio} from '../../store/studioStore'
import {film,switchView,toggleFilm,togglePane,toggleReading,useFilm,useNarrow} from './layout'
import './production.css'

export function FilmControls(){
  const layout=useFilm()
  const mcp=studio(s=>s.mcpEditing)
  const save=studio(s=>s.saveStatus)
  const {enabled,mode}=layout
  const narrow=useNarrow()
  const reading=(narrow?layout.mobile==='chat':layout.chat)&&layout.reading
  return <div className="fm fm-controls">
    <button title={enabled?'切换到简约版面':'切换到项目管理版面'} className="fm-switch" onClick={toggleFilm}>
      {enabled?<PanelsTopLeft/>:<Columns3/>}<span>{enabled?'简约版面':'项目管理'}</span>
    </button>
    {enabled&&<>
      <i/>
      <button aria-label="我的项目" title="我的项目" aria-pressed={narrow?layout.mobile==='projects':layout.projects} onClick={()=>togglePane('projects')}><PanelLeft/></button>
      <button aria-label="关键对话" title="关键对话" aria-pressed={reading==='chat'} onClick={()=>toggleReading('chat')}><MessagesSquare/><span>对话</span></button>
      <button aria-label="项目资料" title="项目资料" aria-pressed={reading==='documents'} onClick={()=>toggleReading('documents')}><BookOpen/><span>资料</span></button>
      <div className="fm-segment" role="group" aria-label="工作区视图">
        {([['list','列表',List],['grid','宫格',LayoutGrid],['canvas','画布',Workflow]] as const).map(([key,name,Icon])=>
          <button key={key} aria-label={name} title={name} aria-pressed={mode===key} onClick={()=>switchView(key)}><Icon/><span>{name}</span></button>)}
      </div>
      <button title="剪辑" aria-label="剪辑" onClick={()=>film({popup:'editor'})}><Scissors/><span>剪辑</span></button>
      <button title={mode==='canvas'?'导航栏':'项目文件'} aria-label={mode==='canvas'?'导航栏':'项目文件'} aria-pressed={narrow?layout.mobile==='files':layout.files} onClick={()=>togglePane('files')}><FolderTree/><span>{mode==='canvas'?'导航栏':'项目文件'}</span></button>
      <i/>
      <button title="本机 MCP 编辑权限" aria-label="MCP" className="fm-access" data-on={mcp} onClick={()=>film({popup:'mcp'})}><Unplug/><span>MCP</span></button>
      <button title="导出" aria-label="导出" className="fm-strong" onClick={()=>film({popup:'export'})}><Upload/><span>导出</span></button>
      <button title="保存项目" className="fm-save" onClick={()=>studio.getState().saveToServer()}>{save==='saved'?'已保存':save==='saving'?'保存中':'待保存'}</button>
    </>}
  </div>
}
