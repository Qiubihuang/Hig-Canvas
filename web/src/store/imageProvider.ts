import {create} from 'zustand'

export const backgroundHints:Record<string,string>={
  自动:'',
  保留背景:'保留参考图的背景、环境与光影。没有参考图时生成完整的不透明背景。',
  透明背景:'只保留主体，输出带真实透明 Alpha 通道的 PNG，边缘干净，不要绘制棋盘格或纯色底。'
}
const bgKey='hig.chatgpt.background'
const bg=localStorage.getItem(bgKey)||''
const resolutionKey='hig.chatgpt.resolution'
const saved=localStorage.getItem(resolutionKey)||''
export const useChatImageOptions=create<{background:string,setBackground:(v:string)=>void,resolution:string,select:(v:string)=>void}>(set=>({
  background:Object.keys(backgroundHints).includes(bg)?bg:'自动',
  setBackground(background){localStorage.setItem(bgKey,background);set({background})},
  resolution:saved==='1K'?'1K':'2K',
  select(resolution){localStorage.setItem(resolutionKey,resolution);set({resolution})}
}))
export function guidedPrompt(prompt:string){
  const {resolution,background}=useChatImageOptions.getState()
  const hint=backgroundHints[background]
  return prompt.trim()?prompt+'\n\n目标分辨率：'+resolution+'，保持所选比例，长边尽量达到'+(resolution==='1K'?1024:2048)+'像素。'+(hint?'\n背景要求：'+hint:''):prompt
}

export const accountModels=[
  {id:'chatgpt',label:'ChatGPT',steps:0},
  {id:'doubao-web',label:'豆包',steps:0}
]
export function imageProvider(node:{kind:string;modelPreset?:string;imageMode?:string}){
  if(node.kind!=='image'||node.imageMode?.startsWith('upscale_'))return 'hig'
  return node.modelPreset==='doubao-web'?'doubao':node.modelPreset==='chatgpt'?'chatgpt':'hig'
}
