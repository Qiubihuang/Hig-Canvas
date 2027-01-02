import {useEffect,useState} from 'react'
import {FolderSync,FolderOpen} from 'lucide-react'
import {useStudioStore as studio} from '../../store/studioStore'
import {RevealFile} from '../RevealFile'
import {film} from './layout'
type Info={storage?:{mode:string;unique:number};pending?:string[];state?:string;proxy?:boolean;thumbnail?:boolean;
  file?:string;release?:string;delivery?:string;version?:string;series?:string;links?:{id:string;relation:string}[];scope?:string;evidence?:string}
async function request(route:string,data:object={}){
  const r=await fetch('/api/film/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({projectId:studio.getState().projectId,...data})})
  const result=await r.json()
  if(!r.ok)throw Error(result.error||'项目目录不可用')
  return result
}
function toast(error:unknown){studio.getState().pushToast(String(error),'error')}
export function useFileStatus(url?:string){
  const project=studio(s=>s.projectId)
  const [record,set]=useState<{url?:string;project:string;info:Info}>()
  useEffect(()=>{
    if(!url)return
    let cancelled=false
    function refresh(){request('status',{url}).then(info=>{if(!cancelled)set({url,project,info})}).catch(()=>{})}
    refresh()
    window.addEventListener('focus',refresh)
    return ()=>{cancelled=true;window.removeEventListener('focus',refresh)}
  },[project,url])
  return record?.url===url&&record?.project===project?record?.info:undefined
}
const labels:Record<string,string>={online:'原件在线',changed:'原件已变化',missing:'原件缺失',offline:'项目盘离线',managed:'Hig 托管',unbound:'需要关联项目'}
const relation:Record<string,string>={input:'实际输入',candidate:'同系候选',design:'设计迭代',post:'后期合成',replace:'替代版本',edit:'直接编辑'}
export function FileOrigin({url,info,video}:{url:string;info?:Info;video:boolean}){
  const [busy,set]=useState(false)
  const [ready,done]=useState(false)
  if(!info?.state||info.state==='managed')return null
  const offline=info.state!=='online'
  return <details className="fm-detail fm-origin">
    <summary>{labels[info.state]} {info.version&&' · '+info.version}{(info.proxy||ready)&&' · 有审片代理'}</summary>
    <p>{info.file}</p>
    {!!info.series&&<p>系列 · {info.series}</p>}
    {info.links?.map((l,i)=><p key={i}>{relation[l.relation]} · {l.id}</p>)}
    {info.scope&&<p>{info.scope} · {info.evidence}</p>}
    <div className="fm-source-actions">
      {!offline&&<RevealFile url={url} label="项目原件"/>}
      {!offline&&info.release&&<RevealFile url={url} which="release" label="定稿文件"/>}
      {!offline&&info.delivery&&<RevealFile url={url} which="delivery" label="交付文件"/>}
      {!offline&&video&&!info.proxy&&!ready&&<button disabled={busy} onClick={async()=>{
        try{set(true);await request('proxy',{url});done(true)}catch(e){toast(e)}finally{set(false)}
      }}>{busy?'正在制作代理…':'生成离线审片代理'}</button>}
      {offline&&<button onClick={()=>film({popup:'mcp'})}><FolderSync/>重连项目</button>}
    </div>
  </details>
}
export function StorageSettings(){
  const [info,set]=useState<Info>()
  const [root,change]=useState('')
  const [preview,check]=useState('')
  const [busy,wait]=useState(false)
  const [message,say]=useState('')
  const refresh=()=>request('status').then(set)
  useEffect(()=>{void refresh().catch(toast)},[])
  async function run(action:string){
    wait(true);say('')
    try{
      if(action==='bind'){
        const s=studio.getState()
        if(s.saveStatus!=='saved'&&!await s.saveToServer(true))throw Error('请先保存画布')
        const dryRun=preview!==root
        const r=await request('bind',{root:root.trim(),dryRun})
        if(r.migrated?.unmatched?.length)throw Error('有 '+r.migrated.unmatched.length+' 份旧文件待核对，未更改绑定')
        check(dryRun?root:'')
        say(dryRun?'预检通过 · '+(r.migrated?.matched??info?.storage?.unique??0)+' 份原件。保留所有旧副本。':'项目已关联')
      }else if(action==='retry'){
        const r=await request(action);say(r.pending?'仍有 '+r.pending+' 项待处理':'已写回项目')
      }else{
        const r=await request(action);say('已清理 '+(r.bytes/1048576).toFixed(1)+' MB 审片缓存')
      }
      await refresh()
    }catch(e){say((e as Error).message)}finally{wait(false)}
  }
  return <details className="fm-binding" open={!!info?.pending?.length}>
    <summary><FolderOpen size={15}/> 视频项目目录 · {info?.storage?(info.storage.mode==='archive'?'独立归档':'已关联')+' · '+info.storage.unique+' 份':'未关联'}</summary>
    <p>选择含有 90_制片档案/项目.json 的制片 2.0 项目根目录。绑定后，新生成的素材会收回该项目。</p>
    <input placeholder="粘贴本机项目目录" aria-label="视频项目根目录" value={root} onChange={e=>{change(e.target.value);check('');say('')}}/>
    <div className="fm-source-actions">
      <button disabled={busy||!root.trim()} onClick={()=>run('bind')}>{busy?'处理中…':preview===root?'确认关联':'预检目录'}</button>
      {!!info?.pending?.length&&<button disabled={busy} onClick={()=>run('retry')}>重试写回 · {info.pending.length}</button>}
      <button title="仅移除可重新制作的离线预览和视频代理" disabled={busy} onClick={()=>run('clear-cache')}>清理审片缓存</button>
    </div>
    <p role="status">{message||info?.pending?.[0]}</p>
  </details>
}
