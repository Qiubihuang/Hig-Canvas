import type { ReactNode } from 'react'

export function AssetGrid({children,onClear}:{children:ReactNode,onClear?:()=>void}) {
  return <div className="grid select-none gap-3"
    onClick={e=>{if(e.target===e.currentTarget)onClear?.()}}
    style={{gridTemplateColumns:'repeat(auto-fill,minmax(min(132px,100%),1fr))'}}>
    {children}
  </div>
}

export const assetFrame = 'relative aspect-square overflow-hidden rounded-xl bg-white/[.05] ring-1 ring-inset ring-white/10 group-hover:ring-white/40'

export function AssetCaption({title,subtitle}:{title:string,subtitle:string}) {
  return <>
    <div className="mt-1.5 truncate text-[11px] leading-4 text-zinc-300">{title}</div>
    <div className="mt-0.5 truncate text-[10px] leading-[14px] text-zinc-400">{subtitle}</div>
  </>
}
