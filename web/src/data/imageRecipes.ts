import {Grid3X3,Grid2X2,ScanFace,User,Image as Picture,Box,Camera,Film,Clapperboard} from 'lucide-react'
export const layouts=[
 ['多机位九宫格',Grid3X3,'制作一张严格等分的3行3列连续故事分镜图，从左到右、从上到下阅读。优先遵循用户给出的剧情、动作和时间顺序。若只提供参考图，以画面中的动作或事件为线索，推演一段有起因、发展和结果的短情节。第一行交代环境、人物目标和触发事件；第二行呈现行动、变化和反应；第三行呈现关键选择、结果和余韵。每格表现一个新的时间节点，上一格的动作结果成为下一格的起点。通过姿态、视线、位置、道具状态或环境变化让观众看懂事情如何推进。根据叙事需要切换机位和景别，遵循动作轴线和视线方向，保持角色外观、服装和空间关系连贯。禁止将同一帧换九个角度重复展示。'],
 ['角色三视图',ScanFace,`以参考图中的主角为唯一人物，制作一张横向白底角色设定图。严格保留人物的身份、年龄、五官比例、发型发色、体型、衣服结构与材质、鞋子和配饰，沿用原图的写实或绘画风格。去掉原场景、道具干扰和其他人物。
从左到右依次排列同一人物的正面全身、严格90度侧面全身和背面全身，最右侧另附清晰的正面头肩肖像特写，发顶和下巴完整。三幅全身像自然站立，双臂略离躯干，头顶和鞋底完整可见，身高和地面基线对齐。各视图之间留白，避免重叠。
平视长焦，均匀柔和的棚拍光，纯白连续背景。不要额外视角、分割线、文字、编号或水印。`],
 ['角色设定图',User,'提取原图主角，制作白底横向角色设定板。左侧为完整站姿与背面，头脚对齐；右上排列自然、微笑、紧张三种表情，右下展示服装层次、配饰和鞋履细节。保留脸型、年龄、发型、体态与材质，禁止把不同服装混到同一角色。'],
 ['角色脸部三视图',User,'同一人的脸部肖像特写横向三联，依次正面直视、转头45度、严格90度侧脸。保持瞳孔高度、头部大小、光线、焦距与表情一致，保留发际线、眼距、鼻梁、下颌和皮肤特征，不镜像翻转不对称饰物。纯白背景。'],
 ['剧情推演四宫格',Grid2X2,'从参考画面同一个起点推演四种不同的后续可能。严格2行2列，左上延续当前动作，右上由外界事件打断，左下让人物改变决定，右下揭示画外信息。每格是独立的下一镜，保留原人物、道具、空间与光色，用可见动作表达差异。'],
 ['场景设定图',Picture,'制作同一地点的2×2环境设定板。依次展示全景、反向机位、俯视空间关系和关键材质近景。固定门窗、通道、结构尺度、家具朝向、自然光来源与时间，推断画外空间时与原图透视吻合。不要加入新人物或标注。'],
 ['产品设定图',Box,'将参考产品独立呈现在无缝浅灰摄影棚背景，制作2×2等分产品板。依次展示正面、侧面、背面及核心部件微距。严格保留轮廓比例、按键开孔数量、接缝、商标位置、颜色与表面反射。统一柔光及相机高度，不添加促销文案。'],
 ['电影级光影校正',Camera,'只调整参考图的曝光、色温与明暗层次。按原有主光方向恢复高光纹理与阴影细节，保持自然肤色和材质，适度增加局部对比度与前后景分离。完整保留主体、构图、文字、机位与原图色彩关系，避免过锐化、光晕或强制套色。'],
 ['25宫格连贯分镜',Film,'输出单张5行5列、严格等分的25帧连续分镜，按从左到右、从上到下阅读。每行五个连续节拍，五行依次表现建立空间、动作发起、冲突升级、转折、余韵。衔接上一格动作落点，遵守视线与运动轴线，保持身份、衣着、场景与道具状态连续，交替运用全景、中景和细节，避免重复帧。'],
 ['画面推演- 3秒后',Clapperboard,'以参考帧为零时刻，输出同一镜头三秒后的一张静帧。先判断动作起因，根据重心、惯性、视线、运动方向、风向和物体接触关系推断动作落点，保持相机、光线、人物外观与场景不变。不要并排展示前后对照。'],
 ['画面推演- 5秒前',Clapperboard,'遵循惯性、重力与物体接触关系，从参考帧逆推五秒前动作发生的起因，输出一张静帧。呈现当前动作发生前的准备姿态、道具位置和视线，保留人物、服装、机位、焦距及光线，确保动作可以自然发展到原图状态。不要多格或时间标记。']
] as const
export const skin=['自然肤质','柔和磨皮','强化皮肤细节']
export const recipes:Record<string,string>={
 '720度全景图':'以原图为正前方视野，生成横向等距柱状全景素材，水平360度、垂直180度。地平线位于画面中线，左右接缝处建筑与光照连续，上下补全天顶与地面。保持同一视点和物体尺度，避免复制主体。为后续居中裁切至2:1在左右预留余量。',
 '自然肤质':'还原真实皮肤毛孔与细微色差，保留五官和原始光色。','柔和磨皮':'淡化暂时性瑕疵，保留面部细纹和骨相。','强化皮肤细节':'增强微小纹理与毛孔，避免过锐化。',
 ...Object.fromEntries(layouts.map(([name,,prompt])=>[name,prompt+
   (name.includes('宫格')||name.includes('设定图')||name.includes('三视图')?' 保持参考图的表现媒介与视觉风格。无文字说明、编号、水印或装饰性边框。':'')]))
}

export type Template={id:string;title:string;text:string;fixed?:boolean}
const key=(name:string)=>'hig.templates.v1.'+name
export function library(name:string){
 const grid=name==='多机位九宫格'
 const items:Template[]=[{id:'base',title:grid?'连续分镜':'原始方案',fixed:true,text:recipes[name]+(skin.includes(name)?' 只调整皮肤质感，保留身份、年龄、面部轮廓、痣与雀斑、表情和原有光线，不改变背景与构图。':'')}]
 if(grid)items.push({id:'album',title:'同系列写真',fixed:true,text:'生成相似照片，同系列同人拍摄，但是不要一样：动作、表情、角度、景别、焦距、焦段都不同，类似同一组摄影相册。\n按 3 列 × 3 行共 9 格排列。'})
 let selected=0
 try{
   const data=JSON.parse(localStorage.getItem(key(name))||'{}')
   if(Array.isArray(data.items)){
     const rows:Template[]=[]
     for(const t of data.items){
       if(typeof t?.title!=='string'||!t.title.trim()||typeof t.text!=='string'||!t.text.trim())continue
       const id=data.version===2&&typeof t.id==='string'?t.id:'legacy-'+rows.length
       if(!rows.some(r=>r.id===id||r.title===t.title))rows.push({id,title:t.title,text:t.text,fixed:id==='base'||id==='album'})
     }
     if(data.version===2&&rows.some(t=>t.id==='base'))items.splice(0,items.length,...rows)
     else items.push(...rows.filter(t=>!items.some(i=>i.title===t.title)))
   }
   selected=Math.max(0,items.findIndex(t=>t.title===data.last))
 }catch{}
 return {items,selected}
}
export function currentRecipe(name:string){
 const {items,selected}=library(name)
 return {templateId:items[selected].id,templateName:items[selected].title,instruction:items[selected].text}
}
export function saveLibrary(name:string,items:Template[],last:string){
 localStorage.setItem(key(name),JSON.stringify({version:2,items,last}))
}
