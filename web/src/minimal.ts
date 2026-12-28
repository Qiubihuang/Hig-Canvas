import {create} from 'zustand'
const key='hig.minimal'
export const useMinimal=create(()=>({enabled:localStorage.getItem(key)==='1'}))
export function toggleMinimal(){
 const enabled=!useMinimal.getState().enabled
 useMinimal.setState({enabled})
 localStorage.setItem(key,enabled?'1':'0')
}
export function imageMode(refs:string[],first?:string,last?:string){
 return refs.length||first||last?'edit':'t2i'
}
