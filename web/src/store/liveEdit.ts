import type {CanvasNode,CanvasEdge} from '../types/canvas'
type Port={
  nodes:CanvasNode[],edges:CanvasEdge[],projectId:string,activeCanvasId:string,
  batchEdit:(edit:()=>void)=>void,
  addNode:(kind:CanvasNode['kind'],x:number,y:number,patch:Partial<CanvasNode>)=>CanvasNode,
  updateNode:(id:string,patch:Partial<CanvasNode>)=>void,
  addEdge:(a:string,b:string,role:CanvasEdge['role'])=>void
}
export function editLive(get:()=>Port,args:any,revision:string){
  const state=get()
  if(args.projectId!==state.projectId||args.canvasId!==state.activeCanvasId||args.revision!==revision)
    throw Error('画布已改变，请重新读取')
  const ops=args.operations
  if(!Array.isArray(ops)||!ops.length||ops.length>50)throw Error('每次支持 1 至 50 项操作')
  const aliases=new Map<string,string>()
  const created:string[]=[]
  function node(key:string){
    const n=get().nodes.find(n=>n.id===(aliases.get(key)??key))
    if(!n||n.lockedContent||n.status==='running'||n.status==='queued')throw Error('节点不存在、已锁定或正在生成')
    return n
  }
  state.batchEdit(()=>{
    for(const o of ops){
      if(o.op==='connect'){
        const a=node(o.source),b=node(o.target)
        if(!['context','first_frame','ref_image','timeline'].includes(o.role??'context')||a===b)throw Error('无效连线')
        const before=get().edges.length
        state.addEdge(a.id,b.id,o.role??'context')
        if(get().edges.length===before)throw Error('连线已存在或不兼容')
        if(a.kind==='image'&&b.kind==='video'&&o.role==='first_frame'&&node(o.target).videoMode==='t2v'){
          state.updateNode(b.id,{videoMode:'i2v'})
        }
        continue
      }
      const patch:Partial<CanvasNode>={}
      const target=o.op==='update'?node(o.id):null
      const kind=target?.kind??o.kind
      if(o.videoMode!==undefined){
        if(kind!=='video'||!['t2v','i2v'].includes(o.videoMode))throw Error('视频模式无效')
        patch.videoMode=o.videoMode
      }
      if([o.modelPreset,o.aspect,o.resolutionTier,o.clipDuration].some(v=>v!==undefined)){
        const video=kind==='video'
        if(!video&&kind!=='image')throw Error('仅图片或视频支持生成参数')
        const model=o.modelPreset??target?.modelPreset??(video?'seedance_2_5':'nano_banana_pro')
        if(!(video?['seedance_2_5','kling3_0']:['nano_banana_pro','gpt_image_2_5']).includes(model))throw Error('模型与节点类型不匹配')
        const ratio=o.aspect??target?.aspect??'16:9'
        if(!['16:9','9:16','1:1','21:9'].includes(ratio)||(ratio==='21:9'&&model==='kling3_0'))throw Error('不支持该画面比例')
        const resolution=o.resolutionTier??target?.resolutionTier??(video?'720P':'1K')
        if(!(video?['720P','1080P']:['1K','2K','4K']).includes(resolution))throw Error('清晰度与节点类型不匹配')
        Object.assign(patch,{modelPreset:model,aspect:ratio,resolutionTier:resolution})
        if(o.clipDuration!==undefined){
          if(!video||!Number.isInteger(o.clipDuration)||o.clipDuration<4||o.clipDuration>15)throw Error('视频时长需要在 4 至 15 秒之间')
          patch.clipDuration=o.clipDuration
        }
      }
      for(const key of ['title','prompt','text'] as const){
        if(o[key]===undefined)continue
        if(typeof o[key]!=='string'||o[key].length>(key==='title'?200:32000))throw Error('无效文字字段')
        if(key==='text'&&kind!=='text')throw Error('仅文本节点支持 text')
        if(key==='prompt'&&kind==='text')patch.text=o[key]
        else patch[key]=o[key]
      }
      for(const k of ['x','y'] as const){
        if(target&&o[k]===undefined)continue
        if(!Number.isFinite(o[k])||Math.abs(o[k])>1000000)throw Error('坐标超出范围或缺失')
        patch[k]=o[k]
      }
      if(target){
        if(!Object.keys(patch).length)throw Error('缺少修改字段')
        state.updateNode(target.id,patch)
      }else{
        if(o.op!=='create'||!['text','image','video','audio'].includes(kind))throw Error('不支持的操作或节点类型')
        if(o.alias!==undefined&&(typeof o.alias!=='string'||!o.alias||aliases.has(o.alias)||get().nodes.some(n=>n.id===o.alias)))throw Error('节点别名无效或重复')
        const {x,y,...fields}=patch
        const n=state.addNode(kind,o.x,o.y,fields)
        created.push(n.id)
        if(o.alias)aliases.set(o.alias,n.id)
      }
    }
  })
  return {created,aliases:Object.fromEntries(aliases),applied:ops.length}
}
