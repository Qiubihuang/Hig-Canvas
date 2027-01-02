import {memo,useId,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {accountModels} from '../store/imageProvider'
import {Check,ChevronDown,ImageOff} from 'lucide-react'
import {filterModels,modelVersions,orderedModels,rememberModel,selectedVersion} from '../data/modelOrder'
import {useStudioStore} from '../store/studioStore'
import type {CanvasNode} from '../types/canvas'
import {bindParamPopup} from './paramPopup'

type Model={id:string;label:string}
type Option=ReturnType<typeof modelVersions>[number]
export const emptyModel={id:'',label:'无模型/后期',steps:0}

function ModelMark({id,video}:{id:string;video:boolean}){
  if(!id)return <ImageOff className="model-mark" aria-hidden="true"/>
  const mark=id==='doubao-web'?'icon-seed-filled':id.includes('banana')?'banana':/gpt|openai|sora/.test(id)?'icon-openai':/seed(ream|ance)/.test(id)?'icon-seed-filled':
    id.includes('flux')?'icon-flux':id.includes('kling')?'icon-kling':id.includes('qwen')?'icon-qwen':video?'model-tag-video':'model-tag-image'
  return <img src={'/hig-icons/'+mark+'.svg'} alt="" className="model-mark"/>
}

type PickerProps=Pick<CanvasNode,'id'|'kind'|'hfOptions'|'resolutionTier'|'clipDuration'>&{
  active:Model
  models:Model[]
  syncing:boolean
  reload:(sync:boolean)=>void
}

// Keep the menu mounted and its search state independent from the prompt editor.
export const ModelPicker=memo(function ModelPicker({active,models,syncing,reload,...node}:PickerProps){
  const button=useRef<HTMLButtonElement>(null)
  const panel=useRef<HTMLDivElement>(null)
  const id=useId()
  const [query,setQuery]=useState('')
  const video=node.kind==='video'
  const version=selectedVersion(active,node.hfOptions?.[active.id])
  const label=version.label.replace(/^GPT Image (2\.[56]) /,'GPT $1 ').replace(/^Google Veo /,'Veo ')
    .replace(/^Minimax Hailuo /i,'海螺 ').replace(/^Seedance 2.0 Fast$/,'Seedance 2 Fast')
  const sorted=useMemo(()=>orderedModels(models.flatMap(modelVersions),''),[models])
  const rows=useMemo(()=>filterModels(sorted,query),[sorted,query])
  useLayoutEffect(()=>bindParamPopup(button.current!,panel.current!,'model'),[node.id,active.id])
  useLayoutEffect(()=>{
    if(query&&panel.current)panel.current.querySelector('.model-rows')!.scrollTop=0
  },[query])

  function pick(m?:Option){
    setQuery('')
    const {updateNode}=useStudioStore.getState()
    if(!m){
      if(active.id)updateNode(node.id,{modelPreset:''})
      return
    }
    rememberModel(node.kind,m.id,m.value)
    updateNode(node.id,{
      modelPreset:m.id,
      ...(m.field?{hfOptions:{...node.hfOptions,[m.id]:{...node.hfOptions?.[m.id],[m.field]:m.value}}}:{}),
      ...(m.id==='minimax_hailuo'?{resolutionTier:'768P',clipDuration:6}:
        m.id==='veo3_1'&&![4,6,8].includes(node.clipDuration||0)?{clipDuration:6}:{}),
      ...(m.id==='seedance_2_0'&&m.value==='fast'&&node.resolutionTier!=='480P'?{resolutionTier:'720P'}:{}),
      ...(m.id==='kling_4_5_preview'?{resolutionTier:'1080P'}:m.id==='kling_4_0_flash'?{resolutionTier:'720P'}:{})
    })
  }

  return <div className="relative" data-console-pop="model">
    <button type="button" ref={button} aria-controls={id} aria-haspopup="dialog"
      className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/[0.08] bg-white/[0.04] px-2.5 text-[12px] text-zinc-100 hover:bg-white/[0.09]">
      <ModelMark id={active.id} video={video}/>
      <span className="max-w-[114px] truncate" title={version.label}>{label}</span>
      {active.id.startsWith('custom:')&&<span title="尺寸、时长、音轨及提示词以工作流实际映射为准，右键检查和绑定" className="text-[10px] text-ui-300">右键查映射</span>}
      <ChevronDown className="h-3.5 w-3.5 text-zinc-400 shrink-0"/>
    </button>
    <div ref={panel} id={id} hidden role="dialog" aria-label="选择模型" className="model-picker" onWheel={e=>e.stopPropagation()}>
      <div className="model-search">
        <input value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>e.stopPropagation()} placeholder="搜索模型"/>
        <button type="button" disabled={syncing} title="刷新模型列表" onClick={()=>reload(true)} className={syncing?'animate-spin':''}>↻</button>
      </div>
      <div className="model-rows">
        {emptyModel.label.includes(query.trim())&&<button type="button" aria-pressed={!active.id} onClick={()=>pick()}>
          <ModelMark id="" video={video}/><span>{emptyModel.label}</span>
          {!active.id&&<Check size={12}/>}
        </button>}
        {!video&&accountModels.filter(m=>(m.label+' '+m.id+(m.id==='doubao-web'?' seedream':'' )).toLowerCase().includes(query.trim().toLowerCase())).map(m=>
          <button type="button" key={m.id} aria-pressed={active.id===m.id} onClick={()=>pick(selectedVersion(m))}>
            <ModelMark id={m.id} video={false}/><span>{m.label}</span>{active.id===m.id&&<Check size={12}/>}
          </button>)}
        {rows.map(({model:m,family},i)=>{
          const checked=active.id===m.id&&version.value===m.value
          return <button type="button" key={m.id+':'+m.value} title={m.label} aria-pressed={checked}
            data-new-family={i>0&&family!==rows[i-1].family} onClick={()=>pick(m)}>
            <ModelMark id={m.id} video={video}/><span>{m.label}</span>{checked&&<Check size={12}/>}
          </button>
        })}
      </div>
    </div>
  </div>
})
