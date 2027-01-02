import {create} from 'zustand'

// Screen coordinates shared by the same node controls in both layouts.
export const useStageBounds=create<{area:{left:number;right:number}|null}>(()=>({area:null}))
