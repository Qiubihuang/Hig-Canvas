import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'

export function syncDownloadedSkills(manager, root) {
  if (!fs.existsSync(root)) return []
  const latest = new Map(), results = []
  for (const entry of fs.readdirSync(root,{withFileTypes:true})) {
    if (!entry.isFile() || !/^LibTV-.+\.json$/i.test(entry.name)) continue
    try {
      const file = path.join(root,entry.name)
      const stat = fs.lstatSync(file)
      if (!stat.isFile() || stat.size > 3000000) throw Error()
      const rows = JSON.parse(fs.readFileSync(file,'utf8'))
      if (!Array.isArray(rows) || rows.length !== 1) throw Error()
      const row = rows[0]
      if (typeof row.name !== 'string' || row.key !== 'libtv-page:'+row.name ||
          !Number.isInteger(row.count) || row.count < 1 || row.count > 100 ||
          row.count !== Object.keys(row.files).length) throw Error()
      if (!latest.has(row.key) || latest.get(row.key).time < stat.mtimeMs)
        latest.set(row.key,{time:stat.mtimeMs,row})
    } catch {
      results.push({name:entry.name,status:'跳过',reason:'导出包格式或附件数量异常'})
    }
  }
  const rows = [...latest.values()].map(item=>item.row)
  for(let i=0;i<rows.length;i+=100) results.push(...syncSkills(manager,rows.slice(i,i+100)))
  return results
}

export function syncSkills(manager,rows){
  if(!Array.isArray(rows)||!rows.length||rows.length>100)throw Error('请选择 1 至 100 项技能')
  const known=manager.listSkills()
  return rows.map(row=>{
    try{
      const {name,key,files,count}=row
      if(typeof key!=='string'||!key.trim()||typeof name!=='string'||!name.trim()||!files||!Object.hasOwn(files,'SKILL.md'))throw Error('缺少来源标识、名称或主文件')
      const entries=Object.entries(files).sort(([a],[b])=>a.localeCompare(b))
      if(entries.some(([k,v])=>!/\.(md|txt)$/i.test(k)||typeof v!=='string'||!v.trim()||/[\r\n]/.test(k)))throw Error('仅支持非空文字文档')
      const title=name.replace(/[\r\n]/g,' ').trim().slice(0,120)
      const hash=createHash('sha256').update(key).digest('hex').slice(0,32)
      const id='local_web_'+hash
      const old=known.find(x=>x.id===id||x.raw?.includes('\nsource_id: '+hash+'\n')||(x.id.startsWith('local_web_')&&x.name===title+' · LibTV'&&x.body?.trim()===files['SKILL.md'].trim()))
      if(count>entries.length||old?.raw?.match(/\nfile_count: (\d+)/)?.[1]>entries.length)throw Error('附件不全，保留原版本')
      const body=[files['SKILL.md'],...entries.filter(([k])=>k!=='SKILL.md').map(([k,v])=>'## '+k+'\n'+v)].join('\n\n')
      if(body.length>500000)throw Error('技能超过 50 万字符')
      const desc=String(row.description||'网页技能').replace(/[\r\n]/g,' ').slice(0,240)
      const content=['---','name: '+title,'description: '+desc,'source_id: '+hash,'file_count: '+entries.length,'---',body].join('\n')
      const filename=old?.filename||id+'.md'
      if(!/^local_web_[\w-]+\.md$/.test(filename))throw Error('名称冲突')
      const full=path.join(manager.skillsDir,filename)
      if(fs.existsSync(full)&&fs.readFileSync(full,'utf8')===content)return {name:title,status:'未变化'}
      const saved=manager.saveSkillFile({filename,content})
      known.unshift({...saved,raw:content})
      return {name:title,status:old?'已更新':'已新增',files:entries.length}
    }catch(e){return {name:row?.name||'未命名',status:'跳过',reason:e.message}}
  })
}

// Only read regular text files under the desktop application's skills directory.
export function syncDesktopSkills(manager, root) {
  if (!root || !fs.existsSync(root)) return []
  if (!fs.lstatSync(root).isDirectory()) throw Error('技能目录不可用')
  const results=[]
  for (const dir of fs.readdirSync(root,{withFileTypes:true})) {
    if (!dir.isDirectory() || dir.name.startsWith('.')) continue
    const files=Object.create(null)
    let bytes=0
    function collect(folder,prefix='',depth=0) {
      if(depth>8) throw Error('目录层级过多')
      for(const entry of fs.readdirSync(folder,{withFileTypes:true})) {
        if(entry.name.startsWith('.') || entry.name==='node_modules') continue
        const file=path.join(folder,entry.name)
        if(entry.isSymbolicLink()) throw Error('包含链接，未导入')
        if(entry.isDirectory()) collect(file,prefix+entry.name+'/',depth+1)
        else if(entry.isFile() && /\.(md|txt)$/i.test(entry.name)){
          bytes+=fs.statSync(file).size
          if(bytes>2000000) throw Error('文字文件过大')
          const text=new TextDecoder('utf-8',{fatal:true}).decode(fs.readFileSync(file))
          files[!prefix && /^skill\.md$/i.test(entry.name)?'SKILL.md':prefix+entry.name]=text
        }
      }
    }
    try {
      collect(path.join(root,dir.name))
      const main=files['SKILL.md']
      if(!main) throw Error('缺少 SKILL.md')
      const meta=main.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1]||''
      const field=k=>meta.match(new RegExp('^'+k+':[ \\t]*(.+)$','m'))?.[1].trim().replace(/^["']|["']$/g,'')
      results.push(...syncSkills(manager,[{key:'libtv-desktop:'+dir.name,name:field('name')||dir.name,description:field('description')||'LibTV 桌面端',files}]))
    } catch(e) {results.push({name:dir.name,status:'跳过',reason:e.message})}
  }
  return results
}

export function syncAgentCache(manager,root){
  const dir=path.join(root,'versions')
  if(!fs.existsSync(dir))return []
  const latest=new Map(), results=[]
  for(const f of fs.readdirSync(dir,{withFileTypes:true})){
    if(!f.isFile()||!f.name.endsWith('.json'))continue
    try{
      const doc=JSON.parse(fs.readFileSync(path.join(dir,f.name),'utf8'))
      if(doc.namespace!=='libtv-user-generated'||doc.detail?.version?.status!=='published')continue
      const {version,manifest}=doc.detail
      if(!version.skill_id||manifest.namespace!==doc.namespace||manifest.skill_key!==doc.skill_key)throw Error()
      const old=latest.get(version.skill_id)
      if(!old||version.version.localeCompare(old.version.version,'en',{numeric:true})>0)latest.set(version.skill_id,doc.detail)
    }catch{results.push({name:f.name,status:'跳过',reason:'清单异常'})}
  }
  for(const [id,{version,manifest}] of latest){
    try{
      const files=Object.create(null)
      let total=0
      for(const {path:name,sha256:hash,size_bytes:size} of manifest.compiled_files){
        if(!/^[a-f0-9]{64}$/.test(hash)||!/\.(md|txt)$/i.test(name)||Object.hasOwn(files,name))throw Error()
        const file=path.join(root,'blobs','sha256',hash.slice(0,2),hash)
        const stat=fs.lstatSync(file)
        total+=stat.size
        if(!stat.isFile()||stat.size!==size||total>2000000)throw Error()
        const data=fs.readFileSync(file)
        if(createHash('sha256').update(data).digest('hex')!==hash)throw Error()
        files[name]=new TextDecoder('utf-8',{fatal:true}).decode(data)
      }
      const meta=files['SKILL.md'].split(/\r?\n---/)[0]
      const name=meta.match(/^title:[ \t]*(.+)$/m)?.[1]||manifest.skill_key
      const description='LibTV 编译版 '+version.version+' · '+(meta.match(/^description:[ \t]*(.+)$/m)?.[1]||name)
      results.push(...syncSkills(manager,[{name,description,key:'libtv-agent:'+id,files,count:manifest.compiled_files.length}]))
    }catch{results.push({name:manifest.skill_key,status:'跳过',reason:'缓存不完整、校验失败或附件格式不支持'})}
  }
  return results
}
