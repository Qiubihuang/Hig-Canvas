import {Check,FolderOpen,FilePenLine} from 'lucide-react'
import {useEffect,useState} from 'react'
import {useStudioStore} from '../store/studioStore'

export function RevealFile({url,nodeId,canvasId,className='',size=12,which='file',label}:{url:string;nodeId?:string;canvasId?:string;className?:string;size?:number;which?:'file'|'release'|'delivery';label?:string}){
  const linked=useStudioStore(s=>s.production.archive?.storage?.mode==='linked')
  const editable=!label&&!!nodeId&&(/^\/media\/[^/?]+\.(png|jpe?g|webp|gif|avif)(?:\?|$)/i.test(url)||
    linked&&/^\/media\/(?:ref|film)-[a-f0-9]{64}\./.test(url))
  const [copied,setCopied]=useState(false)
  useEffect(()=>{
    if(!copied)return
    const timer=window.setTimeout(()=>setCopied(false),1400)
    return ()=>window.clearTimeout(timer)
  },[copied])
  async function reveal(copyPath:boolean,edit=false,original=false){
    try{
      const state=useStudioStore.getState()
      const node=state.nodes.find(n=>n.id===nodeId)
      if(edit&&node?.kind==='image'&&(node.lockedContent||node.status==='queued'||node.status==='running'||node.cloudImport))
        throw Error('请先解锁节点或等待任务完成')
      const response=await fetch('/api/local/reveal',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({forkWorking:!!node?.modelPreset&&url.startsWith('/media/ps-'),nodeId,canvasId:canvasId||state.activeCanvasId,original:original||copyPath,copyPath,edit,url:url.split('?')[0],which,projectId:state.projectId})})
      const result=await response.json()
      if(!response.ok)throw Error(result.error)
      if(edit&&result.workingUrl&&nodeId){
        const current=useStudioStore.getState()
        if(current.projectId===state.projectId&&current.activeCanvasId===(canvasId||state.activeCanvasId))
          current.openImageEdit(nodeId,url,result.workingUrl)
      }
      if(copyPath){
        if(!result.path)throw Error('请更新并重启画布服务')
        try{await navigator.clipboard.writeText(result.path)}catch{throw Error('无法复制路径，请允许浏览器访问剪贴板')}
        setCopied(true)
      }
    }catch(err){
      useStudioStore.getState().pushToast((err as Error).message||'无法打开所在文件夹','error')
    }
  }
  const title=label?'定位'+label:'打开所在文件夹'
  const editTitle=/\.(png|jpe?g|webp|gif|avif)(?:\?|$)/i.test(url)?'PS 编辑':'外部编辑'
  return <>{editable&&<button type="button" aria-label={editTitle} title={editTitle} className={className}
    onPointerDown={e=>e.stopPropagation()} onMouseDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()}
    onClick={e=>{e.stopPropagation();void reveal(false,true)}}><FilePenLine size={size}/></button>}
  <button type="button" title={(label?title:'打开文件夹')+' · Shift 复制路径'} aria-label={title} className={className}
    onPointerDown={e=>e.stopPropagation()} onMouseDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()}
    onClick={e=>{e.stopPropagation();void reveal(e.shiftKey,false,e.altKey)}}>{copied?<Check size={size}/>:<FolderOpen size={size}/>}{label}</button></>
}
