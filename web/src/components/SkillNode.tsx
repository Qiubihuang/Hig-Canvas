import {useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {ArrowLeftRight, BookOpen, Pencil, Upload} from 'lucide-react'
import {useStudioStore} from '../store/studioStore'
import {api} from '../services/api'
import type {CanvasNode, PromptSkillItem} from '../types/canvas'
import {ChatSkills, SkillCover} from './ChatSkills'

export function SkillNode({node,connections,openEditor}:{
  node:CanvasNode; connections:number; openEditor:()=>void
}){
  const [library,showLibrary]=useState(false)
  const file=useRef<HTMLInputElement>(null)
  const items=useStudioStore(s=>s.promptSkills)
  const refresh=useStudioStore(s=>s.refreshPromptSkills)
  const skill=node.skillData
  const enabled=skill?.enabled!==false
  const ready=!!(skill?.skillId||skill?.rawContent||skill?.promptPrefix)
  function apply(item:PromptSkillItem){
    const {id,filename,name,description,promptPrefix,promptSuffix,negativePrompt,lora,loraStrength,cfg,steps,raw}=item
    const store=useStudioStore.getState()
    store.pushHistory()
    store.updateNode(node.id,{title:'Skill · '+name,skillData:{
      skillId:id,filename,name,description,promptPrefix,promptSuffix,negativePrompt,lora,loraStrength,cfg,steps,
      rawContent:raw,strength:skill?.strength??1,enabled,useLlmRewrite:skill?.useLlmRewrite!==false
    }})
    showLibrary(false)
  }
  return <div className="skill-node" onMouseDown={e=>{
    if((e.target as Element).closest('button,dialog'))e.stopPropagation()
  }} onDoubleClick={e=>{if((e.target as Element).closest('button,dialog'))e.stopPropagation()}}>
    <header>
      <span>{!ready?'未选择技能':!enabled?'已暂停':connections?'已连接 '+connections+' 个节点':'未连接'}</span>
      <button title="导入技能文件" aria-label="导入技能文件" onClick={()=>file.current?.click()}><Upload size={14}/></button>
      <button title="编辑技能" aria-label="编辑技能" onClick={openEditor}><Pencil size={14}/></button>
      {ready&&skill&&<button role="switch" aria-checked={enabled} aria-label="启用技能" title={enabled?'暂停技能':'启用技能'}
        onClick={()=>{
          const store=useStudioStore.getState()
          store.pushHistory()
          store.updateNode(node.id,{skillData:{...skill,enabled:!enabled}})
        }}><i/></button>}
    </header>
    <button className="skill-summary" onClick={()=>showLibrary(true)} title={ready?'更换技能':'打开技能库'}>
      {ready?<SkillCover id={skill?.skillId}/>:<BookOpen size={26}/>}
      <span className="min-w-0">
        <strong className="line-clamp-2">{ready?skill?.name:'选择技能'}</strong>
        <span className="mt-1 line-clamp-3 text-xs leading-[18px] text-zinc-400">{ready?skill?.description||skill?.promptPrefix:'从技能库选择，或导入本地文件'}</span>
      </span>
    </button>
    <footer>
      {ready&&<span>强度 {skill?.strength?.toFixed(1)??'1.0'}×{skill?.lora?' · LoRA':''}{skill?.useLlmRewrite!==false?' · AI 改写':''}</span>}
      <button onClick={()=>showLibrary(true)}><ArrowLeftRight size={13}/>{ready?'更换':'技能库'}</button>
    </footer>
    <input ref={file} hidden type="file" accept=".md,.txt,.json" onChange={async e=>{
      const f=e.target.files?.[0]
      e.target.value=''
      if(!f)return
      try{
        const {skill}=await api.uploadPromptSkill(f)
        await refresh()
        apply(skill)
      }catch(error){useStudioStore.getState().pushToast((error as Error).message,'error')}
    }}/>
    {library&&createPortal(<ChatSkills items={items} selected={skill?.skillId?[skill.skillId]:[]}
      refresh={refresh} close={()=>showLibrary(false)} upload={()=>file.current?.click()}
      choose={id=>{const item=items.find(s=>s.id===id);if(item)apply(item)}}/>,document.body)}
  </div>
}
