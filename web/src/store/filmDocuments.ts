import type {CanvasNode,CanvasTabPage} from '../types/canvas'
import {docCategories,docStates,type FilmDocument} from './production'

type Category=FilmDocument['category']
const textFolders:[RegExp,Category][]=[
  [/剧本|脚本|剧作|script/i,'script'],
  [/风格|设计|美术|style|design/i,'design'],
  [/规范|标准|指导|standard|guideline/i,'standard'],
  [/反馈|意见|feedback/i,'feedback'],
  [/策划|方案|形式|brief|plan/i,'plan'],
]

// Reflect existing script nodes without copying their text back into the archive.
export function canvasDocuments(pages:CanvasTabPage[],active:string,nodes:CanvasNode[]){
  const result:FilmDocument[]=[]
  for(const page of pages)for(const n of page.id===active?nodes:page.nodes){
    const add=(category:Category,title:string,text:string)=>{
      if(!text.trim())return
      result.push({key:JSON.stringify([page.id,n.id,category]),category,title,text,source:page.name,
        version:1,links:[{canvasId:page.id,nodeId:n.id,title:n.title}]})
    }
    if(n.kind==='script'||n.kind==='script_legacy'){
      const script=n.scriptData
      const shots=(script?.shots||[]).map(s=>[
        '## '+String(s.shotNumber).padStart(2,'0')+'  '+[s.location,s.scale,s.camera,s.duration&&s.duration+' 秒'].filter(Boolean).join(' · '),
        s.visual,s.dialogueAudio,s.transitionNote
      ].filter(Boolean).join('\n'))
      add('script',n.title,[script?.story||n.text,...shots].filter(Boolean).join('\n\n'))
      const b=script?.bible
      if(b)add('design',n.title+' · 风格设定',[
        b.visualStyle,b.colorPalette&&'色彩 · '+b.colorPalette,b.audioTone&&'声音 · '+b.audioTone,
        ...(b.characters||[]).map(c=>[c.name,c.appearanceLock,c.voiceHint].filter(Boolean).join(' · ')),
        ...(b.locations||[]).map(l=>[l.name,l.lighting,l.atmosphere].filter(Boolean).join(' · '))
      ].filter(Boolean).join('\n\n'))
    }else if(n.kind==='text'&&n.text&&n.archiveFolder){
      const category=textFolders.find(([pattern])=>pattern.test(n.archiveFolder!))?.[1]
      if(category)add(category,n.title,n.text)
    }
  }
  return result
}

export function documentIndex(documents:FilmDocument[],canvas:FilmDocument[]){
  const groups=new Map<string,FilmDocument[]>()
  for(const doc of [...documents,...canvas]){
    const id=(doc.batchId?'archive:':'canvas:')+doc.key
    const revisions=groups.get(id)||[]
    revisions.push(doc)
    groups.set(id,revisions)
  }
  return Array.from(groups,([id,revisions])=>({id,revisions,current:revisions[revisions.length-1]}))
}

export function matchesDocument(doc:FilmDocument,query:string){
  const q=query.trim().toLowerCase()
  return !q||[doc.title,doc.text,doc.source,docCategories[doc.category],doc.status&&docStates[doc.status],
    ...doc.links.map(l=>l.title)].some(value=>value&&value.toLowerCase().includes(q))
}
