import {looks,colors,cue} from './looks';
import type { NodeKind, PresetSelection } from '../types/canvas';

export interface VisualPresetOption {
  id: string;
  label: string;
  promptToken: string;
  swatch: string; // CSS gradient miniature thumbnail
}

export interface PresetCategory {
  key: 'style' | 'palette' | 'composition' | 'rhythm' | 'camera' | 'vfx';
  label: string;
  swatch: string;
  options: VisualPresetOption[];
}

export const VIDEO_PRESET_CATEGORIES: PresetCategory[] = (['style','palette','composition','rhythm','camera'] as const).map((key,i)=>{
  const swatch='linear-gradient(135deg,#557998,#182331)'
  return {key,label:['风格','配色','构图','节奏','相机'][i],swatch,
    options:looks[i].map((label,j)=>({id:key+j,label,promptToken:cue(i,j,label),
      swatch:i===1?'linear-gradient(135deg,#'+colors[j].replace('-',',#')+')':swatch}))}
})
export const IMAGE_PRESET_CATEGORIES = VIDEO_PRESET_CATEGORIES.filter(c=>['style','palette','composition','camera'].includes(c.key));

export interface ResolvedPresetEntry {
  key: PresetCategory['key'];
  categoryLabel: string;
  label: string;
  promptToken: string;
  swatch: string;
}

export function resolvePresetPromptTokens(presets?: PresetSelection): {
  entries: ResolvedPresetEntry[];
  joinedTokens: string;
} {
  if (!presets) return { entries: [], joinedTokens: '' };
  const entries: ResolvedPresetEntry[] = [];
  for (const cat of VIDEO_PRESET_CATEGORIES) {
    const pickedLabel = presets[cat.key];
    if (!pickedLabel) continue;
    const opt = cat.options.find((o) => o.label === pickedLabel);
    if (!opt) {
      if(cat.key==='camera')entries.push({key:'camera',categoryLabel:'相机',label:pickedLabel,promptToken:pickedLabel.split(' · ').filter(x=>x!=='Auto').join(', '),swatch:cat.swatch})
      continue;
    }
    entries.push({
      key: cat.key,
      categoryLabel: cat.label,
      label: opt.label,
      promptToken: opt.promptToken,
      swatch: opt.swatch,
    });
  }
  return {
    entries,
    joinedTokens: entries.map((e) => e.promptToken).join(', '),
  };
}

export function stripPresetTokenFromPrompt(prompt: string, catKey: PresetCategory['key']): string {
  if (!prompt) return prompt;
  const cat = VIDEO_PRESET_CATEGORIES.find((c) => c.key === catKey);
  if (!cat) return prompt;
  let out = prompt;
  for (const opt of cat.options) {
    if (!out.includes(opt.promptToken)) continue;
    const escaped = opt.promptToken.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`(?:[，,]\\s*)?${escaped}(?:\\s*[，,])?`, 'g'), (match, offset, str) => {
      const before = str.slice(0, offset).trim();
      const after = str.slice(offset + match.length).trim();
      return before && after ? '，' : '';
    });
  }
  return out.replace(/^[，,\s]+|[，,\s]+$/g, '').trim();
}

export interface BuiltinModelPreset {
  id: string;
  label: string;
  tag: string;
  steps: number;
  desc: string;
  featured?: boolean;
}

export const VIDEO_MODEL_PRESETS: BuiltinModelPreset[] = [{"id":"seedance_2_5","label":"Seedance 2.5","tag":"Higgsfield","steps":1,"desc":"使用会员积分"},{"id":"kling3_0","label":"Kling 3.0","tag":"Higgsfield","steps":1,"desc":"使用会员积分"}];

export const IMAGE_MODEL_PRESETS: BuiltinModelPreset[] = [{"id":"nano_banana_pro","label":"Nano Banana Pro","tag":"Higgsfield","steps":1,"desc":"使用会员积分"},{"id":"gpt_image_2_5","label":"GPT Image 2.5","tag":"Higgsfield","steps":1,"desc":"使用会员积分"}];

export const PROMPT_TEMPLATES = [
  {
    title: '多角色武侠对决 · 官方三段式 (Ref2VA)',
    prompt: `integrated_multimodal_description:
[Shot 1] 35mm live-action wuxia cinema photography in a moonlit wet cobblestone courtyard lit by warm wooden lanterns. The warrior from <Picture 1> and the warrior from <Picture 2> face off in fluid full-body motion, keeping the exact facial features, hairstyles, hair ornaments, garments, and footwear of both <Picture 1> and <Picture 2>. Camera tracks laterally at medium-wide distance as <Picture 1> sprints forward into a swift strike while <Picture 2> pivots aside and counters.
[Shot 2] At 00:02.500, the camera cuts to a tight handheld eye-level medium close-up showing crisp facial detail, focused eyes, and solid forearm parries under stark moonlight and warm rim glow.
overall_soundscape: Crisp rapid footsteps splashing wet stone, snapping woven fabric folds, heavy forearm blocking thuds, and sharp exhales in the night courtyard air.
non_diegetic_music: Sparse low taiko drum accent hitting on the camera cut.`,
  },
  {
    title: '东方古风意境 · 官方三段式',
    prompt: `integrated_multimodal_description:
[Shot 1] 35mm live-action oriental xianxia film photography at dawn over a mist-shrouded stone pavilion. Red silk banners ripple gently in the mountain breeze as the camera performs a smooth slow crane push-in through drifting clouds.
[Shot 2] At 00:02.500, the camera cuts to a shallow depth-of-field medium close-up of the carved eaves and fluttering silk glowing in warm golden sunrise light.
overall_soundscape: Crisp bamboo wind chimes, soft mountain breeze sweeping through pine needles, and distant temple bell resonance.
non_diegetic_music: Serene sparse guqin melody.`,
  },
  {
    title: '多角色剧情对话 · 官方三段式 (Ref2VA)',
    prompt: `integrated_multimodal_description:
[Shot 1] 35mm cinema photography inside a warmly lit vintage cafe at night with rain streaking down the window. <Picture 1> sits opposite <Picture 2> at a wooden table, keeping their exact faces, hair, and outfits. Medium over-the-shoulder shot pushing in slowly as they exchange attentive glances.
[Shot 2] At 00:02.500, the camera cuts to a tight close-up of <Picture 2> smiling subtly with clear eye reflections under warm tungsten light.
overall_soundscape: Soft rain tapping window glass, quiet espresso steam hum, and gentle porcelain cup clink.
non_diegetic_music: N/A`,
  },
  {
    title: '商业产品微距 · 9:16 竖屏',
    prompt: `integrated_multimodal_description:
[Shot 1] High-end commercial macro studio shot of a frosted glass perfume bottle resting on dark obsidian stone. Smooth 30-degree orbital camera move reveals crisp water droplets and sharp glass refraction under clean rim backlight.
overall_soundscape: Crisp water droplet chime and airy studio ambience.
non_diegetic_music: Minimal warm ambient synth swell.`,
  },
];

/**
 * Exact LibTV type-aware context compatibility matrix for `+` port menus.
 * Matches spec:
 * - Video upstream: enables text / image / video / audio / reference; disables editor / director / script
 * - Image upstream: enables text / image / reference; disables video / audio / editor / director / script
 */
export interface ContextMenuItemDef {
  id: NodeKind | 'reference';
  label: string;
  badge?: 'NEW' | 'Beta';
  description: string;
}

export const CONTEXT_MENU_ITEMS: ContextMenuItemDef[] = [
  { id: 'text', label: '文本', description: '提供提示词或剧情文本' },
  { id: 'image', label: '图片', description: '首尾帧 / 角色参考图 <Picture>' },
  { id: 'video', label: '视频', description: '参考视频 / 尾帧接续源' },
  { id: 'audio', label: '音频', description: '32kHz 音色/BGM 参考 <Audio>' },
  { id: 'skill', label: 'Skill 技能', badge: 'NEW', description: '上传 .md/.json 技能，直接注入提示词/LoRA/参数影响最终生成效果' },
  { id: 'lora', label: 'LoRA 权重', badge: 'NEW', description: '挂载本机 .safetensors LoRA（支持多 LoRA 串联、强度滑块与触发词），直连图片/视频节点生效' },
  { id: 'reference', label: '参考节点', description: '引用画布已有节点或角色库' },
  { id: 'script', label: '脚本', badge: 'NEW', description: '结构化分镜脚本源' },
  { id: 'director', label: '导演台', badge: 'NEW', description: '3D 机位与构图参考' },
  { id: 'editor', label: '剪辑器', description: '多轨时间线合成导出' },
];

export function getAllowedContextTypes(
  anchorKind: NodeKind,
  direction: 'upstream' | 'downstream'
): Set<NodeKind | 'reference'> {
  if (direction === 'upstream') {
    switch (anchorKind) {
      case 'video':
        return new Set(['text', 'image', 'video', 'audio', 'skill', 'lora', 'reference']);
      case 'image':
        return new Set(['text', 'image', 'skill', 'lora', 'reference']);
      case 'audio':
        return new Set(['video', 'audio', 'text', 'reference']);
      case 'editor':
        return new Set(['video', 'audio', 'reference']);
      case 'director':
        return new Set(['text', 'image', 'script', 'skill']);
      case 'script':
      case 'script_legacy':
        return new Set(['text', 'skill', 'reference']);
      case 'skill':
        return new Set(['text', 'skill', 'reference']);
      case 'lora':
        return new Set(['lora']);
      default:
        return new Set(['text', 'skill', 'reference']);
    }
  } else {
    // Downstream creation from right `+` port
    switch (anchorKind) {
      case 'text':
        return new Set(['image', 'video', 'script', 'audio', 'skill']);
      case 'skill':
        return new Set(['image', 'video', 'script', 'text']);
      case 'lora':
        return new Set(['image', 'video']);
      case 'script':
      case 'script_legacy':
        return new Set(['image', 'video', 'director', 'audio']);
      case 'image':
        return new Set(['image', 'video', 'director']);
      case 'director':
        return new Set(['image', 'video']);
      case 'video':
        return new Set(['video', 'audio', 'editor']);
      case 'audio':
        return new Set(['video', 'editor']);
      case 'editor':
        return new Set([]);
      default:
        return new Set(['video', 'image']);
    }
  }
}

export const NODE_DEFAULTS: Record<NodeKind, { title: string; width: number; height: number }> = {
  text: { title: '文本节点', width: 288, height: 232 },
  script: { title: '脚本生成器', width: 320, height: 238 },
  script_legacy: { title: '脚本生成器', width: 320, height: 238 },
  image: { title: '图片节点', width: 410, height: 231 },
  video: { title: '视频节点', width: 410, height: 231 },
  director: { title: '导演台', width: 380, height: 260 },
  editor: { title: '剪辑器', width: 420, height: 250 },
  audio: { title: '音频节点', width: 330, height: 170 },
  skill: { title: 'Skill 技能', width: 332, height: 226 },
  lora: { title: 'LoRA 权重', width: 332, height: 230 },
};

export function composeStudioPrompt(node:import('../types/canvas').CanvasNode,textParts:string[]){
 const tokens=resolvePresetPromptTokens(node.presets).entries
   .filter(e=>node.kind==='video'||['style','palette','composition','camera'].includes(e.key))
   .map(e=>e.promptToken).filter(tok=>!(node.prompt||'').includes(tok));
 const recipe=node.kind==='image'?node.imageRecipe:undefined
 const raw=recipe?[recipe.instruction,recipe.maskFaces?'仅将所有全身图的面部五官均匀模糊，保留发型与头部轮廓。右侧肖像特写保持清晰。':'',
   node.prompt?.trim()?'补充要求：'+node.prompt.trim():''].filter(Boolean).join('\n'):node.prompt||'';
 const at=node.kind==='video'?raw.search(/^\s*(?:overall_soundscape|non_diegetic_music):/im):-1;
 return [at<0?raw:raw.slice(0,at).trimEnd(),...textParts,...tokens,at<0?'':raw.slice(at).trimStart()].filter(Boolean).join('\n').trim()||
  'Cinematic live-action film shot, natural daylight, smooth camera movement, native 32kHz stereo ambience.';
}

export function generationSettings(node:import('../types/canvas').CanvasNode,modelPreset:string,defaultSteps:number){
 const video=node.kind==='video',a=node.advanced,values=a?.workflowValues?.[modelPreset];
 return {
   modelPreset,hfOptions:node.hfOptions?.[modelPreset],experimentAxis:a?.experiment?.preset===modelPreset?a.experiment.axis:undefined,workflowControls:{preset:modelPreset,values},negativePrompt:values?.$negative,
   aspect:node.aspect||'16:9',resolution:node.resolutionTier||(video?'720P':'1K'),
   duration:node.clipDuration||5,nativeAudio:node.nativeAudio!==false,
   steps:a?.steps||defaultSteps,cfg:a?.cfg??(modelPreset.startsWith('moss')?3:1),
   seed:a?.seedLocked?a.seed:Math.floor(Math.random()*99999999),
   shiftVideo:a?.shiftVideo??12,shiftAudio:a?.shiftAudio??3,
   loraName:a?.loraName,loraStrength:a?.loraStrength??1,
   latentUpscale:Boolean(a?.latentUpscale),upscaleTarget:a?.upscaleTarget||'768P',
   upscaleScale:a?.upscaleScale||2,creativity:a?.kandinskyCreativity??4,
   colorCorrection:a?.seedvrColorCorrection||'none',autoFreeVram:a?.autoFreeVram!==false,
 };
}
