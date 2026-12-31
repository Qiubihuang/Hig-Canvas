// Operate only on individual media cards in personal history.
const HigMatch=(()=>{
  const ids=/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/ig
  const page=path=>/^\/(?:[a-z]{2}(?:-[a-z]+)?\/)?(?:ai\/(?:image|video)|asset(?:s)?(?:\/(?:all|images?|videos?|favorites?|favourites?|liked))?)\/?$/i.test(path)
  function job(url){
    try{
      let path=url
      for(let i=0;i<3&&path.includes('%');i++){
        try{path=decodeURIComponent(path)}catch{break}
      }
      const list=[...new Set(path.match(ids)||[])]
      return list.length===1?list[0].toLowerCase():null
    }catch{return null}
  }
  function state(button){
    const label=['aria-label','title','data-tooltip','data-testid'].map(a=>button.getAttribute(a)||'').join(' ').trim().toLowerCase()
    const icon=button.querySelector('svg')
    const heart=icon&&/heart|favou?rite|like-icon/i.test(icon.getAttribute('class')+' '+icon.getAttribute('data-icon')+' '+(icon.querySelector('use')?.getAttribute('href')||''))
    if(!heart&&!/(?:\b(?:unlike|like|liked|favou?rite|heart)\b|喜欢|喜爱|收藏|点赞)/i.test(label))return null
    if(/dislike|分享|复制|share|filter|筛选|同款|similar|feedback/.test(label))return null
    const pressed=button.getAttribute('aria-pressed')??button.getAttribute('data-liked')
    if(pressed==='true'||pressed==='false')return pressed==='true'
    if(/unlike|remove from favou?rites?|unfavou?rite|取消|已喜欢|已喜爱|已收藏|移出收藏/.test(label))return true
    if(/^(?:add to favou?rites?|like|添加到收藏|加入收藏|点赞)$/.test(label))return false
    const toggle=button.getAttribute('data-state')
    if(toggle==='on'||toggle==='off')return toggle==='on'
    // A filled heart is useful for readback. Never infer an unliked state from color alone.
    if(heart&&icon){
      const shape=icon.querySelector('path')||icon
      const fill=getComputedStyle(shape).fill
      if(fill&&fill!=='none'&&fill!=='transparent'&&!fill.endsWith(', 0)'))return true
    }
    return null
  }
  function mediaId(el){
    for(const src of [el.currentSrc,el.src,el.poster,el.getAttribute('data-src'),el.getAttribute('srcset')]){
      if(!src)continue
      const id=job(src)
      if(id)return id
    }
    const ref=el.closest('[data-job-id],[data-generation-id]')
    if(ref)return job(ref.dataset.jobId||ref.dataset.generationId||'')
    return null
  }
  function scan(){
    const cards=new Map(),ambiguous=new Set()
    let recognized=0,total=0,uuid=0
    const collection=/\/asset\/favou?rites?\/?$/i.test(location.pathname)
    for(const media of document.querySelectorAll('img,video')){
      if(media.matches('img[alt="image generation"],img[alt="video generation"],video')){
        total++
        if((media.currentSrc||media.src||'').match(ids))uuid++
      }
      const id=mediaId(media)
      if(!id||!media.getClientRects().length)continue
      recognized++
      if(collection&&(media.matches('img[alt="image generation"],img[alt="video generation"],video'))){
        cards.set(id,{id,liked:true,media})
        continue
      }
      let parent=media.parentElement
      for(let i=0;i<7&&parent&&parent!==document.body;i++,parent=parent.parentElement){
        if(parent.querySelectorAll('img,video').length>5||
           [...parent.querySelectorAll('img,video')].some(el=>mediaId(el)&&mediaId(el)!==id))break
        const candidates=[]
        for(const b of parent.querySelectorAll('button,[role="button"]')){
          if(b.disabled||b.getAttribute('aria-disabled')==='true')continue
          const liked=state(b)
          if(liked!==null)candidates.push({id,liked,button:b,media})
        }
        if(!candidates.length)continue
        if(candidates.length!==1||cards.has(id)&&cards.get(id).liked!==candidates[0].liked)ambiguous.add(id)
        else cards.set(id,candidates[0])
        break
      }
    }
    for(const id of ambiguous)cards.delete(id)
    return {recognized,cards,total,uuid}
  }
  return {page,job,state,scan}
})()
if(typeof module!=='undefined')module.exports=HigMatch
