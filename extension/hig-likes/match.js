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
  // The asset feed uses an unlabelled outline button on hover and a separate
  // filled heart badge at rest. Fail closed if either icon changes.
  function feedHeart(icon){
    const path=icon?.querySelector('path')
    const d=path?.getAttribute('d')||''
    if(!path||icon.getAttribute('viewBox')!=='0 0 24 24')return null
    if(d.startsWith('M12.367 21.404C21.0867 16.5047')&&(icon.classList.contains('text-icon-brand-secondary')||icon.parentElement?.matches('button.button-tertiary')&&getComputedStyle(path).fill!=='none'))return true
    if(d.startsWith('M12 5.57193C18.3331 -0.86765')&&icon.parentElement?.matches('button.button-tertiary')&&getComputedStyle(path).fill==='none')return false
    return null
  }
  function state(button){
    const label=['aria-label','title','data-tooltip','data-testid'].map(a=>button.getAttribute(a)||'').join(' ').trim().toLowerCase()
    const icon=button.querySelector('svg')
    const feed=feedHeart(icon)
    if(feed!==null){
      const pressed=button.getAttribute('aria-pressed')??button.getAttribute('data-liked')
      return pressed==='true'?true:feed
    }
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
    const cards=new Map(),ambiguous=new Set(),visible=new Map()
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
      const cell=media.closest('[class*="group/feed-cell"]')
      if(cell&&cell.querySelectorAll('img,video').length===1){
        if([...cell.querySelectorAll('svg.text-icon-brand-secondary')].some(svg=>feedHeart(svg)===true)){
          cards.set(id,{id,liked:true,media})
        }
        const rect=media.getBoundingClientRect()
        const x=rect.left+rect.width/2,y=rect.top+rect.height/2
        if(x>=0&&x<innerWidth&&y>=0&&y<innerHeight&&cell.contains(document.elementFromPoint(x,y)))
          visible.set(id,{cell,x,y})
      }
      if(collection&&(media.matches('img[alt="image generation"],img[alt="video generation"],video'))){
        cards.set(id,{id,liked:true,media})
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
        if(!candidates.length){if(parent===cell)break;continue}
        if(candidates.length!==1||cards.get(id)?.button&&cards.get(id).liked!==candidates[0].liked)ambiguous.add(id)
        else cards.set(id,candidates[0])
        break
      }
    }
    for(const id of ambiguous){cards.delete(id);visible.delete(id)}
    for(const [id,c] of cards)if(c.button)visible.delete(id)
    return {recognized,cards,total,uuid,visible}
  }
  return {page,job,state,scan,feedHeart}
})()
if(typeof module!=='undefined')module.exports=HigMatch
