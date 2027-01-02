import {ZipReader,BlobReader,BlobWriter} from '@zip.js/zip.js'
import {convert,kindOf,matchFiles,batchKey,digest} from './jimeng-map.js'
const $=id=>document.getElementById(id)
const say=s=>$('status').textContent=s
let data,nodes=[],files=[],matches=[]
function check(){
  const picked=new Set(matches.filter(Boolean))
  $('count').textContent='已匹配 '+picked.size+' / '+nodes.length+' 个素材 · 同一文件只能使用一次'
  $('submit').disabled=!nodes.length||picked.size!==nodes.length
  $('draft').disabled=!nodes.length
}
function bind(id,fn,event='click'){
  $(id).addEventListener(event,async()=>{
    say('')
    try{await fn()}catch(e){say(e.message)}
  })
}
function render(){
  matches=matchFiles(nodes,files)
  $('rows').replaceChildren()
  nodes.forEach((n,i)=>{
    const row=document.createElement('label'),select=document.createElement('select')
    row.className='row'
    row.append(n.folder+' · '+n.title,select)
    select.add(new Option('选择对应文件',''))
    files.forEach((f,j)=>{if(f.kind===n.kind)select.add(new Option(f.label,j,false,matches[i]===f))})
    select.onchange=()=>{matches[i]=files[select.value];check()}
    $('rows').append(row)
  })
  check()
}
function load(raw){
  nodes=[];data=null;render()
  $('save').disabled=true
  $('summary').textContent='等待读取画布'
  const d=JSON.parse(raw)
  nodes=convert(d);data=d
  $('save').disabled=false
  $('summary').textContent=d.source.projectId+' · '+nodes.length+' 个素材 · '+d.edges.length+' 条连线 · '+d.objects.filter(o=>o.kind==='group').length+' 个组'
  render()
}
bind('read',async()=>{
  const mime='web application/vnd.dreamina.octo-canvas+json'
  for(const item of await navigator.clipboard.read()){
    if(item.types.includes(mime))return load(await (await item.getType(mime)).text())
  }
  throw Error('未找到即梦数据，请框选后用即梦右键菜单复制')
})
bind('json',async()=>load(await $('json').files[0].text()),'change')
bind('parse',()=>load($('paste').value))
bind('save',()=>{
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}))
  a.download='jimeng-'+data.source.projectId+'.json'
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
})
bind('files',async()=>{
  files=[];render()
  const entries=[]
  function add(label,size,read){
    const name=label.split(/[\\/]/).pop(),kind=kindOf(name)
    if(!kind||name.startsWith('._'))return
    if(size>1024**3||entries.length>=500)throw Error('最多 500 个文件，单个不超过 1 GB')
    entries.push({name,label,kind,read})
  }
  for(const f of $('files').files){
    if(/\.zip$/i.test(f.name)){
      const zip=new ZipReader(new BlobReader(f))
      for(const e of await zip.getEntries()){
        if(!e.directory)add(e.filename,e.uncompressedSize,()=>e.getData(new BlobWriter(),{checkSignature:true}))
      }
      $('name').value=f.name.slice(0,-4).slice(0,80)
    }else add(f.name,f.size,()=>f)
  }
  files=entries;render()
},'change')
async function mcp(name,args){
  const r=await fetch('/api/mcp/endpoint',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})})
  const msg=await r.json()
  if(msg.error)throw Error(msg.error.message)
  return JSON.parse(msg.result.content[0].text)
}
async function archive(draft){
  const projectName=$('name').value.trim()
  if(!projectName)throw Error('请填写项目名称')
  document.querySelector('main').inert=true
  try{
    const projectKey='jimeng-'+data.source.projectId
    const projects=(await mcp('hig_list_productions',{})).filter(p=>p.projectKey===projectKey)
    if(projects.length>1)throw Error('存在同标识的项目副本，请先核对项目')
    const assets=[],hashes=[]
    for(const [i,n] of nodes.entries()){
      const {kind,resource,prompt,...a}=n
      if(draft){
        a.text=['待补媒体 · '+kind,a.description,prompt].filter(Boolean).join('\n\n')
      }else{
        const f=matches[i]
        say('正在保存 '+(i+1)+' / '+nodes.length+' · '+n.title)
        const body=new FormData()
        body.append('projectName',projectName)
        const blob=await f.read()
        hashes.push(await digest(await blob.arrayBuffer()))
        body.append('file',blob,f.name)
        const r=await fetch('/api/upload',{method:'POST',body})
        const {asset,meta,error}=await r.json()
        if(!r.ok||!asset?.url?.startsWith('/media/'))throw Error(error||'上传失败 '+f.name)
        a.versions=[{path:asset.url,tool:'即梦画布',prompt:prompt||undefined,
          resolution:meta?.width&&meta.height?meta.width+'×'+meta.height:undefined,duration:meta?.duration||undefined}]
      }
      assets.push(a)
    }
    const batchId=await batchKey(nodes,hashes)
    const result=await mcp('hig_archive_project',{projectKey,projectId:projects[0]?.projectId,projectName,batchId,
      canvasName:draft?'即梦 · 结构草稿（待补媒体）':'即梦 · 原画布',assets})
    const [p]=await mcp('hig_list_productions',{projectId:result.projectId})
    const page=p.canvases.find(c=>c.id===result.canvasId)
    if(page?.assets.length!==nodes.length||page.assets.some(a=>a.versionCount!==(draft?0:1)||a.inputs.length!==nodes.find(n=>n.key===a.key)?.inputs.length))throw Error('写入后核对异常，请检查项目')
    say((result.duplicate?'已存在，未重复导入':'已保存')+' · '+p.projectName+' · '+page.name+'\n'+page.assets.length+' 个节点，'+data.edges.length+' 条连线')
  }finally{document.querySelector('main').inert=false}
}
bind('submit',()=>archive(false))
bind('draft',()=>archive(true))
