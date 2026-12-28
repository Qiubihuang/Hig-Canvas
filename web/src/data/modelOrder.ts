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
export function orderedModels<T extends Model>(models:T[],query:string){
  const terms=query.trim().split(/\s+/).map(normalize)
  return models.map(describe).filter(row=>terms.every(t=>row.search.includes(t))).sort((a,b)=>{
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
