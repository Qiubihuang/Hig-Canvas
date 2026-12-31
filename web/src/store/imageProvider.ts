import {create} from 'zustand'

export const detailHints:Record<string,string>={
  草稿:'优先呈现主体轮廓、构图与明暗关系，简化次要纹理。',
  标准:'保持自然、清晰的画面，平衡主体细节与整体层次。',
  精细:'精细呈现材质、边缘和光影过渡，保留细微纹理，避免过度锐化。'
}
export const backgroundHints:Record<string,string>={
  自动:'',
  保留背景:'保留参考图的背景、环境与光影。没有参考图时生成完整的不透明背景。',
  透明背景:'只保留主体，输出带真实透明 Alpha 通道的 PNG，边缘干净，不要绘制棋盘格或纯色底。'
}
const bgKey='hig.chatgpt.background'
const bg=localStorage.getItem(bgKey)||''
const detailKey='hig.chatgpt.detail'
const saved=localStorage.getItem(detailKey)||''
export const useImageDetail=create<{background:string,setBackground:(v:string)=>void,detail:string,select:(v:string)=>void}>(set=>({
  background:Object.keys(backgroundHints).includes(bg)?bg:'自动',
  setBackground(background){localStorage.setItem(bgKey,background);set({background})},
  detail:Object.keys(detailHints).includes(saved)?saved:'标准',
  select(detail){localStorage.setItem(detailKey,detail);set({detail})}
}))
export function guidedPrompt(prompt:string){
  const {detail,background}=useImageDetail.getState()
  const hint=backgroundHints[background]
  return prompt.trim()?prompt+'\n\n画质偏好（遵循原有风格）：'+detailHints[detail]+(hint?'\n背景要求：'+hint:''):prompt
}

type Provider = 'hig' | 'chatgpt'
const key = 'hig.imageProvider'
export const useImageProvider = create<{provider:Provider, select:(provider:Provider)=>void}>(set=>({
  provider:localStorage.getItem(key)==='chatgpt'?'chatgpt':'hig',
  select(provider){localStorage.setItem(key,provider);set({provider})}
}))
