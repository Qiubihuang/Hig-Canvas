import {useState,useEffect} from 'react'

export function useAssetView<T extends string>(key:string,choices:readonly T[],initial:T){
  const storageKey='hig.assets.'+key
  const [value,setValue]=useState<T>(()=>{
    try{
      const stored=localStorage.getItem(storageKey)
      return choices.find(v=>v===stored)??initial
    }catch{return initial}
  })
  useEffect(()=>{try{localStorage.setItem(storageKey,value)}catch{}},[storageKey,value])
  return [value,setValue] as const
}
