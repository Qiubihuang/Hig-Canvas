import {randomUUID} from 'node:crypto'
import path from 'node:path'
import {writeFile} from 'node:fs/promises'
import sharp from 'sharp'
import {prepare} from './chatImage.js'

const jobs=new Map()
function imageLink(value){
  if(typeof value!=='string'||value.length>8192)return
  try{
    const url=new URL(value)
    if(url.protocol==='https:'&&url.hostname.endsWith('.byteimg.com')&&!url.username&&!url.password&&!url.port)return url.href
  }catch{}
}
const failures=new Map([
  ['safety','豆包 · 图片生成失败，触发内容安全限制'],
  ['declined','豆包 · 无法按当前要求生成图片'],
  ['generationFailed','豆包 · 图片生成失败']
])
const stages=new Map([
  ...['streamFetch','streamXHR','streamGenerating','streamReady','streamFailure','streamImage','streamDone','resourceImage','resourceDone'].map(name=>[name,null]),
  ['loaded',null],['submitted',null],['prompt',null],['backgroundFrame',null],
  ['reuse',[22,'引用云端图']],['attach',[22,'添加参考图']],
  ['reply',[55,'已回复，等待出图']],['generating',[62,'正在生成图片']],['cardReady',[68,'加载预览']],
  ['finished',[75,'已完成图片生成']],['link',null],['preview',[72,'预览']],
  ['full',[82,'生成完成，正在取原图']],['exportClicked',null],['exportReady',null],['download',null]
])
export function cancelDoubao(id){
  jobs.get(id)?.abort.abort(Error('豆包任务已停止'))
}

export async function runDoubao(id,spec,bridge,store,progress=()=>{}){
  const abort=new AbortController()
  const collectOnly=spec.doubaoCollectOnly===true
  const start=Date.now(),timings={}
  const mark=stage=>{timings[stage]??=Date.now()-start}
  const job={abort,client:spec.doubaoClient,token:randomUUID(),store,progress,sent:collectOnly,mark,timings,level:0}
  progress(12,collectOnly?'豆包 · 检查最近回复':'豆包 · 准备发送',timings)
  jobs.set(id,job)
  const timer=setTimeout(()=>abort.abort(Error('等待豆包回传超时，请检查豆包标签页')),900000)
  let connectTimer
  try{
    const refs=[]
    const urls=new Set([spec.firstFrameUrl,...(spec.refImageUrls||[]),spec.lastFrameUrl].filter(Boolean))
    const [single]=urls
    const referenceUrl=!collectOnly&&urls.size===1&&/^\/media\/doubao-[\w-]+\.png$/.test(single)
      ?imageLink(store.listAssets?.().find(a=>a.url===single)?.doubaoImageUrl):undefined
    if(referenceUrl)job.localRef=async()=> {
      const bytes=await prepare(single,bridge,null,abort.signal)
      if(bytes.length>40000000)throw Error('豆包参考图过大')
      return bytes.toString('base64')
    }
    for(const url of collectOnly||referenceUrl?[]:urls){
      abort.signal.throwIfAborted()
      const bytes=await prepare(url,bridge,null,abort.signal)
      refs.push(bytes.toString('base64'))
      if(refs.reduce((n,v)=>n+v.length,0)>40000000)throw Error('豆包参考图过大，请减少图片数量')
    }
    abort.signal.throwIfAborted()
    const aspect=spec.aspect&&!/^auto$/i.test(spec.aspect)?'，画面比例 '+spec.aspect:''
    const hint=spec.hfOptions?.followWeb===true?'':'请使用 Seedream 5.5 '
    job.data={prompt:'生成图片：'+hint+'仅生成一张图片'+aspect+'。\n'+spec.prompt,refs,collectOnly,referenceUrl}
    return await new Promise((resolve,reject)=>{
      connectTimer=setTimeout(()=>{
        if(!job.claimed)abort.abort(Error('豆包扩展未连接，请刷新画布并检查绑定'))
      },12000)
      job.resolve=resolve
      abort.signal.addEventListener('abort',()=>reject(abort.signal.reason),{once:true})
    })
  }finally{clearTimeout(timer);clearTimeout(connectTimer);jobs.delete(id)}
}

export async function exchange({op,client,token,image,stage,hidden,fallback=false,sourceUrl,canReuse,reply}){
  const job=[...jobs.values()].find(j=>j.client===client&&j.data&&!j.abort.signal.aborted)
  if(op==='poll'){
    // The chat tab alone can establish that an image is ready. Never infer it
    // from time since submission, an empty reply or an unresponsive renderer.
    if(!job||job.claimed)return {}
    job.claimed=true
    return {token:job.token}
  }
  if(!job||!job.claimed||job.token!==token)throw Error('任务已结束，请回画布查看')
  if(op==='region'){job.abort.abort(Error('豆包网页提示当前地区不可用，未发送生成请求'));return {}}
  if(op==='read'){
    if(job.localRef&&canReuse!==true&&!job.sent)return {...job.data,referenceUrl:undefined,refs:[await job.localRef()],sent:false}
    return {...job.data,sent:!!job.sent}
  }
  if(op==='localRef'&&job.localRef&&!job.sent)return {ref:await job.localRef()}
  if(op==='stage'){
    if(stages.has(stage)&&job.timings[stage]==null){
      if(job.sent&&!job.manual&&['preview','finished','full'].includes(stage)){
        job.previewUrl??=imageLink(sourceUrl)
      }
      job.mark(stage)
      if(typeof hidden==='boolean')job.timings[stage+'Hidden']=hidden
      const state=stages.get(stage)
      if(state&&!job.manual&&!job.busy&&state[0]>job.level){
        job.level=state[0]
        job.progress(job.level,'豆包 · '+state[1])
      }
    }
    return {ok:true}
  }
  if(op==='reserve'){
    if(job.sent)throw Error('已请求发送，不会重复提交')
    job.sent=true
    job.mark('reserve')
    job.progress(35,'豆包 · 等待回复…')
    return {ok:true}
  }
  if(op==='manual'){
    job.manual=true
    job.progress(50,job.sent?'豆包 · 请到网页确认并回传':'豆包 · 未发送，请检查豆包草稿')
    return {ok:true}
  }
  if(op==='fail'){
    if(failures.has(stage)){
      if(!job.sent||job.busy)throw Error('当前任务未发送或正在保存')
      job.mark(stage)
      const detail=typeof reply==='string'?reply.replace(/\s+/g,' ').trim().slice(0,500):''
      job.abort.abort(Error(detail?'豆包 · 未出图\n'+detail:failures.get(stage)))
      return {ok:true}
    }
    job.abort.abort(Error('豆包对话不可用，请检查绑定、登录和网页输入框，再重新生成'))
    return {}
  }
  if(op==='cancel'){job.abort.abort(Error('已关闭豆包任务'));return {}}
  if(op!=='result'||typeof image!=='string'||image.length>44000000||job.busy)throw Error('图片无效、过大或正在保存')
  job.busy=true
  job.mark('received')
  job.progress(90,'豆包 · 正在保存图片')
  try{
    const bytes=Buffer.from(image,'base64')
    if(bytes.length>32000000)throw Error('图片超过 32 MB')
    const input=sharp(bytes,{limitInputPixels:40000000,failOn:'error'})
    const meta=await input.metadata()
    if(!['png','jpeg','webp','avif','heif'].includes(meta.format))throw Error('请使用 PNG、JPEG 或 WebP')
    const original=meta.format==='png'&&!meta.pages&&(!meta.orientation||meta.orientation===1)
    const filename='doubao-'+randomUUID()+'.png'
    const fullPath=path.join(job.store.mediaDir,filename)
    let {width,height}=meta
    if(original){
      // Validate the image without re-encoding the export or dropping its provenance metadata.
      await input.resize(1,1,{fit:'fill'}).toBuffer()
      job.abort.signal.throwIfAborted()
      await writeFile(fullPath,bytes,{flag:'wx'})
    }else{
      const output=await input.rotate().png().toFile(fullPath)
      width=output.width
      height=output.height
    }
    job.mark('saved')
    job.abort.signal.throwIfAborted()
    job.resolve({doubaoImageUrl:imageLink(sourceUrl),previewOnly:fallback===true,files:[{itemType:'output',mediaType:'image',url:'/media/'+filename,fullPath,width,height}]})
    return {ok:true}
  }catch(e){job.busy=false;throw e}
}

export function doubaoPreview(id){
  const job=jobs.get(id)
  if(job&&!job.abort.signal.aborted)return job.previewUrl
}
export function registerDoubao(app,express,active){
  app.get('/api/doubao/preview/:id',(req,res)=>{
    const url=doubaoPreview(req.params.id)
    res.set('Cache-Control','private, no-store')
    if(!url)return res.sendStatus(404)
    res.redirect(url)
  })
  app.post('/api/doubao/bridge',(req,res,next)=>{
    if(req.get('host')!=='127.0.0.1:3196'||req.get('origin')!=='chrome-extension://mkplfnegdjhdjmiikhdapigdccihjcdc'||req.get('X-Hig-Bridge')!=='1'||!req.is('application/json'))return res.sendStatus(403)
    next()
  },express.json({limit:'45mb'}),async(req,res)=>{
    try{
      const result=await exchange(req.body)
      if(req.body.op==='poll')result.active=active(req.body.client)
      res.json(result)
    }catch(e){res.status(400).json({error:e.message})}
  })
}
