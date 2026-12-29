import {layouts} from './imageRecipes'
import type {CanvasNode} from '../types/canvas'

const group='layout-tools'
const isLayout=(name?:string)=>layouts.some(([title])=>title===name)
const maskKey='hig.layout.portrait.maskFaces'
const fields=['modelPreset','aspect','resolutionTier','batchCount','imageMode','videoMode','clipDuration','nativeAudio','hfOptions'] as const
const key=(kind:string,name?:string)=>'hig.generation.v1.'+kind+(name?'.'+name:'')

function settings(node:Partial<CanvasNode>){
  const result:Partial<CanvasNode>={}
  for(const field of fields){
    const value=node[field]
    if(value!==undefined&&field!=='hfOptions'&&['string','number','boolean'].includes(typeof value))
      Object.assign(result,{[field]:value})
  }
  const id=result.modelPreset
  if(id&&node.hfOptions?.[id])result.hfOptions={[id]:{...node.hfOptions[id]}}
  return result
}

export function rememberSettings(node:CanvasNode,patch:Partial<CanvasNode>){
  if(node.lockedContent||!['video','image'].includes(node.kind))return
  if(!fields.some(f=>f in patch)&&!patch.imageRecipe)return
  const name=node.imageRecipe?.name
  try{
    if(name==='角色三视图'&&patch.imageRecipe)localStorage.setItem(maskKey,patch.imageRecipe.maskFaces?'1':'0')
    // Editing a prompt on an older node must not reset the shared controls.
    if(fields.some(f=>f in patch))localStorage.setItem(key(node.kind,isLayout(name)?group:name),JSON.stringify(settings(node)))
  }catch{}
}

export function readSettings(kind:string,name?:string){
  try{
    const saved=JSON.parse(localStorage.getItem(key(kind,name))||'null')
    if(saved&&typeof saved.modelPreset==='string')return {...settings(saved),maskFaces:saved.maskFaces===true}
  }catch{}
}

// Legacy per-tool records have no timestamp. Prefer the latest matching canvas
// node, then use menu order so migration never depends on which tool opens first.
function layoutSettings(nodes:CanvasNode[]){
  const shared=readSettings('image',group)
  if(shared)return shared
  const legacy=new Map<string,ReturnType<typeof readSettings>>()
  for(const [name] of layouts)legacy.set(name,readSettings('image',name))
  let prior:CanvasNode|undefined
  for(let i=nodes.length-1;i>=0;i--){
    const node=nodes[i]
    const name=node.imageRecipe?.name
    if(!name||!legacy.has(name))continue
    prior??=node
    if(legacy.get(name))return legacy.get(name)
  }
  return [...legacy.values()].find(Boolean)??(prior?settings(prior):{aspect:'16:9' as const})
}

export function recipeDefaults(name:string,nodes:CanvasNode[]){
  if(!isLayout(name))return readSettings('image',name)
  let maskFaces=false
  if(name==='角色三视图'){
    try{
      const mask=localStorage.getItem(maskKey)
      maskFaces=mask===null?!!readSettings('image',name)?.maskFaces:mask==='1'
    }catch{}
  }
  return {...layoutSettings(nodes),maskFaces}
}
