import React, {useLayoutEffect, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {Maximize2, Minimize2} from 'lucide-react'

type Field = React.TextareaHTMLAttributes<HTMLTextAreaElement>
type Props = Field & {caption:string, historyNode?:string, grow?:boolean, expandSlot?:HTMLElement|null, onExpand?:()=>void, onCollapse?:()=>void}

export function ExpandableText({caption,historyNode,grow,expandSlot,onExpand,onCollapse,...field}:Props){
  const [open,setOpen]=useState(false)
  const small=useRef<HTMLTextAreaElement>(null)
  const large=useRef<HTMLTextAreaElement>(null)
  const pressedOutside=useRef(false)
  function outside(e:React.MouseEvent<HTMLDialogElement>){
    const r=e.currentTarget.getBoundingClientRect()
    return e.target===e.currentTarget&&(e.clientX<r.left||e.clientX>=r.right||e.clientY<r.top||e.clientY>=r.bottom)
  }
  const dialog=useRef<HTMLDialogElement>(null)
  const selection=useRef({start:0,end:0,scroll:0,ratio:0,direction:'none' as HTMLTextAreaElement['selectionDirection']})
  function remember(area:HTMLTextAreaElement|null){
    if(area)selection.current={start:area.selectionStart,end:area.selectionEnd,scroll:area.scrollTop,ratio:area.scrollTop/Math.max(1,area.scrollHeight-area.clientHeight),direction:area.selectionDirection}
  }
  const original=useRef(selection.current)
  const initialScroll=useRef(0)
  function restore(area:HTMLTextAreaElement|null,exact=false){
    if(!area)return
    const {start,end,ratio,direction}=selection.current
    area.focus({preventScroll:true})
    area.scrollTop=exact?original.current.scroll:ratio*(area.scrollHeight-area.clientHeight)
    area.setSelectionRange(start,end,direction)
  }
  useLayoutEffect(()=>{
    if(!open)return
    const el=dialog.current!
    el.showModal()
    original.current=selection.current
    restore(large.current)
    initialScroll.current=large.current?.scrollTop??0
    return ()=>el.close()
  },[open])
  function collapse(){
    remember(large.current)
    dialog.current?.close()
    setOpen(false)
    restore(small.current,selection.current.scroll===initialScroll.current)
    onCollapse?.()
  }
  const expandButton=!field.disabled&&(
    <button type="button" className="writing-expand" title="展开" aria-label={'展开'+caption}
      aria-expanded={open} aria-haspopup="dialog" onMouseDown={e=>{e.preventDefault();e.stopPropagation()}}
      onDoubleClick={e=>e.stopPropagation()} onClick={e=>{
        e.stopPropagation()
        remember(small.current)
        onExpand?.()
        setOpen(true)
      }}><Maximize2 size={14}/></button>
  )
  return <div className="writing-field" data-grow={grow||undefined}>
    <textarea data-history-node={historyNode} {...field} ref={small} aria-label={field['aria-label']||caption}/>
    {expandSlot===undefined?expandButton:expandSlot&&createPortal(expandButton,expandSlot)}
    {open&&createPortal(<dialog data-history-node={historyNode} ref={dialog} className="writing-dialog" aria-label={caption}
      onCancel={e=>{e.preventDefault();collapse()}}
      onMouseDown={e=>{e.stopPropagation();pressedOutside.current=outside(e)}} onDoubleClick={e=>e.stopPropagation()}
      onClick={e=>{e.stopPropagation();if(pressedOutside.current&&outside(e))collapse();pressedOutside.current=false}} onKeyDown={e=>{if(!e.ctrlKey&&!e.metaKey)e.stopPropagation()}}>
      <header><strong>{caption}</strong><span>{String(field.value??'').length} 字</span>
        <button type="button" onClick={collapse} title="收起 (Esc)" aria-label="收起"><Minimize2 size={16}/></button>
      </header>
      <textarea ref={large} aria-label={caption} value={field.value??''} onChange={field.onChange}
        placeholder={field.placeholder} spellCheck={field.spellCheck} maxLength={field.maxLength}
        readOnly={field.readOnly} className={field.className?.includes('font-mono')?'font-mono':''}/>
    </dialog>,document.body)}
  </div>
}

// Preserve the desk’s commit-on-blur behavior without saving each keystroke.
export function DeskText({value,commit,...props}:Omit<Props,'value'> & {value?:string,commit:(text:string)=>void}){
  const [draft,setDraft]=useState<string|null>(null)
  const expanded=useRef(false)
  function save(){
    if(draft!==null&&draft!==(value??''))commit(draft)
    setDraft(null)
  }
  return <ExpandableText {...props} value={draft??value??''} onChange={e=>setDraft(e.target.value)}
    onExpand={()=>{expanded.current=true}} onBlur={()=>{if(!expanded.current)save()}}
    onCollapse={()=>{expanded.current=false;save()}}/>
}
