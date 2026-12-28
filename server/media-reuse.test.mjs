import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,rm,readdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {MediaReuse,importOnce} from './src/mediaReuse.js'

async function fixture(t){
  const dir=await mkdtemp(path.join(tmpdir(),'hig-reuse-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const assets=[]
  return {dataDir:dir,mediaDir:dir,db:{assets},listAssets:()=>[...assets],
    addAsset:a=>{assets.push(a);return a},resolveMediaPath:name=>path.join(dir,name)}
}
test('concurrent local imports, renamed files and historical assets',async t=>{
  const store=await fixture(t)
  async function add(url,bytes){
    const file=store.resolveMediaPath(url)
    await writeFile(file,bytes)
    return importOnce(store,{path:file,size:bytes.length},{url,type:'image'})
  }
  const [one,two]=await Promise.all([add('a.png','abc'),add('b.png','abc')])
  assert.equal(one.url,two.url)
  delete one.byteSize
  assert.equal((await add('rename.png','abc')).url,one.url)
  assert.notEqual((await add('changed.png','abd')).url,one.url)
  assert.equal((await readdir(store.dataDir)).length,2)
})
test('cost and create share a persistent ID; isolate identities and retry only explicit rejection',async t=>{
  const store=await fixture(t)
  const file=store.resolveMediaPath('a.png'),copy=store.resolveMediaPath('b.png')
  await Promise.all([file,copy].map(f=>writeFile(f,'same bytes')))
  let uploads=0,calls=0,workspace='one',email='first',failure=''
  const hf={store,run:async args=>{
    if(args[0]==='workspace')return [{id:workspace,is_selected:true}]
    if(args[0]==='account')return {email}
    if(args[0]==='upload'){uploads++;return {id:randomUUID()}}
    calls++
    if(failure){const msg=failure;failure='';throw Error(msg)}
    return args.at(-1)
  }}
  let reuse=new MediaReuse(hf)
  const run=(verb='create',f=file)=>reuse.run(['generate',verb,'model','--json','--prompt','--image-references','--image-references',f])
  const [a,b]=await Promise.all([run('cost'),run('create',copy)])
  assert.equal(a,b)
  assert.notEqual(a,file)
  reuse=new MediaReuse(hf)
  assert.equal(await run(),a)
  assert.equal(uploads,1)
  workspace='two';reuse.reset()
  assert.notEqual(await run(),a)
  email='second';reuse.reset()
  assert.notEqual(await run(),a)
  assert.equal(uploads,3)
  failure='UPLOAD_NOT_FOUND'
  const fresh=await run()
  assert.equal(uploads,4)
  assert.equal(await run(),fresh)
  const before=calls
  failure='timeout'
  await assert.rejects(run(),/timeout/)
  assert.equal(calls,before+1)
  assert.equal(uploads,4)
})
