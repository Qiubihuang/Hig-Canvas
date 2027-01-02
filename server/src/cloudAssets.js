import {installRetention} from './retention.js'
import {randomUUID,createHash} from 'node:crypto'
import {createReadStream,createWriteStream} from 'node:fs'
import {stat,rename,unlink,open,mkdir,readFile,writeFile} from 'node:fs/promises'
import {pipeline} from 'node:stream/promises'
import path from 'node:path'
import sharp from 'sharp'
import {fingerprint} from './mediaReuse.js'

function trusted(value){
  try{
    const u=new URL(value)
    return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&
      /^(?:[a-z0-9-]+\.)+(?:cloudfront\.net|higgsfield\.ai|higgsfield\.me)$/i.test(u.hostname)
  }catch{return false}
}
const jobId=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
const hd=(url,width=1920)=>'https://images.higgs.ai/?default=1&output=webp&url='+encodeURIComponent(url)+'&w='+width+'&q=85'
function imageRefs(params){
  const medias=Array.isArray(params.medias)?params.medias.filter(m=>m?.role==='image').map(m=>m.data):[]
  const inputs=medias.length?medias:Array.isArray(params.input_images)&&params.input_images.length?params.input_images:[params.input_image]
  return inputs.filter(r=>r&&jobId.test(r.id)&&['image_job','media_input'].includes(r.type)&&trusted(r.url))
    .map(({id,type,url})=>({id,type,url}))
}
function item(job,type){
  if(job.status!=='completed'||!trusted(job.result_url)||!/^[-\w]{1,128}$/.test(job.id))return
  const p=job.params||{}
  const prompt=typeof p.prompt==='string'?p.prompt:''
  const shots=Array.isArray(p.multi_prompt)?p.multi_prompt.map(s=>s?.prompt).filter(Boolean):[]
  return {id:job.id,type,...(type==='image'?{imageRefs:imageRefs(p)}:{}),model:job.job_type,name:job.display_name||job.job_type,
    prompt:prompt||shots.join('\n'),createdAt:job.created_at,aspect:p.aspect_ratio,
    duration:Number(p.duration)||undefined,resolution:p.width&&p.height?p.width+'×'+p.height:undefined,
    preview:trusted(job.min_result_url)?job.min_result_url:job.result_url,url:job.result_url}
}
async function sizeOf(file){
  if(!file)return 0
  try{const s=await stat(file);return s.isFile()?s.size:0}catch{return 0}
}
async function matches(file,etag){
  const hash=createHash('md5')
  for await(const chunk of createReadStream(file))hash.update(chunk)
  return hash.digest('hex')===etag
}

export class CloudAssets{
  cache=new Map()
  pending=new Map()
  commits=new Map()
  constructor(hf,store,queue,request=fetch){
    Object.assign(this,{hf,store,queue,request})
  }
  async scoped(fn){
    const reuse=this.hf.mediaReuse
    if(reuse.changing)throw Error('正在切换账号，请稍后刷新')
    reuse.active++
    try{return await fn(await reuse.scope())}finally{reuse.active--}
  }
  loading=new Map()
  cachePath(key){
    const hash=createHash('sha256').update(key).digest('hex')
    return path.join(this.store.dataDir,'hf-history',hash+'.json')
  }
  async cached(key){
    if(this.cache.has(key)||!this.store.dataDir)return this.cache.get(key)
    try{
      const entry=JSON.parse(await readFile(this.cachePath(key),'utf8'))
      if(!Array.isArray(entry.items)||!entry.items.every(r=>trusted(r.url)&&trusted(r.preview)))return
      if(!this.cache.has(key))this.cache.set(key,entry)
      return this.cache.get(key)
    }catch{return undefined}
  }
  async historyJob(id){
    try{return await this.hf.run(['generate','get',id,'--json'])}
    catch(err){
      if(/\b(?:404|410)\b|(?:job|generation).*?(?:not found|deleted|does not exist)/i.test(err.message))return null
      throw err
    }
  }
  async folderItems(ids){
    return this.scoped(async scope=>{
      const wanted=new Set(ids), rows=new Map()
      for(const kind of ['likes','archive','image','video']){
        for(const row of (await this.cached(scope+kind))?.items||[]){
          if(wanted.has(row.id))rows.set(row.id,row)
        }
      }
      return this.describe([...rows.values()])
    })
  }
  async olderProjects(previous,type,count){
    const known=new Set(previous.items.map(r=>r.id))
    let pending=previous.projectTail
    if(!pending){
      const projects=await this.pages(['project','list'])
      const jobs=new Map()
      for(let i=0;i<projects.length;i+=3){
        const pages=await Promise.all(projects.slice(i,i+3).map(p=>
          /^[-\w]+$/.test(p.id)?this.pages(['project','assets','list',p.id]):[]))
        for(const a of pages.flat()){
          if(a.type==='job'&&a.output_kind===type&&a.status==='completed'&&
             /^[-\w]{1,128}$/.test(a.item_id)&&!known.has(a.item_id))jobs.set(a.item_id,a.created_at)
        }
      }
      pending=[...jobs.keys()].sort((a,b)=>Date.parse(jobs.get(b))-Date.parse(jobs.get(a)))
    }
    pending=pending.filter(id=>!known.has(id))
    const items=previous.items.slice()
    const target=items.length+Math.min(24,count-previous.count)
    let index=0
    while(index<pending.length&&items.length<target){
      const ids=pending.slice(index,index+Math.min(3,target-items.length))
      const rows=await Promise.all(ids.map(async id=>{
        const job=await this.historyJob(id)
        return job?.id===id&&item(job,type)
      }))
      items.push(...rows.filter(Boolean))
      index+=ids.length
    }
    return {items,count:previous.count+Math.min(24,count-previous.count),more:index<pending.length,projectTail:pending.slice(index)}
  }
  async history(key,type,count,refresh){
    const waiting=this.loading.get(key)
    if(waiting){
      const entry=await waiting
      if(entry.count>=count||!entry.more)return entry
      return this.history(key,type,count,refresh)
    }
    const task=(async()=>{
      const previous=await this.cached(key)
      const migrate=type==='image'&&previous?.items.some(row=>!Array.isArray(row.imageRefs))
      if(previous&&!refresh&&(previous.count>=count||!previous.more))return previous
      const fetchPage=async size=>{
        const rows=await this.hf.run(['generate','list','--'+type,'--size',String(size),'--json'])
        if(!Array.isArray(rows))throw Error('无法读取生成历史')
        return {count:size,more:rows.length>=size,items:rows.map(j=>item(j,type)).filter(Boolean)}
      }
      // generate list rejects sizes over 100. Only project assets have cursors.
      let entry
      if(!refresh&&previous?.count>=100){
        entry=await this.olderProjects(previous,type,count)
      }else{
        const size=Math.min(100,refresh?Math.max(count,previous?.count||0):count)
        // The CLI only supports a recent window. Join on a known job so a burst
        // of new generations never leaves a hole between the head and cached tail.
        const incremental=refresh===true&&previous&&!migrate&&size>24
        entry=await fetchPage(incremental?24:size)
        if(incremental&&entry.more){
          const anchor=entry.items.at(-1)?.id
          const index=previous.items.findIndex(r=>r.id===anchor)
          if(index<0)entry=await fetchPage(size)
          else{
            const seen=new Set(entry.items.map(r=>r.id))
            const joined=entry.items.concat(previous.items.slice(index+1).filter(r=>!seen.has(r.id)))
            entry={count:size,more:previous.more||joined.length>size,items:joined.slice(0,size)}
          }
        }
        if(previous?.count>=100){
          const seen=new Set(entry.items.map(r=>r.id))
          entry.items.push(...previous.items.filter(r=>!seen.has(r.id)))
          entry.count=previous.count
          entry.more=previous.more
          entry.projectTail=previous.projectTail
        }
      }
      if(this.cache.size>=8)this.cache.delete(this.cache.keys().next().value)
      this.cache.set(key,entry)
      if(this.store.dataDir){
        const file=this.cachePath(key)
        const tmp=file+'.'+randomUUID()+'.tmp'
        try{
          await mkdir(path.dirname(file),{recursive:true,mode:0o700})
          await writeFile(tmp,JSON.stringify(entry),{mode:0o600})
          await rename(tmp,file)
        }catch{await unlink(tmp).catch(()=>{})}
      }
      return entry
    })()
    this.loading.set(key,task)
    try{return await task}finally{if(this.loading.get(key)===task)this.loading.delete(key)}
  }
  liking=new Map()
  syncing=new Map()
  async pages(args){
    const result=[], cursors=new Set()
    let cursor
    do{
      const page=await this.hf.run([...args,'--limit','50',...(cursor?['--cursor',cursor]:[]),'--json'])
      if(!Array.isArray(page.items))throw Error('项目数据不可用')
      result.push(...page.items)
      if(!page.has_more)break
      cursor=page.cursor
      if(!cursor||cursors.has(cursor))throw Error('项目分页异常')
      cursors.add(cursor)
    }while(cursor)
    return result
  }
  async projectLikes(scope){
    const projects=await this.pages(['project','list'])
    const found=new Map()
    const known=new Map()
    for(const kind of ['likes','image','video']){
      for(const r of (await this.cached(scope+kind))?.items||[])known.set(r.id,r)
    }
    for(const project of projects){
      if(!/^[-\w]+$/.test(project.id))continue
      const rows=await this.pages(['project','assets','list',project.id,'--only-liked'])
      for(const a of rows){
        if(a.type!=='job'||!['image','video'].includes(a.output_kind)||a.is_favourite===false||
          !/^[a-zA-Z0-9_-]{1,128}$/.test(a.item_id)||found.has(a.item_id))continue
        const row=known.get(a.item_id)||item(await this.historyJob(a.item_id)||{},a.output_kind)
        if(row&&row.id===a.item_id)found.set(row.id,{...row,likedAt:a.liked_at||a.created_at})
      }
    }
    return found
  }
  updateLikes(scope,change){return this.updateIndex(scope+'likes',change)}
  async updateIndex(key,change){
    const task=(async()=>{
      await this.liking.get(key)?.catch(()=>{})
      const previous=await this.cached(key)||{items:[]}
      const next=await change(previous)
      if(next===previous)return
      const file=this.cachePath(key),tmp=file+'.'+randomUUID()+'.tmp'
      await mkdir(path.dirname(file),{recursive:true,mode:0o700})
      try{
        await writeFile(tmp,JSON.stringify(next),{mode:0o600})
        await rename(tmp,file)
      }finally{await unlink(tmp).catch(()=>{})}
      this.cache.set(key,next)
    })()
    this.liking.set(key,task)
    try{await task}finally{if(this.liking.get(key)===task)this.liking.delete(key)}
  }
  bridge=new Map()
  async observe({records,historyIds=[],auto=false,recognized,collection,visible=[],manual=[],observedAt=Date.now()}){
    if(!Array.isArray(records)||records.length>250||!Array.isArray(manual)||manual.length>100)throw Error('Invalid records')
    return this.scoped(async scope=>{
      const key=scope+'likes'
      const known=new Map()
      for(const kind of ['image','video','likes','archive']){
        for(const row of (await this.cached(scope+kind))?.items||[])known.set(row.id,row)
      }
      const ids=[historyIds,visible,records.map(r=>r?.id)].flatMap(a=>Array.isArray(a)?a.slice(0,250):[])
        .filter(id=>typeof id==='string'&&jobId.test(id)&&!known.has(id))
      if(ids.length)await this.updateIndex(scope+'archive',prev=>{
        const seen=new Set([...prev.items.map(r=>r.id),...prev.pending||[]])
        const added=[...new Set(ids)].filter(id=>!seen.has(id))
        return added.length?{...prev,pending:[...prev.pending||[],...added]}:prev
      })
      const matches=new Map(),clicks=new Map(),controls=new Set(),ack=[]
      const prior=(await this.cached(key))?.ops||{}
      for(const r of manual){
        if(jobId.test(r?.id)&&typeof r.liked==='boolean'&&Number.isSafeInteger(r.at)&&r.at>0&&r.at<=Date.now()+5000&&r.at>(clicks.get(r.id)?.at||0))clicks.set(r.id,r)
      }
      for(const r of records)if(r.control===true)controls.add(r.id)
      let remaining=4
      for(const {id,liked} of [...clicks.values(),...records]){
        if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)||typeof liked!=='boolean')continue
        if(!known.has(id)&&!prior[id]?.liked&&liked&&!(prior[id]?.liked===false&&!clicks.has(id))&&remaining-- > 0){
          const job=await this.hf.run(['generate','get',id,'--json']).catch(()=>null)
          if(job?.id===id){
            const type=/\.(mp4|webm|mov)(\?|$)/i.test(job.result_url)?'video':'image'
            const row=item(job,type)
            if(row)known.set(id,row)
          }
        }
        if((known.has(id)||prior[id])&&!clicks.has(id))matches.set(id,liked)
      }
      let changed=0
      await this.updateLikes(scope,prev=>{
        const rows=new Map(prev.items.map(r=>[r.id,r]))
        const ops={...prev.ops}
        // Manual actions set intent. A scan can confirm it, never reverse it.
        for(const [id,{liked,at}] of clicks){
          const row=rows.get(id)||known.get(id)
          if(!row&&!ops[id]||liked&&!row&&!(ops[id]?.at>=at))continue
          ack.push({id,at})
          if(ops[id]?.at>=at)continue
          ops[id]={at,liked,pending:false}
          if(liked)rows.set(id,{...row,local:true,webLiked:true,pending:false,likedAt:new Date(at).toISOString()})
          else rows.delete(id)
          changed++
        }
        for(const [id,liked] of matches){
          const row=rows.get(id)||known.get(id)
          const op=ops[id]
          if(op){
            if(op.at>observedAt||!op.pending||op.liked!==liked)continue
            ops[id]={...op,pending:false}
          }else if(!row||(liked?row.webLiked&&!row.pending:!row.webLiked))continue
          if(liked)rows.set(id,{...row,webLiked:true,pending:false,likedAt:row.likedAt||new Date().toISOString()})
          else rows.delete(id)
          changed++
        }
        return changed?{...prev,ops,items:[...rows.values()]}:prev
      })
      const entry=await this.cached(key)
      const pending=Object.entries(entry?.ops||{}).filter(([,op])=>op.pending).map(([id,op])=>({id,...op}))
      for(const r of entry?.items||[])if(r.local&&r.pending&&!entry.ops?.[r.id])pending.push({id:r.id,liked:true,at:0})
      const targets=auto===true?pending.filter(r=>r.at<=observedAt&&matches.has(r.id)&&matches.get(r.id)!==r.liked):[]
      const status={at:Date.now(),auto:auto===true,matched:matches.size,recognized:Number(recognized)||0,collection:collection===true}
      this.bridge.set(scope,status)
      return {matched:matches.size,pending:pending.length,changed,ack,
        reveal:auto===true&&Array.isArray(visible)?pending.filter(r=>(!collection||!r.liked)&&!controls.has(r.id)&&visible.slice(0,250).includes(r.id)).map(r=>r.id):[],
        actions:targets.filter(r=>controls.has(r.id)),
        apply:targets.filter(r=>r.liked).map(r=>r.id)}
    })
  }
  async likes({action,id,type,liked,at=Date.now()}){
    return this.scoped(async scope=>{
      const key=scope+'likes'
      if(action==='set'){
        if(!['image','video'].includes(type)||typeof liked!=='boolean'||!Number.isSafeInteger(at)||at<=0||at>Date.now()+5000)throw Error('无效素材')
        await this.updateLikes(scope,async prev=>{
          if(prev.ops?.[id]?.at>=at)return prev
          const old=prev.items.find(r=>r.id===id)
          const row=old||(await this.cached(scope+type))?.items.find(r=>r.id===id)||(await this.cached(scope+'archive'))?.items.find(r=>r.id===id&&r.type===type)
          if(!row||row.type!==type)throw Error('请刷新生成记录后重试')
          const items=prev.items.filter(r=>r.id!==id)
          if(liked)items.unshift({...row,local:true,pending:true,likedAt:new Date(at).toISOString()})
          return {...prev,items,ops:{...prev.ops,[id]:{at,liked,pending:true}}}
        })
        const {ops}=await this.cached(key)
        const op=ops[id]
        return {id,liked:op.liked,pending:op.pending,pendingRemovals:Object.values(ops).filter(o=>o.pending&&!o.liked).length}
      }
      if(action==='sync'){
        if(!this.syncing.has(key)){
          const job=this.projectLikes(scope).then(found=>this.updateLikes(scope,prev=>{
            const items=prev.items.filter(r=>r.local||r.webLiked||prev.ops?.[r.id]?.liked).map(r=>({...r,remote:found.has(r.id),pending:prev.ops?.[r.id]?.pending??(found.has(r.id)?false:r.pending)}))
            const local=new Set(items.map(r=>r.id))
            for(const r of found.values())if(!local.has(r.id)&&prev.ops?.[r.id]?.liked!==false)items.push({...r,remote:true,local:false})
            return {...prev,items,synced:Date.now()}
          })).finally(()=>this.syncing.delete(key))
          this.syncing.set(key,job)
        }
        await this.syncing.get(key)
      }
      const entry=await this.cached(key)||{items:[]}
      const history=entry.items.some(r=>r.type==='image'&&!r.imageRefs)?await this.cached(scope+'image'):null
      const images=new Map(history?.items.map(r=>[r.id,r]))
      return {items:await this.describe(entry.items.map(r=>images.has(r.id)?{...r,imageRefs:images.get(r.id).imageRefs}:r)),pendingRemovals:Object.values(entry.ops||{}).filter(op=>op.pending&&!op.liked).length,synced:entry.synced||0,bridge:this.bridge.get(scope)}
    })
  }
  // The browser supplies IDs only. Resolve all media and prompts through the signed-in CLI.
  async recover(scope){
    const key=scope+'archive'
    if(this.syncing.has(key))return this.syncing.get(key)
    const task=(async()=>{
      const archive=await this.cached(key)
      if(!archive?.pending?.length)return {added:0,failed:0}
      const known=new Set(archive.items.map(r=>r.id))
      for(const kind of ['image','video'])for(const r of (await this.cached(scope+kind))?.items||[])known.add(r.id)
      const ids=archive.pending.filter(id=>!known.has(id)).slice(0,12)
      const rows=[]
      for(let i=0;i<ids.length;i+=3){
        const batch=await Promise.all(ids.slice(i,i+3).map(async id=>{
          try{
            const job=await this.historyJob(id)
            if(!job||job.status==='deleted'){known.add(id);return}
            if(job?.id===id)return item(job,/\.(mp4|webm|mov)(\?|$)/i.test(job.result_url)?'video':'image')
          }catch{/* Keep failed IDs behind untried jobs. */}
        }))
        rows.push(...batch.filter(Boolean))
      }
      for(const r of rows)known.add(r.id)
      const retry=ids.filter(id=>!known.has(id))
      await this.updateIndex(key,prev=>({
        items:prev.items.concat(rows),
        pending:prev.pending.filter(id=>!known.has(id)&&!retry.includes(id)).concat(retry)
      }))
      return {added:rows.length,failed:retry.length}
    })()
    this.syncing.set(key,task)
    try{return await task}finally{this.syncing.delete(key)}
  }
  async list(type,count,refresh,recover=false){
    return this.scoped(async scope=>{
      const key=scope+type
      const previous=!refresh&&await this.cached(key)
      const entry=await this.history(key,type,count,refresh)
      const recovery=recover?await this.recover(scope):undefined
      const rows=new Map(entry.items.map(r=>[r.id,r]))
      const archive=await this.cached(scope+'archive')
      for(const source of [archive,await this.cached(scope+'likes')]){
        for(const row of source?.items||[])if(row.type===type&&!rows.has(row.id))rows.set(row.id,row)
      }
      const items=[...rows.values()].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt))
      return {cached:entry===previous,items:await this.describe(items),more:entry.more,count:entry.count,
        pending:archive?.pending?.length||0,recovery}
    })
  }
  async describe(rows){
      const byId=new Map(this.queue.jobs.map(j=>[j.id,j.promptId]))
      const local=new Map()
      for(const a of this.store.listAssets()){
        for(const id of [a.hfJobId,byId.get(a.recipeId),...(a.cloudAliases||[])])if(id&&!local.has(id))local.set(id,a)
      }
      return Promise.all(rows.map(async ({url,imageRefs,...row})=>{
        const a=local.get(row.id)
        const saved=!!a&&!!await sizeOf(this.store.resolveMediaPath(a.url))
        const hdPreview=!saved&&row.type==='image'&&trusted(url)
          ? hd(url)
          : undefined
        const reference=jobId.test(row.id)?'/media/hf-job-'+row.id+(row.type==='image'?'.webp':'.mp4'):undefined
        const pins=await Promise.all((imageRefs||[]).map(async(ref,i)=>{
          const source=ref.type==='image_job'&&local.get(ref.id)
          const url=source&&source.type==='image'&&await sizeOf(this.store.resolveMediaPath(source.url))
            ?source.url:'/media/hf-ref-'+row.id+'-'+ref.id+'.webp'
          return {url,label:'参考图 '+(i+1),role:'ref'}
        }))
        return {...row,...(pins.length?{pins}:{}),saved,reference,hdPreview,preview:saved?a.url:row.preview===url&&hdPreview?hd(url,320):row.preview,resolution:row.resolution||a?.resolution}
      }))
  }
  async reference(scope,parent,id){
    if(!jobId.test(parent)||!jobId.test(id))return
    const row=await this.findJob(scope,'image',parent,true)
    return row?.imageRefs?.find(r=>r.id===id&&trusted(r.url))
  }
  async findJob(scope,type,id,requireRefs=false){
    if(!jobId.test(id))return
    for(const kind of [type,'likes','archive']){
      const known=(await this.cached(scope+kind))?.items.find(r=>r.id===id&&r.type===type)
      if(known&&(!requireRefs||known.imageRefs))return known
    }
    // Older canvas references can outlive the recent history window.
    const job=await this.hf.run(['generate','get',id,'--json'])
    if(job?.id!==id||(/\.(mp4|webm|mov)(\?|$)/i.test(job.result_url)?'video':'image')!==type)return
    return item(job,type)
  }
  async localCopy(type,id){
    for(const a of this.store.listAssets()){
      if(a.type===type&&(a.hfJobId===id||a.cloudAliases?.includes(id))&&await sizeOf(this.store.resolveMediaPath(a.url)))return a
    }
  }
  async import(type,id){
    // A refresh may have interrupted the client after the server saved the file.
    // Recover by job ID even when account/workspace lookups are offline.
    if(jobId.test(id)){
      const local=await this.localCopy(type,id)
      if(local){this.touch?.(local);return local}
    }
    return this.scoped(async scope=>{
      const match=r=>r.id===id&&r.type===type
      const row=(await this.cached(scope+type))?.items.find(match)||(await this.cached(scope+'likes'))?.items.find(match)||await this.findJob(scope,type,id)
      if(!row)throw Error('请刷新当前工作区的生成记录后重试')
      const key=scope+type+id
      if(this.pending.has(key))return this.pending.get(key)
      const task=this.save(row).catch(async error=>{
        if(!error.message.startsWith('下载失败'))throw error
        const fresh=await this.history(scope+type,type,24,'expired')
        const updated=fresh.items.find(r=>r.id===id)
        if(!updated||updated.url===row.url)throw error
        return this.save(updated)
      })
      this.pending.set(key,task)
      try{return await task}finally{this.pending.delete(key)}
    })
  }
  async save(row){
    const {store}=this
    const projectId=store.currentProjectId()
    const job=this.queue.jobs.find(j=>j.promptId===row.id)
    const assets=store.listAssets().filter(a=>a.type===row.type)
    const file=a=>store.resolveMediaPath(a.url)
    const meta={hfJobId:row.id,prompt:row.prompt,cloudModel:row.model,cloudAspect:row.aspect,
      duration:row.duration,resolution:row.resolution}
    const attach=(a)=>{
      if(!store.listAssets().includes(a))throw Error('本地素材已移除，请刷新后重试')
      if(!a.hfJobId||a.hfJobId===row.id){
        for(const [k,v] of Object.entries(meta))if(v&&!a[k])a[k]=v
      }else if(!a.cloudAliases?.includes(row.id)){
        a.cloudAliases=[...(a.cloudAliases||[]),row.id]
      }
      store.save()
      return {...a,...meta,prompt:row.prompt||a.prompt,resolution:row.resolution||a.resolution,duration:row.duration||a.duration}
    }
    for(const a of assets){
      if((a.hfJobId===row.id||a.cloudAliases?.includes(row.id)||(job&&job.id===a.recipeId))&&await sizeOf(file(a)))return attach(a)
    }
    const signal=AbortSignal.timeout(300000)
    const response=await this.request(row.url,{signal,redirect:'error'})
    if(response.status!==200){
      await response.body?.cancel().catch(()=>{})
      throw Error('下载失败，请刷新云端记录后重试')
    }
    const bytes=response.headers.has('content-encoding')?0:Number(response.headers.get('content-length'))
    const tag=response.headers.get('etag')?.match(/^"([a-f0-9]{32})"$/i)?.[1].toLowerCase()
    // Reuse the GET headers rather than waiting for a separate CDN round trip.
    const sizes=new Map()
    const candidates=async (list,size)=>{
      const possible=list.filter(a=>a.type===row.type&&(!a.byteSize||a.byteSize===size))
      for(const a of possible)if(!sizes.has(a))sizes.set(a,sizeOf(file(a)))
      const lengths=await Promise.all(possible.map(a=>sizes.get(a)))
      return possible.filter((_,i)=>lengths[i]===size)
    }
    if(bytes&&tag){
      for(const a of await candidates(assets,bytes)){
        if(await matches(file(a),tag)){
          await response.body.cancel().catch(()=>{})
          return attach(a)
        }
      }
    }
    const temp=path.join(store.mediaDir,'hf-'+randomUUID()+'.part')
    try{
      await pipeline(response.body,createWriteStream(temp,{flags:'wx'}),{signal})
      const size=await sizeOf(temp)
      if(!size||(bytes&&size!==bytes))throw Error('文件下载不完整，请重试')
      let ext
      if(row.type==='image'){
        const info=await sharp(temp).metadata()
        ext={jpeg:'jpg',png:'png',webp:'webp',avif:'avif'}[info.format]
        meta.resolution=info.width+'×'+info.height
      }else{
        const fd=await open(temp,'r')
        try{
          const {buffer}=await fd.read(Buffer.alloc(12),0,12,0)
          if(buffer.toString('ascii',4,8)==='ftyp')ext='mp4'
          if(buffer.readUInt32BE(0)===0x1a45dfa3)ext='webm'
        }finally{await fd.close()}
      }
      if(!ext)throw Error('不支持的素材格式')
      // Serialize publication for simultaneous imports of different jobs with identical bytes.
      const digest=await fingerprint(temp)
      const key=row.type+digest
      const previous=this.commits.get(key)
      const commit=(async()=>{
        await previous?.catch(()=>{})
        const old=store.listAssets().find(a=>a.hfJobId===row.id&&a.hfEvicted&&a.type===row.type)
        if(old){
          if(old.hfEvicted!==digest||await sizeOf(file(old)))throw Error('原件不一致，已停止恢复')
          await rename(temp,file(old))
          delete old.hfEvicted
          old.hfLastUsed=Date.now()
          store.save()
          return old
        }
        for(const a of await candidates(store.listAssets(),size)){
          if(digest===await fingerprint(file(a)))return attach(a)
        }
        const target=temp.slice(0,-5)+'.'+ext
        await rename(temp,target)
        if(store.vault)await store.vault.adopt(target)
        return store.addAsset({...meta,hfLastUsed:Date.now(),projectId,type:row.type,source:'higgsfield',byteSize:size,
          name:row.name||'Higgsfield',url:'/media/'+path.basename(target)})
      })()
      this.commits.set(key,commit)
      try{return await commit}finally{if(this.commits.get(key)===commit)this.commits.delete(key)}
    }finally{await unlink(temp).catch(()=>{})}
  }
}

export function installCloudAssets(app,hf,store,queue){
  const cloud=new CloudAssets(hf,store,queue)
  hf.cloudAssets=cloud
  installRetention(app,cloud,async(a,file)=>{
    const job=await hf.run(['generate','get',a.hfJobId,'--json'])
    if(job?.id!==a.hfJobId||job.status!=='completed'||!trusted(job.result_url))return
    const r=await cloud.request(job.result_url,{method:'HEAD',redirect:'error',signal:AbortSignal.timeout(12000)})
    const tag=r.headers.get('etag')?.match(/^"([a-f0-9]{32})"$/i)?.[1].toLowerCase()
    if(!r.ok||!tag||Number(r.headers.get('content-length'))!==a.byteSize)return
    const digest=await fingerprint(file)
    if(await matches(file,tag)&&digest===await fingerprint(file))return digest
  })
  app.get(/^\/media\/hf-ref-([a-f0-9-]{36})-([a-f0-9-]{36})\.webp$/i,async(req,res)=>{
    const [parent,id]=[req.params[0],req.params[1]]
    try{
      const ref=await cloud.scoped(scope=>cloud.reference(scope,parent,id))
      if(!ref)return res.sendStatus(404)
      res.set('Cache-Control','private,max-age=3600')
      res.redirect(302,hd(ref.url,320))
    }catch{res.sendStatus(404)}
  })
  app.get(/^\/media\/hf-job-([a-f0-9-]{36})\.(webp|mp4)$/i,async(req,res)=>{
    const id=req.params[0],type=req.params[1]==='webp'?'image':'video'
    if(!jobId.test(id))return res.sendStatus(404)
    res.set('Cache-Control','private, no-store')
    try{
      const local=await cloud.localCopy(type,id)
      if(local){
        const file=store.resolveMediaPath(local.url)
        if(!req.query.preview)cloud.touch(local)
        if(req.query.original==='1')return res.download(file)
        if(type==='image'&&req.query.preview)return res.redirect(302,'/api/v2/preview?large='+ (req.query.preview==='large'?'1':'0') +'&url='+encodeURIComponent(local.url))
        return res.sendFile(file)
      }
      if(req.query.original==='1'){
        const asset=await cloud.import(type,id)
        return res.download(store.resolveMediaPath(asset.url))
      }
      const row=await cloud.scoped(scope=>cloud.findJob(scope,type,id))
      if(!row)return res.sendStatus(404)
      return res.redirect(302,type==='image'?hd(row.url,req.query.preview==='small'?320:1920):row.url)
    }catch{res.sendStatus(404)}
  })
  app.post('/api/higgsfield/likes',async(req,res)=>{
    if(req.get('X-Hig-Assets')!=='1'||!req.is('application/json'))return res.sendStatus(403)
    if(!['read','set','sync'].includes(req.body?.action))return res.sendStatus(400)
    res.set('Cache-Control','no-store')
    try{res.json(await cloud.likes(req.body))}
    catch{res.status(400).json({error:req.body.action==='set'?'本机喜爱保存失败，请刷新重试':'未能读取项目喜爱，请稍后重试'})}
  })
  app.post('/api/higgsfield/assets',async(req,res)=>{
    if(req.get('X-Hig-Assets')!=='1'||!req.is('application/json'))return res.sendStatus(403)
    if(Array.isArray(req.body?.folderIds)){
      const ids=req.body.folderIds
      if(ids.length>20000||!ids.every(id=>typeof id==='string'&&id.length<=128))return res.sendStatus(400)
      try{return res.json(await cloud.folderItems(ids))}
      catch{return res.status(400).json({error:'无法读取本机分类，请检查工作区'})}
    }
    const {type,id,count=24,refresh}=req.body||{}
    if(!['image','video'].includes(type)||!Number.isInteger(count)||count<1||count>100000)return res.sendStatus(400)
    try{
      res.set('Cache-Control','no-store')
      res.json(id?await cloud.import(type,id):await cloud.list(type,count,refresh===true,req.body.recover===true))
    }catch(e){
      const safe=/^(请刷新|正在切换|本地素材已移除|文件下载不完整|不支持的素材格式|下载失败)/.test(e.message)
      res.status(400).json({error:safe?e.message:id?'导入失败，请刷新后重试或检查网络与磁盘空间':'无法读取生成记录，请检查 Higgsfield 连接与工作区'})
    }
  })
  return cloud
}
