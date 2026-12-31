import {previewUrl} from './PreviewTile'
import {useFilmGuide} from '../store/filmGuide'
import {library,saveLibrary,type Template} from '../data/imageRecipes'
import {useEditorSize} from './useEditorSize'
import {linkedMaterials} from '../data/material'
import {orderedModels,modelLabel,modelVersions,selectedVersion,rememberModel} from '../data/modelOrder'
import {useCreditQuote} from './useCreditQuote'
import {AspectGlyph,qualityName,HiggsParams,useHiggsFields} from './HiggsParams'
import {LookBar} from './LookBar'
import {Gallery} from './Gallery'
import { generationSettings, composeStudioPrompt } from '../data/presets';
import { WorkflowPicker } from './WorkflowPicker';
import {ExpressionPicker} from './StudioExtras';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Plus,
  Layers,
  Tag,
  Users,
  BookOpen,
  MoreHorizontal,
  Clapperboard,
  Maximize2,
  Minimize2,
  ChevronDown,
  ChevronRight,
  Search,
  Play,
  AudioLines,
  FileText,
  FolderClosed,
  Sparkles,
  Languages,
  SlidersHorizontal,
  Zap,
  Volume2,
  VolumeX,
  Loader2,
  X,
  Film,
  Image as ImageIcon,
  Lock,
  Unlock,
  Code2,
  Cpu,
  Square,
  LocateFixed,
} from 'lucide-react';
import type { CanvasNode, ImageGenMode, VideoGenMode } from '../types/canvas';
import {
  VIDEO_PRESET_CATEGORIES,
  IMAGE_PRESET_CATEGORIES,
  VIDEO_MODEL_PRESETS,
  IMAGE_MODEL_PRESETS,
  PROMPT_TEMPLATES,
} from '../data/presets';
import { useStudioStore, setNodesSubmitting } from '../store/studioStore';
import { api } from '../services/api';
import { PromptRichEditor, type PromptRichEditorHandle } from './PromptRichEditor';

interface Props {
  embedded?:boolean;
  node: CanvasNode;
  screenX: number;
  screenBottomY: number;
}

function alignFramesLocal(sec: number) {
  const clamped = Math.max(1, Math.min(15, Number(sec || 5)));
  const raw = Math.round(clamped * 24);
  const k = Math.max(1, Math.round((raw - 5) / 17));
  return k * 17 + 5;
}

function estimateLocalVram(node: CanvasNode) {
  const mode = node.kind === 'video' ? node.videoMode : node.imageMode;
  if (mode === 'upscale_seedvr2') return node.kind === 'video' ? '10.2' : '6.8';
  if (mode === 'upscale_kandinsky') return node.kind === 'video' ? '10.5' : '7.2';
  if (mode === 'upscale_relayvsr') return '9.4';
  if (node.kind === 'image') {
    if (node.modelPreset === 'moss-sft-int8') return node.resolutionTier === '4K' ? '16.8' : node.resolutionTier === '2K' ? '10.6' : '8.8';
    if (node.modelPreset === 'moss-sft-bf16' || node.modelPreset === 'moss-sft-bf16-hq') return node.resolutionTier === '4K' ? '21.4' : node.resolutionTier === '2K' ? '14.2' : '12.6';
    return node.resolutionTier === '4K' ? '21.8' : node.resolutionTier === '2K' ? '14.2' : '11.8';
  }
  let base = 11.4;
  if (node.resolutionTier === '384P') base = 10.6;
  else if (node.resolutionTier === '480P') base = 12.1;
  else if (node.resolutionTier === '720P') base = 13.0;
  else if (node.resolutionTier === '768P') base = 14.9;
  else if (node.resolutionTier === '1080P') base = 21.5;
  if (node.modelPreset === 'h3-cinema-pro' || node.modelPreset === 'h3-fl2va-quality20') base += 0.4;
  if ((node.clipDuration || 5) >= 10) base += 0.7;
  if (node.videoMode === 'ref2va') base += 0.4;
  if (node.advanced?.latentUpscale) base += 0.6;
  return (node.resolutionTier === '1080P' ? Math.min(28.0, base) : Math.min(15.6, base)).toFixed(1);
}

function ModelMark({id,video}:{id:string,video:boolean}){
 const mark=id.includes('banana')?'banana':/gpt|openai|sora/.test(id)?'icon-openai':/seed(ream|ance)/.test(id)?'icon-seed-filled':
 id.includes('flux')?'icon-flux':id.includes('kling')?'icon-kling':id.includes('qwen')?'icon-qwen':video?'model-tag-video':'model-tag-image'
 return <img src={'/hig-icons/'+mark+'.svg'} alt="" className="model-mark"/>
}
export const NodeFloatingConsole: React.FC<Props> = ({ node, screenX, screenBottomY, embedded }) => {
  const nodes = useStudioStore((s) => s.nodes);
  const edges = useStudioStore((s) => s.edges);
  const characters = useStudioStore((s) => s.characters);
  const assets = useStudioStore((s) => s.assets);
  const hardware = useStudioStore((s) => s.hardware);
  const comfy = useStudioStore((s) => s.comfy);
  const ensureComfyConnected = useStudioStore((s) => s.ensureComfyConnected);
  const forceStopJobs = useStudioStore((s) => s.forceStopJobs);
  const updateNode = useStudioStore((s) => s.updateNode);
  const addNode = useStudioStore((s) => s.addNode);
  const selectNodes = useStudioStore((s) => s.selectNodes);
  const addEdge = useStudioStore((s) => s.addEdge);
  const deleteEdge = useStudioStore((s) => s.deleteEdge);
  const moveIncomingEdge = useStudioStore((s) => s.moveIncomingEdge);
  const openAssetModal = useStudioStore((s) => s.openAssetModal);
  const pushToast = useStudioStore((s) => s.pushToast);
  const activeSidebarTab = useStudioStore((s) => s.activeSidebarTab);
  const setSidebarTab = useStudioStore((s) => s.setSidebarTab);
  const customWorkflows = useStudioStore((s) => s.customWorkflows);
  const queueJobs = useStudioStore((s) => s.queueJobs);
  const setHardwareModalOpen = useStudioStore((s) => s.setHardwareModalOpen);

  const [openPresetCat, setOpenPresetCat] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<null | 'model' | 'mode' | 'params' | 'advanced' | 'templates' | 'canvasRef' | 'tags' | 'more'>(null);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionSearch, setMentionSearch] = useState('');
  const [mentionCategory, setMentionCategory] = useState<null | 'image' | 'video' | 'audio' | 'text' | 'asset'>(null);

  const [polishing, setPolishing] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [tagDraft, setTagDraft] = useState('');
  const [graphPreviewJson, setGraphPreviewJson] = useState<string | null>(null);
  const [viewport, setViewport] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const [dragRefGhost, setDragRefGhost] = useState<{
    key: string;
    group: 'edge' | 'pin';
    thumbUrl?: string;
    isVideoThumb?: boolean;
    picIdx: number;
    x: number;
    y: number;
  } | null>(null);
  const [dragOverRefKey, setDragOverRefKey] = useState<string | null>(null);
  const suppressRefClickRef = useRef(false);
  const refStripContainerRef = useRef<HTMLDivElement>(null);


  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const toggleMenu = (name: NonNullable<typeof openMenu>) => {
    setOpenPresetCat(null);
    setOpenMenu((prev) => (prev === name ? null : name));
  };

  // Capture-phase click-outside & Escape auto-dismiss for ALL console popups (画幅比例, 模型, 模式, 高级参数, 风格/配色/构图, 预设提示词, 画布参考, 标记, 更多, @提及)
  useEffect(() => {
    if (!openMenu && !openPresetCat && !graphPreviewJson && mentionQuery === null) return;
    const onPointerOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const activeKey = openMenu || (openPresetCat ? `preset-${openPresetCat}` : null);
      if (activeKey && !target?.closest(`[data-console-pop="${activeKey}"]`)) {
        setOpenMenu(null);
        setOpenPresetCat(null);
      }
      if (
        mentionQuery !== null &&
        !target?.closest('[data-console-pop="mention"]') &&
        !target?.closest('[data-prompt-editor]')
      ) {
        setMentionQuery(null);
        setMentionSearch('');
        setMentionCategory(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (graphPreviewJson) setGraphPreviewJson(null);
      else if (openMenu || openPresetCat || mentionQuery !== null) {
        setOpenMenu(null);
        setOpenPresetCat(null);
        setMentionQuery(null);
        setMentionSearch('');
        setMentionCategory(null);
      }
    };
    window.addEventListener('mousedown', onPointerOutside, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointerOutside, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [openMenu, openPresetCat, graphPreviewJson, mentionQuery]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const promptEditorRef = useRef<PromptRichEditorHandle>(null);

  const insertTagAtCursor = (
    tag: string,
    sourceLabel?: string,
    opts?: { replaceMention?: boolean; thumbOverride?: { thumbUrl?: string; title?: string; picIdx?: number } }
  ) => {
    promptEditorRef.current?.insertTokenAtCursor(tag, opts);
    if (sourceLabel) {
      pushToast(`已插入 ${tag}（${sourceLabel}）`, 'info');
    }
  };

  const {visible:guideVisible,toggle:toggleGuide}=useFilmGuide()
  const isVideo = node.kind === 'video';
  const categories = isVideo ? VIDEO_PRESET_CATEGORIES : IMAGE_PRESET_CATEGORIES;
  const [catalog,setCatalog]=useState<{id:string,label:string,kind:string}[]>([]);
  const [query,setQuery]=useState('');
  const [syncing,setSyncing]=useState(false);
  async function loadModels(sync=false){
    setSyncing(true);
    try{
      const response=await fetch('/api/higgsfield/models',{method:sync?'POST':'GET'});
      if(!response.ok)throw Error();
      setCatalog(await response.json());
    }catch{pushToast('目录加载失败，请检查网络','error')}
    finally{setSyncing(false)}
  }
  useEffect(()=>{void loadModels()},[]);
  const builtinModelList=useMemo(()=>{
    const base=isVideo?VIDEO_MODEL_PRESETS:IMAGE_MODEL_PRESETS;
    const extra=catalog.filter(m=>m.kind===(isVideo?'video':'image')&&!base.some(b=>b.id===m.id))
       .map(m=>({...base[0],id:m.id,label:modelLabel(m)}));
    return [...base,...extra];
  },[isVideo,catalog]);
  const menuModels=useMemo(()=>orderedModels(builtinModelList.flatMap(modelVersions),query),[builtinModelList,query]);
  const customModelList = useMemo(
    () =>
      customWorkflows
        .filter((w) => w.kind === (isVideo ? 'video' : 'image'))
        .map((w) => ({
          id: w.presetId,
          label: w.label,
          tag: w.tag || '自定义',
          steps: w.defaultSteps || 20,
          desc: w.desc || `自定义 Higgsfield 工作流（${w.nodeCount} 节点）`,
          isCustom: true,
        })),
    [customWorkflows, isVideo]
  );
  const modelList = useMemo(
    () => [...builtinModelList.map((m) => ({ ...m, isCustom: false })), ...customModelList],
    [builtinModelList, customModelList]
  );
  const activeModel = modelList.find((m) => m.id === node.modelPreset) ||
    (node.modelPreset&&!/^(h3-|moss-)/.test(node.modelPreset) ? {...modelList[0],id:node.modelPreset,label:node.modelPreset} : modelList[0]);

  const version=selectedVersion(activeModel,node.hfOptions?.[activeModel.id])
  const info=useHiggsFields(activeModel.id,catalog)
  const submitting=useRef(false)
  const qualityField=info.fields?.find(f=>f.name==='quality')
  const quality=qualityField&&(node.hfOptions?.[activeModel.id]?.quality??qualityField.default)
  const modelButton=useRef<HTMLButtonElement>(null)
  const modelRect=openMenu==='model'?modelButton.current?.getBoundingClientRect():null
  const paramButton=useRef<HTMLButtonElement>(null)
  const anchor= openMenu==='params'?paramButton.current?.getBoundingClientRect():null
  const task=node.hfOptions?.[activeModel.id]?.mode
  // Strictly preserve incoming edge connection order (never node creation order!)
  const upstreamNodes = useMemo(() => {
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const seen = new Set<string>();
    const ordered: CanvasNode[] = [];
    for (const e of edges) {
      if (e.targetId !== node.id || seen.has(e.sourceId)) continue;
      const src = nodeMap.get(e.sourceId);
      if (src) {
        seen.add(e.sourceId);
        const pin=node.fixedInputs?.[src.id];ordered.push(pin?{...src,mediaUrl:pin.url,lastFrameUrl:pin.frame}:src);
      }
    }
    return ordered;
  }, [edges, nodes, node.id,node.fixedInputs]);

  type RefVisualItem = {
    key: string;
    group: 'edge' | 'pin';
    edgeId?: string;
    pinIndex?: number;
    picIdx: number;
    picTag: string;
    title: string;
    thumbUrl?: string;
    isVideoThumb?: boolean;
    badgeText?: string;
    sourceNodeId?: string;
    onRemove?: () => void;
  };

  const { visualRefs, otherUpstream, upstreamVisualCount } = useMemo(() => {
    const refs: RefVisualItem[] = [];
    const others: CanvasNode[] = [];
    let picCounter = 0;

    for (const up of upstreamNodes) {
      if(up.material)continue
      if (up.kind === 'image') {
        const picIdx = ++picCounter;
        const incomingEdge = edges.find((e) => e.sourceId === up.id && e.targetId === node.id);
        refs.push({
          key: `up-${up.id}`,
          group: 'edge',
          edgeId: incomingEdge?.id,
          picIdx,
          picTag: `<Picture ${picIdx}>`,
          title: up.title,
          thumbUrl: up.mediaUrl,
          badgeText: !up.mediaUrl ? '待出图' : undefined,
          sourceNodeId: up.id,
          onRemove: incomingEdge ? () => deleteEdge(incomingEdge.id) : undefined,
        });
      } else if (up.kind === 'director' && up.directorData?.snapshotUrl) {
        const picIdx = ++picCounter;
        const incomingEdge = edges.find((e) => e.sourceId === up.id && e.targetId === node.id);
        refs.push({
          key: `up-${up.id}`,
          group: 'edge',
          edgeId: incomingEdge?.id,
          picIdx,
          picTag: `<Picture ${picIdx}>`,
          title: up.title,
          thumbUrl: up.directorData.snapshotUrl,
          badgeText: '导演图',
          sourceNodeId: up.id,
          onRemove: incomingEdge ? () => deleteEdge(incomingEdge.id) : undefined,
        });
      } else if (up.kind === 'video' && (up.lastFrameUrl || up.mediaUrl)) {
        const picIdx = ++picCounter;
        const incomingEdge = edges.find((e) => e.sourceId === up.id && e.targetId === node.id);
        refs.push({
          key: `up-${up.id}`,
          group: 'edge',
          edgeId: incomingEdge?.id,
          picIdx,
          picTag: `<Picture ${picIdx}>`,
          title: up.title,
          thumbUrl: up.lastFrameUrl || up.mediaUrl,
          isVideoThumb: !up.lastFrameUrl && Boolean(up.mediaUrl),
          badgeText: up.lastFrameUrl ? '尾帧' : '视频',
          sourceNodeId: up.id,
          onRemove: incomingEdge ? () => deleteEdge(incomingEdge.id) : undefined,
        });
      } else {
        others.push(up);
      }
    }

    const upVisCount = refs.length;
    const pinnedList = node.pinnedRefUrls || [];

    pinnedList.forEach((pin, idx) => {
      const picIdx = ++picCounter;
      refs.push({
        key: `pin-${pin.url}-${idx}`,
        group: 'pin',
        pinIndex: idx,
        picIdx,
        picTag: `<Picture ${picIdx}>`,
        title: pin.label,
        thumbUrl: pin.url,
        badgeText: node.kind==='video'&&node.videoMode!=='ref2va' ? (picIdx===1?'首帧':picIdx===2?'尾帧':undefined) : undefined,
        onRemove: () =>
          updateNode(node.id, {
            pinnedRefUrls: pinnedList.filter((_, i) => i !== idx),
          }),
      });
    });

    return { visualRefs: refs, otherUpstream: others, upstreamVisualCount: upVisCount };
  }, [upstreamNodes, edges, node.id, node.pinnedRefUrls, deleteEdge, updateNode]);

  const startRefThumbDrag = (e: React.PointerEvent, srcRef: RefVisualItem) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const sameGroupCount = visualRefs.filter((r) => r.group === srcRef.group).length;
    if (sameGroupCount < 2) return;

    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;
    let currentOverKey: string | null = null;

    const findTargetKey = (cx: number, cy: number): string | null => {
      const strip = refStripContainerRef.current;
      if (!strip) return null;
      const els = strip.querySelectorAll<HTMLElement>('[data-ref-thumb-key]');
      let bestKey: string | null = null;
      let bestDist = Infinity;
      els.forEach((el) => {
        const key = el.dataset.refThumbKey || '';
        const grp = el.dataset.refThumbGroup || '';
        if (grp !== srcRef.group) return;
        const rect = el.getBoundingClientRect();
        if (cy < rect.top - 28 || cy > rect.bottom + 28) return;
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        const d = Math.hypot(cx - centerX, cy - centerY);
        if (cx >= rect.left - 14 && cx <= rect.right + 14 && d < bestDist) {
          bestDist = d;
          bestKey = key;
        }
      });
      return bestKey;
    };

    const onMove = (ev: PointerEvent) => {
      if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 5) {
        dragging = true;
      }
      if (!dragging) return;
      setDragRefGhost({
        key: srcRef.key,
        group: srcRef.group,
        thumbUrl: srcRef.thumbUrl,
        isVideoThumb: srcRef.isVideoThumb,
        picIdx: srcRef.picIdx,
        x: ev.clientX,
        y: ev.clientY,
      });
      const hitKey = findTargetKey(ev.clientX, ev.clientY);
      currentOverKey = hitKey && hitKey !== srcRef.key ? hitKey : null;
      setDragOverRefKey(currentOverKey);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setDragRefGhost(null);
      setDragOverRefKey(null);
    };

    const onUp = () => {
      cleanup();
      if (!dragging) return;
      suppressRefClickRef.current = true;
      window.setTimeout(() => {
        suppressRefClickRef.current = false;
      }, 120);

      if (!currentOverKey) return;
      const targetRef = visualRefs.find((r) => r.key === currentOverKey);
      if (!targetRef || targetRef.group !== srcRef.group) return;

      if (srcRef.group === 'edge' && srcRef.edgeId && targetRef.edgeId) {
        moveIncomingEdge(node.id, srcRef.edgeId, targetRef.edgeId);
      } else if (
        srcRef.group === 'pin' &&
        srcRef.pinIndex !== undefined &&
        targetRef.pinIndex !== undefined
      ) {
        const nextPinned = [...(node.pinnedRefUrls || [])];
        const [moved] = nextPinned.splice(srcRef.pinIndex, 1);
        if (moved) {
          nextPinned.splice(targetRef.pinIndex, 0, moved);
          updateNode(node.id, { pinnedRefUrls: nextPinned });
        }
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const closeMentionMenu = () => {
    setMentionQuery(null);
    setMentionSearch('');
    setMentionCategory(null);
  };

  const attachAndInsertCanvasNode = (target: CanvasNode, replaceMention = false) => {
    const existing = visualRefs.find((r) => r.sourceNodeId === target.id);
    if (existing) {
      insertTagAtCursor(existing.picTag, existing.title, {
        replaceMention,
        thumbOverride: { thumbUrl: existing.thumbUrl, title: existing.title, picIdx: existing.picIdx },
      });
      closeMentionMenu();
      return;
    }

    if (target.kind === 'image' || target.kind === 'director' || target.kind === 'video') {
      addEdge(
        target.id,
        node.id,
        target.kind === 'image' ? 'ref_image' : target.kind === 'video' ? 'first_frame' : 'context',
        target.kind === 'image' ? '<Picture>' : undefined
      );
      const nextIdx = upstreamVisualCount + 1;
      const thumbUrl =
        target.kind === 'director'
          ? target.directorData?.snapshotUrl
          : target.lastFrameUrl || target.mediaUrl;
      insertTagAtCursor(`<Picture ${nextIdx}>`, target.title, {
        replaceMention,
        thumbOverride: { thumbUrl, title: target.title, picIdx: nextIdx },
      });
      closeMentionMenu();
      return;
    }

    if (target.kind === 'audio') {
      addEdge(target.id, node.id, 'audio', '32kHz');
      if (replaceMention) {
        promptEditorRef.current?.insertTokenAtCursor('', { replaceMention: true });
      }
      closeMentionMenu();
      return;
    }

    if (target.kind === 'text') {
      addEdge(target.id, node.id, 'context', '提示词');
      const snippet = (target.text || target.title).trim();
      promptEditorRef.current?.insertTokenAtCursor(snippet, { replaceMention });
      closeMentionMenu();
    }
  };

  const attachAndInsertImageUrl = (url: string, label: string, replaceMention = false) => {
    const existing = visualRefs.find((r) => r.thumbUrl === url);
    if (existing) {
      insertTagAtCursor(existing.picTag, existing.title, {
        replaceMention,
        thumbOverride: { thumbUrl: existing.thumbUrl, title: existing.title, picIdx: existing.picIdx },
      });
      closeMentionMenu();
      return;
    }
    const nextPinned = [...(node.pinnedRefUrls || []), { label, url, role: 'ref' as const }];
    const nextIdx = visualRefs.length + 1;
    updateNode(node.id, { pinnedRefUrls: nextPinned });
    insertTagAtCursor(`<Picture ${nextIdx}>`, label, {
      replaceMention,
      thumbOverride: { thumbUrl: url, title: label, picIdx: nextIdx },
    });
    closeMentionMenu();
  };

  const localLoras = hardware?.localModels?.loras || [];

  const handlePromptChange = (val: string) => {
    updateNode(node.id, { prompt: val });
  };

  const linked=linkedMaterials(node,upstreamNodes)
  const handleUploadRef = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await api.uploadFile(file);
      const existing = node.pinnedRefUrls || [];
      const role = node.videoMode === 'flf2v' && existing.length === 1 ? 'last' : node.videoMode === 'ref2va' ? 'ref' : 'first';
      updateNode(node.id, {
        pinnedRefUrls: [...existing, { label: file.name.slice(0, 14), url: res.asset.url, role }],
      });
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
    e.target.value = '';
  };

  const [proposal, setProposal] = useState<{id:string; original:string; text:string; label:string}|null>(null);
  const refineAbortRef = useRef<{ ctrl: AbortController; translate: boolean } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!polishing && !translating) return;
    const timer = window.setInterval(() => setElapsed(t => t + 1), 1000);
    return () => window.clearInterval(timer);
  }, [polishing, translating]);
  useEffect(() => { setPolishing(false); setTranslating(false); return () => { refineAbortRef.current?.ctrl.abort(); refineAbortRef.current = null; }; }, [node.id]);
  const refine = async (translate:boolean) => {
    // Allow clicking the spinning icon again to cancel immediately
    if (refineAbortRef.current) {
      const sameAction = refineAbortRef.current.translate === translate;
      refineAbortRef.current.ctrl.abort('user_cancel');
      refineAbortRef.current = null;
      setPolishing(false);
      setTranslating(false);
      if (sameAction) {
        pushToast(translate ? '已取消翻译请求' : '已取消润色请求', 'info');
        return;
      }
    }
    const original=node.prompt || '';
    if (!original.trim()) return pushToast('请先输入提示词','info');
    const busy = translate ? setTranslating : setPolishing;
    const ctrl = new AbortController();
    refineAbortRef.current = { ctrl, translate };
    const timeoutId = window.setTimeout(() => ctrl.abort('timeout'), 25000);
    setElapsed(0);
    busy(true);
    setProposal(null);
    pushToast(translate ? '正在翻译提示词…（再点一次图标可取消）' : '正在润色提示词…（再点一次图标可取消）', 'info');
    try {
      const context = {
        studioContext:translate?undefined:[localStorage.getItem('brief:'+useStudioStore.getState().projectId)?.slice(0,3000),localStorage.getItem('context:'+useStudioStore.getState().projectId)==='yes'?[...upstreamNodes.filter(x=>x.kind==='video').slice(-1).map(x=>'上游镜头 '+x.prompt?.slice(0,480)),...nodes.filter(x=>x.kind==='video'&&edges.some(e=>e.sourceId===node.id&&e.targetId===x.id)).slice(0,1).map(x=>'下游镜头 '+x.prompt?.slice(0,480))].join(' '):''].filter(Boolean).join('\n')||undefined,
        treatment:translate?undefined:node.brief,
        prompt:original,kind:isVideo?'video' as const:'image' as const,
        modelPreset:node.modelPreset,mode:isVideo?node.videoMode:node.imageMode,
        nativeAudio:node.nativeAudio!==false,aspect:node.aspect,referenceCount:visualRefs.length,
        presets:linked.presets as Record<string,string|undefined>,duration:node.clipDuration||5
      };
      const res=translate?await api.translatePrompt(original,context,ctrl.signal):await api.enhancePrompt(context,ctrl.signal);
      if (ctrl.signal.aborted) return;
      const text='translated' in res?res.translated:res.enhanced;
      if(text.trim()===original.trim())return pushToast('未获得有效改写，请点右下角「创作 Agent」→ 齿轮配置大模型 API','info');
      setProposal({id:node.id,original,text,label:('direction' in res?res.direction+' · ':'')+res.provider});
    } catch(err){
      if (ctrl.signal.aborted) {
        if (ctrl.signal.reason === 'timeout') {
          pushToast('大模型响应超时（25秒），请检查右下角「创作 Agent」大模型 API 配置或本机 Ollama 状态', 'error');
        }
        return;
      }
      pushToast((err as Error).message,'error');
    }
    finally{
      window.clearTimeout(timeoutId);
      if (refineAbortRef.current?.ctrl === ctrl) { refineAbortRef.current = null; busy(false); }
    }
  };

  const collectGenPayload = () => {
    // Gather upstream images / videos / text / director snapshots
    const textParts: string[] = [];
    let firstFrameUrl: string | undefined;
    let lastFrameUrl: string | undefined;
    const refImageUrls: string[] = [];
    let refAudioUrl: string | undefined;
    const skillRefs: Array<{
      skillId?: string;
      filename?: string;
      name: string;
      rawContent?: string;
      strength?: number;
      enabled?: boolean;
      useLlmRewrite?: boolean;
    }> = [];
    const extraLoras: Array<{ name: string; strength: number; triggerWord?: string; enabled: boolean }> = [];

    for (const up of upstreamNodes) {
      if (up.kind === 'text' && up.text) textParts.push(up.text);
      if (up.kind === 'lora' && up.loraData && up.loraData.enabled !== false && up.loraData.loraName) {
        extraLoras.push({
          name: up.loraData.loraName,
          strength: up.loraData.strength ?? 0.85,
          triggerWord: up.loraData.triggerWord || '',
          enabled: true,
        });
      }
      if (up.kind === 'skill' && up.skillData && up.skillData.enabled !== false) {
        if (up.skillData.skillId || up.skillData.rawContent) {
          skillRefs.push({
            skillId: up.skillData.skillId,
            filename: up.skillData.filename,
            name: up.skillData.name || up.title,
            rawContent: up.skillData.rawContent,
            strength: up.skillData.strength ?? 1.0,
            enabled: true,
            useLlmRewrite: up.skillData.useLlmRewrite !== false,
          });
        }
      }
      if (up.kind === 'image' && up.mediaUrl) {
        if (!firstFrameUrl) firstFrameUrl = up.mediaUrl;
        else if (!lastFrameUrl) lastFrameUrl = up.mediaUrl;
        refImageUrls.push(up.mediaUrl);
      }
      if (up.kind === 'director' && up.directorData?.snapshotUrl) {
        if (!firstFrameUrl) firstFrameUrl = up.directorData.snapshotUrl;
        refImageUrls.push(up.directorData.snapshotUrl);
        textParts.push(`Camera motion: ${up.directorData.cameraMotion}, focal length ${up.directorData.fov}mm`);
      }
      if (up.kind === 'video' && up.lastFrameUrl && !task) {
        if (!firstFrameUrl) firstFrameUrl = up.lastFrameUrl;
      }
      if (up.kind === 'audio' && up.audioData?.url) {
        refAudioUrl = up.audioData.url;
      }
    }

    for (const pin of node.pinnedRefUrls || []) {
      if (!firstFrameUrl) firstFrameUrl = pin.url;
        else if (!lastFrameUrl) lastFrameUrl = pin.url;
      refImageUrls.push(pin.url);
    }

    const combinedPrompt = composeStudioPrompt({...node,presets:linked.presets},textParts);

    // Source media for upscale modes (current node media, upstream media, or pinned uploaded file)
    let sourceMediaUrl: string | undefined = node.mediaUrl || undefined;
    if (!sourceMediaUrl) {
      const upMatch = upstreamNodes.find((u) => (isVideo ? u.kind === 'video' : u.kind === 'image') && u.mediaUrl);
      sourceMediaUrl = upMatch?.mediaUrl || firstFrameUrl || refImageUrls[0];
    }

    if(!isVideo && node.imageMode?.startsWith('upscale_')){
      sourceMediaUrl=upstreamNodes.find(n=>n.kind==='image'&&n.mediaUrl)?.mediaUrl || refImageUrls[0] || node.sourceMediaUrl || node.mediaUrl || undefined;
    }
    return {
      nodeId: node.id,
      projectName: useStudioStore.getState().projectName,
      kind: isVideo ? 'video' : 'image',
      title: node.title,
      prompt: combinedPrompt,
      refVideoUrl:upstreamNodes.find(n=>n.kind==='video'&&n.mediaUrl)?.mediaUrl,
      mode: isVideo ? node.videoMode || 't2v' : node.imageMode || 't2i',
      ...generationSettings(node,activeModel.id,activeModel.steps),
      sourceMediaUrl,
      firstFrameUrl,
      lastFrameUrl,
      refImageUrls,
      refAudioUrl,
      depthMapUrl: node.depthMapUrl,
      controlImageUrl: node.controlImageUrl,
      skillRefs,
      extraLoras,
    };
  };

  const handleStopRender = async () => {
    await forceStopJobs({ nodeId: node.id });
  };

  const handleGenerate = async () => {
    if(!hasInput)return
    if(submitting.current)return
    const current=useStudioStore.getState().nodes.find(n=>n.id===node.id)
    if(!current||current.cloudImport||current.status==='running'||current.status==='queued')return
    submitting.current=true
    try{await submitGeneration()}finally{submitting.current=false}
  }
  const submitGeneration = async () => {
    if(node.lockedGeneration)return pushToast('生成已锁定，请在创作台解锁','info');

    if(upstreamNodes.some(up=>up.kind==='image'&&!up.mediaUrl))return pushToast('参考图尚未就绪，请先生成图片或移除空连线','info')
    const basePayload = collectGenPayload();
    const batchCount = !isVideo&&isUpscaleMode ? 1 : Math.max(1, Math.min(4, Number(node.batchCount || 1)));
    if(!basePayload.prompt.trim())return pushToast('请输入提示词','error')
    if(!comfy.connected&&!await ensureComfyConnected())return
    if(isUpscaleMode&&!basePayload.sourceMediaUrl){pushToast('请先连入或上传超分源素材','error');return}
    const baseSeed = Number(basePayload.seed);

    // Build target slots: slot 0 = current node; slots 1..N-1 = neatly gridded sibling cards on canvas
    const targets: Array<{ nodeId: string; title: string; seed: number }> = [
      { nodeId: node.id, title: batchCount > 1 ? `${node.title} · #1/${batchCount}` : node.title, seed: baseSeed },
    ];

    if (batchCount > 1) {
      const incomingEdges = edges.filter((e) => e.targetId === node.id);
      const occupied = nodes.map((n) => ({ x: n.x, y: n.y }));
      const colGap = node.width + 36;
      const rowGap = node.height + 56;
      const offsets =
        batchCount === 2
          ? [{ dx: colGap, dy: 0 }]
          : [
              { dx: colGap, dy: 0 },
              { dx: 0, dy: rowGap },
              { dx: colGap, dy: rowGap },
            ];

      for (let i = 1; i < batchCount; i++) {
        const off = offsets[i - 1] || { dx: colGap * i, dy: 0 };
        let tx = node.x + off.dx;
        const ty = node.y + off.dy;
        for (let tries = 0; tries < 24; tries++) {
          if (!occupied.some((o) => Math.abs(o.x - tx) < 40 && Math.abs(o.y - ty) < 40)) break;
          tx += colGap;
        }
        occupied.push({ x: tx, y: ty });

        const itemSeed = (baseSeed + i * 1009 + Math.floor(Math.random() * 97)) % 99999999;
        const sibTitle = `${node.title} · #${i + 1}/${batchCount}`;
        const created = addNode(node.kind, tx, ty, {
          title: sibTitle,
          width: node.width,
          height: node.height,
          prompt: node.prompt,
          imageRecipe: node.imageRecipe,
          modelPreset: node.modelPreset,
          videoMode: node.videoMode,
          imageMode: node.imageMode,
          aspect: node.aspect,
          resolutionTier: node.resolutionTier,
          clipDuration: node.clipDuration,
          nativeAudio: node.nativeAudio,
          hfOptions:node.hfOptions,
          batchCount: 1,
          presets: node.presets ? { ...node.presets } : undefined,
          pinnedRefUrls: node.pinnedRefUrls ? [...node.pinnedRefUrls] : undefined,
          depthMapUrl: node.depthMapUrl,
          controlImageUrl: node.controlImageUrl,
          advanced: node.advanced ? { ...node.advanced, seed: itemSeed, seedLocked: false } : undefined,
          status: 'queued',
          progress: 5,
          statusMessage: `排队抽卡 #${i + 1}/${batchCount}…`,
        });
        for (const edge of incomingEdges) {
          addEdge(edge.sourceId, created.id, edge.role, edge.label);
        }
        targets.push({ nodeId: created.id, title: sibTitle, seed: itemSeed });
      }
      // Keep selection anchored on the primary card so console stays steady while all cards render in grid
      selectNodes([node.id]);
    }

    const targetIds = targets.map((t) => t.nodeId);
    setNodesSubmitting(targetIds, true);
    try {
      updateNode(node.id, {
        status: 'queued',
        progress: 5,
        statusMessage: batchCount > 1 ? `排队抽卡 #1/${batchCount}…` : '正在加入本地渲染队列…',
        activeJobId: null,
      });

      const items = targets.map((t, i) => ({
        ...basePayload,
        nodeId: t.nodeId,
        title: t.title,
        seed: t.seed,
        // Keep model warm in RTX 4080S VRAM across #1..#(N-1), then flush cleanly on final card #N!
        autoFreeVram: i === targets.length - 1 ? basePayload.autoFreeVram : false,
      }));

      if (items.length > 1) {
        const res = await api.generateBatch(items);
        for (const j of res.jobs || []) {
          if (j?.nodeId && j?.id) {
            updateNode(j.nodeId, { activeJobId: j.id });
          }
        }
      } else {
        const res = await api.generate(items[0]);
        if (res.job?.id) {
          updateNode(node.id, { activeJobId: res.job.id });
        }
      }

      setNodesSubmitting(targetIds, false);
      useStudioStore.getState().refreshQueue();

    } catch (err) {
      setNodesSubmitting(targetIds, false);
      const errMsg = (err as Error).message;
      for (const tid of targetIds) {
        updateNode(tid, { status: 'failed', progress: 0, statusMessage: errMsg, activeJobId: null });
      }
      pushToast(errMsg, 'error');
    }
  };

  const handlePreviewApiJson = async () => {
    try {
      const res = await api.previewGraph(collectGenPayload());
      setGraphPreviewJson(JSON.stringify(res.prompt, null, 2));
      setOpenMenu(null);
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  };

  const editor=useEditorSize(viewport,screenX,screenBottomY,!!activeSidebarTab,node.id)
  const {expanded}=editor
  useEffect(()=>{
    if(!expanded&&!proposal&&!graphPreviewJson)return
    function escape(e:KeyboardEvent){
      if(e.key!=='Escape'||e.isComposing||document.fullscreenElement||document.querySelector('dialog[open],.look-mask,.hf-popup'))return
      if(openMenu||openPresetCat||mentionQuery!==null)return
      e.preventDefault()
      e.stopImmediatePropagation()
      if(proposal)setProposal(null)
      else if(graphPreviewJson)setGraphPreviewJson(null)
      else editor.toggle()
    }
    window.addEventListener('keydown',escape,true)
    return ()=>window.removeEventListener('keydown',escape,true)
  },[expanded,editor.toggle,proposal,graphPreviewJson,openMenu,openPresetCat,mentionQuery])
  const editorTop=embedded&&!expanded?viewport.h:editor.style.top
  const topPopDir = editorTop < 320 ? 'top-[calc(100%+8px)]' : 'bottom-[calc(100%+8px)]';
  const bottomPopDir = !expanded && editorTop < 180 ? 'top-[calc(100%+8px)]' : 'bottom-[calc(100%+8px)]';

  const videoModeLabels: Record<VideoGenMode, string> = {
    t2v: '文生视频',
    i2v: '图生视频',
    flf2v: '首尾帧',
    ref2va: '多图参考',
    controlnet_union: 'ControlNet 2.0 控骨',
    upscale_relayvsr: 'RelayVSR 2× 极速超分',
    upscale_seedvr2: 'SeedVR2 超分',
    upscale_kandinsky: 'Kandinsky VSR',
  };
  const imageModeLabels: Record<ImageGenMode, string> = {
    t2i: '文生图',
    edit: '图生图 / 多图编辑',
    upscale_seedvr2: 'SeedVR2 超分',
    upscale_kandinsky: 'Kandinsky SR 2.0',
  };

  const activeMode = isVideo ? (node.videoMode || 't2v') : (node.imageMode || 't2i');
  const isUpscaleMode = activeMode === 'upscale_relayvsr' || activeMode === 'upscale_seedvr2' || activeMode === 'upscale_kandinsky';
  const pricingPayload=collectGenPayload()
  const quote=useCreditQuote(pricingPayload,node.batchCount||1,comfy.connected&&!isUpscaleMode,qualityField?.default)
  const isBusy = node.status === 'running' || node.status === 'queued';

  const vramEstimate = estimateLocalVram(node);
  const historyTimes=queueJobs.filter(j=>j.modelPreset===activeModel.id&&j.renderMode===(isVideo?node.videoMode||'t2v':node.imageMode||'t2i')&&j.status==='completed'&&j.elapsedSec).map(j=>j.elapsedSec!).sort((a,b)=>a-b)
  const median=historyTimes[Math.floor(historyTimes.length/2)]
  const tight=comfy.mode!=='cloud'&&hardware?.gpu.vramTotalMB&&hardware.gpu.vramFreeMB<Number(vramEstimate)*1024;

  const hasInput=Boolean(node.imageRecipe?.instruction.trim()||node.prompt?.trim()||visualRefs.some(r=>r.thumbUrl)||
    upstreamNodes.some(up=>up.text?.trim()||up.audioData?.url||up.lastFrameUrl||up.directorData?.snapshotUrl)||
    (isUpscaleMode&&(node.mediaUrl||node.sourceMediaUrl)))
  const alignedFrames = alignFramesLocal(node.clipDuration || 5);

  return (
    <>
    {expanded&&<div className="fixed inset-0 expansion-shade" data-keep-agent=""
      onMouseDown={e=>e.stopPropagation()} onClick={editor.toggle}/>}
    <div data-keep-agent={expanded||undefined}
      data-studio-editor="" data-recipe={node.imageRecipe?true:undefined} data-history-node={node.id} data-embedded={embedded||undefined}
      ref={editor.ref} data-open-editor={expanded||undefined} style={embedded&&!expanded?undefined:editor.style}
      className="fixed z-[39] flex flex-col gap-2"
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <input ref={fileInputRef} type="file" accept="image/*,video/*,audio/*" className="hidden" onChange={handleUploadRef} />

      {!embedded&&guideVisible&&<LookBar key={node.id} video={isVideo} value={linked.presets} save={(value,key)=>{
        if(value[key]===linked.presets[key]||node.lockedContent)return
        const state=useStudioStore.getState()
        state.pushHistory()
        state.unlinkMaterial(node.id,key)
        updateNode(node.id,{presets:{...node.presets,[key]:value[key]}})
      }}/>}
      {/* ===== LAYER 2 + LAYER 3: Dual-Layer Dark Floating Panel ===== */}
      <div className="rounded-[18px] libtv-glass overflow-visible">
        <div className="flex items-center justify-between px-2.5 py-2 text-[11.5px] text-zinc-400">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <Plus className="h-3.5 w-3.5" /> 上传
            </button>

            <div className="relative" data-console-pop="canvasRef">
              <button
                type="button"
                onClick={() => toggleMenu('canvasRef')}
                className="flex items-center gap-1 rounded-lg px-2 py-1 transition-colors hover:bg-white/[0.08] hover:text-white"
              >
                <Layers className="h-3.5 w-3.5" /> 画布参考
              </button>
              {openMenu === 'canvasRef' && (
                <div className={`absolute ${topPopDir} left-0 z-50 w-[230px] rounded-[14px] libtv-glass p-2 max-h-[44vh] overflow-y-auto`}>
                  <div className="mb-1 px-1.5 text-[11px] text-zinc-500">引用画布节点并自动连线</div>
                  {nodes.filter((n) => n.id !== node.id && ['image', 'video', 'audio', 'director', 'text'].includes(n.kind)).length === 0 ? (
                    <div className="px-2 py-3 text-center text-[11.5px] text-zinc-500">画布暂无其他可引用节点</div>
                  ) : (
                    nodes
                      .filter((n) => n.id !== node.id && ['image', 'video', 'audio', 'director', 'text'].includes(n.kind))
                      .map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            attachAndInsertCanvasNode(n, false);
                            setOpenMenu(null);
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] text-zinc-200 hover:bg-white/[0.08]"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            {(n.mediaUrl || n.lastFrameUrl || n.directorData?.snapshotUrl) && n.kind !== 'audio' ? (
                              <img
                                src={n.lastFrameUrl || n.directorData?.snapshotUrl || n.mediaUrl}
                                alt=""
                                className="h-5 w-5 shrink-0 rounded object-cover"
                              />
                            ) : (
                              <Layers className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                            )}
                            <span className="truncate">{n.title}</span>
                          </div>
                          <span className="shrink-0 text-[10px] text-ui-400">+ 引用</span>
                        </button>
                      ))
                  )}
                </div>
              )}
            </div>

            <div hidden={embedded||!!node.imageRecipe} className="relative" data-console-pop="tags">
              <button
                type="button"
                onClick={() => toggleMenu('tags')}
                className="flex items-center gap-1 rounded-lg px-2 py-1 transition-colors hover:bg-white/[0.08] hover:text-white"
              >
                <Tag className="h-3.5 w-3.5" /> 标记
              </button>
              {openMenu === 'tags' && (
                <div className={`absolute ${topPopDir} left-0 z-50 w-[220px] rounded-[14px] libtv-glass p-2.5`}>
                  <div className="mb-1.5 text-[11px] text-zinc-400">添加镜头/构图标记</div>
                  <div className="flex gap-1">
                    <input
                      value={tagDraft}
                      onChange={(e) => setTagDraft(e.target.value)}
                      placeholder="如：主体锁定 / 慢推"
                      className="w-full rounded-lg bg-white/[0.06] px-2 py-1 text-[11.5px] text-white outline-none select-text"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!tagDraft.trim()) return;
                        updateNode(node.id, { annotations: [...(node.annotations || []), tagDraft.trim()] });
                        setTagDraft('');
                      }}
                      className="rounded-lg bg-ui-500/25 px-2 text-[11px] text-ui-300"
                    >
                      加
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              style={node.imageRecipe?{display:"none"}:undefined} onClick={() => openAssetModal('characters', node.id)}
              className="flex items-center gap-1 rounded-lg px-2 py-1 transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <Users className="h-3.5 w-3.5" /> 角色库
            </button>

            <div hidden={embedded} className="relative" data-console-pop="templates">
              <button
                type="button"
                onClick={() => toggleMenu('templates')}
                className="flex items-center gap-1 rounded-lg px-2 py-1 transition-colors hover:bg-white/[0.08] hover:text-white"
              >
                <BookOpen className="h-3.5 w-3.5" /> 预设提示词
              </button>
              {openMenu === 'templates' && (
                <div className={`absolute ${topPopDir} left-0 z-50 w-[320px] rounded-[14px] libtv-glass p-2`}>
                  <div className="mb-1 px-2 text-[11px] text-zinc-500">电影级提示词模板</div>
                  {PROMPT_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.title}
                      type="button"
                      onClick={() => {
                        updateNode(node.id, { prompt: tpl.prompt });
                        setOpenMenu(null);
                      }}
                      className="mb-1 w-full rounded-xl p-2 text-left transition-colors hover:bg-white/[0.08]"
                    >
                      <div className="text-[12px] font-medium text-zinc-100">{tpl.title}</div>
                      <div className="mt-0.5 line-clamp-2 text-[11px] text-zinc-500">{tpl.prompt}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div hidden={!!node.imageRecipe} className="relative" data-console-pop="more">
              <button
                type="button"
                onClick={() => toggleMenu('more')}
                className="flex items-center gap-1 rounded-lg px-2 py-1 transition-colors hover:bg-white/[0.08] hover:text-white"
              >
                <MoreHorizontal className="h-3.5 w-3.5" /> 更多
              </button>
              {openMenu === 'more' && (
                <div className={`absolute ${topPopDir} left-0 z-50 w-[210px] rounded-[14px] libtv-glass p-1.5 text-[12px]`}>
                  <div className="flex gap-1 py-2">            <ExpressionPicker insert={word=>{useStudioStore.getState().pushHistory();requestAnimationFrame(()=>insertTagAtCursor(word))}}/>
            <Gallery node={node} count={visualRefs.length} insert={(text,ref)=>insertTagAtCursor(text,undefined,ref?{thumbOverride:ref}:undefined)}/>
</div>
                  <button
                    type="button"
                    onClick={handlePreviewApiJson}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-zinc-200 hover:bg-white/[0.08]"
                  >
                    <Code2 className="h-3.5 w-3.5 text-ui-400" />
                    <span>查看 Higgsfield API JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      openAssetModal('history', node.id);
                      setOpenMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-zinc-200 hover:bg-white/[0.08]"
                  >
                    <Film className="h-3.5 w-3.5 text-zinc-400" />
                    <span>从历史库填充预览</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {!embedded&&<button type="button" className="film-guide-toggle" aria-label="影视指导"
              aria-expanded={guideVisible} title={guideVisible?'收起影视指导（已选设置仍生效）':'影视指导'}
              onClick={()=>{setOpenMenu(null);setOpenPresetCat(null);toggleGuide()}}>
              <Clapperboard size={16}/>
            </button>}
            <button
              type="button"
              title={expanded ? '收起' : '展开'} aria-label={expanded?'收起':'展开'} aria-expanded={expanded}
              onClick={editor.toggle}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
            >
              {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        {/* Layer 2B: Linked Visual Thumbnails (Strict connection order + Smooth Drag-to-Reorder!) & Non-image Chips */}
        {(visualRefs.length > 0 || otherUpstream.length > 0 || (node.annotations?.length || 0) > 0) && (
            <div className="space-y-2 px-3.5 pt-2.5">
              {/* Visual Reference Thumbnail Cards (click to insert [图片 N] at cursor; drag left/right to reorder!) */}
              {(visualRefs.length > 0) && (
                <div data-editor-refs="" ref={refStripContainerRef} className="flex flex-wrap items-center gap-2">
                  {visualRefs.map((ref) => {
                    const isDragged = dragRefGhost?.key === ref.key;
                    const isDropTarget = dragOverRefKey === ref.key && !isDragged;
                    const canDrag = visualRefs.filter((r) => r.group === ref.group).length > 1;
                    return (
                    <div
                      key={ref.key}
                      data-ref-thumb-key={ref.key}
                      data-ref-thumb-group={ref.group}
                      role="button"
                      title={
                        canDrag
                          ? `点击插入 ${ref.picTag} · 按住左右拖动可自由调整前后顺序`
                          : `点击在光标处插入 ${ref.picTag}`
                      }
                      onPointerDown={(e) => startRefThumbDrag(e, ref)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (suppressRefClickRef.current) return;
                        insertTagAtCursor(ref.picTag, ref.title, {
                          thumbOverride: { thumbUrl: ref.thumbUrl, title: ref.title, picIdx: ref.picIdx },
                        });
                      }}
                      className={`group relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border bg-black/40 transition-colors select-none ${
                        canDrag ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                      } ${
                        isDragged
                          ? 'opacity-35 scale-95 border-ui-400/60'
                          : isDropTarget
                            ? 'scale-105 border-ui-400 ring-2 ring-ui-400/80 shadow-[0_0_16px_rgba(210,210,210,0.55)]'
                            : 'border-white/15 hover:border-white/60'
                      }`}
                    >
                      {ref.thumbUrl ? (
                        ref.isVideoThumb ? (
                          <video preload="metadata"
                            src={ref.thumbUrl}
                            muted
                            playsInline
                            className="pointer-events-none h-full w-full object-cover"
                          />
                        ) : (
                          <img
                            src={previewUrl(ref.thumbUrl)||ref.thumbUrl}
                            alt={ref.title}
                            draggable={false}
                            className="pointer-events-none h-full w-full object-cover"
                          />
                        )
                      ) : (
                        <div className="pointer-events-none flex h-full w-full flex-col items-center justify-center gap-0.5 text-zinc-500">
                          <ImageIcon className="h-3.5 w-3.5" />
                          <span className="text-[8.5px]">待出图</span>
                        </div>
                      )}

                      {/* Top-left numbered index badge (1, 2, 3...) */}
                      <span className="pointer-events-none absolute left-[3px] top-[3px] flex h-[14px] min-w-[14px] items-center justify-center rounded-full bg-black/75 px-[3px] text-[9px] font-medium leading-none text-white">
                        {ref.picIdx}
                      </span>

                      {/* Clean centered bottom hover tag */}
                      <div
                        className={`pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-1 pb-0.5 pt-2 text-center text-[9px] font-medium transition-opacity ${
                          ref.badgeText ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {ref.badgeText && (
                          <span className="text-zinc-100 group-hover:hidden">{ref.badgeText}</span>
                        )}
                        <span className="hidden text-ui-300 group-hover:inline">
                          +图{ref.picIdx}
                        </span>
                      </div>

                      {/* Top-right hover disconnect / remove button */}
                      {ref.onRemove && (
                        <button
                          type="button"
                          title="移除该参考连接"
                          onPointerDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            ref.onRemove?.();
                          }}
                          className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/80 text-zinc-300 opacity-0 transition-opacity hover:bg-rose-500 hover:text-white group-hover:opacity-100"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      )}
                    </div>
                  );
                  })}
                </div>
              )}

              {/* Floating drag ghost preview under pointer (rendered in portal so backdrop-filter never offsets fixed coords) */}
              {dragRefGhost &&
                createPortal(
                  <div
                    style={{ left: dragRefGhost.x - 24, top: dragRefGhost.y - 24 }}
                    className="pointer-events-none fixed z-[120] h-12 w-12 overflow-hidden rounded-lg border-2 border-ui-400 bg-black/80 shadow-[0_14px_34px_rgba(0,0,0,0.75)] ring-2 ring-ui-400/40 scale-105"
                  >
                    {dragRefGhost.thumbUrl && !dragRefGhost.isVideoThumb ? (
                      <img src={previewUrl(dragRefGhost.thumbUrl)||dragRefGhost.thumbUrl} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-ui-300">
                        <ImageIcon className="h-4 w-4" />
                      </div>
                    )}
                    <span className="absolute left-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-ui-500 px-1 text-[9.5px] font-bold leading-none text-zinc-950">
                      {dragRefGhost.picIdx}
                    </span>
                  </div>,
                  document.body
                )}

              {/* Non-image connected chips (LoRA / Skill / Text / Audio) + Annotations */}
              {(otherUpstream.length > 0 || (node.annotations?.length || 0) > 0) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {otherUpstream.map((up) => (
                    <span
                      key={up.id}
                      title={up.title}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 text-[11px] ${
                        up.kind === 'lora'
                          ? up.loraData?.enabled === false
                            ? 'border-white/10 bg-white/[0.04] text-zinc-500 line-through'
                            : 'border-ui-400/40 bg-ui-500/15 text-ui-200'
                          : up.kind === 'skill'
                            ? up.skillData?.enabled === false
                              ? 'border-white/10 bg-white/[0.04] text-zinc-500 line-through'
                              : 'border-white/20 bg-white/10 text-zinc-300'
                            : 'border-ui-400/25 bg-ui-500/10 text-ui-200'
                      }`}
                    >
                      {up.kind === 'lora' ? (
                        <SlidersHorizontal className="h-3 w-3 text-ui-300" />
                      ) : up.kind === 'skill' ? (
                        <Sparkles className="h-3 w-3 text-zinc-300" />
                      ) : (
                        <Layers className="h-3 w-3 text-ui-300" />
                      )}
                      <span>
                        {up.kind === 'lora'
                          ? `LoRA: ${(up.loraData?.loraName || '未选权重').replace(/\\/g, '/').split('/').pop()?.replace(/\.safetensors$/i, '')} (${(up.loraData?.strength ?? 0.85).toFixed(2)}x)`
                          : up.kind === 'skill'
                            ? `${up.skillData?.name || up.title}`
                            : up.title}
                      </span>
                    </span>
                  ))}

                  {(node.annotations || []).map((tag, idx) => (
                    <span
                      key={`${tag}-${idx}`}
                      className="inline-flex items-center gap-1 rounded-full bg-ui-500/15 px-2 py-0.5 text-[10.5px] text-ui-200"
                    >
                      #{tag}
                      <button
                        type="button"
                        onClick={() => updateNode(node.id, { annotations: (node.annotations || []).filter((_, i) => i !== idx) })}
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
        )}

        {/* Layer 2C: Rich Inline-Chip Prompt Editor + Grouped Visual @ Mention Popover */}
        <div className="relative px-3.5 py-2.5" data-prompt-editor="true" data-has-refs={visualRefs.length>0||undefined}>
          {!isVideo&&isUpscaleMode&&<div className="mb-2 flex items-center gap-2 text-xs text-zinc-300">
            <span>放大倍率</span>{([2,4] as const).map(sc=><button key={sc} className={(node.advanced?.upscaleScale||2)===sc?'rounded bg-ui-500/25 px-3 py-1 text-ui-200':'px-3 py-1'} onClick={()=>updateNode(node.id,{advanced:{...node.advanced!,upscaleScale:sc}})}>{sc}×</button>)}
            <span className="truncate">{upstreamNodes.find(n=>n.kind==='image'&&n.mediaUrl)?.title||'当前素材'}</span>
          </div>}
          {proposal?.id===node.id && createPortal(<div className="fixed inset-0 z-[220] grid place-items-center bg-black/70" onClick={e=>{if(e.target===e.currentTarget)setProposal(null)}} onMouseDown={e=>e.stopPropagation()} onWheel={e=>e.stopPropagation()}>
            <div className="w-[min(800px,94vw)] rounded-2xl border border-white/10 bg-[#19191d] p-6 text-sm text-zinc-200">
              <h3 className="mb-4 text-ui-300">{activeModel.label} · {proposal.label}</h3>
              <div className="grid grid-cols-2 gap-4"><div className="max-h-[50vh] overflow-auto whitespace-pre-wrap text-zinc-400">{proposal.original}</div>
              <textarea className="h-[42vh] rounded-lg bg-black/25 p-3 text-[length:var(--writing-size)] leading-[1.9]" value={proposal.text} onChange={e=>setProposal({...proposal,text:e.target.value})}/></div>
              <div className="mt-4 flex justify-end gap-4"><button onClick={()=>setProposal(null)}>保留原文</button>
              <button className="rounded-lg bg-ui-600 px-4 py-2 disabled:opacity-40" disabled={!proposal.text.trim()||proposal.original!==node.prompt} onClick={()=>{
                updateNode(node.id,{prompt:proposal.text});setProposal(null);
              }}>{proposal.original===node.prompt?'应用到节点':'原文已更新，请重新润色'}</button></div>
            </div></div>,document.body)}
          <div className="empty:hidden mb-1.5 flex flex-wrap items-center gap-1.5">
            {node.depthMapUrl&&<button type="button" className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1 text-[11.5px] font-medium leading-none text-zinc-300 transition-colors hover:border-white/20 hover:bg-white/10 hover:text-white" disabled={node.lockedContent} title="移除深度图" onClick={()=>{useStudioStore.getState().pushHistory();updateNode(node.id,{depthMapUrl:undefined})}}>深度图 ×</button>}
          </div>
          {node.imageRecipe&&<RecipeBadge key={node.id} node={node}/>}
          <PromptRichEditor
            ref={promptEditorRef}
            value={node.prompt || ''}
            onChange={handlePromptChange}
            visualRefs={visualRefs}
            minHeightPx={expanded ? 156 : 68}
            maxHeightPx={expanded ? 300 : 88}
            placeholder={node.imageRecipe?.templateName&&node.imageRecipe.templateName!=='原始方案'&&node.imageRecipe.templateName!=='连续分镜'?node.imageRecipe.templateName+' · 可补充要求':node.imageRecipe?(recipeHints[node.imageRecipe.name]||'点击生成，基于当前图像生成'+node.imageRecipe.name+'，可补充要求。'):"描述你想要生成的画面，@ 引用素材"}
            onFocus={() => {
              setOpenMenu(null);
              setOpenPresetCat(null);
            }}
            onMentionStateChange={(q) => {
              setMentionQuery(q);
              if (q !== null) setMentionSearch(q);
              else {
                setMentionSearch('');
                setMentionCategory(null);
              }
            }}
          />

          {mentionQuery !== null && (() => {
            const q = (mentionSearch || '').trim().toLowerCase();
            const imageCanvasNodes = nodes.filter((n) => n.id !== node.id && (n.kind === 'image' || n.kind === 'director'));
            const videoCanvasNodes = nodes.filter((n) => n.id !== node.id && n.kind === 'video');
            const audioCanvasNodes = nodes.filter((n) => n.id !== node.id && n.kind === 'audio');
            const textCanvasNodes = nodes.filter((n) => n.id !== node.id && !n.material && n.kind === 'text');
            const libraryImageAssets = assets.filter((a) => a.type === 'image').slice(0, 12);

            const categoriesList: Array<{
              key: 'image' | 'video' | 'audio' | 'text' | 'asset';
              label: string;
              Icon: React.ComponentType<{ className?: string }>;
              hasSub: boolean;
              count: number;
            }> = [
              { key: 'image', label: '图片', Icon: ImageIcon, hasSub: true, count: imageCanvasNodes.length },
              { key: 'video', label: '视频', Icon: Play, hasSub: true, count: videoCanvasNodes.length },
              { key: 'audio', label: '音频', Icon: AudioLines, hasSub: true, count: audioCanvasNodes.length },
              { key: 'text', label: '文本', Icon: FileText, hasSub: true, count: textCanvasNodes.length },
              { key: 'asset', label: '资产', Icon: FolderClosed, hasSub: libraryImageAssets.length > 0 || characters.length > 0, count: libraryImageAssets.length + characters.length },
            ];

            const flatMatches = q
              ? [
                  ...visualRefs
                    .filter((r) => r.title.toLowerCase().includes(q) || `图片 ${r.picIdx}`.includes(q) || `图${r.picIdx}`.includes(q))
                    .map((r) => ({
                      key: `m-ref-${r.key}`,
                      label: r.title,
                      sub: `已引用 · 图片 ${r.picIdx}`,
                      thumbUrl: r.thumbUrl,
                      onPick: () => {
                        insertTagAtCursor(r.picTag, r.title, {
                          replaceMention: true,
                          thumbOverride: { thumbUrl: r.thumbUrl, title: r.title, picIdx: r.picIdx },
                        });
                        closeMentionMenu();
                      },
                    })),
                  ...nodes
                    .filter(
                      (n) =>
                        n.id !== node.id &&
                        ['image', 'video', 'audio', 'text', 'director'].includes(n.kind) &&
                        !visualRefs.some((r) => r.sourceNodeId === n.id) &&
                        n.title.toLowerCase().includes(q)
                    )
                    .map((n) => ({
                      key: `m-node-${n.id}`,
                      label: n.title,
                      sub: n.kind === 'image' ? '画布图片' : n.kind === 'video' ? '画布视频' : n.kind === 'audio' ? '画布音频' : '画布文本',
                      thumbUrl: n.kind === 'director' ? n.directorData?.snapshotUrl : (n.lastFrameUrl || n.mediaUrl),
                      onPick: () => attachAndInsertCanvasNode(n, true),
                    })),
                  ...characters
                    .filter((c) => c.name.toLowerCase().includes(q))
                    .map((c) => ({
                      key: `m-char-${c.id}`,
                      label: c.name,
                      sub: '角色库',
                      thumbUrl: c.imageUrl,
                      onPick: () => {
                        if (c.imageUrl) {
                          attachAndInsertImageUrl(c.imageUrl, c.name, true);
                        } else {
                          promptEditorRef.current?.insertTokenAtCursor(c.prompt || c.name, { replaceMention: true });
                          closeMentionMenu();
                        }
                      },
                    })),
                  ...libraryImageAssets
                    .filter((a) => a.name.toLowerCase().includes(q))
                    .map((a) => ({
                      key: `m-asset-${a.id}`,
                      label: a.name,
                      sub: '资产库',
                      thumbUrl: a.url,
                      onPick: () => attachAndInsertImageUrl(a.url, a.name, true),
                    })),
                ]
              : [];

            return (
              <div
                data-console-pop="mention"
                ref={(menu) => {
                  if (!menu) return;
                  menu.style.translate = '';
                  const box = menu.getBoundingClientRect();
                  const shift = Math.max(56 - box.top, Math.min(0, window.innerHeight - box.bottom - 12));
                  menu.style.translate = '0 ' + shift + 'px';
                }}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
                }}
                className={`absolute left-3.5 z-[60] w-[228px] rounded-[16px] border border-white/[0.1] bg-[#1E1E20]/[0.92] p-2 shadow-[0_20px_56px_rgba(0,0,0,0.78)] backdrop-blur-2xl ${
                  topPopDir
                }`}
              >
                {/* Search bar */}
                <div className="mb-2 flex items-center gap-1.5 rounded-[10px] border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5">
                  <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  <input
                    value={mentionSearch}
                    onChange={(e) => setMentionSearch(e.target.value)}
                    placeholder="搜索"
                    className="w-full bg-transparent text-[12px] text-zinc-100 placeholder-zinc-500 outline-none select-text"
                  />
                </div>

                {q ? (
                  <div className="max-h-[220px] space-y-0.5 overflow-y-auto">
                    {flatMatches.length === 0 ? (
                      <div className="py-4 text-center text-[11.5px] text-zinc-500">未找到匹配素材</div>
                    ) : (
                      flatMatches.map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            item.onPick();
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] text-zinc-200 hover:bg-white/[0.08]"
                        >
                          {item.thumbUrl ? (
                            <img src={item.thumbUrl} alt="" className="h-5 w-5 shrink-0 rounded object-cover" />
                          ) : (
                            <ImageIcon className="h-4 w-4 shrink-0 text-zinc-400" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[12px] text-zinc-100">{item.label}</div>
                            <div className="text-[10px] text-zinc-500">{item.sub}</div>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {/* 已引用 section (matches Screenshot 2) */}
                    {visualRefs.length > 0 && (
                      <div>
                        <div className="px-2 pb-1 text-[11px] font-medium text-zinc-500">已引用</div>
                        <div className="max-h-[120px] space-y-0.5 overflow-y-auto">
                          {visualRefs.map((ref) => (
                            <button
                              key={`cited-${ref.key}`}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                insertTagAtCursor(ref.picTag, ref.title, {
                                  replaceMention: true,
                                  thumbOverride: { thumbUrl: ref.thumbUrl, title: ref.title, picIdx: ref.picIdx },
                                });
                                closeMentionMenu();
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] text-zinc-100 transition-colors hover:bg-white/[0.08]"
                            >
                              {ref.thumbUrl && !ref.isVideoThumb ? (
                                <img
                                  src={ref.thumbUrl}
                                  alt=""
                                  className="h-5 w-5 shrink-0 rounded-[5px] object-cover ring-1 ring-white/15"
                                />
                              ) : (
                                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] bg-ui-500/20 text-[10px] font-semibold text-ui-300">
                                  {ref.picIdx}
                                </span>
                              )}
                              <span className="truncate flex-1">{ref.title}</span>
                              <span className="shrink-0 text-[10px] text-zinc-500">图{ref.picIdx}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 素材引用 section (matches Screenshot 2: 图片 / 视频 / 音频 / 文本 / 资产) */}
                    <div>
                      <div className="px-2 pb-1 text-[11px] font-medium text-zinc-500">素材引用</div>
                      <div className="space-y-0.5">
                        {categoriesList.map(({ key, label, Icon, hasSub }) => {
                          const isOpenSub = mentionCategory === key;
                          const subNodes =
                            key === 'image'
                              ? imageCanvasNodes
                              : key === 'video'
                                ? videoCanvasNodes
                                : key === 'audio'
                                  ? audioCanvasNodes
                                  : key === 'text'
                                    ? textCanvasNodes
                                    : [];
                          return (
                            <div
                              key={key}
                              className="relative"
                              onMouseEnter={() => setMentionCategory(key)}
                            >
                              <button
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  if (key === 'asset' && !hasSub) {
                                    closeMentionMenu();
                                    openAssetModal('history', node.id);
                                  } else {
                                    setMentionCategory(isOpenSub ? null : key);
                                  }
                                }}
                                className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[12.5px] transition-colors ${
                                  isOpenSub ? 'bg-white/[0.09] text-white' : 'text-zinc-200 hover:bg-white/[0.07]'
                                }`}
                              >
                                <span className="flex items-center gap-2.5">
                                  <Icon className="h-4 w-4 text-zinc-300 stroke-[1.7]" />
                                  <span>{label}</span>
                                </span>
                                {key !== 'asset' && <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />}
                              </button>

                              {/* Side flyout submenu */}
                              {isOpenSub && (
                                <div className="absolute left-[calc(100%+8px)] top-0 z-[65] max-h-[240px] w-[224px] overflow-y-auto rounded-[14px] border border-white/[0.1] bg-[#1E1E20]/[0.92] p-1.5 shadow-[0_18px_46px_rgba(0,0,0,0.78)] backdrop-blur-2xl">
                                  {key === 'asset' ? (
                                    <>
                                      {characters.slice(0, 6).map((c) => (
                                        <button
                                          key={`sub-char-${c.id}`}
                                          type="button"
                                          onMouseDown={(e) => {
                                            e.preventDefault();
                                            if (c.imageUrl) {
                                              attachAndInsertImageUrl(c.imageUrl, c.name, true);
                                            } else {
                                              promptEditorRef.current?.insertTokenAtCursor(c.prompt || c.name, { replaceMention: true });
                                              closeMentionMenu();
                                            }
                                          }}
                                          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] text-zinc-200 hover:bg-white/[0.08]"
                                        >
                                          {c.imageUrl ? (
                                            <img src={c.imageUrl} alt="" className="h-5 w-5 shrink-0 rounded object-cover" />
                                          ) : (
                                            <Users className="h-3.5 w-3.5 shrink-0 text-ui-400" />
                                          )}
                                          <span className="truncate">{c.name}</span>
                                        </button>
                                      ))}
                                      {libraryImageAssets.map((a) => (
                                        <button
                                          key={`sub-asset-${a.id}`}
                                          type="button"
                                          onMouseDown={(e) => {
                                            e.preventDefault();
                                            attachAndInsertImageUrl(a.url, a.name, true);
                                          }}
                                          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] text-zinc-200 hover:bg-white/[0.08]"
                                        >
                                          <img src={previewUrl(a.url)||a.url} alt="" className="h-5 w-5 shrink-0 rounded object-cover" />
                                          <span className="truncate">{a.name}</span>
                                        </button>
                                      ))}
                                      <button
                                        type="button"
                                        onMouseDown={(e) => {
                                          e.preventDefault();
                                          closeMentionMenu();
                                          openAssetModal('history', node.id);
                                        }}
                                        className="mt-1 flex w-full items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] py-1.5 text-[11px] text-ui-300 hover:bg-white/[0.1]"
                                      >
                                        打开完整资产库…
                                      </button>
                                    </>
                                  ) : subNodes.length === 0 ? (
                                    <div className="px-2 py-3 text-center text-[11px] text-zinc-500">
                                      画布暂无可引用的{label}节点
                                    </div>
                                  ) : (
                                    subNodes.map((n) => {
                                      const tUrl =
                                        n.kind === 'director'
                                          ? n.directorData?.snapshotUrl
                                          : n.lastFrameUrl || (n.kind === 'image' ? n.mediaUrl : undefined);
                                      return (
                                        <button
                                          key={`sub-n-${n.id}`}
                                          type="button"
                                          onMouseDown={(e) => {
                                            e.preventDefault();
                                            attachAndInsertCanvasNode(n, true);
                                          }}
                                          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] text-zinc-200 hover:bg-white/[0.08]"
                                        >
                                          {tUrl ? (
                                            <img src={previewUrl(tUrl)||tUrl} alt="" className="h-5 w-5 shrink-0 rounded-[4px] object-cover" />
                                          ) : (
                                            <Icon className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                                          )}
                                          <span className="truncate flex-1">{n.title}</span>
                                        </button>
                                      );
                                    })
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>

        <div hidden={!!node.imageRecipe} className="text-right px-3 text-[11px] text-neutral-500">总字数 {(node.prompt||'').length}</div>
        {/* ===== LAYER 3: Single-Row Compact Params & Generate Trigger Bar ===== */}
        <div className="studio-params flex flex-wrap items-center justify-between gap-1 px-2 py-1 rounded-b-[18px]">
          {/* Left: Model Dropdown + Mode Dropdown + Aggregated Param Capsule */}
          <div className="flex items-center gap-1.5 shrink-0">
            {/* Model selector */}
            <div hidden={!isVideo&&isUpscaleMode} className="relative" data-console-pop="model">
              <button
                type="button"
                ref={modelButton} aria-expanded={openMenu==='model'} onClick={() => toggleMenu('model')}
                className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/[0.08] bg-white/[0.04] px-2.5 text-[12px] text-zinc-100 hover:bg-white/[0.09]"
              >
                <ModelMark id={activeModel.id} video={isVideo}/>
                <span className="max-w-[114px] truncate" title={version.label}>{version.label.replace(/^GPT Image (2\.[56]) /,'GPT $1 ').replace(/^Google Veo /,'Veo ').replace(/^Minimax Hailuo /i,'海螺 ').replace(/^Seedance 2.0 Fast$/,'Seedance 2 Fast')}</span>{node.modelPreset?.startsWith("custom:")&&<span title="尺寸、时长、音轨及提示词以工作流实际映射为准，右键检查和绑定" className="text-[10px] text-ui-300">右键查映射</span>}
                <ChevronDown className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
              </button>
              {modelRect && (
                <div className="model-picker" onWheel={e=>e.stopPropagation()} style={{
                   left:Math.max(6,Math.min(modelRect.left-6,viewport.w-242)),
                   ...(modelRect.top>=viewport.h-modelRect.bottom?{bottom:viewport.h-modelRect.top+5,maxHeight:modelRect.top-12}:{top:modelRect.bottom+5,maxHeight:viewport.h-modelRect.bottom-12})
                }}>
                  <div className="model-search">
                    <input value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>e.stopPropagation()} placeholder="搜索模型"/>
                    <button disabled={syncing} title="刷新模型列表" onClick={()=>loadModels(true)} className={syncing?'animate-spin':''}>↻</button>
                  </div>
                  <div className="model-rows">
                  {menuModels.map(({model:m,family},i)=><button data-new-family={i>0&&family!==menuModels[i-1].family} key={m.id+':'+m.value} title={m.label} aria-pressed={activeModel.id===m.id&&version.value===m.value} onClick={()=>{rememberModel(node.kind,m.id,m.value);updateNode(node.id,{modelPreset:m.id,
                    ...(m.field?{hfOptions:{...node.hfOptions,[m.id]:{...node.hfOptions?.[m.id],[m.field]:m.value}}}:{}),
                    ...(m.id==='minimax_hailuo'?{resolutionTier:'768P',clipDuration:6}:m.id==='veo3_1'&&!([4,6,8].includes(node.clipDuration||0))?{clipDuration:6}:{}),
                    ...(m.id==='seedance_2_0'&&m.value==='fast'&&node.resolutionTier!=='480P'?{resolutionTier:'720P'}:{}),...(m.id==='kling_4_5_preview'?{resolutionTier:'1080P'}:m.id==='kling_4_0_flash'?{resolutionTier:'720P'}:{})});setQuery('');setOpenMenu(null)}}><ModelMark id={m.id} video={isVideo}/><span>{m.label}</span>{activeModel.id===m.id&&version.value===m.value&&<svg width="12" height="12" viewBox="0 0 12 12"><path d="M1 6l3.5 3.5L11 2" fill="none" stroke="currentColor"/></svg>}</button>)}
                  </div>

                </div>
              )}
            </div>

            {/* Mode selector */}
            <div hidden={!!node.imageRecipe} className="relative" data-console-pop="mode">
              <button
                type="button"
                onClick={() => toggleMenu('mode')}
                className="flex h-8 items-center gap-1 rounded-xl border border-white/[0.08] bg-white/[0.04] px-2.5 text-[12px] text-zinc-200 hover:bg-white/[0.09]"
              >
                <span>{task?(task==='video_extension'?'视频延长':'视频编辑'):isVideo ? videoModeLabels[node.videoMode || 't2v'] : imageModeLabels[node.imageMode || 't2i']}</span>
                <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
              </button>
              {openMenu === 'mode' && (
                <div className={`absolute ${bottomPopDir} left-0 z-50 w-[180px] rounded-[14px] libtv-glass p-1.5 text-[12px]`}>
                  {isVideo
                    ? (Object.entries(videoModeLabels).filter(([k])=>!k.startsWith('upscale')&&k!=='controlnet_union') as Array<[VideoGenMode, string]>).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => {
                            updateNode(node.id, {
                              videoMode: k,
                              hfOptions:{...node.hfOptions,[activeModel.id]:Object.fromEntries(Object.entries(node.hfOptions?.[activeModel.id]||{}).filter(([key])=>!['mode','extension_mode'].includes(key)))},
                              modelPreset:activeModel.id,
                            });
                            setOpenMenu(null);
                          }}
                          className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left ${
                            (node.videoMode || 't2v') === k ? 'bg-ui-500/20 text-white' : 'text-zinc-300 hover:bg-white/[0.07]'
                          }`}
                        >
                          <span>{lbl}</span>
                          {k === 'ref2va' && <span className="text-[10px] text-ui-300">多图</span>}
                        </button>
                      ))
                    : (Object.entries(imageModeLabels).filter(([k])=>!k.startsWith('upscale')&&k!=='controlnet_union') as Array<[ImageGenMode, string]>).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => {
                            updateNode(node.id, { imageMode: k });
                            setOpenMenu(null);
                          }}
                          className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left ${
                            (node.imageMode || 't2i') === k ? 'bg-ui-500/20 text-white' : 'text-zinc-300 hover:bg-white/[0.07]'
                          }`}
                        >
                          <span>{lbl}</span>
                        </button>
                      ))}
                </div>
              )}
            </div>

            {/* Aggregated Parameter Capsule */}
            <div hidden={!isVideo&&isUpscaleMode} className="relative" data-console-pop="params">
              <button
                type="button"
                ref={paramButton} aria-expanded={openMenu==='params'} onClick={() => toggleMenu('params')}
                className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/[0.08] bg-white/[0.04] px-2.5 text-[11.5px] text-zinc-200 hover:bg-white/[0.09]"
              >
                <AspectGlyph ratio={node.aspect||'16:9'}/><span>{node.aspect || '16:9'}</span>{quality&&<span>{qualityName(String(quality))}</span>}
                <span className="text-zinc-600">·</span>
                <span>{node.resolutionTier || (isVideo ? '720P' : '1K')}</span>
                {isVideo && (
                  <>
                    <span className="text-zinc-600">·</span>
                    <span>{node.clipDuration || 5}s</span>
                  </>
                )}
                <span className="text-zinc-600">·</span>
                <span>{node.batchCount || 1}{isVideo ? '个' : '张'}</span>
                {isVideo && info.fields?.some(f=>['generate_audio','sound'].includes(f.name)) && (
                  <span className="ml-0.5 inline-flex items-center gap-0.5 rounded bg-ui-500/15 px-1.5 py-0.5 text-[10px] text-ui-300">
                    {node.nativeAudio !== false ? (
                      <Volume2 className="h-3 w-3" />
                    ) : (
                      <VolumeX className="h-3 w-3 text-zinc-500" />
                    )}
                  </span>
                )}
                <ChevronDown size={12} className={openMenu==="params"?"rotate-180":""}/>
              </button>
              {openMenu === 'params' && anchor && (
                <div className="hf-popup" style={{
                  left:Math.max(8,Math.min(anchor.left,viewport.w-348)),
                  ...(anchor.top>=viewport.h-anchor.bottom
                    ?{bottom:viewport.h-anchor.top+6,maxHeight:anchor.top-12}
                    :{top:anchor.bottom+6,maxHeight:viewport.h-anchor.bottom-12})
                }} onWheel={e=>e.stopPropagation()}>
                  <HiggsParams key={activeModel.id} node={node} model={activeModel.id} info={info} update={patch=>updateNode(node.id,patch)}/>
                </div>
              )}
            </div>
          </div>

          {/* Right: Magic Polish + Translate + Advanced Settings + Generate Button */}
          <div className="flex shrink-0 items-center gap-1.5">
            <>
            {(polishing || translating) && <button type="button" className="whitespace-nowrap text-xs text-ui-300" onClick={() => refine(translating)}>{translating ? "翻译" : "润色"} {elapsed}s · 取消</button>}
            <button
              type="button"
              onClick={()=>refine(false)}
              disabled={translating}
              title={polishing ? '正在润色提示词…（再次点击可取消）' : '提示词魔法润色（按当前模型、画幅和生成模式优化，支持离线规则及大模型 API）'}
              className={`flex h-8 w-8 items-center justify-center rounded-xl border transition-colors ${
                polishing
                  ? 'border-ui-400/45 bg-ui-500/15 text-ui-300'
                  : 'border-white/[0.07] bg-white/[0.04] text-zinc-300 hover:bg-white/[0.1] hover:text-ui-300'
              }`}
            >
              {polishing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={()=>refine(true)}
              disabled={polishing}
              title={translating ? '正在翻译提示词…（再次点击可取消）' : '中英双语提示词互译（需配置大模型 API 或本机 Ollama）'}
              className={`flex h-8 w-8 items-center justify-center rounded-xl border transition-colors ${
                translating
                  ? 'border-ui-400/45 bg-ui-500/15 text-ui-300'
                  : 'border-white/[0.07] bg-white/[0.04] text-zinc-300 hover:bg-white/[0.1] hover:text-white'
              }`}
            >
              {translating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Languages className="h-3.5 w-3.5" />}
            </button>

            </>
            {isBusy ? (
              <button
                type="button"
                onClick={handleStopRender}
                title="取消任务，已提交的任务可能仍会扣费"
                aria-label="取消任务"
                className="group/cancel grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-white/[.06] text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
              >
                <Loader2 className="h-4 w-4 animate-spin group-hover/cancel:hidden motion-reduce:animate-none" />
                <Square className="hidden h-3 w-3 fill-current group-hover/cancel:block" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleGenerate} disabled={!hasInput||!!node.cloudImport} aria-label="生成"
                title={node.cloudImport?"请先完成素材导入":!hasInput?"请输入提示词或添加参考素材":
                  comfy.connected
                    ? quote.error||((quote.reference?'参考素材按实际扣费 · ':'')+(quote.total!=null?'预计 '+quote.total+' 积分 · ':'')+'等待 '+queueJobs.filter(j=>j.status==='queued').length+' 项 · '+(median?'同工作流与模式历史中位耗时 '+Math.round(median)+' 秒':'正在收集耗时数据'))
                    : comfy.mode === 'cloud'
                      ? '云端 Higgsfield 未连通，点击重新检测或前往配置'
                      : '本地 Higgsfield 未启动，点击重新检测或启动 Higgsfield'
                }
                className="editor-generate"
              >
                <Zap size={13} fill="currentColor" strokeWidth={1.7}/>
                {quote.total!=null?(quote.reference?'≈':'')+quote.total:comfy.connected?'生成':'连接'}
              </button>
            )}
          </div>
        </div>
      </div>

      {expanded&&<button type="button" className="editor-grip" title="拖动调整宽高" aria-label="调整编辑窗大小" {...editor.grip}/>}
      {/* Optional API JSON Inspection Modal */}
      {graphPreviewJson && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm" onClick={e=>{if(e.target===e.currentTarget)setGraphPreviewJson(null)}}>
          <div className="flex max-h-[80vh] w-full max-w-[680px] flex-col rounded-2xl libtv-glass">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
              <span className="text-[13px] font-medium text-zinc-100">实时编译的 Higgsfield API Prompt JSON</span>
              <button type="button" onClick={() => setGraphPreviewJson(null)} className="text-zinc-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <pre className="overflow-auto p-4 text-[11px] leading-relaxed text-ui-200 select-text">{graphPreviewJson}</pre>
          </div>
        </div>
      )}
    </div>
    </>
  );
};

// These hints are UI copy only. Generation uses the editable instruction on the node.
const portraitHint='点击生成，直接基于当前图像生成带正面肖像特写的白底三视图；支持通过文本/参考图生成。'
const recipeHints:Record<string,string>={
 '多机位九宫格':'基于当前图生成 9 格连续分镜，让动作和剧情逐格推进。可补充故事走向。',
 '角色三视图':portraitHint,
 '角色脸部三视图':portraitHint,
 '角色设定图':'点击生成，直接基于当前图像生成完整的角色设定图；支持通过文本/参考图生成。',
 '场景设定图':'点击生成，直接基于当前图像生成完整的场景设定图；支持通过文本/参考图生成。',
 '产品设定图':'点击生成，直接基于当前图像生成完整的产品设定图；支持通过文本/参考图生成。',
 '剧情推演四宫格':'点击生成，直接基于当前图像进行4宫格剧情推演；支持文生/参考图生成。',
 '25宫格连贯分镜':'点击生成，直接基于当前图像进行25宫格剧情推演；支持文生/参考图生成。',
 '电影级光影校正':'点击生成，直接对当前图像进行电影机光影矫正、景别视角；支持通过文本/参考图生成。',
 '画面推演- 3秒后':'基于物理逻辑，推演3秒后的动作起因。',
 '画面推演- 5秒前':'基于物理逻辑，反推5秒前的动作起因。'
}
function RecipeBadge({node}:{node:CanvasNode}){
 const recipe=node.imageRecipe!
 const dialog=useRef<HTMLDialogElement>(null)
 const [items,list]=useState<Template[]>([])
 const [index,select]=useState(0)
 const [mask,maskSet]=useState(false)
 const [error,warn]=useState('')
 const strip=useRef<HTMLDivElement>(null)
 const [renaming,rename]=useState(false)
 const oldTitle=useRef("")
 const active=items[index]
 function unique(rows:Template[],base:string){
   let name=base
   for(let i=2;rows.some(t=>t.title===name);i++)name=base+' '+i
   return name
 }
 function choose(i:number){
   rename(false);select(i);warn('')
   requestAnimationFrame(()=>strip.current?.children[i]?.scrollIntoView({block:'nearest',inline:'nearest'}))
 }
 function open(){
   const {items:rows}=library(recipe.name)
   let i=rows.findIndex(t=>t.id===recipe.templateId)
   if(i<0)i=rows.findIndex(t=>t.title===recipe.templateName)
   if(i<0)i=rows.findIndex(t=>t.text===recipe.instruction)
   if(i<0&&!recipe.templateName)i=0
   if(i<0)i=rows.push({id:crypto.randomUUID(),title:unique(rows,recipe.templateName||'当前方案'),text:recipe.instruction})-1
   list(rows);choose(i);maskSet(!!recipe.maskFaces);dialog.current?.showModal()
 }
 function startRename(i:number,title:string){
   choose(i);oldTitle.current=title;rename(true)
 }
 function add(){
   const title=unique(items,'新方案')
   list([...items,{id:crypto.randomUUID(),title,text:''}])
   startRename(items.length,title)
 }
 function edit(patch:Partial<Template>){
   list(items.map((t,i)=>i===index?{...t,...patch}:t));warn('')
 }
 function apply(remove=false){
   if(!remove){
     const rows=items.map(t=>({...t,title:t.title.trim(),text:t.text.trim()}))
     const invalid=rows.findIndex((t,i)=>!t.title||!t.text||rows.findIndex(x=>x.title===t.title)!==i)
     if(invalid>=0){choose(invalid);warn('请填写提示词和不重复的方案名');return}
     try{saveLibrary(recipe.name,rows,rows[index].title)}catch{warn('本机存储不可用，未保存');return}
   }
   useStudioStore.getState().updateNode(node.id,{imageRecipe:remove?undefined:{...recipe,templateId:active.id,templateName:active.title.trim(),instruction:active.text.trim(),maskFaces:mask}})
   dialog.current?.close()
 }
 return <>
   <button type="button" className="recipe-badge" title={recipe.name+' · 查看或编辑提示词'}
     onClick={open}>
     <ImageIcon size={15}/><span>{recipe.name}</span><SlidersHorizontal size={12}/>
   </button>
   {createPortal(<dialog className="recipe-settings" ref={dialog} aria-label={recipe.name+'设置'}
     onMouseDown={e=>e.stopPropagation()} onClick={e=>{if(e.currentTarget===e.target)dialog.current?.close()}}>
     <section>
       <header>{recipe.name}<button title="关闭" onClick={()=>dialog.current?.close()}><X size={16}/></button></header>
       {active&&<>
         <div className="recipe-switch">
           <div ref={strip}>{items.map((t,i)=>renaming&&index===i?
             <input key={t.id} autoFocus aria-label="方案名称" maxLength={40} value={t.title}
               onFocus={e=>e.target.select()} onChange={e=>edit({title:e.target.value})}
               onBlur={()=>rename(false)} onKeyDown={e=>{
                 e.stopPropagation()
                 if(e.nativeEvent.isComposing)return
                 if(e.key==='Escape'){e.preventDefault();edit({title:oldTitle.current});rename(false)}
                 if(e.key==='Enter'){e.preventDefault();rename(false)}
               }}/>:
             <button key={t.id} title={t.title+' · 双击改名'} aria-pressed={index===i}
               onClick={()=>choose(i)} onDoubleClick={()=>startRename(i,t.title)}
               onKeyDown={e=>{if(e.key==='F2'){e.preventDefault();startRename(i,t.title)}}}>{t.title||'未命名'}</button>)}</div>
           <button aria-label="添加方案" title="添加方案" onClick={add}><Plus size={16}/></button>
           {!active.fixed&&<button className="recipe-delete" aria-label="删除方案" title="删除当前方案"
             onClick={()=>{list(items.filter((_,i)=>i!==index));choose(Math.max(0,index-1))}}><X size={14}/></button>}
         </div>
         <textarea aria-label="基础提示词" placeholder="输入这套方案的提示词…" value={active.text} onChange={e=>edit({text:e.target.value})}/>
         {recipe.name==='角色三视图'&&<label><input type="checkbox" checked={mask} onChange={e=>maskSet(e.target.checked)}/> 全身像人脸抹除，保留清晰肖像</label>}
         {error&&<span role="alert">{error}</span>}
         <footer><button onClick={()=>apply(true)}>移除预设</button><button onClick={()=>apply()}>应用</button></footer>
       </>}
     </section>
   </dialog>,document.body)}
 </>
}
