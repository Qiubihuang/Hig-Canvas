import {create} from 'zustand'

const key='hig.filmGuide.visible'
function initial(){
  try{return localStorage.getItem(key)==='1'}catch{return false}
}
export const useFilmGuide=create<{visible:boolean;toggle:()=>void}>((set,get)=>({
  visible:initial(),
  toggle(){
    const visible=!get().visible
    set({visible})
    try{localStorage.setItem(key,visible?'1':'0')}catch{}
  }
}))
