import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile,unlink,readdir} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import sharp from 'sharp'
import {CloudAssets} from './src/cloudAssets.js'
import {Higgsfield} from './src/higgsfield.js'

test('cloud nodes pass job IDs for cost and creation without downloading or uploading',async t=>{
  const s=await fixture(t)
  const id='12345678-1234-1234-1234-123456789abc'
  s.rows[0].id=id
  const [row]=(await s.list()).items
  const hf=new Higgsfield(s.cloud.store)
  hf.catalog=[{kind:'image',id:'nano_banana_2'}]
  hf.cloudAssets=s.cloud
  hf.mediaReuse.scope=async()=>s.id
  hf.schema=async()=>({params:[{name:'image_references'},{name:'prompt'}]})
  const calls=[]
  hf.run=async args=>{calls.push(args);return {credits:2}}
  const spec={kind:'image',modelPreset:'nano_banana_2',prompt:'test',refImageUrls:[row.reference]}
  await hf.estimate(spec)
  await hf.mediaReuse.run(await hf.parameters(hf.compile(spec).prompt))
  assert.deepEqual(calls.map(a=>a.slice(0,2)),[['generate','cost'],['generate','create']])
  for(const args of calls)assert.equal(args[args.indexOf('--image-references')+1],id)
  const refs=['11111111-1234-1234-1234-123456789abc','22222222-1234-1234-1234-123456789abc']
  s.rows[0].params.medias=refs.map((id,i)=>({role:'image',data:{id,type:i?'media_input':'image_job',url:'https://test.cloudfront.net/'+id+'.png'}}))
  const [parent]=(await s.cloud.list('image',24,true)).items
  assert.equal(parent.pins.length,2)
  spec.refImageUrls=parent.pins.map(p=>p.url)
  await hf.estimate(spec)
  assert.deepEqual(calls.at(-1).filter((_,i,a)=>a[i-1]==='--image-references'),refs)
  s.id='another'
  await assert.rejects(hf.estimate(spec),/工作区/)
  assert.equal(s.downloads,0)
  assert.equal(calls.length,3)
})

async function fixture(t,type='image'){
  const dir=await mkdtemp(path.join(os.tmpdir(),'cloud-assets-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const bytes=type==='image'?await sharp({create:{width:3,height:2,channels:3,background:'red'}}).png().toBuffer():Buffer.from('0000ftypisom')
  const job={id:'job1',job_type:'model',status:'completed',result_url:'https://test.cloudfront.net/a',params:{prompt:'镜头向上',duration:5,aspect_ratio:'3:2'}}
  const s={lists:0,id:'account1',rows:[job],assets:[],downloads:0,reads:0,
    tag:'"'+createHash('md5').update(bytes).digest('hex')+'"',bytes,dir}
  const hf={mediaReuse:{active:0,scope:()=>s.id},run:async args=>{
    assert.deepEqual(args.slice(0,3),['generate','list','--'+type])
    s.lists++
    return s.rows
  }}
  const store={mediaDir:dir,listAssets:()=>s.assets,resolveMediaPath:u=>path.join(dir,path.basename(u)),
    currentProjectId:()=> 'project',save(){},addAsset(a){s.assets.push(a);return a}}
  s.cloud=new CloudAssets(hf,store,{jobs:[]},async(url,opts)=>{
    assert.equal(url,job.result_url)
    if(opts.method==='HEAD'){s.reads++;return new Response(null,{headers:{etag:s.tag,'content-length':String(bytes.length)}})}
    s.downloads++
    const response=new Response(s.invalid?'bad':bytes,{headers:{etag:s.tag,'content-length':String(bytes.length)}})
    s.response=response
    return response
  })
  s.list=()=>s.cloud.list(type,24)
  s.import=(id='job1')=>s.cloud.import(type,id)
  return s
}

test('HD preview wraps the original, preserves the thumbnail and never imports a node asset',async t=>{
  const s=await fixture(t)
  s.rows[0].min_result_url='https://test.cloudfront.net/thumb.webp'
  const [row]=(await s.list()).items
  assert.equal(row.preview,s.rows[0].min_result_url)
  assert.equal(row.hdPreview,'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Ftest.cloudfront.net%2Fa&w=1920&q=85')
  assert.equal(s.downloads,0)
  assert.equal(s.assets.length,0)
})
for(const type of ['image','video'])test(type+' offline copy survives restart without network or account lookup',async t=>{
  const s=await fixture(t,type)
  const id='12345678-1234-1234-1234-123456789abc'
  s.rows[0].id=id
  await s.list()
  const saved=await s.import(id)
  const offline=new CloudAssets({},s.cloud.store,{jobs:[]},()=>assert.fail('offline'))
  assert.equal((await offline.import(type,id)).url,saved.url)
  assert.equal(s.downloads,1)
})
for(const type of ['image','video'])test(type+' imports retain prompt, coalesce requests, reuse and recover missing files',async t=>{
  const s=await fixture(t,type)
  assert.equal((await s.list()).items[0].saved,false)
  const [a,b]=await Promise.all([s.import(),s.import()])
  assert.equal(a.url,b.url)
  assert.equal(a.prompt,'镜头向上')
  assert.equal(a.type,type)
  assert.equal(a.cloudModel,'model')
  assert.equal((await s.list()).items[0].saved,true)
  assert.equal((await s.list()).items[0].hdPreview,undefined)
  await s.import()
  assert.equal(s.downloads,1)
  assert.equal(s.reads,0)
  await unlink(path.join(s.dir,path.basename(a.url)))
  assert.equal((await s.list()).items[0].saved,false)
  const replacement=await s.import()
  assert.notEqual(replacement.url,a.url)
  assert.equal(s.downloads,2)
})
test('renamed local upload matches GET headers and cancels the body before saving',async t=>{
  const s=await fixture(t)
  await writeFile(path.join(s.dir,'old.png'),s.bytes)
  s.assets.push({url:'/media/old.png',type:'image'})
  await s.list()
  assert.equal((await s.import()).url,'/media/old.png')
  assert.equal(s.downloads,1)
  assert.equal(s.response.bodyUsed,true)
  assert.deepEqual(await readdir(s.dir),['old.png'])
  assert.equal(s.assets[0].prompt,'镜头向上')
})
test('multipart ETag falls back to content and handles identical jobs',async t=>{
  const s=await fixture(t)
  s.tag='"multipart-2"'
  s.rows.push({...s.rows[0],id:'other'})
  await s.list()
  const [a,b]=await Promise.all([s.import(),s.import('other')])
  assert.equal(a.url,b.url)
  assert.equal(s.assets.length,1)
  assert.equal((await s.list()).items.filter(x=>x.saved).length,2)
})
test('rejects foreign URLs, expired workspace selection and incomplete downloads',async t=>{
  const s=await fixture(t)
  s.rows.push({...s.rows[0],result_url:'https://localhost/a',id:'bad'})
  assert.equal((await s.list()).items.length,1)
  await assert.rejects(s.import('bad'))
  s.id='account2'
  await assert.rejects(s.import())
  assert.equal(s.downloads,0)
  await s.list()
  s.invalid=true
  await assert.rejects(s.import())
  assert.deepEqual(await readdir(s.dir),[])
  assert.equal(s.assets.length,0)
})

test('history survives service restarts and concurrent readers share one query',async t=>{
  const s=await fixture(t)
  const {hf,store,queue}=s.cloud
  store.dataDir=s.dir
  const initial=await Promise.all([s.list(),s.list(),s.list()])
  assert.ok(initial.every(r=>!r.cached))
  assert.equal(s.lists,1)
  s.cloud=new CloudAssets(hf,store,queue)
  assert.equal((await s.list()).cached,true)
  assert.equal((await s.list()).items[0].id,'job1')
  assert.equal(s.lists,1)
  assert.equal((await s.cloud.list('image',24,true)).cached,false)
  assert.equal(s.lists,2)
  s.id='account2'
  s.rows=[]
  assert.deepEqual((await s.list()).items,[])
  assert.equal(s.lists,3)
  s.id='account1'
  assert.equal((await s.list()).items.length,1)
  assert.equal(s.lists,3)
})

test('a refresh only fetches the latest window, preserving older cached jobs',async t=>{
  const s=await fixture(t)
  const calls=[]
  let jobs=Array.from({length:55},(_,i)=>({...s.rows[0],id:'j'+i}))
  s.cloud.hf.run=async args=>{
    const size=Number(args[4])
    calls.push(size)
    return jobs.slice(0,size)
  }
  await s.cloud.list('image',48)
  jobs.unshift({...jobs[0],id:'new'})
  const result=await s.cloud.list('image',48,true)
  assert.deepEqual(calls,[48,24])
  assert.deepEqual(result.items.map(r=>r.id),jobs.slice(0,48).map(r=>r.id))
  jobs=jobs.map(r=>({...r,id:'next-'+r.id}))
  await s.cloud.list('image',48,true)
  assert.deepEqual(calls,[48,24,24,48])
})

test('local likes persist independently of project likes and stay scoped to the workspace',async t=>{
  const s=await fixture(t)
  const {hf,store,queue}=s.cloud
  const dataDir=await mkdtemp(path.join(os.tmpdir(),'hig-likes-'))
  t.after(()=>rm(dataDir,{recursive:true,force:true}))
  store.dataDir=dataDir
  await s.list()
  const toggle=liked=>s.cloud.likes({action:'set',id:'job1',type:'image',liked})
  const read=()=>s.cloud.likes({action:'read'})
  await toggle(true)
  s.cloud=new CloudAssets(hf,store,queue)
  assert.equal((await read()).items[0].local,true)
  assert.equal(s.downloads,0)
  s.id='workspace2'
  assert.equal((await read()).items.length,0)
  s.id='account1'
  const remote={type:'job',item_id:'job1',is_favourite:true,output_kind:'image'}
  hf.run=async args=>{
    if(args[1]==='list')return {items:[{id:'project'}]}
    assert.ok(args.includes('--only-liked'))
    if(!args.includes('--cursor'))return {items:[],has_more:true,cursor:'next'}
    return {items:[remote]}
  }
  const result=await s.cloud.likes({action:'sync'})
  assert.equal(result.items.length,1)
  assert.equal(result.items[0].remote,true)
  await toggle(false)
  assert.equal((await read()).items.length,0)
  assert.equal((await s.cloud.likes({action:'sync'})).items.length,0)
  hf.run=async()=>{throw Error('offline')}
  await assert.rejects(s.cloud.likes({action:'sync'}))
  assert.equal((await read()).items.length,0)
  hf.run=async()=>({items:[]})
  assert.deepEqual((await s.cloud.likes({action:'sync'})).items,[])
})
test('project likes outside recent history resolve by job id and remain importable',async t=>{
  const s=await fixture(t)
  s.cloud.store.dataDir=s.dir
  s.cloud.hf.run=async args=>{
    if(args[1]==='list')return {items:[{id:'project'}]}
    if(args[1]==='assets')return {items:[{type:'job',item_id:'previous',output_kind:'image'}]}
    assert.deepEqual(args,['generate','get','previous','--json'])
    return {...s.rows[0],id:'previous'}
  }
  const result=await s.cloud.likes({action:'sync'})
  assert.equal(result.items[0].prompt,'镜头向上')
  assert.equal((await s.import('previous')).hfJobId,'previous')
})

test('browser heart readback survives empty project scans, auto is opt in and never replays a confirmed like',async t=>{
  const s=await fixture(t)
  s.cloud.store.dataDir=s.dir
  const id='12345678-1234-1234-1234-123456789abc'
  s.rows[0].id=id
  await s.list()
  const read=()=>s.cloud.likes({action:'read'})
  const observe=(liked,auto=false)=>s.cloud.observe({records:[{id,liked}],auto})
  await observe(true)
  s.cloud.hf.run=async()=>({items:[]})
  await s.cloud.likes({action:'sync'})
  assert.equal((await read()).items[0].webLiked,true)
  await observe(false)
  assert.equal((await read()).items.length,0)
  await s.cloud.likes({action:'set',type:'image',id,liked:true})
  assert.deepEqual((await observe(false)).apply,[])
  assert.deepEqual((await s.cloud.observe({records:[],visible:[id]})).reveal,[])
  assert.deepEqual((await s.cloud.observe({records:[],auto:true,visible:[id]})).reveal,[id])
  assert.deepEqual((await s.cloud.observe({records:[],auto:true,visible:[id],collection:true})).reveal,[])
  assert.deepEqual((await s.cloud.observe({records:[],auto:true,visible:[id]})).apply,[])
  assert.deepEqual((await observe(false,true)).apply,[id])
  assert.deepEqual((await observe(true,true)).apply,[])
  assert.deepEqual((await observe(false,true)).apply,[])
  assert.equal((await read()).items[0].local,true)
})
test('match personal pages only and recognize a wrapped preview URL',async()=>{
  const {default:m}=await import('../extension/hig-likes/match.js')
  const id='12345678-1234-1234-1234-123456789abc'
  assert.ok(m.page('/zh/asset/favorite'))
  assert.ok(m.page('/zh/ai/image'))
  assert.equal(m.page('/community'),false)
  assert.equal(m.job('/_next/image?url='+encodeURIComponent('https://example.com/hf_'+id+'.jpg')),id)
  assert.equal(m.job('/a/'+id+'/'+id.replace('1','0')),null)
})
test('asset feed reads the pink badge and only recognizes the exact outline control',async t=>{
  const {default:m}=await import('../extension/hig-likes/match.js')
  globalThis.getComputedStyle=()=>({fill:'none'})
  t.after(()=>{delete globalThis.getComputedStyle})
  const icon=(d,filled=false,button=true)=>({
    querySelector:()=>({getAttribute:()=>d}),getAttribute:()=> '0 0 24 24',
    classList:{contains:()=>filled},parentElement:{matches:()=>button}
  })
  assert.equal(m.feedHeart(icon('M12.367 21.404C21.0867 16.5047',true)),true)
  assert.equal(m.feedHeart(icon('M12 5.57193C18.3331 -0.86765')),false)
  assert.equal(m.feedHeart(icon('M12 5.57193C18.3331 -0.86765',false,false)),null)
  assert.equal(m.feedHeart(icon('M20.25 14.75V19.25')),null)
})
test('latest manual heart wins across tabs, stale scans, offline replay and restart',async t=>{
  const s=await fixture(t)
  const {hf,store,queue}=s.cloud
  store.dataDir=s.dir
  const id='12345678-1234-1234-1234-123456789abc'
  s.rows[0].id=id
  await s.list()
  const start=Date.now()-10000
  const set=(liked,n)=>s.cloud.likes({action:'set',id,type:'image',liked,at:start+n})
  const read=()=>s.cloud.likes({action:'read'})
  const site=(liked,n)=>s.cloud.observe({records:[],manual:[{id,liked,at:start+n}]})
  const scan=(liked,extra={})=>s.cloud.observe({auto:true,records:[{id,liked,control:true}],...extra})
  await set(true,1)
  assert.equal((await scan(false)).actions[0].liked,true)
  await scan(true)
  await site(false,2)
  s.cloud=new CloudAssets(hf,store,queue)
  for(let i=0;i<20;i++)assert.deepEqual((await scan(i%2===0)).actions,[])
  assert.equal((await read()).items.length,0)
  await site(true,3)
  assert.equal((await read()).items.length,1)
  assert.equal((await set(false,5)).pendingRemovals,1)
  assert.equal((await site(true,4)).ack.length,1)
  await scan(false,{observedAt:start+3})
  assert.deepEqual((await scan(true,{auto:false})).actions,[])
  assert.equal((await scan(true)).actions[0].liked,false)
  await scan(false)
  assert.equal((await read()).pendingRemovals,0)
  await set(true,7)
  await site(false,6)
  assert.equal((await read()).items[0].pending,true)
  await site(false,9)
  assert.equal((await set(true,8)).liked,false)
  assert.deepEqual((await scan(false)).actions,[])
})
test('extension keeps offline clicks, deduplicates tabs and honors read-only mode',async()=>{
  const {runInNewContext}=await import('node:vm')
  const {readFile}=await import('node:fs/promises')
  const id='12345678-1234-1234-1234-123456789abc'
  let listener,online=false,at=3
  const data={}
  const local={get:async defaults=>structuredClone({...defaults,...data}),set:async value=>Object.assign(data,structuredClone(value))}
  const chrome={storage:{local},runtime:{id:'ext',onMessage:{addListener:fn=>{listener=fn}}}}
  const fetch=async(_,options)=>{
    if(!online)throw Error('offline')
    const {manual}=JSON.parse(options.body)
    return {ok:true,json:async()=>({ack:manual,actions:[{id,at,liked:false}]})}
  }
  runInNewContext(await readFile(new URL('../extension/hig-likes/worker.js',import.meta.url),'utf8'),
    {chrome,URL,fetch,AbortSignal,HigMatch:{page:()=>true},importScripts:()=>{}})
  const send=manual=>new Promise(resolve=>listener({records:manual?[]:[{id,liked:true,control:true}],manual},
    {id:'ext',frameId:0,url:'https://higgsfield.ai/asset/all'},resolve))
  await Promise.all([send({id,at:1,liked:true}),send({id,at:2,liked:false})])
  assert.equal(data.outbox[id].liked,false)
  online=true
  const results=await Promise.all([send(),send()])
  assert.equal(Object.keys(data.outbox).length,0)
  assert.equal(results.filter(r=>r.action).length,1)
  at=4
  data.auto=false
  assert.ok(!(await send()).action)
  data.auto=true
  assert.equal((await send()).action.at,4)
})

test('history caps generate list at 100 and caches older project jobs across refresh',async t=>{
  const s=await fixture(t)
  const jobs=Array.from({length:100},(_,i)=>({...s.rows[0],id:'j'+i}))
  let reads=0
  s.cloud.hf.run=async args=>{
    if(args[0]==='generate'&&args[1]==='list'){
      assert.ok(Number(args[4])<=100)
      return jobs.slice(0,Number(args[4]))
    }
    if(args[0]==='generate'){reads++;return {...jobs[0],id:args[2]}}
    if(args[1]==='list')return {items:[{id:'project'}]}
    const next=args.includes('--cursor')
    return {items:[{type:'job',status:'completed',output_kind:'image',item_id:next?'older':'j0'}],has_more:!next,cursor:'next'}
  }
  await s.cloud.list('image',96)
  assert.equal((await s.cloud.list('image',120)).count,100)
  const page=await s.cloud.list('image',124)
  assert.equal(page.items.length,101)
  assert.equal(page.more,false)
  jobs.unshift({...jobs[0],id:'latest'})
  assert.equal((await s.cloud.list('image',24,true)).items.length,102)
  assert.equal((await s.list()).items.at(-1).id,'older')
  assert.equal(reads,1)
})

test('website history backfill persists across restart without duplicating jobs or downloading originals',async t=>{
  const s=await fixture(t)
  s.cloud.store.dataDir=s.cloud.store.mediaDir
  await s.list()
  const id='12345678-1234-1234-1234-123456789abc'
  await s.cloud.observe({records:[],historyIds:[id,id,'bad']})
  let calls=0
  s.cloud.hf.run=async args=>{
    calls++
    assert.deepEqual(args,['generate','get',id,'--json'])
    return {...s.rows[0],id}
  }
  const result=await s.cloud.list('image',24,false,true)
  assert.equal(result.recovery.added,1)
  assert.equal(result.pending,0)
  s.cloud.cache.clear()
  await s.cloud.observe({records:[],visible:[id]})
  assert.equal((await s.cloud.list('image',24,false,true)).items.length,2)
  assert.equal(calls,1)
  assert.equal(s.downloads,0)
})

test('cached Hig originals never become uploads on lookup failure or expired reference',async t=>{
  const s=await fixture(t)
  const hf=new Higgsfield(s.cloud.store)
  hf.cloudAssets=s.cloud
  hf.mediaReuse.scope=async()=>s.id
  const id='12345678-1234-1234-1234-123456789abc'
  s.assets.push({url:'/media/local.png',type:'image',hfJobId:id})
  await writeFile(s.cloud.store.resolveMediaPath('/media/local.png'),'local')
  const args=['generate','create','model','--json','--image-references',hf.media('/media/local.png')]
  const calls=[]
  hf.run=async a=>{calls.push(a);throw Error('reference id expired')}
  s.cloud.findJob=async()=>{throw Error('timeout')}
  await assert.rejects(hf.mediaReuse.run(args),/未上传/)
  assert.equal(calls.length,0)
  s.cloud.findJob=async()=>({id})
  await assert.rejects(hf.mediaReuse.run(args),/expired/)
  assert.deepEqual(calls,[args.slice(0,-1).concat(id)])
})

test('deleted website jobs leave the queue, transient failures retry, folders read cached media only',async t=>{
  const s=await fixture(t)
  s.cloud.store.dataDir=s.cloud.store.mediaDir
  await s.list()
  const ids=[1,2,3].map(i=>i+'2345678-1234-1234-1234-123456789abc')
  await s.cloud.observe({records:[],historyIds:ids})
  s.cloud.hf.run=async args=>{
    if(args[2]===ids[0])throw Error('404 Job not found')
    if(args[2]===ids[1])throw Error('timeout')
    return {...s.rows[0],id:ids[2]}
  }
  const result=await s.cloud.list('image',24,false,true)
  assert.equal(result.pending,1)
  assert.deepEqual(result.recovery,{added:1,failed:1})
  assert.deepEqual((await s.cloud.folderItems(ids)).map(r=>r.id),[ids[2]])
  assert.equal(s.downloads,0)
})
