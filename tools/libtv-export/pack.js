(async () => {
  if(location.origin!=='https://www.libtv.com'||globalThis.higPacking)return
  globalThis.higPacking=true
  const visible=e=>e.getClientRects().length && getComputedStyle(e).visibility==='visible'
  const label=e=>e.innerText?.trim()||''
  const find=(root,re)=>Array.from(root.querySelectorAll('button,span,div,p,a,li,[role=option],[role=menuitem]'))
    .filter(e=>e.childElementCount<6 && visible(e) && re.test(label(e)))
    .filter((e,_,all)=>!all.some(x=>x!==e&&e.contains(x)))
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  async function wait(fn,message){
    for(let i=0;i<45;i++){
      const value=fn()
      if(value)return value
      await pause(120)
    }
    throw Error(message)
  }
  const file=/^[^\n]{1,180}\.(md|txt)$/i
  try{
    const countEl=find(document,/^\d+\s*个文件$/).at(-1)
    if(!countEl)throw Error('请打开技能详情，确认页面显示文件数量。')
    const count=parseInt(label(countEl))
    let header=countEl.parentElement
    while(header && !find(header,file).length)header=header.parentElement
    if(!header||!count||count>100)throw Error('未识别文件选择器。')
    let panel=header.closest('dialog,[role=dialog]')||header.parentElement
    while(panel && !panel.querySelector('h1,h2,h3') && !/添加技能|已添加/.test(label(panel)))panel=panel.parentElement
    if(!panel||panel===document.body)throw Error('无法定位技能详情。')
    const name=prompt('确认技能名称，打包有权保存的文字文件',label(panel.querySelector('h1,h2,h3')||panel).split('\n')[0].slice(0,120))?.trim()
    if(!name)return
    const current=()=>find(header,file)[0]
    const menu=async()=>{
      const options=()=>find(document,file).filter(e=>e!==current() && !e.closest('pre,code,article'))
      if(!options().length)current().click()
      return wait(()=>{const a=options();return a.length===count&&a},'菜单文件数不匹配，请关闭下拉菜单后重试。')
    }
    const names=count===1?[label(current())]:(await menu()).map(label)
    if(!names.includes('SKILL.md')||new Set(names).size!==count)throw Error('缺少 SKILL.md 或有重名文件。')
    const files=Object.create(null)
    for(const filename of names){
      if(count>1){
        const option=(await menu()).find(e=>label(e)===filename)
        if(!option)throw Error('文件列表已变化。')
        option.click()
        await wait(()=>current()&&label(current())===filename,'切换文件失败。')
        await pause(450)
      }
      const source=find(panel,/^源码$/)[0]
      if(source)source.click()
      const read=()=>{
        const nodes=Array.from(panel.querySelectorAll('pre,textarea,[role=textbox]')).filter(visible)
        if(nodes.length!==1)return ''
        return (nodes[0].value||nodes[0].innerText||'').trim()
      }
      files[filename]=await wait(()=>{const text=read();return text&&!Object.values(files).includes(text)&&text},'未能确认独立源码，请切换到源码视图再试。')
      await pause(350)
      if(read()!==files[filename])throw Error('文件仍在加载，请稍后重试。')
    }
    const data=[{name,key:'libtv-page:'+name,count,files}]
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
    const link=document.createElement('a')
    link.href=url
    link.download='LibTV-'+name.replace(/[\\/:*?"<>|]/g,'_')+'.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(url),30000)
  }catch(e){alert('未导出 · '+e.message)}
  finally{globalThis.higPacking=false}
})()
