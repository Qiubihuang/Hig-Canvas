import {looks} from './looks'
import type {CanvasNode,PresetSelection} from '../types/canvas'
export const materialMime='application/x-hig-material'
const keys=['style','palette','composition','rhythm'] as const
export type Material={key:typeof keys[number],label:string}
export function materialInfo(value?:Material){
 if(!value)return
 const i=keys.indexOf(value.key)
 const j=looks[i]?.indexOf(value.label)??-1
 if(j<0)return
 const category=['影视风格','配色','构图','节奏'][i]
 return {i,j,category,title:'素材-'+category+'-'+value.label}
}
export function materialCard(value:Material):Partial<CanvasNode>{
 return {material:value,title:materialInfo(value)!.title,width:411,height:231,text:''}
}
export function linkedMaterials(node:CanvasNode,sources:CanvasNode[],minimal:boolean){
 const presets:PresetSelection=minimal?{}:{...node.presets}
 const active=new Map<string,CanvasNode>()
 for(const src of sources){
   const m=src.material
   if(!m||!materialInfo(m)||m.key==='rhythm'&&node.kind!=='video')continue
   presets[m.key]=m.label
   active.set(m.key,src)
 }
 return {presets,active:[...active.values()]}
}
