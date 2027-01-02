import {RevealFile} from '../RevealFile'
import React, { useEffect, useRef, useState } from 'react';
import {AudioLines,Upload,Scissors,Download,Loader2,Mic,Music,Volume2,AudioWaveform,Zap,ChevronDown,Film} from 'lucide-react';
import type { AudioNodeState, CanvasNode } from '../../types/canvas';
import { useStudioStore } from '../../store/studioStore';
import { api } from '../../services/api';

const presets:Record<string,Record<string,string>>={
  音效:{
    脚步声:'一人穿皮鞋从远处走近，木地板轻微回响，最后停下。',
    开门声:'金属门把转动，锁舌弹开，厚木门缓缓推开，带短促吱呀声。',
    雨声:'细雨轻敲玻璃，远处有雨水落在树叶上的沙沙声，平稳无雷声。',
    风声:'微风吹动树冠，由弱渐强再消散，空间开阔。',
    键盘敲击:'近距离机械键盘连续打字，节奏有停顿，最后按下回车。'
  },
  音乐配乐:{
    温暖钢琴:'慢速钢琴，柔和弦乐铺底，安静温暖，尾音自然消散。',
    电影悬疑:'低音弦乐持续脉冲，稀疏的打击乐逐渐逼近，结尾突然停顿。',
    科技发布:'明亮合成器琶音，干净电子鼓，稳定律动，层次渐进。',
    轻快日常:'木吉他轻扫弦，清脆手鼓，轻盈跳跃，短句自然循环。'
  },
  音色:{
    温柔叙事:'中低音区，声音温暖柔和，语速舒缓，句末轻收。',
    纪录片:'低沉醇厚，吐字清晰，沉稳克制，段落间自然停顿。',
    活力广告:'明亮清脆，节奏轻快，带笑意，关键词略加重音。',
    自然对话:'口语化，语调松弛，停顿自然，避免播音腔。'
  }
}

interface Props {
  node: CanvasNode;
  x:number;y:number;bottom:number;
}

/**
 * UI-Decoupled Audio Node Panel (`音频`)
 * Extracts native 32kHz stereo audio from MiniMax H3 videos, uploads external voiceover/BGM/SFX,
 * renders real FFmpeg waveform peaks, and trims/adjusts gain cleanly.
 */
import {useStageBounds} from '../production/stageBounds'
export const AudioPanel: React.FC<Props> = ({ node,x,y,bottom }) => {
  const bounds=useStageBounds(s=>s.area)
  const nodes = useStudioStore((s) => s.nodes);
  const edges = useStudioStore((s) => s.edges);
  const assets = useStudioStore((s) => s.assets);
  const updateNode = useStudioStore((s) => s.updateNode);
  const refreshAssets = useStudioStore((s) => s.refreshAssets);
  const pushToast = useStudioStore((s) => s.pushToast);

  const initial: AudioNodeState = node.audioData || {
    url: '',
    name: '未加载音轨',
    duration: 0,
    sampleRate: 32000,
    channels: 2,
    peaks: [],
    trimStart: 0,
    trimEnd: 0,
    volumeDb: 0,
  };

  const upstreamText = edges
    .filter((e) => e.targetId === node.id)
    .map((e) => nodes.find((n) => n.id === e.sourceId))
    .find((n) => n && n.kind === 'text' && n.text?.trim())?.text;

  const [trim,setTrim]=useState(initial);
  useEffect(()=>setTrim(initial),[initial.url]);
  const state=trim;
  const [busy, setBusy] = useState(false);
  const [ttsText, setTtsText] = useState(node.speech?.text ?? (upstreamText || node.prompt || assets.find(a=>a.url===initial.url&&initial.url)?.prompt || ''));
  const [ttsVoice, setTtsVoice] = useState(node.speech?.voice||'zh-CN-YunxiNeural');
  const [ttsRate, setTtsRate] = useState(node.speech?.rate||'+0%');
  const [ttsPitch, setTtsPitch] = useState(node.speech?.pitch||'+0Hz');
  const [ttsFx, setTtsFx] = useState<'none' | 'cinema_warm' | 'broadcast' | 'hall_reverb'> (node.speech?.fx||'cinema_warm');
  const [ttsVoices, setTtsVoices] = useState<Array<{ id: string; label: string; lang: string }>>([
    { id: 'zh-CN-YunxiNeural', label: '云希 · 影视旁白男声', lang: 'zh-CN' },
    { id: 'zh-CN-XiaoxiaoNeural', label: '晓晓 · 温暖叙事女声', lang: 'zh-CN' },
    { id: 'zh-CN-YunjianNeural', label: '云健 · 预告片沉稳男声', lang: 'zh-CN' },
    { id: 'zh-CN-XiaoyiNeural', label: '晓伊 · 灵动解说女声', lang: 'zh-CN' },
  ]);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api
      .getTtsVoices()
      .then((res) => {
        if (res.voices?.length) setTtsVoices(res.voices);
      })
      .catch(() => {});
  }, []);

  const [seed,setSeed]=useState(node.speech?.seed??(initial.sourceLabel?.includes('Seed Audio')||localStorage.getItem('hig.speechModel')==='seed'))
  const draft=node.soundDraft??{mode:'配音旁白',texts:{} as Record<string,string>,voice:'Grady',line:'清晨的第一束光，落在安静的街道上。'}
  const [mode,setMode]=useState(draft.mode)
  const extra=Object.prototype.hasOwnProperty.call(presets,mode)
  const useHig=extra||seed
  const value=extra?draft.texts[mode]||'':ttsText
  const tone=mode==='音色'?{voice:draft.voice,style:value}:undefined
  const prompt=tone?draft.line.trim():mode==='音效'?'生成环境音效，无旁白、无音乐。'+value.trim():mode==='音乐配乐'?'生成原创纯器乐配乐，无人声、无旁白。'+value.trim():value.trim()
  function patch(p:Partial<typeof draft>){updateNode(node.id,{soundDraft:{...draft,...p}})}
  function change(next:string){if(busy)return;open('');setMode(next);if(next==='配音旁白'||Object.prototype.hasOwnProperty.call(presets,next))patch({mode:next})}
  function write(text:string){if(extra)patch({texts:{...draft.texts,[mode]:text}});else{setTtsText(text);save({text})}}
  const [menu,open]=useState('')
  const [retry,recheck]=useState(0)
  const [estimate,setEstimate]=useState<{key:string;credits?:number;error?:string}>()
  const needsQuote=useHig&&(extra||mode==='配音旁白')&&!!value.trim()&&!!prompt
  const quoteKey=needsQuote?JSON.stringify([mode,prompt,tone,retry]):''
  const current=quoteKey&&estimate?.key===quoteKey?estimate:undefined
  const price=current?.credits
  // Seed cost samples increase in 15-character steps. Only Hig can confirm a quote.
  const approx=needsQuote?Number((Math.ceil(Array.from(prompt).length/15)*0.07955).toFixed(2)):0
  const label=current?.error?'重试':price!=null?String(price):needsQuote?'≈'+approx:'生成'
  const hint=current?.error||(!needsQuote?'生成音频':price==null?'按文本长度估算，正在获取 Hig 报价':'预计 '+price+' 积分，点击生成')
  useEffect(()=>{
    if(!quoteKey)return
    let active=true
    const timer=setTimeout(async()=>{
      try{
        const {credits}=await api.quoteSeedSpeech(prompt,tone)
        if(!Number.isFinite(credits)||credits<0)throw Error('未取得有效报价')
        if(active)setEstimate({key:quoteKey,credits})
      }catch(err){
        if(active)setEstimate({key:quoteKey,error:(err as Error).message||'查价失败'})
      }
    },500)
    return ()=>{active=false;clearTimeout(timer)}
  },[quoteKey])
  const save=(patch:Partial<NonNullable<CanvasNode['speech']>>)=>{updateNode(node.id,{speech:{text:ttsText,seed,voice:ttsVoice,rate:ttsRate,pitch:ttsPitch,fx:ttsFx,...patch}})}
  const handleGenerateTts = async () => {
    if(busy)return
    if(useHig&&price===undefined){
      if(current?.error)recheck(n=>n+1)
      return
    }
    if (!value.trim()||!prompt) {
      pushToast('请先输入旁白或对白文本', 'info');
      return;
    }
    setBusy(true);
    try {
      const res = await api.generateTts({
        tone,provider:useHig?'seed':undefined,
        text: prompt,
        voice: ttsVoice,
        rate: ttsRate,
        pitch: ttsPitch,
        fx: ttsFx,
        name: `${mode} · ${value.trim().slice(0, 14)}`,
      });
      commit({
        url: res.asset.url,
        name: res.asset.name,
        duration: res.meta.duration || 0,
        sampleRate: 32000,
        channels: 2,
        peaks: res.peaks || [],
        trimStart: 0,
        trimEnd: Number((res.meta.duration || 0).toFixed(2)),
        volumeDb: 0,
        sourceLabel: `TTS (${res.provider})`,
      });
      await refreshAssets();
      pushToast(`音频生成完成 (${res.meta.duration?.toFixed(1) || 0}s · ${res.provider})`, 'success');
    } catch (err) {
      pushToast(`音频生成失败: ${(err as Error).message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const commit = (next: AudioNodeState) => {

    updateNode(node.id, { audioData: next,mediaUrl:next.url,duration:next.duration });
  };

  const videoSources = [
    ...nodes.filter((n) => n.kind === 'video' && n.mediaUrl).map((n) => ({ label: `画布 · ${n.title}`, url: n.mediaUrl! })),
    ...assets.filter((a) => a.type === 'video').map((a) => ({ label: `历史 · ${a.name}`, url: a.url })),
  ];

  const handleExtractFromVideo = async (videoUrl: string, label: string) => {
    setBusy(true);
    try {
      const res = await api.extractAudio32k(videoUrl, `32kHz原生音轨 · ${label}`);
      commit({
        url: res.asset.url,
        name: res.asset.name,
        duration: res.meta.duration || 0,
        sampleRate: res.meta.audioSampleRate || 32000,
        channels: res.meta.audioChannels || 2,
        peaks: res.peaks,
        trimStart: 0,
        trimEnd: Number((res.meta.duration || 0).toFixed(2)),
        volumeDb: 0,
        sourceLabel: label,
      });
      await refreshAssets();
      pushToast('已成功提取 MiniMax H3 原生 32kHz 立体声音轨', 'success');
    } catch (err) {
      pushToast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const res = await api.uploadFile(file);
      commit({
        url: res.asset.url,
        name: file.name,
        duration: res.asset.duration || 0,
        sampleRate: 32000,
        channels: 2,
        peaks: res.peaks || [],
        trimStart: 0,
        trimEnd: Number((res.asset.duration || 0).toFixed(2)),
        volumeDb: 0,
      });
      await refreshAssets();
      pushToast(`已上传音频「${file.name}」`, 'success');
    } catch (err) {
      pushToast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
    e.target.value = '';
  };

  const handleApplyTrim = async () => {
    if (!state.url) return;
    setBusy(true);
    try {
      const res = await api.trimAudio(state.url, state.trimStart, state.trimEnd, state.volumeDb, `${state.name}_trimmed`);
      commit({
        ...state,
        url: res.asset.url,
        duration: res.meta.duration,
        peaks: res.peaks,
        trimStart: 0,
        trimEnd: Number(res.meta.duration.toFixed(2)),
        volumeDb: 0,
      });
      await refreshAssets();
      pushToast(`音频裁剪与增益已应用 (${res.meta.duration.toFixed(2)}s)`, 'success');
    } catch (err) {
      pushToast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  function picker(label:string,value:string,options:string[][],apply:(v:string)=>void){
    return <div className={label?'relative flex-1 min-w-0':'relative'}>
      <button disabled={busy} className={label?'w-full rounded-2xl bg-white/10 hover:bg-white/15 text-left px-3 py-2':'flex items-center gap-2 hover:text-white'} onClick={()=>open(menu===label+'!'?'':label+'!')}>
        {label?<small className="block text-white/50">{label}</small>:<AudioLines size={16}/>}
        <span className="block truncate">{options.find(o=>o[0]===value)?.[1]||value}</span>{!label&&<ChevronDown size={13}/>}
      </button>
      {menu===label+'!'&&<div className="absolute bottom-full left-0 z-10 mb-1 max-h-56 overflow-auto rounded-2xl border border-white/10 bg-[#232323] p-1 shadow-xl">
        {options.map(([key,title])=><button key={key} className={'block w-full whitespace-nowrap rounded-xl px-3 py-2 text-left hover:bg-white/10 '+(key===value?'bg-white/10 text-white':'text-zinc-400')} onClick={()=>{apply(key);open('')}}>{title}</button>)}
      </div>}
    </div>
  }
  const width=bounds?Math.min(748,bounds.right-bounds.left):748
  const pos=bounds?{width,left:Math.max(bounds.left,Math.min(x-width/2,bounds.right-width))}:
    {left:'clamp(8px, '+x+'px - min(374px, 50% - 8px), max(8px, 100% - 756px))',width:'min(748px, 100% - 16px)'}
  return <>
    {initial.url&&<div style={{left:x,top:y-74}} className="absolute z-[39] flex -translate-x-1/2 items-center gap-4 whitespace-nowrap rounded-2xl border border-white/10 bg-[#232323] px-4 py-2 text-xs" onMouseDown={e=>e.stopPropagation()}>
      <button className="flex items-center gap-2" onClick={()=>change('截取')}><Scissors size={15}/>截取</button>
      <button onClick={()=>change('配音旁白')}>配音旁白</button>
      <RevealFile url={initial.url} size={15}/>
      <a href={initial.url} download={initial.name} title="下载音频"><Download size={15}/></a>
    </div>}
    <div data-history-node={node.id} style={{...pos,top:bottom+18}} className="absolute z-[39] flex items-start gap-1 text-[13px] text-zinc-100" onMouseDown={e=>{e.stopPropagation();if(!(e.target as Element).closest('button'))open('')}} onDoubleClick={e=>e.stopPropagation()}>
      <input ref={fileRef} type="file" hidden accept="audio/*" onChange={handleUpload}/>
      <div className="grid shrink-0 gap-1 rounded-[22px] bg-[#242424] p-2">
        {['配音旁白','音乐配乐','音效','音色','视频提取','截取'].map((name,i)=>{
          const Icon=[Mic,Music,Volume2,AudioWaveform,Film,Scissors][i]
          return <button disabled={busy||name==='截取'&&!initial.url} key={name} onClick={()=>{change(name);open('')}} className={'flex items-center gap-2 rounded-full px-3 py-3 disabled:opacity-30 hover:bg-white/10 '+(mode===name?'bg-white/15':'text-zinc-400')}><Icon size={14}/>{name}</button>
        })}
      </div>
      <div className="min-w-0 flex-1 space-y-2 rounded-[22px] bg-[#242424] p-2 shadow-lg">
        {mode==='配音旁白'&&!seed&&<div className="flex gap-1">
          {picker('音色',ttsVoice,ttsVoices.map(v=>[v.id,v.label]),voice=>{setTtsVoice(voice);save({voice})})}
          {picker('语速',ttsRate,[['-15%','0.85×'],['+0%','1.0×'],['+15%','1.15×'],['+25%','1.25×']],rate=>{setTtsRate(rate);save({rate})})}
          {picker('声调',ttsPitch,[['-6Hz','低沉'],['+0Hz','标准'],['+6Hz','明亮']],pitch=>{setTtsPitch(pitch);save({pitch})})}
          {picker('音效',ttsFx,[['none','原声'],['cinema_warm','电影暖声'],['broadcast','广播'],['hall_reverb','混响']],v=>{const fx=v as typeof ttsFx;setTtsFx(fx);save({fx})})}
        </div>}
        <button disabled={busy} className="flex items-center gap-1 rounded-lg bg-white/5 px-2 py-1 text-xs text-white/70 hover:bg-white/10" onClick={()=>fileRef.current?.click()}><Upload size={13}/>上传音频</button>
        {(mode==='配音旁白'||extra)?<>
          {tone&&<div className="flex items-center gap-2">{picker('基础声音',draft.voice,[['Grady','Grady'],['Ainsley','Ainsley']],voice=>patch({voice}))}<input aria-label="试听台词" disabled={busy} className="w-2/3 rounded-xl bg-white/5 p-3" value={draft.line} placeholder="试听台词" onChange={e=>patch({line:e.target.value})}/></div>}
          <textarea disabled={busy} value={value} onChange={e=>write(e.target.value)} placeholder={tone?'描述音色、语气和节奏…':extra?'描述想听到的声音…':'输入旁白或对白…'} className="block h-20 w-full resize-y bg-transparent px-2 leading-6 outline-none"/>
          {extra&&<div className="flex flex-wrap gap-1 px-1">{Object.entries(presets[mode]).map(([label,text])=><button key={label} disabled={busy} title={text} className="rounded-lg bg-white/10 px-2 py-1 text-xs text-white/70 hover:bg-white/20" onClick={()=>write(!value.trim()||Object.values(presets[mode]).includes(value)?text:value.trim()+' '+text)}>{label}</button>)}</div>}
          <div className="audio-actions flex items-center justify-between pl-2">
            {extra?<span>Seed Audio 1.5　<small className="text-white/50">{tone?"音色试听":"提示词试验"}</small></span>:picker('',seed?'seed':'ms',[['ms','Microsoft Edge · 微软配音'],['seed','Hig · Seed Audio 1.5']],v=>{setSeed(v==='seed');save({seed:v==='seed'});localStorage.setItem('hig.speechModel',v)})}
            {busy?<span role="status" aria-label="处理中" className="grid h-8 w-8 place-items-center rounded-xl bg-white/[.06] text-zinc-400"><Loader2 size={16} className="animate-spin"/></span>:
              <button type="button" disabled={!value.trim()||!prompt||(useHig&&price===undefined&&!current?.error)}
                onClick={handleGenerateTts} title={hint} aria-label={current?.error?'重试查价':hint} className="editor-generate">
                <Zap size={13} fill="currentColor" strokeWidth={1.7}/>{label}
              </button>}
          </div>
        </>:mode==='视频提取'?<div className="max-h-40 overflow-auto">{!videoSources.length&&'暂无可提取的视频'}{videoSources.map((v,i)=><button key={i} disabled={busy} onClick={()=>handleExtractFromVideo(v.url,v.label)} className="block w-full truncate rounded-lg p-2 text-left hover:bg-white/10">{v.label}</button>)}</div>:
        <div className="flex flex-wrap items-center gap-3 p-2">
          {(['trimStart','trimEnd','volumeDb'] as const).map((k,i)=><label key={k}>{['起点 (秒)','终点 (秒)','增益 (dB)'][i]}<input className="ml-1 w-16 rounded-lg bg-white/10 p-1" type="number" step=".1" value={trim[k]} onChange={e=>setTrim({...trim,[k]:Number(e.target.value)})}/></label>)}
          <button disabled={busy||trim.trimStart<0||trim.trimEnd<=trim.trimStart||trim.trimEnd>trim.duration+.01} onClick={handleApplyTrim}>应用截取</button>
        </div>}
      </div>
    </div>
  </>
}
