import {Palette,Scan,Timer,Blend} from 'lucide-react'
import {materialInfo,type Material} from '../data/material'
import {Preview} from './LookBar'
export function MaterialIcon({value}:{value:Material}){
 const Icon=[Blend,Palette,Scan,Timer][materialInfo(value)?.i??0]
 return <Icon size={14}/>
}
export function MaterialCard({value}:{value:Material}){
 const info=materialInfo(value)
 if(!info)return <div>素材暂不可用</div>
 return <div className="material-preview h-full cursor-grab" title={'从右侧 + 连到'+(info.i===3?'视频':'图片或视频')+'节点，生成时应用'+info.category}>
   <Preview i={info.i} j={info.j} playing={false}/>
 </div>
}
