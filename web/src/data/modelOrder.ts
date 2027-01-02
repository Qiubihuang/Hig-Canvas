type Model={id:string;label:string}
const priority=['GPT Image','Nano Banana','Seedream','Seedance','Kling','Veo','Gemini','Wan','MiniMax','FLUX','Grok','Soul','Muse','Ideogram','Recraft','Happy Horse','Happy Wan']
const aliases:Record<string,string>={Kling:'可灵',Seedance:'即梦 豆包',Seedream:'即梦 豆包','Nano Banana':'香蕉',Wan:'万相',MiniMax:'海螺'}
const normalize=(s:string)=>s.toLowerCase().replace(/[\s._-]/g,'')
function describe<T extends Model>(model:T){
  const label=model.label.replace(/^(Google|Higgsfield) /i,'')
  const family=priority.find(name=>label.toLowerCase().startsWith(name.toLowerCase()))||label.split(/[ .-]/)[0]
  const rank=priority.indexOf(family)
  const version=(label.match(/\d+(?:\.\d+)*/)?.[0]||'0').split('.').map(Number)
  const variant=/\b(max|pro|prime)\b/i.test(label)?0:/\b(flash|flare|turbo)\b/i.test(label)?2:/\b(lite|mini)\b/i.test(label)?3:/\bomni\b/i.test(label)?4:1
  return {model,family,rank:rank<0?priority.length:rank,version,variant,search:normalize([model.label,model.id,family,aliases[family]||''].join(' '))}
}
export function filterModels<T extends {search:string}>(rows:T[],query:string){
  if(!query.trim())return rows
  const terms=query.trim().split(/\s+/).map(normalize)
  return rows.filter(row=>terms.every(t=>row.search.includes(t)))
}
export function orderedModels<T extends Model>(models:T[],query:string){
  return filterModels(models.map(describe),query).sort((a,b)=>{
    const group=a.rank-b.rank||a.family.localeCompare(b.family,'en')
    if(group)return group
    for(let i=0;i<Math.max(a.version.length,b.version.length);i++){
      const diff=(b.version[i]||0)-(a.version[i]||0)
      if(diff)return diff
    }
    return a.variant-b.variant||a.model.label.localeCompare(b.model.label,'en',{numeric:true})
  })
}

// Higgsfield's website uses Sunburst for the unsuffixed CLI job type.
export function modelLabel({id,label}:Model){
  return id==='gpt_image_2_6' && label.trim()==='GPT Image 2.6'?'GPT Image 2.6 Sunburst':label
}

type Preset={field:'variant'|'modelMode'; choices:Record<string,string>}
// The first entry matches the CLI default for previously saved nodes.
const presets:Record<string,Preset>={
  gpt_image_2_5:{field:'variant',choices:{flare:'Flare',sunburst:'Sunburst'}},
  minimax_hailuo:{field:'variant',choices:{'minimax-2.3':'2.3','minimax-2.3-fast':'2.3 Fast',minimax:'','minimax-fast':'Fast'}},
  veo3_1:{field:'variant',choices:{'veo-3-1-fast':'Fast','veo-3-1-preview':'Preview'}},
  flux_2:{field:'variant',choices:{pro:'Pro',flex:'Flex',max:'Max'}},
  seedance_2_0:{field:'modelMode',choices:{std:'',fast:'Fast'}},
  flux_3_1_image:{field:'modelMode',choices:{quality:'Quality',fast:'Fast'}},
  grok_image:{field:'modelMode',choices:{std:'',quality:'Quality'}}
}
export function modelVersions(m:Model){
  const preset=presets[m.id]
  if(!preset)return [{...m,field:'',value:''}]
  return Object.entries(preset.choices).map(([value,suffix])=>({
    id:m.id,label:[m.label,suffix].filter(Boolean).join(' '),field:preset.field,value
  }))
}
export function selectedVersion(model:Model,options?:Record<string,string|boolean>){
  const versions=modelVersions(model)
  return versions.find(m=>m.value===options?.[m.field])||versions[0]
}

// Only explicit picker choices change the preference. Never persist node inputs.
export function rememberModel(kind:string,id:string,value:string){
  if(kind!=='video'&&kind!=='image')return
  try{localStorage.setItem('hig.lastModel.'+kind,JSON.stringify({id,value}))}catch{}
}

export function lastModel(kind:'image'|'video'):Partial<import('../types/canvas').CanvasNode>|undefined{
  try{
    const {id,value}=JSON.parse(localStorage.getItem('hig.lastModel.'+kind)||'null')
    if(typeof id!=='string'||!/^[a-z0-9][a-z0-9_.-]{0,127}$/i.test(id)||id in Object.prototype)return
    const m=modelVersions({id,label:id}).find(v=>v.value===value)
    if(!m)return
    return {modelPreset:id,
      ...(m.field?{hfOptions:{[id]:{[m.field]:m.value}}}:{}),
      ...(id==='minimax_hailuo'?{resolutionTier:'768P',clipDuration:6}:id==='veo3_1'?{clipDuration:6}:id==='kling_4_5_preview'?{resolutionTier:'1080P'}:{})}
  }catch{return}
}
