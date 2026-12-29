import fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { randomUUID } from 'node:crypto'

const files = JSON.parse(await fs.readFile(new URL('./direction.json', import.meta.url),'utf8'))
const base = 'https://libtv-res.liblib.art/upload-images/3fdf06a4c10a4f96b98f779e197578c8/'
const alternate = 'https://liblibai-online.liblib.cloud/img/0b6514acff4449b9bd1f55d0d234fafa/'
const resize = '?x-oss-process=image/resize,w_480,m_lfit/format,webp/quality,Q_80/ignore-error,1'

// Only accept combinations from the fixed camera controls.
const bodies='sony_venice arri_alexa_35 arri_alexa_65 red_v_raptor panavision_dxl2 arricam_lt arriflex_435 imax_keighley imax_film_camera'.split(' ')
const lenses='zeiss_ultra_prime cooke_sf_18x canon_k35 cooke_s4 cooke_speed_panchro arri_signature_prime helios panavision_c_series panavision_primo hawk_class_x'.split(' ')
for(const body of bodies)for(const lens of lenses)for(const mm of [8,14,24,35,50,75,125])for(const f of ['1_4','4','11']){
  const key=[body,lens,mm+'mm','f',f].join('_')
  files['view-'+key+'.webp']=key+'.png'
}

function previewUrl(name,id) {
  const cdn='https://libtv-res.liblib.art/'
  if(name==='view.webp'||name.startsWith('view-')) return cdn+'camera_v2/'+id+'?x-oss-process=image/resize,m_fill,w_750,h_422/format,webp/ignore-error,1'
  if(name.startsWith('icon')) return cdn+'upload-images/9702388b5296438c859f26580b00d146/'+id
  if(name.startsWith('camera')) return cdn+'upload-images/70a305c50c704a778db114468830617b/'+id+'?x-oss-process=image/resize,w_180,m_lfit/format,webp/ignore-error,1'
  return (id.length===69?alternate:base)+id+(id.endsWith('.png')?resize:'')
}

export function directionMedia(root) {
  const cache = path.join(root,'server/data/direction-cache')
  const pending = new Map(), retry = new Map()
  const exists = p => fs.stat(p).then(s=>s.isFile() && s.size>0,()=>false)
  async function ensure(dest, build) {
    if(await exists(dest)) return dest
    if(pending.has(dest)) return pending.get(dest)
    if(retry.get(dest)>Date.now()) throw Error('backoff')
    const task = (async()=>{
      const temp = dest+'.'+randomUUID()
      try {
        await fs.mkdir(cache,{recursive:true})
        await build(temp)
        await fs.rename(temp,dest)
        retry.delete(dest)
        return dest
      } catch(err) {
        retry.set(dest,Date.now()+30000)
        await fs.unlink(temp).catch(()=>{})
        throw err
      } finally { pending.delete(dest) }
    })()
    pending.set(dest,task)
    return task
  }
  return async (req,res,next)=>{
    const name=req.params.file
    const original=name.replace(/^still-/,'')
    if((name!==original&&!/^still-(style|rhythm)/.test(name))||!Object.hasOwn(files,original)) return next()
    const id=files[original]
    const local=path.join(root,'web/public/direction',name)
    if(await exists(local)) return res.sendFile(local)
    try {
      const key=id.split('.')[0]
      const url=previewUrl(original,id)
      const ext=original.endsWith('.png')?'png':'webp'
      const full=await ensure(path.join(cache,key+'.'+ext),async tmp=>{
        const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(25000)})
        if(!response.ok) throw Error(String(response.status))
        const chunks=[]
        let total=0
        for await(const chunk of response.body){
          total+=chunk.length
          if(total>16*1024*1024) throw Error('oversize')
          chunks.push(chunk)
        }
        const data=Buffer.concat(chunks)
        const meta=await sharp(data).metadata()
        if(meta.format!==ext||(ext==='webp'&&data.readUInt32LE(4)+8!==total)) throw Error('invalid preview')
        await fs.writeFile(tmp,data)
      })
      const file=name===original?full:await ensure(path.join(cache,'still-'+key+'.webp'),
        async tmp=>sharp(await fs.readFile(full),{pages:1}).webp().toFile(tmp))
      return res.sendFile(file,{maxAge:'1d'})
    } catch {
      res.set('Cache-Control','no-store')
      if(name.startsWith('view-'))return res.sendStatus(502)
      return next()
    }
  }
}
