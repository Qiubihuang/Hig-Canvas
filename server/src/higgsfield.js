import {MediaReuse} from './mediaReuse.js';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync,createWriteStream} from 'node:fs';
import {rename,rm} from 'node:fs/promises';
import {pipeline} from 'node:stream/promises';
import path from 'node:path';
import {resultDownload} from './resultDownload.js';
import sharp from 'sharp';

const exec=promisify(execFile);
import runtimePlatform from '../../platform.cjs'
const platform=runtimePlatform.platformFor()
const local=fileURLToPath(new URL('../../'+platform.hf,import.meta.url));
const vendor=fileURLToPath(new URL('../../'+platform.vendor,import.meta.url));
const models={image:['nano_banana_pro','gpt_image_2_5'],video:['seedance_2_5','kling3_0']};

const cachePath=new URL('../../config/catalog.local.json',import.meta.url);
const catalogPath=new URL('../../config/catalog.json',import.meta.url);
function selectModels(rows){
  return rows.filter(r=>['image','video'].includes(r.type)&&/^[a-z0-9_]+$/.test(r.job_type)
    && !/upscale|background|motion_control|replace_object|_edit|topaz|depth_anything|fps_boost|ad_multiplier|deflicker|sam_3|realtor|outpaint|_shots|stylist|relight|enhancer|separation|3d_jutsu|intone|autosprite|image_auto/.test(r.job_type))
    .map(r=>({id:r.job_type,label:r.display_name,kind:r.type}));
}
export function advancedField(f){
  return /^[a-z][a-z0-9_]*$/.test(f.name)&&!['aspect_ratio','mode','resolution','duration','sound','generate_audio','extension_mode','batch_size','is_inpaint','draft_upscale_model','prompt','type','model','wait','json'].includes(f.name)
    && (f.type==='boolean'||!!f.enum?.length);
}
// Dedicated image tasks use one image, never the normal model picker.
const imageTools=new Map([
  ['bytedance_image_upscale',['resolution']],
  ['image_background_remover',[]],
  ['3d_jutsu_angles',['prompt','aspect_ratio','resolution']],
  ['nano_banana_3_layer_separation',['layer_count']],
  ['flux_2_pro_outpaint',['expand_top','expand_bottom','expand_left','expand_right']],
  ['nano_banana_2_relight',['light_quality','light_source','brightness','color']]
])
export class Higgsfield {
  catalog=selectModels(JSON.parse(readFileSync(existsSync(cachePath)?cachePath:catalogPath)));
  schemas=new Map();
  async refreshModels(){
    const rows=await this.run(['model','list','--json']);
    const next=selectModels(rows);
    if(!next.length)throw Error('未取得模型目录');
    writeFileSync(cachePath,JSON.stringify(rows,null,2));
    this.catalog=next;this.schemas.clear();return next;
  }
  async schema(model){
    const entry=imageTools.has(model)?{kind:'image'}:this.catalog.find(m=>m.id===model);
    if(!entry)throw Error('请选择有效模型');
    if(!this.schemas.has(model)){
      const request=this.run(['model','get',model,'--json']).then(schema=>{
        if(schema.job_type!==model||schema.type!==entry.kind||!Array.isArray(schema.params))throw Error('模型目录已变化，请刷新');
        return schema;
      }).catch(e=>{this.schemas.delete(model);throw e});
      this.schemas.set(model,request);
    }
    return this.schemas.get(model);
  }
  async parameters(p){
    const {params}=await this.schema(p.model);
    const fields=new Map(params.map(f=>[f.name,f]));
    const a=['generate','create',p.model,'--json'];
    function add(name,value){
      const f=fields.get(name);
      if(!f||value==null)return;
      if(f.enum?.length&&!f.enum.some(v=>String(v)===String(value)))throw Error(name+' 可用值 '+f.enum.join(' / '));
      if(f.type==='boolean'&&typeof value!=='boolean')throw Error(name+' 需要开关值');
      a.push('--'+name,String(value));
    }
    const tool=imageTools.get(p.model)
    if(tool){
      if(p.urls.length!==1||!fields.has('image_references'))throw Error('该工具需要一张原图')
      a.push('--image-references',this.media(p.urls[0]))
      for(const name of tool){
        const f=fields.get(name)
        const value=name==='prompt'?p.prompt:p.options?.[name]
        if(!f||value==null||value==='')throw Error('缺少图片工具参数 '+name)
        if(f.type==='integer'&&(!Number.isInteger(value)||value<0||value>4096))throw Error('无效数值 '+name)
        if(name==='color'&&!/^#[0-9a-f]{6}$/i.test(value))throw Error('无效光色')
        add(name,value)
      }
      return a
    }
    if(!fields.has('prompt'))throw Error('该工具需要专用输入');
    add('prompt',p.prompt);
    if(p.aspect==='Auto'){
      if(fields.get('aspect_ratio')?.enum?.includes('auto'))add('aspect_ratio','auto');
    }else add('aspect_ratio',p.aspect);
    const seconds=Number(p.duration??5);
    if(fields.has('duration')&&(!Number.isFinite(seconds)||seconds<=0))throw Error('请检查时长');
    add('duration',seconds);
    add('generate_audio',p.sound!==false);
    const sound=fields.get('sound');
    if(sound)add('sound',sound.type==='boolean'?p.sound!==false:p.sound===false?'off':'on');
    if(p.model==='minimax_hailuo'){
      const resolution=p.resolution?.toLowerCase().replace(/p$/,'')
      const variant=p.options?.variant||'minimax-2.3'
      if(resolution==='1080'&&seconds===10)throw Error('海螺 10 秒视频不支持 1080P')
      if(variant.includes('2.3')&&resolution==='512')throw Error('海螺 2.3 不支持 512P')
      if((variant.includes('2.3')||resolution==='512')&&p.urls.length>1)throw Error('此海螺版本或分辨率不支持尾帧')
      add('resolution',resolution)
    }else add('resolution',p.resolution?.toLowerCase());
    const modes=fields.get('mode')?.enum||[];
    const extras=p.options||{};
    const video=['video_extension','video_edit','video-edit'].includes(extras.mode);
    if(video){
      if(!p.videoUrl||!fields.has('video_references'))throw Error('请连接一个视频节点作为源视频');
      if(p.urls.length)throw Error('编辑或延长视频时请移除图片参考');
      add('mode',extras.mode);
      a.push('--video-references',this.media(p.videoUrl));
      if(extras.mode==='video_extension')add('extension_mode',extras.extension_mode||'forward');
    }else{
      if(p.videoUrl)throw Error('请在参数里选择视频编辑或延长，或移除视频连线');
      const refs=p.urls.map(url=>this.media(url));
      const frames=fields.has('start_image')&&p.mode!=='ref2va';
      if(refs.length){
        if(frames){
          if(refs.length>2||refs.length>1&&!fields.has('end_image'))throw Error('此模式不支持这么多帧，请使用多图参考');
          a.push('--start-image',refs[0]);if(refs[1])a.push('--end-image',refs[1]);
        }else{
          if(!fields.has('image_references'))throw Error('此模型不支持图片参考');
          for(const f of refs)a.push('--image-references',f);
        }
      }
      if(extras.modelMode!=null){
        if(!['seedance_2_0','flux_3_1_image','grok_image'].includes(p.model)||!modes.includes(extras.modelMode))throw Error('当前模型不支持该版本，请刷新模型列表')
        if(p.model==='seedance_2_0'&&extras.modelMode==='fast'&&p.resolution&&!['480P','720P'].includes(p.resolution.toUpperCase()))throw Error('Seedance 2.0 Fast 仅支持 480P 和 720P')
        add('mode',extras.modelMode)
      }else if(modes.includes('std')&&modes.includes('pro')){
        add('mode',({'720P':'std','1080P':'pro','4K':'4k'})[p.resolution]||'std');
      }else{
        const candidates=refs.length?(frames?['image-to-video','omni_reference','i2v']:['reference-to-video','omni_reference','ref2v']):['text-to-video','t2v'];
        add('mode',candidates.find(v=>modes.includes(v)));
      }
    }
    for(const [key,value] of Object.entries(extras)){
      if(['mode','extension_mode','modelMode'].includes(key))continue;
      const f=fields.get(key);
      if(!f||!advancedField(f))throw Error('不支持参数 '+key);
      add(key,value);
    }
    for(const f of params){
      if(f.required&&f.default==null&&!a.includes('--'+f.name)&&!a.includes('--'+f.name.replaceAll('_','-')))throw Error('缺少模型必需参数 '+f.name);
    }
    return a;
  }
  media(url){
    const ref=/^\/media\/hf-ref-([a-f0-9-]{36})-([a-f0-9-]{36})\.webp$/i.exec(url)
    if(ref)return {parent:ref[1],reference:ref[2]}
    const remote=/^\/media\/hf-job-([a-f0-9-]{36})\.(webp|mp4)$/i.exec(url)
    if(remote)return {job:remote[1],type:remote[2]==='webp'?'image':'video'}
    const asset=this.store.listAssets?.().find(a=>a.url===url&&a.hfJobId)
    if(asset&&this.cloudAssets)return {job:asset.hfJobId,type:asset.type}
    const f=this.store.resolveMediaPath(url);
    if(!f||!existsSync(f))throw Error('找不到参考素材，请重新导入');
    return f;
  }

  mode='cloud'; baseUrl='https://higgsfield.ai'; connected=false; availableModels={};
  previews=new Map();
  waits=new Map();
  constructor(store){this.store=store;this.mediaReuse=new MediaReuse(this)}
  getActiveProfile(){return {name:'Higgsfield'}}
  getEndpointState(){
    return {mode:this.mode,connected:this.connected,baseUrl:this.baseUrl,activeProfileId:'hf',
      activeProfileName:'Higgsfield',activeProvider:'higgsfield',profiles:[],availableModels:{},installed:existsSync(local)||existsSync(vendor)};
  }
  async run(args,timeout=30000,signal){
    const exe=existsSync(local)?local:vendor;
    if(!existsSync(exe)) throw Error('缺少 Higgsfield CLI');
    try{
      const {stdout}=await exec(exe,args,{windowsHide:true,timeout,signal,maxBuffer:8000000});
      return args.includes('--json') ? JSON.parse(stdout) : stdout;
    }catch(e){
      const msg=String(e.stderr||'').replace(/https?:\/\/\S+/g,'[链接]').slice(0,400);
      throw Error(msg||'Higgsfield 未返回有效响应，请检查网络和授权。');
    }
  }
  async login(){
    if(!this.pending)this.pending=this.mediaReuse.changeIdentity(()=>this.run(['auth','login'],300000)).finally(()=>{this.pending=null;this.checked=0});
    await this.pending;
  }
  async probe(){
    if(!this.checked || Date.now()-this.checked>(this.connected?60000:8000)){
      this.connected=await this.run(['workspace','list','--json'],15000).then(async list=>{if(list.some(w=>w.is_selected))return true;if(list.length!==1)return false;await this.mediaReuse.changeIdentity(()=>this.run(['workspace','set',list[0].id]));return true}).catch(()=>false);
      this.checked=Date.now();
    }
    return this.getEndpointState();
  }
  async isReachableQuick(){return (await this.probe()).connected}
  async freeVram(){return false}
  async engineQueue(){return {running:[],pending:[]}}
  async interrupt(id){this.waits.get(id)?.abort();return false}
  compile(spec){
    const {kind,modelPreset,aspect,duration,resolution,mode}=spec;
    if(!['image','video'].includes(kind))throw Error('仅支持图片和视频生成');
    if(mode?.startsWith('upscale')||spec.controlImageUrl||spec.depthMapUrl||spec.refAudioUrl||spec.extraLoras?.length)
      throw Error('此版本不支持本地超分、控制图、音频参考或 LoRA');
    let model=modelPreset||models[kind][0];
    if(kind==='image'&&model.startsWith('moss-')||kind==='video'&&model.startsWith('h3-'))model=models[kind][0];
    if(!(kind==='image'&&imageTools.has(model))&&!this.catalog.some(m=>m.kind===kind&&m.id===model))throw Error('请选择 Higgsfield 模型');
    const prompt=String(spec.prompt||'').trim();
    if(!prompt)throw Error('请输入提示词');
    const urls=[...new Set([spec.firstFrameUrl,...(spec.refImageUrls||[]),spec.lastFrameUrl].filter(Boolean))];
    if(urls.some(u=>!/^\/media\/[^/\\]+\.(png|webp|jpg|jpeg)$/i.test(u)))throw Error('请使用导入画布的 PNG、JPG 或 WebP 参考图');
    if(kind==='video'&&mode==='ref2va'&&model==='kling3_0')throw Error('多图参考请选择 Seedance 2.5');
    if(kind==='video'&&mode!=='ref2va'&&(urls.length>2 || (urls.length>1&&!spec.lastFrameUrl)))throw Error('视频请指定首帧和尾帧');
    if(spec.lastFrameUrl&&!spec.firstFrameUrl&&kind==='video')throw Error('请先指定首帧');
    const [width,height]=[0,0];
    const videoUrl=spec.refVideoUrl;
    if(videoUrl&&!/^\/media\/[^/\\]+\.(mp4|webm|mov|m4v)$/i.test(videoUrl))throw Error('请使用已导入的视频文件');
    return {prompt:{kind,mode,model,prompt,aspect,resolution,duration,urls,videoUrl,options:spec.hfOptions,sound:spec.nativeAudio},meta:{engine:model,width,height,durationSec:kind==='video'?duration:0}};
  }
  async estimate(spec){
    const args=await this.parameters(this.compile(spec).prompt);
    args[1]='cost';
    return this.mediaReuse.run(args,60000);
  }
  async queueAndWait(p,{resumeId,onPromptId,onDownload}){
    let id=resumeId;
    if(!id){
      const result=await this.mediaReuse.run(await this.parameters(p),300000);
      id=Array.isArray(result)?result[0]:result.job_id;
      if(typeof id!=='string'||!/^[-\w]+$/.test(id))throw Error('未识别任务编号，请先核对官网历史，避免重复扣分');
      onPromptId(id);
    }
    const controller=new AbortController();
    this.waits.set(id,controller);
    try{
      const job=await this.run(['generate','wait',id,'--timeout','55m','--interval','1s','--quiet','--json'],3600000,controller.signal);
      const url=job.result_url;
      if(!url||new URL(url).protocol!=='https:')throw Error('未取得结果链接');
      const preview=p.kind==='image'&&job.min_result_url!==url&&/^https:\/\//.test(job.min_result_url||'')?job.min_result_url:null;
      if(preview)this.previews.set(id,preview);
      onDownload?.(!!preview);
      const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(300000)]);
      const r=p.kind==='image'?await resultDownload(url,signal):await fetch(url,{signal});
      if(!r.ok)throw Error('下载失败 '+r.status);
      const mime=r.headers.get('content-type')?.split(';')[0];
      const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','video/mp4':'mp4','video/webm':'webm'}[mime]||(p.kind==='video'?'mp4':'png');
      const filename='hf-'+randomUUID()+'.'+ext;
      const fullPath=path.join(this.store.mediaDir,filename);
      let size={};
      try{
        await pipeline(r.body,createWriteStream(fullPath+'.part'));
        if(p.kind==='image'){const {width,height}=await sharp(fullPath+'.part').metadata();size={width,height}}
        else if(mime&&!mime.startsWith('video/')&&mime!=='application/octet-stream')throw Error('返回的不是视频');
        await rename(fullPath+'.part',fullPath);
      }finally{await rm(fullPath+'.part',{force:true})}
      return {files:[{itemType:'output',mediaType:p.kind,fullPath,originalFilename:filename,url:'/media/'+filename,...size}]};
    }catch(e){throw Error('任务 '+id+' · '+e.message+'。请先核对官网历史，避免重复提交。')}
    finally{this.waits.delete(id);this.previews.delete(id)}
  }
}
