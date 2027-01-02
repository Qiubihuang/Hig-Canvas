import {tidyCanvas} from '../tidyCanvas'
import {imageProvider,useChatImageOptions,guidedPrompt} from './imageProvider'
import {observeIdle} from './idle'
import {navigationPan,stopNavigationPan} from './navigationPan'
import {rememberSettings,readSettings} from '../data/nodeDefaults'
import {emptyMediaSize} from '../videoSize'
import {lastModel} from '../data/modelOrder'
import {editLive} from './liveEdit'
import {approve,liveRecord,mergeArchive,projectItems,readProduction,takesOf,takePatch,type Production} from './production'
import {regroup,exactGroup,arrangeMembers,downstreamInputs,readingOrder} from '../groupLayout'
import {linkedMaterials} from '../data/material'
import {mediaSize,sourceSize,videoSize} from '../videoSize'

import {clearFixed} from '../geometry'
import { create } from 'zustand';
import type {
  AssetItem,
  AutosaveSettings,
  AutosaveSnapshotItem,
  CanvasEdge,
  CanvasNode,
  CanvasTabPage,
  CharacterItem,
  ComfyStatus,
  CustomWorkflowItem,
  HardwareInfo,
  LlmConfig,
  NodeGroup,
  NodeKind,
  PromptSkillItem,
  QueueJobItem,
  ScriptBible,
  ScriptShot,
  SkillTemplate,
} from '../types/canvas';
import { NODE_DEFAULTS, generationSettings, VIDEO_MODEL_PRESETS, IMAGE_MODEL_PRESETS, composeStudioPrompt } from '../data/presets';
import { api } from '../services/api';
import { formatElapsedZh } from '../utils/timeFormat';

let idSeq = 1;
const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${idSeq++}`;

export type ToolMode = 'select' | 'connect' | 'hand';
export type SidebarTab = null | 'plaza' | 'assets' | 'add' | 'tools' | 'workflows' | 'cloud';
function pinnedTab():SidebarTab {
  try {
    if(localStorage.getItem('hig.sidebarPinned')==='1'){
      const tab=localStorage.getItem('hig.pinnedTab')??(localStorage.getItem('hig.assets.assetTab')==='cloud'?'assets':null)
      return (['plaza','assets','add','tools'] as const).find(t=>t===tab)??null
    }
  } catch {}
  return null
}

interface ToastMsg {
  id: string;
  text: string;
  tone?: 'info' | 'success' | 'error';
}

type NodeField = keyof CanvasNode
interface NodeEdit {
  input:number
  id:string
  fields:NodeField[]
  time:number
}
function viewport({panX,panY,zoom}:StudioState) {
  return {panX,panY,zoom}
}
interface HistorySnapshot {
  view?:ReturnType<typeof viewport>
  edit?:NodeEdit
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  groups: NodeGroup[];
}

interface StudioState {
  production:Production;
  projectId: string;
  restoreId?: string;
  projectName: string;
  canvases: CanvasTabPage[];
  activeCanvasId: string;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  groups: NodeGroup[];
  selectedNodeIds: string[];
  selectedEdgeId: string | null;
  historyPast: HistorySnapshot[];
  historyFuture: HistorySnapshot[];
  canvasHistories: Record<string, { past: HistorySnapshot[]; future: HistorySnapshot[] }>;
  saveStatus: 'saved' | 'saving' | 'unsaved';
  autosaveSettings: AutosaveSettings;
  autosaveSnapshots: AutosaveSnapshotItem[];
  autosavesDir: string;
  lastAutosaveAt: string | null;

  // Viewport transform
  panX: number;
  panY: number;
  zoom: number;
  toolMode: ToolMode;
  snapToGrid: boolean;
  showGrid: boolean;

  // Sidebar, Editor Dock, Overlays & modals
  activeSidebarTab: SidebarTab;
  sidebarExpanded: boolean;
  editorDockOpen: boolean;
  queueDrawerOpen: boolean;
  minimapOpen: boolean;
  videoToolsModal: { open: boolean; initialTab: 'keyframes' | 'trim' | 'crop'; videoUrl?: string };
  compareModal: { beforeUrl: string; afterUrl: string; title: string; mediaType?: 'image' | 'video' } | null;
  imagePreviewModal: { url: string; title: string; resolution?: string } | null;
  boardPreviewId?:string;
  agentAttachedNodeIds: string[];
  agentAttachedAssets: AssetItem[];
  agentPickMode: boolean;
  expandedPanelNodeId: string | null;
  storyboardOpen: boolean;
  mcpEditing:boolean;
  agentImageDraft: string;
  agentOpen: boolean;
  agentRunning: boolean;
  assetModalOpen: boolean;
  assetModalMode: 'history' | 'characters';
  assetModalCallbackNodeId: string | null;
  hardwareModalOpen: boolean;

  // Server data
  hardware: HardwareInfo | null;
  comfy: ComfyStatus;
  assets: AssetItem[];
  characters: CharacterItem[];
  skills: SkillTemplate[];
  promptSkills: PromptSkillItem[];
  customWorkflows: CustomWorkflowItem[];
  skillsDir: string;
  llmConfig: LlmConfig | null;
  queueJobs: QueueJobItem[];
  toasts: ToastMsg[];

  // Actions
  pushToast: (text: string, tone?: 'info' | 'success' | 'error') => void;
  bootstrap: (replaceProject?: boolean, restoredProject?: Record<string,unknown>) => Promise<void>;
  refreshHardware: () => Promise<void>;
  refreshComfy: () => Promise<void>;
  refreshAssets: () => Promise<void>;
  refreshCharacters: () => Promise<void>;
  refreshSkills: () => Promise<void>;
  refreshPromptSkills: (maxAgeMs?: number) => Promise<void>;
  refreshCustomWorkflows: () => Promise<void>;
  refreshQueue: () => Promise<void>;
  saveLlmConfig: (patch: Partial<LlmConfig>) => Promise<void>;

  setProjectName: (name: string) => void;
  switchCanvas: (canvasId: string) => void;
  createCanvas: (copyId?:string) => void;
  deleteCanvas: (canvasId: string) => void;
  pushHistory: (reason?:'layout') => void;
  batchEdit: (edit: () => void) => void;
  undo: () => void;
  redo: () => void;
  setSidebarTab: (tab: SidebarTab) => void;
  setSidebarExpanded: (expanded: boolean) => void;
  setEditorDockOpen: (open: boolean) => void;
  setQueueDrawerOpen: (open: boolean) => void;
  toggleMinimap: () => void;
  openVideoToolsModal: (tab?: 'keyframes' | 'trim' | 'crop', videoUrl?: string) => void;
  closeVideoToolsModal: () => void;
  openCompareModal: (payload: { beforeUrl: string; afterUrl: string; title: string; mediaType?: 'image' | 'video' }) => void;
  closeCompareModal: () => void;
  openImagePreviewModal: (payload: { url: string; title: string; resolution?: string }) => void;
  closeImagePreviewModal: () => void;
  runSelectedChain: (ids: string[]) => Promise<void>;
  prepareGeneration: (requests: GenerationRequest[], count?:number) => {nodeId:string;title:string;seed:number}[];
  setViewport: (panX: number, panY: number, zoom: number) => void;
  setZoom: (zoom: number, centerX?: number, centerY?: number) => void;
  fitView: (vw: number, vh: number) => void;
  focusNode: (id: string, preservedZoom?:number, animate?:boolean) => void;
  setToolMode: (mode: ToolMode) => void;
  toggleSnapGrid: () => void;

  addNodes: (items: {kind:NodeKind,x:number,y:number,overrides?:Partial<CanvasNode>}[]) => CanvasNode[];
  addNode: (kind: NodeKind, x: number, y: number, overrides?: Partial<CanvasNode>) => CanvasNode;
  addDownstream: (kind:NodeKind,x:number,y:number,ids:string[])=>CanvasNode|undefined;
  unlinkMaterial: (id:string,key:string)=>void;
  updateNode: (id: string, patch: Partial<CanvasNode>) => void;
  openImageEdit: (nodeId:string,source:string,working:string)=>void;
  moveNodes: (ids: string[], dx: number, dy: number) => void;
  duplicateNodes: (ids: string[], options?: {
    offset?: {x:number;y:number};
    source?: Pick<HistorySnapshot,'nodes'|'edges'>;
    drag?: boolean;
  }) => string[];
  alignSelected: (mode: 'left' | 'top' | 'centerX' | 'row' | 'column' | 'grid') => void;
  deleteSelected: () => void;
  deleteNodeById: (id: string) => void;
  selectNodes: (ids: string[]) => void;
  selectEdge: (id: string | null) => void;
  addEdge: (sourceId: string, targetId: string, role?: CanvasEdge['role'], label?: string) => void;
  deleteEdge: (id: string) => void;
  reorderIncomingEdge: (targetId: string, edgeId: string, direction: -1 | 1) => void;
  moveIncomingEdge: (targetId: string, fromEdgeId: string, toEdgeId: string) => void;
  groupSelected: () => void;
  ungroupSelected: () => void;
  autoLayout: () => void;

  attachNodesToAgent: (ids: string[]) => void;
  toggleAttachedNodeForAgent: (id: string) => void;
  setAgentPickMode: (active: boolean) => void;
  attachAssetToAgent: (asset: AssetItem) => void;
  removeAttachedAsset: (id: string) => void;
  clearAgentAttachments: () => void;
  sendSelectedToEditor: (ids: string[], openFull?: boolean) => void;
  saveSelectionAsSkill: (name: string, ids: string[]) => Promise<void>;
  instantiateSkill: (skill: SkillTemplate) => void;

  spawnStoryboardPipeline: (story: string, shots: ScriptShot[], originNodeId?: string, bible?: ScriptBible | null) => void;
  setExpandedPanelNode: (id: string | null) => void;
  setAgentOpen: (open: boolean) => void;
  setAgentRunning: (running: boolean) => void;
  openAssetModal: (mode: 'history' | 'characters', targetNodeId?: string | null) => void;
  closeAssetModal: () => void;
  setHardwareModalOpen: (open: boolean) => void;
  ensureComfyConnected: () => Promise<boolean>;
  forceStopJobs: (opts?: { jobId?: string; nodeId?: string; cancelAll?: boolean }) => Promise<void>;
  clearCanvas: () => void;
  saveToServer: (quiet?: boolean) => Promise<boolean>;
  refreshAutosave: () => Promise<void>;
  updateAutosaveSettings: (patch: Partial<AutosaveSettings>) => Promise<void>;
  triggerAutosaveSnapshot: (reason?: 'auto' | 'manual') => Promise<void>;
  restoreAutosaveSnapshot: (filename: string) => Promise<void>;
  deleteAutosaveSnapshot: (filename: string) => Promise<void>;
}

// Preserve old node IDs, wiring and exported frames without the retired renderer.
function migrateFrame(node:CanvasNode):CanvasNode{
 const gen=node.generation,req=gen?.request
 const preset=req?.imageProvider==='doubao'?'doubao-web':req?.imageProvider==='chatgpt'?'chatgpt':undefined
 if(node.kind==='image'&&preset&&gen&&req&&gen.settings.modelPreset!==preset){
   return {...node,modelPreset:node.modelPreset===gen.settings.modelPreset?preset:node.modelPreset,
     generation:{...gen,settings:{...gen.settings,modelPreset:preset},request:{...req,modelPreset:preset}}}
 }
 if(String(node.kind)!=='director')return node
 const {directorData,...rest}=node as CanvasNode & {directorData?:{snapshotUrl?:string}}
 const mediaUrl=directorData?.snapshotUrl||node.mediaUrl
 return {...rest,kind:'image',mediaUrl,status:mediaUrl?'completed':'idle'}
}

function assetModel(assets:AssetItem[],url:string){
  const a=assets.find(item=>item.url===url)
  return a?.cloudModel||a?.modelPreset||(a?.recipeId||a?.hfJobId?undefined:'')
}

function createInitialNode(
  kind: NodeKind,
  x: number,
  y: number,
  existingNodes: CanvasNode[],
  overrides?: Partial<CanvasNode>,
  vramTotalMB = 0
): CanvasNode {
  const def = NODE_DEFAULTS[kind];
  const sameCount = overrides?.title ? 0 : existingNodes.filter((n) => n.kind === kind).length + 1;
  const base: CanvasNode = {
    id: uid(kind),
    kind,
    title: `${def.title} ${sameCount}`,
    x: Math.round(x),
    y: Math.round(y),
    width: def.width,
    height: def.height,
    status: 'idle',
    progress: 0,
    presets: {},
    advanced: {
      steps: 8,
      cfg: 1.0,
      seed: Math.floor(Math.random() * 99999999),
      seedLocked: false,
      shiftVideo: 12.0,
      shiftAudio: 3.0,
      loraName: '',
      loraStrength: 1.0,
      latentUpscale: false,
      upscaleTarget: '768P',
      upscaleScale: 2,
      kandinskyCreativity: 4,
      seedvrColorCorrection: 'none',
      autoFreeVram: true,
    },
  };

  const smallGpu=vramTotalMB>0&&vramTotalMB<=8192;
  if (kind === 'video') {
    const lowVramOrUnknown = vramTotalMB <= 0 || vramTotalMB < 12000;
    base.modelPreset = 'seedance_2_5';
    base.videoMode = 't2v';
    base.aspect = '16:9';
    base.resolutionTier = '720P';
    base.clipDuration = 5;
    base.batchCount = 1;
    base.nativeAudio = true;
    base.prompt = '';
    base.advanced!.steps = 8;
  } else if (kind === 'image') {
    base.modelPreset = 'nano_banana_pro';
    base.imageMode = 't2i';
    base.aspect = '16:9';
    base.resolutionTier = '1K';
    base.batchCount = 1;
    base.prompt = '';
    base.advanced!.steps = 24;
    base.advanced!.cfg = 3.0;
    base.advanced!.loraName = '';
  } else if (kind === 'text') {
    base.text = '';
  } else if (kind === 'skill') {
    base.skillData = {
      name: '未选择 Skill（点击上传或选择）',
      description: '上传 .md/.txt/.json 技能文件并连线到文生图/图生图/视频节点，直接增强最终生成效果',
      rawContent: '',
      strength: 1.0,
      enabled: true,
      useLlmRewrite: true,
    };
  } else if (kind === 'lora') {
    base.loraData = {
      loraName: '',
      strength: 0.85,
      triggerWord: '',
      enabled: true,
    };
  } else if (kind === 'script') {
    base.scriptData = {
      story: '',
      targetDurationSec: 30,
      shotCount: 6,
      shots: [],
    };
  } else if (kind === 'script_legacy') {
    base.text = '场景 1 · 雨夜旧城天台\n主角林夏站在霓虹广告牌前，收起胶片盒，回身望向远方来车。\n[声音] 细雨敲打铁皮棚，远处低沉雷声与电子合成器铺底。';
  } else if (kind === 'editor') {
    base.editorData = {
      projectTitle: 'Higgsfield_长视频成片',
      exportResolution: '1280x720',
      fps: 24,
      clips: [],
      audioTracks: [],
    };
  } else if (kind === 'audio') {
    base.audioData = {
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
  }

  if((kind==='video'||kind==='image')&&!overrides?.modelPreset&&!overrides?.mediaUrl){
    try{
      const saved=!overrides?.imageRecipe&&readSettings(kind)
      if(saved){
        const {maskFaces,...params}=saved
        return {...base,...params,...emptyMediaSize(overrides?.aspect||params.aspect),...overrides}
      }
      const recent=lastModel(kind)
      if(recent)return {...base,...recent,...overrides}
      const key='desk.presets.'+kind
      const chosen=localStorage.getItem(key+'.default')
      const preset=chosen&&JSON.parse(localStorage.getItem(key)||'{}')[chosen]
      if(preset?.modelPreset)return {...base,...preset,...overrides}
    }catch{}
  }
  const dims=kind==='image'&&overrides?.mediaUrl?sourceSize(overrides.resolution):undefined
  return { ...base, ...overrides, ...(dims?mediaSize(dims.w,dims.h):{}), ...(kind==='video'&&overrides?.mediaUrl?videoSize(overrides.resolution):{}) };
}

function isVisualUpstreamNode(n: CanvasNode | undefined): boolean {
  if (!n) return false;
  if (n.kind === 'image') return true;
  if (n.kind === 'video' && Boolean(n.lastFrameUrl || n.mediaUrl)) return true;
  return false;
}

/**
 * Keeps incoming visual edges (<Picture 1>, <Picture 2>, <Picture 3>...) strictly
 * numbered in exact connection order (edges array order), never node creation order.
 */
function multiReference(node:CanvasNode):CanvasNode{
  if(node.kind!=='video'||(node.videoMode&&node.videoMode!=='t2v'&&node.videoMode!=='i2v'))return node
  const upgrade=!node.modelPreset||node.modelPreset.startsWith('h3-fl2va')||node.modelPreset==='h3-singularity-pika'
  return {...node,videoMode:'ref2va',modelPreset:upgrade?'seedance_2_5':node.modelPreset,
    advanced:node.advanced?{...node.advanced,steps:upgrade?20:node.advanced.steps,loraName:''}:node.advanced}
}

function relabelIncomingVisualEdges(edges: CanvasEdge[], nodes: CanvasNode[], targetId: string): CanvasEdge[] {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const dstNode = nodeMap.get(targetId);
  if (!dstNode || (dstNode.kind !== 'video' && dstNode.kind !== 'image')) return edges;

  const visualIncoming = edges.filter((e) => e.targetId === targetId && isVisualUpstreamNode(nodeMap.get(e.sourceId)));
  if (visualIncoming.length === 0) return edges;

  // Preserve explicit first/last frame labels in flf2v mode
  if (
    dstNode.kind === 'video' &&
    dstNode.videoMode === 'flf2v' &&
    visualIncoming.some((e) => e.role === 'last_frame' || e.label === '首帧' || e.label === '尾帧')
  ) {
    return edges;
  }

  const indexByEdgeId = new Map<string, number>();
  visualIncoming.forEach((e, i) => indexByEdgeId.set(e.id, i + 1));

  return edges.map((e) => {
    const idx = indexByEdgeId.get(e.id);
    if (!idx) return e;
    const isPicLabel = !e.label || /^<Picture(\s+\d+)?>$/i.test(e.label);
    if (visualIncoming.length >= 2 || e.role === 'ref_image' || isPicLabel) {
      return {
        ...e,
        role: visualIncoming.length >= 2 ? ('ref_image' as const) : e.role,
        label: `<Picture ${idx}>`,
      };
    }
    return e;
  });
}

let wsRef: WebSocket | null = null;
let autoSaveIntervalId: number | null = null;
let loadNumber=0;
let isBootstrapped = false;
let snapshotDirty = false;
let applyingProject = false;
let revision = 0;
let writing = false;
let saveTimer:number|undefined
let dirtySince=0
let saveFailures=0
function queueSmartSave(delay=800){
  const now=Date.now()
  dirtySince ||= now
  window.clearTimeout(saveTimer)
  const wait=delay===800?Math.min(delay,Math.max(0,5000-(now-dirtySince))):delay
  saveTimer=window.setTimeout(async()=>{
    const state=useStudioStore.getState()
    if(!isBootstrapped||applyingProject||state.saveStatus==='saved'){dirtySince=0;return}
    if(writing||document.body.classList.contains('studio-moving')){queueSmartSave(250);return}
    dirtySince=0
    await state.saveToServer(true)
  },wait)
}
const pendingSubmitNodeIds = new Set<string>();

function buildCurrentProjectPayload(s: StudioState) {
  const syncedCanvases = s.canvases.map((c) =>
    c.id === s.activeCanvasId
      ? { ...c, nodes: s.nodes, edges: s.edges, groups: s.groups, panX: s.panX, panY: s.panY, zoom: s.zoom }
      : c
  );
  return {
    syncedCanvases,
    payload: {
      projectId:s.projectId,
      restoreId:s.restoreId,
      production:s.production,
      projectName: s.projectName,
      activeCanvasId: s.activeCanvasId,
      canvases: syncedCanvases,
      nodes: s.nodes,
      edges: s.edges,
      groups: s.groups,
    },
  };
}

function scheduleAutosaveInterval() {
  if (autoSaveIntervalId !== null) {
    window.clearInterval(autoSaveIntervalId);
    autoSaveIntervalId = null;
  }
  const { autosaveSettings } = useStudioStore.getState();
  if (!autosaveSettings.enabled) return;
  const intervalMs = Math.max(1, autosaveSettings.intervalMinutes) * 60 * 1000;
  autoSaveIntervalId = window.setInterval(async () => {
    const st = useStudioStore.getState();
    if (!st.autosaveSettings.enabled) return;
    if (!snapshotDirty || document.body.classList.contains('studio-moving')) return;
    await st.triggerAutosaveSnapshot('auto');
  }, intervalMs);
}

export function setNodesSubmitting(ids: string[], submitting: boolean) {
  for (const id of ids) {
    if (submitting) pendingSubmitNodeIds.add(id);
    else pendingSubmitNodeIds.delete(id);
  }
}

type GenerationRequest = NonNullable<CanvasNode['generation']>['request'] & {nodeId:string}
const settingKeys = ['prompt','text','brief','imageRecipe','modelPreset','advanced','hfOptions','videoMode',
  'imageMode','aspect','resolutionTier','clipDuration','batchCount','nativeAudio','presets','fixedInputs',
  'pinnedRefUrls','depthMapUrl','controlImageUrl','annotations'] as const

// Include absent keys so restoring a saved take also clears fields added by a later edit.
function takeSettings(n:Partial<CanvasNode>):Partial<CanvasNode>{
  return Object.fromEntries(settingKeys.map(k=>[k,n[k]]))
}

function nextTakePosition(n:CanvasNode, occupied:CanvasNode[],size:{width:number;height:number}=n){
  let x=n.x+n.width+64, y=n.y
  const overlaps=(o:CanvasNode)=>x<o.x+o.width+16 && x+size.width+16>o.x &&
    y<o.y+o.height+48 && y+size.height+48>o.y
  if(occupied.some(overlaps)){
    x=n.x
    y=n.y+n.height+72
    for(const o of occupied.slice().sort((a,b)=>a.y-b.y)){
      if(overlaps(o))y=o.y+o.height+72
    }
  }
  return {x,y}
}

function applyCompletedJobToNode(n: CanvasNode, job: QueueJobItem): CanvasNode {
  const elapsedSec =
    typeof job.elapsedSec === 'number' && job.elapsedSec > 0
      ? job.elapsedSec
      : n.renderStartedAt
        ? Math.max(1, Math.round((Date.now() - Date.parse(n.renderStartedAt)) / 1000))
        : n.lastElapsedSec || null;
  const doneMsg =
    job.message && job.message.includes('耗时')
      ? job.message
      : elapsedSec
        ? `生成完成 · 耗时 ${formatElapsedZh(elapsedSec)}`
        : '生成完成';
  return {
    ...n,
    status: 'completed',
    progress: 100,
    statusMessage: doneMsg,
    activeJobId: null,
    renderStartedAt: null,
    lastElapsedSec: elapsedSec,
    versions: [...(n.versions||[]),
      ...(n.mediaUrl&&!n.versions?.some(v=>v.url===n.mediaUrl)?[{url:n.mediaUrl,frame:n.lastFrameUrl,resolution:n.resolution,duration:n.duration}]:[]),
      ...(job.result?.url&&!n.versions?.some(v=>v.url===job.result?.url)?[{url:job.result.url,job:job.id,at:job.finishedAt||job.createdAt,frame:job.result.lastFrameUrl,duration:job.result.mediaMeta?.duration||job.result.meta?.durationSec,resolution:job.result.mediaMeta?.width?job.result.mediaMeta.width+'×'+job.result.mediaMeta.height:undefined}]:[])],

    mediaUrl: job.result?.url || n.mediaUrl,
    generation: job.result?.url && (n.kind==='image'||n.kind==='video')
      ? {...(!n.generation?.url && n.generation ? n.generation : {settings:takeSettings(n)}),url:job.result.url}
      : n.generation,
    sourceMediaUrl: job.result?.sourceMediaUrl || n.sourceMediaUrl,
    lastFrameUrl: job.result?.lastFrameUrl || undefined,
    duration: job.result?.mediaMeta?.duration || job.result?.meta?.durationSec || n.duration,
    resolution: job.result?.mediaMeta?.width
      ? `${job.result.mediaMeta.width}×${job.result.mediaMeta.height}`
      : job.result?.meta?.width && job.result?.meta?.height
        ? `${job.result.meta.width}×${job.result.meta.height}`
        : n.resolution,
  };
}

function reconcileNodeList(
  nodes: CanvasNode[],
  jobs: QueueJobItem[],
  forceJob?: QueueJobItem | null
): { nodes: CanvasNode[]; changed: boolean; newlyCompleted: number } {
  if (!nodes.length || (!jobs.length && !forceJob)) {
    return { nodes, changed: false, newlyCompleted: 0 };
  }

  const jobById = new Map<string, QueueJobItem>();
  const latestJobByNodeId = new Map<string, QueueJobItem>();

  const registerJob = (j: QueueJobItem) => {
    if (!j || !j.id) return;
    jobById.set(j.id, j);
    if (!j.nodeId) return;
    const prev = latestJobByNodeId.get(j.nodeId);
    if (!prev || (j.createdAt || '') >= (prev.createdAt || '')) {
      latestJobByNodeId.set(j.nodeId, j);
    }
  };

  for (const j of jobs) registerJob(j);
  if (forceJob) registerJob(forceJob);

  let changed = false;
  let newlyCompleted = 0;

  const nextNodes: CanvasNode[] = nodes.map((n): CanvasNode => {
    if (pendingSubmitNodeIds.has(n.id)) return n;

    const isPendingOnCanvas = n.status === 'queued' || n.status === 'running' || Boolean(n.activeJobId);
    const isForcedTarget = Boolean(forceJob && forceJob.nodeId === n.id);
    if (!isPendingOnCanvas && !isForcedTarget) return n;

    let job: QueueJobItem | undefined;
    if (isForcedTarget && forceJob) {
      job = forceJob;
    } else if (n.activeJobId) {
      const exact = jobById.get(n.activeJobId);
      const latest = latestJobByNodeId.get(n.id);
      if (exact && latest && latest.id !== exact.id && (latest.createdAt || '') > (exact.createdAt || '')) {
        job = latest;
      } else {
        job = exact || latest;
      }
    } else {
      job = latestJobByNodeId.get(n.id);
    }

    if (!job) return n;

    if (job.status === 'completed') {
      const updated = applyCompletedJobToNode(n, job);
      if (
        n.status !== 'completed' ||
        n.mediaUrl !== updated.mediaUrl ||
        n.lastFrameUrl !== updated.lastFrameUrl ||
        n.activeJobId
      ) {
        changed = true;
        if (n.status !== 'completed') newlyCompleted += 1;
        return updated;
      }
      return n;
    }

    if (job.status === 'failed') {
      const errMsg = job.error || job.message || '生成失败';
      if (n.status !== 'failed' || n.statusMessage !== errMsg || n.activeJobId || n.renderStartedAt) {
        changed = true;
        return { ...n, status: 'failed', progress: 0, statusMessage: errMsg, activeJobId: null, renderStartedAt: null };
      }
      return n;
    }

    if (job.status === 'cancelled') {
      const nextStatus: CanvasNode['status'] = n.mediaUrl ? 'completed' : 'idle';
      const nextProgress = n.mediaUrl ? 100 : 0;
      if (n.status !== nextStatus || n.progress !== nextProgress || n.statusMessage !== '' || n.activeJobId || n.renderStartedAt) {
        changed = true;
        return { ...n, status: nextStatus, progress: nextProgress, statusMessage: '', activeJobId: null, renderStartedAt: null };
      }
      return n;
    }

    if (job.status === 'paused_recovery') {
      const msg = job.message || '上次服务重启中断，请在队列顶部恢复';
      if (n.status !== 'idle' || n.statusMessage !== msg || n.activeJobId !== job.id || n.renderStartedAt) {
        changed = true;
        return { ...n, status: 'idle', progress: 0, statusMessage: msg, activeJobId: job.id, renderStartedAt: null };
      }
      return n;
    }

    if (job.status === 'running') {
      const nextProgress =
        n.status === 'running' ? Math.max(n.progress || 0, job.progress || 0) : job.progress || 5;
      const nextMsg = job.message || n.statusMessage;
      const nextStartedAt = job.startedAt || n.renderStartedAt || new Date().toISOString();
      if (
        n.status !== 'running' ||
        n.progress !== nextProgress ||
        n.statusMessage !== nextMsg ||
        n.activeJobId !== job.id ||
        n.renderStartedAt !== nextStartedAt
      ) {
        changed = true;
        return {
          ...n,
          status: 'running',
          progress: nextProgress,
          statusMessage: nextMsg,
          activeJobId: job.id,
          renderStartedAt: nextStartedAt,
          lastElapsedSec: null,
        };
      }
      return n;
    }

    if (job.status === 'queued') {
      const nextMsg = job.message || n.statusMessage;
      const nextProgress = job.progress || n.progress || 0;
      if (n.status !== 'queued' || n.statusMessage !== nextMsg || n.activeJobId !== job.id || n.renderStartedAt) {
        changed = true;
        return { ...n, status: 'queued', progress: nextProgress, statusMessage: nextMsg, activeJobId: job.id, renderStartedAt: null };
      }
      return n;
    }

    return n;
  });

  return { nodes: changed ? nextNodes : nodes, changed, newlyCompleted };
}

function reconcileAllCanvases(
  nodes: CanvasNode[],
  canvases: CanvasTabPage[],
  activeCanvasId: string,
  jobs: QueueJobItem[],
  forceJob?: QueueJobItem | null
): { nodes: CanvasNode[]; canvases: CanvasTabPage[]; changed: boolean; newlyCompleted: number } {
  const activeRes = reconcileNodeList(nodes, jobs, forceJob);
  let anyChanged = activeRes.changed;
  let totalCompleted = activeRes.newlyCompleted;

  let canvasesChanged = false;
  const nextCanvases = canvases.map((c) => {
    if (c.id === activeCanvasId) {
      if (activeRes.changed) {
        canvasesChanged = true;
        return { ...c, nodes: activeRes.nodes };
      }
      return c;
    }
    const r = reconcileNodeList(c.nodes || [], jobs, forceJob);
    if (r.changed) {
      canvasesChanged = true;
      anyChanged = true;
      totalCompleted += r.newlyCompleted;
      return { ...c, nodes: r.nodes };
    }
    return c;
  });

  return {
    nodes: activeRes.nodes,
    canvases: canvasesChanged ? nextCanvases : canvases,
    changed: anyChanged,
    newlyCompleted: totalCompleted,
  };
}

function hasAnyPendingNodes(nodes: CanvasNode[], canvases: CanvasTabPage[], activeCanvasId: string): boolean {
  if (nodes.some((n) => n.status === 'queued' || n.status === 'running')) return true;
  for (const c of canvases) {
    if (c.id === activeCanvasId) continue;
    if ((c.nodes || []).some((n) => n.status === 'queued' || n.status === 'running')) return true;
  }
  return false;
}

// Only user-editable fields start an undo step. Job progress, measurements and
// background media refreshes must neither consume slots nor invalidate redo.
const editableFields = new Set<NodeField>([
  'title','text','brief','prompt','imageRecipe','annotations','pinnedRefUrls','presets','fixedInputs',
  'modelPreset','videoMode','imageMode','aspect','resolutionTier','clipDuration',
  'nativeAudio','batchCount','advanced','hfOptions','controlImageUrl','depthMapUrl',
  'lockedContent','lockedPosition','lockedGeneration','skillData','scriptData',
  'editorData','audioData','loraData','material'
])
const continuous = new Set<NodeField>(['text','brief','prompt','scriptData','advanced','editorData','audioData'])
// Group typing only within the same control, even in a multi-field script.
const inputIds=new WeakMap<Element,number>()
let nextInputId=0
function currentInput(){
  const el=typeof document!=='undefined'&&document.activeElement
  if(!el)return 0
  if(!inputIds.has(el))inputIds.set(el,++nextInputId)
  return inputIds.get(el)!
}
function recordEdit(s:StudioState,src:CanvasNode,next:CanvasNode,patch:Partial<CanvasNode>){
  if(batchingHistory||'status' in patch||'activeJobId' in patch)return
  const fields=(Object.keys(patch) as NodeField[]).filter(k=>!Object.is(src[k],next[k])).sort()
  if(!fields.some(k=>editableFields.has(k)))return
  const last=s.historyPast[s.historyPast.length-1]
  // Explicit checkpoints (including compound actions) already own this change.
  if(last?.nodes===s.nodes&&last.edges===s.edges&&last.groups===s.groups)return
  const edit={id:src.id,fields,time:Date.now(),input:currentInput()}

  const previous=last?.edit
  if(!s.historyFuture.length&&previous?.id===src.id&&previous.input===edit.input&&fields.length===1&&continuous.has(fields[0])&&
     previous.fields.length===1&&previous.fields[0]===fields[0]&&edit.time-previous.time<850){
    return {historyPast:[...s.historyPast.slice(0,-1),{...last,edit}]}
  }
  return {historyPast:[...s.historyPast.slice(-39),{nodes:s.nodes,edges:s.edges,groups:s.groups,edit}],historyFuture:[]}
}

// Restore only edited fields, including the synchronized side of a shot link.
// A render finishing while someone types must survive text undo and redo.
function restoreNodes(current:CanvasNode[],snap:HistorySnapshot){
  const edit=snap.edit
  if(!edit)return snap.nodes
  const old=new Map(snap.nodes.map(n=>[n.id,n]))
  const source=old.get(edit.id)
  return current.map(n=>{
    const before=old.get(n.id)
    if(!before)return n
    if(n.id===edit.id)return {...n,...Object.fromEntries(edit.fields.map(k=>[k,before[k]]))}
    if(n.shotLink?.script===edit.id&&edit.fields.includes('scriptData')&&!n.lockedContent)
      return {...n,prompt:before.prompt,title:before.title,clipDuration:before.clipDuration}
    if(source?.shotLink?.script===n.id&&edit.fields.some(k=>k==='prompt'||k==='clipDuration'))
      return {...n,scriptData:before.scriptData}
    return n
  })
}

let batchingHistory=false;
const clampCanvasZoom = (scale: number) => Math.max(0.2, Math.min(10, scale));

let skillsFetchedAt = 0;
export const useStudioStore = create<StudioState>((set, get) => ({
  production:readProduction(null),
  projectId:'legacy',
  projectName: '未命名项目',
  canvases: [{ id: 'canvas-1', name: '画布 1', nodes: [], edges: [], groups: [], panX: 0, panY: 0, zoom: 1 }],
  activeCanvasId: 'canvas-1',
  nodes: [],
  edges: [],
  groups: [],
  selectedNodeIds: [],
  selectedEdgeId: null,
  historyPast: [],
  historyFuture: [],
  canvasHistories: {},
  saveStatus: 'saved',
  autosaveSettings: { enabled: true, intervalMinutes: 5, maxFiles: 5 },
  autosaveSnapshots: [],
  autosavesDir: '',
  lastAutosaveAt: null,

  panX: 0,
  panY: 0,
  zoom: 1,
  toolMode: 'select',
  snapToGrid: true,
  showGrid: true,

  activeSidebarTab: pinnedTab(),
  sidebarExpanded: false,
  editorDockOpen: false,
  queueDrawerOpen: false,
  minimapOpen: false,
  videoToolsModal: { open: false, initialTab: 'keyframes' },
  compareModal: null,
  imagePreviewModal: null,
  agentAttachedNodeIds: [],
  agentAttachedAssets: [],
  storyboardOpen: false,
  agentPickMode: false,
  expandedPanelNodeId: null,
  mcpEditing:false,
  agentImageDraft: '',
  agentOpen: (() => {
    try {
      return typeof sessionStorage !== 'undefined' && sessionStorage.getItem('qiyu_creation_agent_open_v1') === '1';
    } catch {
      return false;
    }
  })(),
  agentRunning: false,
  assetModalOpen: false,
  assetModalMode: 'history',
  assetModalCallbackNodeId: null,
  hardwareModalOpen: false,

  hardware: null,
  comfy: { connected: false, mode:'cloud', baseUrl: 'https://higgsfield.ai' },
  assets: [],
  characters: [],
  skills: [],
  promptSkills: [],
  customWorkflows: [],
  skillsDir: '',
  llmConfig: null,
  queueJobs: [],
  toasts: [],

  pushToast: (text, tone = 'info') => {
    const id = uid('toast');
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, tone }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 3600);
  },

  bootstrap: async (replaceProject = false, restoredProject) => {
    try {
      const load=++loadNumber
      const [projRes,queueRes]=restoredProject
        ? [{project:restoredProject},{jobs:get().queueJobs}] as const
        : await Promise.all([api.getProject(),api.getQueue().catch(()=>({jobs:[]}))])
      if(load!==loadNumber)return
      const patch:Partial<StudioState>={queueJobs:queueRes.jobs||[]}
      // Restore auto-saved canvases & project cleanly on reload
      const savedProj = projRes?.project as Record<string, unknown> | null;
      if (savedProj && (replaceProject || get().nodes.length === 0)) {
        patch.projectId=String(savedProj.projectId||'legacy');
        patch.restoreId=typeof savedProj.restoreId==='string'?savedProj.restoreId:undefined;
        patch.production=readProduction(savedProj.production)
        patch.storyboardOpen=sessionStorage.getItem('hig.storyboard.'+patch.projectId)==='1'
        patch.projectName='未命名项目';
        if (replaceProject) Object.assign(patch, {activeSidebarTab:pinnedTab(),editorDockOpen:false,selectedNodeIds:[],selectedEdgeId:null,historyPast:[],historyFuture:[],canvasHistories:{},expandedPanelNodeId:null});
        if (typeof savedProj.projectName === 'string' && savedProj.projectName.trim()) {
          patch.projectName = savedProj.projectName;
        }
        if (Array.isArray(savedProj.canvases) && savedProj.canvases.length > 0) {
          const canvases = (savedProj.canvases as CanvasTabPage[]).map(c=>({...c,nodes:(c.nodes||[]).map(migrateFrame)}));
          const recent=!replaceProject&&sessionStorage.getItem('hig.view')==='canvas'?sessionStorage.getItem('hig.page.'+patch.projectId):null
          const activeId=canvases.some(c=>c.id===recent)?recent:savedProj.activeCanvasId||canvases[0].id;
          const active = canvases.find((c) => c.id === activeId) || canvases[0];
          patch.canvases = canvases;
          patch.activeCanvasId = active.id;
          patch.nodes = Array.isArray(active.nodes) ? active.nodes : [];
          patch.edges = Array.isArray(active.edges) ? active.edges : [];
          patch.groups = Array.isArray(active.groups) ? active.groups : [];
          patch.panX = active.panX || 0;
          patch.panY = active.panY || 0;
          patch.zoom = active.zoom || 1;
        } else if (Array.isArray(savedProj.nodes)) {
          const restoredNodes = (savedProj.nodes as CanvasNode[]).map(migrateFrame);
          const restoredEdges = (savedProj.edges as CanvasEdge[]) || [];
          const restoredGroups = (savedProj.groups as NodeGroup[]) || [];
          patch.nodes = restoredNodes;
          patch.edges = restoredEdges;
          patch.groups = restoredGroups;
          patch.canvases = [{ id: 'canvas-1', name: '画布 1', nodes: restoredNodes, edges: restoredEdges, groups: restoredGroups, panX: 0, panY: 0, zoom: 1 }];
          patch.activeCanvasId = 'canvas-1';
          Object.assign(patch,{panX:0,panY:0,zoom:1});
        }
      }

      // Reconcile restored nodes & canvases immediately with latest server queue results
      const restoredJobs = (queueRes.jobs || []) as QueueJobItem[];
      const targetNodes = patch.nodes ?? get().nodes;
      const targetCanvases = patch.canvases ?? get().canvases;
      const targetActiveId = patch.activeCanvasId ?? get().activeCanvasId;
      const rec = reconcileAllCanvases(targetNodes, targetCanvases, targetActiveId, restoredJobs);
      if (rec.changed) {
        patch.nodes = rec.nodes;
        patch.canvases = rec.canvases;
      }

      applyingProject = true;
      try { set({ ...patch, saveStatus: rec.changed ? 'unsaved' : 'saved' }); }
      finally { applyingProject = false; }
      isBootstrapped = true;
      snapshotDirty = rec.changed;
      if(rec.changed)queueSmartSave();
      scheduleAutosaveInterval()
      window.setTimeout(()=>{
        if(load!==loadNumber)return
        const apply=(data:Partial<StudioState>)=>{if(load===loadNumber)set(data)}
        void api.getAssets().then(r=>apply({assets:r.assets||[]})).catch(()=>{})
        void api.getCharacters().then(r=>apply({characters:r.characters||[]})).catch(()=>{})
        void api.getSkills().then(r=>apply({skills:r.skills||[]})).catch(()=>{})
        void api.getPromptSkills().then(r=>{apply({promptSkills:r.skills||[],skillsDir:r.skillsDir||''}); skillsFetchedAt = Date.now()}).catch(()=>{})
        void api.getCustomWorkflows().then(r=>apply({customWorkflows:r.workflows||[]})).catch(()=>{})
        void api.getLlmConfig().then(r=>apply({llmConfig:r.config||null})).catch(()=>{})
        void api.getAutosaveSettings().then(r=>{
          if(!r.settings||load!==loadNumber)return
          apply({autosaveSettings:r.settings,autosaveSnapshots:r.snapshots||[],autosavesDir:r.autosavesDir||'',lastAutosaveAt:r.snapshots?.[0]?.createdAt})
          scheduleAutosaveInterval()
        }).catch(()=>{})
      },0)
    } catch (err) {
      if (replaceProject) throw err;
      get().pushToast("工程读取失败，已暂停自动保存，请刷新重试","error");
    }

    const connectWs = (eventReconnect?:Event|true) => {
      if (wsRef && (wsRef.readyState === WebSocket.OPEN || wsRef.readyState === WebSocket.CONNECTING)) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef = ws;
      const idle=observeIdle(ws,()=>isBootstrapped&&!writing&&!applyingProject&&get().saveStatus==='saved'&&!get().mcpEditing&&
        !document.querySelector('dialog[open]')&&!Array.from(document.querySelectorAll('audio,video')).some(el=>!(el as HTMLMediaElement).paused&&!(el as HTMLMediaElement).muted))
      const session=crypto.randomUUID()
      const permission=()=>ws.readyState===1&&ws.send(JSON.stringify({type:'mcp-permission',allow:get().mcpEditing}))
      ws.addEventListener('open',permission)
      if(eventReconnect)ws.addEventListener('open',()=>{window.dispatchEvent(new Event('hig-archive'));void syncArchive()})
      const unsubscribe=useStudioStore.subscribe((s,prev)=>{
        if(s.saveStatus!==prev.saveStatus||s.mcpEditing!==prev.mcpEditing)idle.changed()
        if(s.mcpEditing&&(s.projectId!==prev.projectId||s.activeCanvasId!==prev.activeCanvasId)){
          set({mcpEditing:false})
        }else if(s.mcpEditing!==prev.mcpEditing)permission()
      })
      ws.addEventListener('close',()=>{unsubscribe();set({mcpEditing:false})})
      async function liveCommand(msg:any){
        const respond=(payload:object)=>ws.readyState===1&&ws.send(JSON.stringify({type:'mcp-result',request:msg.request,...payload}))
        try{
          const s=get()
          if(!isBootstrapped||!s.mcpEditing||ws!==wsRef)throw Error('此页面未启用编辑')
          const version=session+'-'+revision
          const a=msg.args
          if(msg.name!=='hig_live_canvas'){
            if(writing)throw Error('工程保存中，请稍后重读')
            if(a?.projectId!==s.projectId||a?.canvasId!==s.activeCanvasId||a?.revision!==version)throw Error('画布已改变，请重新读取')
          }
          if(msg.name==='hig_live_canvas'){
            respond({data:{projectId:s.projectId,canvasId:s.activeCanvasId,revision:version,
              projectName:s.projectName,
              finals:s.production.files.map(({canvasId,nodeId,title,folder,version})=>({canvasId,nodeId,title,folder,version})),
              recent:s.production.entries.slice(-12).map(e=>({...e,text:e.text.slice(0,1200)})),
              nodes:s.nodes.map(n=>{
                const {id,title,x,y,kind,status,text,prompt,lockedContent,lockedGeneration,modelPreset,aspect,resolutionTier,clipDuration,videoMode}=n
                return {id,title,x,y,kind,status,text,prompt,lockedContent,lockedGeneration,modelPreset,aspect,resolutionTier,clipDuration,videoMode,
                  versions:takesOf(n).map((t,i)=>({version:i+1,job:t.job,at:t.at,current:t.url===(n.mediaUrl||n.audioData?.url||n.editorData?.exportedUrl)}))}
              }),
              edges:s.edges.map(({sourceId,targetId,role})=>({sourceId,targetId,role}))}})
          }else if(msg.name==='hig_record_project'||msg.name==='hig_approve_version'){
            if(msg.name==='hig_record_project'){
              set({production:liveRecord(s.production,s.activeCanvasId,s.nodes,a)})
            }else{
              const item=projectItems(s.canvases,s.activeCanvasId,s.nodes).find(i=>i.canvasId===s.activeCanvasId&&i.nodeId===a.nodeId)
              const take=item?.takes[a.version-1]
              if(!item||!Number.isInteger(a.version)||!take)throw Error('没有找到该节点版本')
              set({production:approve(s.production,item,take.url,a.folder,a.title)})
            }
            const saved=await get().saveToServer(true)
            respond({data:{applied:true,saved}})
          }else if(msg.name==='hig_edit_canvas'){
            const result=editLive(get,msg.args,version)
            const saved=await get().saveToServer(true)
            respond({data:{...result,saved,warning:saved?undefined:'已应用，保存待确认，请勿重复提交'}})
            get().pushToast('外部助手已应用 '+result.applied+' 项修改，可按 Ctrl+Z 撤销','info')
          }
        }catch(err){respond({error:(err as Error).message})}
      }
      ws.onclose = (event) => {
        wsRef = null;
        if(event.code===4001){
          window.dispatchEvent(new Event('hig-idle'))
          window.addEventListener('hig-resume',connectWs,{once:true})
          return
        }
        window.setTimeout(() => {
          connectWs(true);
          get().refreshComfy();
          get().refreshQueue();
        }, 3000);
      };
      async function syncArchive(){
        const s=get()
        try{
          const {project}=await api.getProject()
          const current=get()
          if(!project||s.projectId!==current.projectId||s.restoreId!==current.restoreId||(project.projectId||'legacy')!==current.projectId)return
          if(project.restoreId!==current.restoreId){
            // Never merge a restored project's batch list into the old set of pages.
            if(writing||applyingProject||current.saveStatus!=='saved'){
              current.pushToast('项目已重新载入。请先导出本页未保存的修改，再刷新查看新画布','info')
              return
            }
            await current.bootstrap(true,project)
            return
          }
          const patch=mergeArchive(current.production,current.canvases,readProduction(project.production),(project.canvases||[]) as CanvasTabPage[])
          if(patch)set(patch)
        }catch{get().pushToast('归档同步失败，请检查本地服务','error')}
      }
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if(msg.type==='ps-save'){
            if(msg.projectId!==get().projectId)return
            const refresh=(nodes:CanvasNode[])=>nodes.map(n=>n.kind==='image'&&n.mediaUrl?.startsWith(msg.prefix)
              ? {...n,mediaUrl:msg.url,resolution:msg.resolution}:n)
            set(s=>({nodes:refresh(s.nodes),canvases:s.canvases.map(c=>({...c,nodes:refresh(c.nodes)}))}))
            return
          }
          if(msg.type==='film-edit-error'||msg.type==='film-edit'){
            const s=get()
            if(msg.projectId!==s.projectId)return
            if(msg.type==='film-edit-error'){s.pushToast(msg.message,'error');return}
            if(msg.restoreId===s.restoreId)return
            if(s.restoreId!==msg.previous||applyingProject){void syncArchive();return}
            const canvases=s.canvases.map(c=>{
              const nodes=c.id===s.activeCanvasId?s.nodes:c.nodes
              const updates=new Map<string,string>(msg.changes.filter((x:any)=>x.canvasId===c.id).map((x:any)=>[x.nodeId,x.from]))
              if(!updates.size)return c
              return {...c,nodes:nodes.map(n=>updates.has(n.id)&&updates.get(n.id)===(n.audioData?.url||n.mediaUrl)&&
                !n.lockedContent&&n.status!=='queued'&&n.status!=='running'?{...n,...takePatch(n,msg.take)}:n)}
            })
            const active=canvases.find(c=>c.id===s.activeCanvasId)
            const archive=s.production.archive
            set({restoreId:msg.restoreId,canvases,nodes:active&&msg.changes.some((x:any)=>x.canvasId===s.activeCanvasId)?active.nodes:s.nodes,
              production:archive?{...s.production,archive:{...archive,storage:msg.storage}}:s.production})
            window.dispatchEvent(new Event('hig-archive'))
            if(!msg.changes.length)s.pushToast('已登记外部编辑版本，当前节点已切换或锁定','info')
            return
          }
          if(msg.type==='archive-saved'||msg.type==='project-restored'){
            window.dispatchEvent(new Event('hig-archive'))
            if(msg.projectId===get().projectId&&(msg.type==='archive-saved'||msg.restoreId!==get().restoreId))void syncArchive()
            return
          }
          if(msg.type==='idle-check'){idle.check();return}
          if(msg.type==='mcp-command'){void liveCommand(msg);return}
          if (msg.type === 'hello' && Array.isArray(msg.jobs)) {
            let completedNow = 0;
            set((s) => {
              const rec = reconcileAllCanvases(s.nodes, s.canvases, s.activeCanvasId, msg.jobs);
              completedNow = rec.newlyCompleted;
              return {
                queueJobs: msg.jobs,
                ...(rec.changed ? { nodes: rec.nodes, canvases: rec.canvases } : {}),
              };
            });
            if (completedNow > 0) get().refreshAssets();
          } else if (msg.type === 'comfy_progress') {
            set((s) => {
              const matchedJob = msg.promptId
                ? s.queueJobs.find((j) => j.promptId === msg.promptId && j.status === 'running')
                : null;
              const targetNodeId = matchedJob?.nodeId;
              if(!targetNodeId)return s;
              const applyPatch = (list: CanvasNode[]) =>
                list.map((n) =>
                  n.id === targetNodeId && n.status === 'running'
                    ? {
                        ...n,
                        progress: Math.max(n.progress || 15, Math.min(95, msg.percent || 45)),
                        statusMessage: `扩散采样 ${msg.value}/${msg.max} 步…`,
                        renderStartedAt: n.renderStartedAt || matchedJob?.startedAt || new Date().toISOString(),
                      }
                    : n
                );
              const nextNodes = applyPatch(s.nodes);
              const nextCanvases = s.canvases.map((c) =>
                c.id === s.activeCanvasId ? { ...c, nodes: nextNodes } : { ...c, nodes: applyPatch(c.nodes || []) }
              );
              return { nodes: nextNodes, canvases: nextCanvases };
            });
          } else if (msg.type === 'comfy_executing' && msg.label) {
            set((s) => {
              const matchedJob = msg.promptId
                ? s.queueJobs.find((j) => j.promptId === msg.promptId && j.status === 'running')
                : null;
              const targetNodeId = matchedJob?.nodeId;
              if(!targetNodeId)return s;
              const applyPatch = (list: CanvasNode[]) =>
                list.map((n) =>
                  n.id === targetNodeId && n.status === 'running'
                    ? {
                        ...n,
                        progress: Math.max(n.progress || 12, msg.percent || n.progress || 18),
                        statusMessage: msg.label,
                        renderStartedAt: n.renderStartedAt || matchedJob?.startedAt || new Date().toISOString(),
                      }
                    : n
                );
              const nextNodes = applyPatch(s.nodes);
              const nextCanvases = s.canvases.map((c) =>
                c.id === s.activeCanvasId ? { ...c, nodes: nextNodes } : { ...c, nodes: applyPatch(c.nodes || []) }
              );
              return { nodes: nextNodes, canvases: nextCanvases };
            });
          } else if (msg.type === 'queue_update') {
            let completedNow = 0;
            set((s) => {
              const nextJobs: QueueJobItem[] = Array.isArray(msg.jobs) ? msg.jobs : s.queueJobs;
              const rec = reconcileAllCanvases(s.nodes, s.canvases, s.activeCanvasId, nextJobs, msg.activeJob || null);
              completedNow = rec.newlyCompleted;
              return {
                queueJobs: nextJobs,
                ...(rec.changed ? { nodes: rec.nodes, canvases: rec.canvases } : {}),
              };
            });
            if (completedNow > 0) get().refreshAssets();
          } else if (msg.type === 'job_cancelled' && msg.job) {
            const job = msg.job as QueueJobItem;
            set((s) => {
              const nextJobs: QueueJobItem[] = Array.isArray(msg.jobs) ? msg.jobs : s.queueJobs;
              const rec = reconcileAllCanvases(s.nodes, s.canvases, s.activeCanvasId, nextJobs, job);
              return {
                queueJobs: nextJobs,
                ...(rec.changed ? { nodes: rec.nodes, canvases: rec.canvases } : {}),
              };
            });
            get().pushToast(`已停止「${job.title}」的本地渲染`, 'info');
          } else if (msg.type === 'job_completed' && msg.job) {
            if(localStorage.getItem('desk.notify')==='yes'&&typeof Notification!=='undefined'&&Notification.permission==='granted'&&Array.isArray(msg.jobs)&&!msg.jobs.some((j:QueueJobItem)=>['queued','running','paused_recovery'].includes(j.status))){
              try{new Notification('Hig画布',{body:'生成队列已结束，请查看结果',tag:'studio-done',icon:'/hig-brand.png'})}catch{}
            }
            const job = msg.job as QueueJobItem;
            set((s) => {
              const nextJobs: QueueJobItem[] = Array.isArray(msg.jobs) ? msg.jobs : s.queueJobs;
              const rec = reconcileAllCanvases(s.nodes, s.canvases, s.activeCanvasId, nextJobs, job);
              return {
                queueJobs: nextJobs,
                ...(rec.changed ? { nodes: rec.nodes, canvases: rec.canvases } : {}),
              };
            });
            get().refreshAssets();
            get().pushToast(`「${job.title}」${job.message || '生成完成'}`, 'success');
          } else if (msg.type === 'job_failed' && msg.job) {
            const job = msg.job as QueueJobItem;
            set((s) => {
              const nextJobs: QueueJobItem[] = Array.isArray(msg.jobs) ? msg.jobs : s.queueJobs;
              const rec = reconcileAllCanvases(s.nodes, s.canvases, s.activeCanvasId, nextJobs, job);
              return {
                queueJobs: nextJobs,
                ...(rec.changed ? { nodes: rec.nodes, canvases: rec.canvases } : {}),
              };
            });
            get().pushToast(job.error || '本地生成失败', 'error');
          } else if (msg.type === 'comfy_status' && msg.status) {
            set({ comfy: msg.status });
          }
        } catch {
          // ignore
        }
      };
    };
    connectWs();

    // Adaptive VRAM & VLM telemetry poller (5s while rendering or hardware modal open, 20s when idle; paused when hidden)
    if (!(window as unknown as { __qiyuHwTimer?: number }).__qiyuHwTimer) {
      let lastHwPollAt = Date.now();
      (window as unknown as { __qiyuHwTimer?: number }).__qiyuHwTimer = window.setInterval(() => {
        if (document.hidden) return;
        const s = get();
        const isActive = s.hardwareModalOpen || hasAnyPendingNodes(s.nodes, s.canvases, s.activeCanvasId);
        const intervalMs = isActive ? 5000 : 20000;
        if (Date.now() - lastHwPollAt >= intervalMs) {
          lastHwPollAt = Date.now();
          s.refreshHardware();
        }
      }, 5000);
    }

    // Safety-net 2.5s queue reconciliation poller (active ONLY while any canvas node is queued/running)
    if (!(window as unknown as { __qiyuQueueSyncTimer?: number }).__qiyuQueueSyncTimer) {
      (window as unknown as { __qiyuQueueSyncTimer?: number }).__qiyuQueueSyncTimer = window.setInterval(() => {
        const s = get();
        if (!document.hidden && hasAnyPendingNodes(s.nodes, s.canvases, s.activeCanvasId)) {
          s.refreshQueue();
        }
      }, 2500);
    }

    // Re-sync immediately when returning to the tab if any node is still showing loading
    if (!(window as unknown as { __qiyuVisBound?: boolean }).__qiyuVisBound) {
      (window as unknown as { __qiyuVisBound?: boolean }).__qiyuVisBound = true;
      document.addEventListener('visibilitychange', () => {
        if(document.hidden&&get().saveStatus==='unsaved'&&!writing)void get().saveToServer(true);
        if (!document.hidden) {
          const s = get();
          if (hasAnyPendingNodes(s.nodes, s.canvases, s.activeCanvasId)) {
            s.refreshQueue();
          }
        }
      });
    }
  },

  refreshHardware: async () => {
    const hw = await api.getHardware().catch(() => null);
    if (hw) set({ hardware: hw });
  },

  refreshComfy: async () => {
    const prev=get().comfy
    const comfy=await api.getComfyStatus().catch(()=>null)
    if(comfy&&get().comfy===prev)set({comfy})
  },

  refreshAssets: async () => {
    const res = await api.getAssets().catch(() => ({ assets: [] }));
    set({ assets: res.assets || [] });
  },

  refreshCharacters: async () => {
    const res = await api.getCharacters().catch(() => ({ characters: [] }));
    set({ characters: res.characters || [] });
  },

  refreshSkills: async () => {
    const res = await api.getSkills().catch(() => ({ skills: [] }));
    set({ skills: res.skills || [] });
  },

  refreshPromptSkills: async (maxAgeMs = 0) => {
    if (maxAgeMs && Date.now() - skillsFetchedAt < maxAgeMs) return;
    const res = await api.getPromptSkills().catch(() => null);
    if (!res) return;
    skillsFetchedAt = Date.now();
    set({ promptSkills: res.skills || [], skillsDir: res.skillsDir || '' });
  },

  refreshCustomWorkflows: async () => {
    const res = await api.getCustomWorkflows().catch(() => ({ workflows: [] }));
    set({ customWorkflows: res.workflows || [] });
  },

  refreshQueue: async () => {
    const res = await api.getQueue().catch(() => null);
    if (!res) return;
    const jobs = res.jobs || [];
    let completedNow = 0;
    set((s) => {
      const rec = reconcileAllCanvases(s.nodes, s.canvases, s.activeCanvasId, jobs);
      completedNow = rec.newlyCompleted;
      return {
        queueJobs: jobs,
        ...(rec.changed ? { nodes: rec.nodes, canvases: rec.canvases } : {}),
      };
    });
    if (completedNow > 0) {
      get().refreshAssets();
    }
  },

  saveLlmConfig: async (patch) => {
    const res = await api.saveLlmConfig(patch);
    set({ llmConfig: res.config });
  },

  setProjectName: (projectName) => set({ projectName }),

  // Synchronous compound edits occupy one undo slot, even with many incoming edges.
  batchEdit: (edit) => {
    if (batchingHistory) return edit();
    const before=get();
    before.pushHistory();
    batchingHistory=true;
    try {
      edit()
      const after=get()
      if(after.nodes===before.nodes&&after.edges===before.edges&&after.groups===before.groups)
        set({historyPast:before.historyPast,historyFuture:before.historyFuture})
    }
    catch(error) {
      set({ nodes:before.nodes, edges:before.edges, groups:before.groups,
        selectedNodeIds:before.selectedNodeIds, selectedEdgeId:before.selectedEdgeId,
        historyPast:before.historyPast, historyFuture:before.historyFuture });
      throw error;
    } finally { batchingHistory=false; }
  },
  pushHistory: (reason) => {
    if(batchingHistory)return;
    const { nodes, edges, groups, historyPast } = get();
    // Store actions replace changed objects, so history can share untouched data.
    const snap: HistorySnapshot = {nodes, edges, groups};
    if(reason==='layout') snap.view=viewport(get())
    set({ historyPast: [...historyPast.slice(-39), snap], historyFuture: [] });
  },

  undo: () => {
    const { historyPast, historyFuture, nodes, edges, groups } = get();
    if (!historyPast.length) return;
    const prev = historyPast[historyPast.length - 1];
    const currentSnap: HistorySnapshot = {nodes, edges, groups,edit:prev.edit};
    if(prev.view) currentSnap.view=viewport(get())
    set({
      ...prev.view,
      nodes: restoreNodes(nodes,prev),
      edges: prev.edit?edges:prev.edges,
      groups: prev.edit?groups:prev.groups,
      historyPast: historyPast.slice(0, -1),
      historyFuture: [currentSnap, ...historyFuture.slice(0, 39)],
      selectedNodeIds: get().selectedNodeIds.filter(id=>prev.nodes.some(n=>n.id===id)),
      selectedEdgeId: null,
    });
  },

  redo: () => {
    const { historyPast, historyFuture, nodes, edges, groups } = get();
    if (!historyFuture.length) return;
    const next = historyFuture[0];
    const currentSnap: HistorySnapshot = {nodes, edges, groups,edit:next.edit&&{...next.edit,time:0}};
    if(next.view) currentSnap.view=viewport(get())
    set({
      ...next.view,
      nodes: restoreNodes(nodes,next),
      edges: next.edit?edges:next.edges,
      groups: next.edit?groups:next.groups,
      historyPast: [...historyPast.slice(-39), currentSnap],
      historyFuture: historyFuture.slice(1),
      selectedNodeIds: get().selectedNodeIds.filter(id=>next.nodes.some(n=>n.id===id)),
      selectedEdgeId: null,
    });
  },

  switchCanvas: (canvasId) => {
    const s = get();
    if (canvasId === s.activeCanvasId) return;
    const updatedCanvases = s.canvases.map((c) =>
      c.id === s.activeCanvasId
        ? { ...c, nodes: s.nodes, edges: s.edges, groups: s.groups, panX: s.panX, panY: s.panY, zoom: s.zoom }
        : c
    );
    const target = updatedCanvases.find((c) => c.id === canvasId);
    if (!target) return;
    const nextHistories = {
      ...s.canvasHistories,
      [s.activeCanvasId]: { past: s.historyPast, future: s.historyFuture },
    };
    const restored = nextHistories[target.id] || { past: [], future: [] };
    set({
      canvases: updatedCanvases,
      activeCanvasId: target.id,
      nodes: target.nodes,
      edges: target.edges,
      groups: target.groups,
      panX: target.panX,
      panY: target.panY,
      zoom: target.zoom,
      selectedNodeIds: [],
      selectedEdgeId: null,
      canvasHistories: nextHistories,
      historyPast: restored.past,
      historyFuture: restored.future,
      ...(target.nodes.length === 0 ? { editorDockOpen: false } : {}),
    });
  },

  createCanvas: (copyId) => {
    const s = get();
    const updatedCanvases = s.canvases.map((c) =>
      c.id === s.activeCanvasId
        ? { ...c, nodes: s.nodes, edges: s.edges, groups: s.groups, panX: s.panX, panY: s.panY, zoom: s.zoom }
        : c
    );
    const newId = uid('canvas');
    const names = new Set(updatedCanvases.map(c => c.name));
    let number = updatedCanvases.length + 1;
    while (names.has('画布 ' + number)) number++;
    const newPage: CanvasTabPage = {
      id: newId,
      name: `画布 ${number}`,
      nodes: [],
      edges: [],
      groups: [],
      panX: 0,
      panY: 0,
      zoom: 1,
    };
    const original=updatedCanvases.find(c=>c.id===copyId)
    if(original){
      const copy=structuredClone(original)
      const ids=new Map(copy.nodes.map(n=>[n.id,uid(n.kind)]))
      const groups=new Map(copy.groups.map(g=>[g.id,uid('group')]))
      const remap=(id:string)=>ids.get(id)||id
      for(const n of copy.nodes){
        n.id=remap(n.id)
        n.groupId=n.groupId?groups.get(n.groupId)??null:null
        if(n.shotLink)n.shotLink.script=remap(n.shotLink.script)
        if(n.fixedInputs)n.fixedInputs=Object.fromEntries(Object.entries(n.fixedInputs).map(([id,v])=>[remap(id),v]))
        n.activeJobId=null;n.renderStartedAt=null;n.trial=undefined
        n.status=n.mediaUrl?'completed':'idle';n.progress=n.mediaUrl?100:0
      }
      for(const e of copy.edges){e.id=uid('edge');e.sourceId=remap(e.sourceId);e.targetId=remap(e.targetId)}
      for(const g of copy.groups){g.id=groups.get(g.id)!;g.nodeIds=g.nodeIds.map(remap)}
      const base=original.name.slice(0,70)+' 副本'
      let name=base
      for(let i=2;names.has(name);i++)name=base+' '+i
      Object.assign(newPage,copy,{id:newId,name})
      const cover=localStorage.getItem('cover:'+original.id)
      if(cover)try{localStorage.setItem('cover:'+newId,cover)}catch{}
    }
    const nextHistories = {
      ...s.canvasHistories,
      [s.activeCanvasId]: { past: s.historyPast, future: s.historyFuture },
    };
    set({
      canvases: [...updatedCanvases, newPage],
      activeCanvasId: newId,
      nodes:newPage.nodes, edges:newPage.edges, groups:newPage.groups,
      panX:newPage.panX, panY:newPage.panY, zoom:newPage.zoom,
      selectedNodeIds: [],
      selectedEdgeId: null,
      canvasHistories: nextHistories,
      historyPast: [],
      historyFuture: [],
      editorDockOpen: false,
    });
  },

  deleteCanvas: (canvasId) => {
    const s = get();
    if (s.canvases.length <= 1) {
      get().pushToast('至少保留一个画布', 'info');
      return;
    }
    const removed=s.canvases.find(c=>c.id===canvasId);
    if(removed){
      const key='trash:'+s.projectId;
      try{
        const page=canvasId===s.activeCanvasId?{...removed,nodes:s.nodes,edges:s.edges,groups:s.groups}:removed;
        localStorage.setItem(key,JSON.stringify([page,...JSON.parse(localStorage.getItem(key)||'[]')].slice(0,10)));
      }catch{get().pushToast('回收站空间不足，请先导出项目','error');return}
    }
    const remaining = s.canvases.filter((c) => c.id !== canvasId);
    const nextHistories = { ...s.canvasHistories };
    delete nextHistories[canvasId];
    if (canvasId === s.activeCanvasId) {
      const next = remaining[0];
      const restored = nextHistories[next.id] || { past: [], future: [] };
      set({
        canvases: remaining,
        activeCanvasId: next.id,
        nodes: next.nodes,
        edges: next.edges,
        groups: next.groups,
        panX: next.panX,
        panY: next.panY,
        zoom: next.zoom,
        selectedNodeIds: [],
        selectedEdgeId: null,
        canvasHistories: nextHistories,
        historyPast: restored.past,
        historyFuture: restored.future,
        ...(next.nodes.length === 0 ? { editorDockOpen: false } : {}),
      });
    } else {
      set({ canvases: remaining, canvasHistories: nextHistories });
    }
  },

  setSidebarTab: (tab) =>
    set((s) => ({
      activeSidebarTab: s.activeSidebarTab === tab ? null : tab,
      sidebarExpanded: s.activeSidebarTab === tab || tab !== 'assets' ? false : s.sidebarExpanded,
    })),
  setSidebarExpanded: (sidebarExpanded) => set({ sidebarExpanded }),
  setEditorDockOpen: (editorDockOpen) => set({ editorDockOpen }),
  setQueueDrawerOpen: (queueDrawerOpen) => set({ queueDrawerOpen }),
  toggleMinimap: () => set((s) => ({ minimapOpen: !s.minimapOpen })),
  openVideoToolsModal: (initialTab = 'keyframes', videoUrl) =>
    set({ videoToolsModal: { open: true, initialTab, videoUrl } }),
  closeVideoToolsModal: () => set((s) => ({ videoToolsModal: { ...s.videoToolsModal, open: false } })),
  openCompareModal: (compareModal) => set({ compareModal }),
  closeCompareModal: () => set({ compareModal: null }),
  openImagePreviewModal: (imagePreviewModal) => set({ imagePreviewModal }),
  closeImagePreviewModal: () => set({ imagePreviewModal: null }),

  prepareGeneration: (requests,count=1) => {
    const s=get()
    const byId=new Map(s.nodes.map(n=>[n.id,n]))
    const occupied=s.nodes.slice()
    const changes=new Map<string,CanvasNode>()
    const copies=new Map<string,string[]>()
    const targets:{nodeId:string;title:string;seed:number}[]=[]
    for(const req of requests){
      const n=byId.get(req.nodeId)
      if(!n||n.lockedGeneration||n.cloudImport||n.activeJobId||n.status==='running'||n.status==='queued')return []
      const ids:string[]=[]
      copies.set(n.id,ids)
      if(n.mediaUrl && n.generation?.url===n.mediaUrl){
        changes.set(n.id,{...n,...takeSettings(n.generation.settings)})
      }
      for(let i=0;i<count;i++){
        const fork=!!n.mediaUrl||i>0
        const nodeId=fork?uid(n.kind):n.id
        const seed=i?(req.seed+i*1009+Math.floor(Math.random()*97))%99999999:req.seed
        const title=count>1?n.title+' · #'+(i+1)+'/'+count:n.title
        const settings=takeSettings(n)
        if(i){
          settings.batchCount=1
          if(n.advanced)settings.advanced={...n.advanced,seed,seedLocked:false}
        }
        const generation={settings,request:{seed,prompt:req.prompt,modelPreset:req.modelPreset,
          resolution:req.resolution,imageProvider:req.imageProvider,refImageUrls:req.refImageUrls}}
        if(fork){
          const size=n.aspect&&!/^auto$/i.test(n.aspect)?emptyMediaSize(n.aspect):{width:n.width,height:n.height}
          occupied.push({id:nodeId,kind:n.kind,title,...size,
            ...nextTakePosition(n,occupied,size),...settings,generation,
            sourceMediaUrl:n.sourceMediaUrl || (n.imageMode?.startsWith('upscale_')?n.mediaUrl:undefined),
            status:'queued',progress:5,activeJobId:null})
        }else changes.set(n.id,{...n,generation})
        ids.push(nodeId)
        targets.push({nodeId,title,seed})
      }
    }
    const forked=occupied.length>s.nodes.length
    const edges=forked?s.edges.flatMap(e=>{
      const ids=copies.get(e.targetId)
      if(!ids)return [e]
      const sourceId=byId.get(e.targetId)?.fixedInputs?.[e.sourceId]?e.sourceId:copies.get(e.sourceId)?.[0]??e.sourceId
      const original=ids[0]===e.targetId?{...e,sourceId}:e
      return [original,...ids.filter(id=>id!==e.targetId).map(targetId=>({...e,id:uid('edge'),sourceId,targetId}))]
    }):s.edges
    if(forked)s.pushHistory()
    set({nodes:occupied.map(n=>changes.get(n.id)??n),edges,
      ...(forked?{selectedNodeIds:Array.from(copies.values(),ids=>ids[0]),selectedEdgeId:null,expandedPanelNodeId:null}:{})})
    return targets
  },

  runSelectedChain: async (ids) => {
    const s = get();
    const targetSet = new Set(ids);
    const renderNodes = s.nodes.filter((n) => targetSet.has(n.id) && !n.lockedGeneration && !n.activeJobId && (n.kind === 'image' || n.kind === 'video'));
    if (!renderNodes.length) {
      get().pushToast('请框选至少 1 个图片或视频节点以启动一键串行渲染', 'info');
      return;
    }

    if(renderNodes.some(n=>imageProvider(n)==='doubao')&&!document.documentElement.dataset.higDoubaoClient&&!document.documentElement.dataset.higDoubao)return get().pushToast('请更新 Hig 扩展并刷新画布','error')
    if(renderNodes.some(n=>n.modelPreset!==''&&imageProvider(n)==='hig')&&!await get().ensureComfyConnected())return

    // Topological sort respecting directed edges among selected render nodes (tie-break left-to-right)
    const idSet = new Set(renderNodes.map((n) => n.id));
    const nodeMap = new Map(s.nodes.map((n) => [n.id,n]));
    const incoming = new Map<string,typeof s.edges>();
    const dependents = new Map<string,string[]>();
    const inDeg = new Map<string, number>();
    renderNodes.forEach((n) => inDeg.set(n.id, 0));
    s.edges.forEach((e) => {
      if(!idSet.has(e.targetId))return;
      if(!incoming.has(e.targetId))incoming.set(e.targetId,[]);
      incoming.get(e.targetId)!.push(e);
      if (idSet.has(e.sourceId) && !nodeMap.get(e.targetId)?.fixedInputs?.[e.sourceId]) {
        if(!dependents.has(e.sourceId))dependents.set(e.sourceId,[]);
        dependents.get(e.sourceId)!.push(e.targetId);
        inDeg.set(e.targetId, (inDeg.get(e.targetId) || 0) + 1);
      }
    });
    const ordered: CanvasNode[] = [];
    const ready = renderNodes.filter((n) => (inDeg.get(n.id) || 0) === 0).sort((a, b) => a.x - b.x || a.y - b.y);
    const visited = new Set<string>();
    while (ready.length > 0) {
      const cur = ready.shift()!;
      if (visited.has(cur.id)) continue;
      visited.add(cur.id);
      ordered.push(cur);
      for (const target of dependents.get(cur.id) || []) {
        const degree = (inDeg.get(target) || 1) - 1;
        inDeg.set(target,degree);
        if(!degree)ready.push(nodeMap.get(target)!);
      }
      ready.sort((a, b) => a.x - b.x || a.y - b.y);
    }
    if (ordered.length !== renderNodes.length) {
      get().pushToast('选中的渲染节点存在循环连线，请先断开回路','error');
      return;
    }

    if(ordered.some(node=>node.modelPreset==='')){
      get().pushToast('记录节点未选模型，请选择模型后再生成','info')
      return
    }
    const steps = ordered.map((node) => {
      const provider=imageProvider(node)
      const isVideo = node.kind === 'video';
      const upIds: string[] = [];
      const upNodes: CanvasNode[] = [];
      const seenUp = new Set<string>();
      for (const e of incoming.get(node.id) || []) {
        if (seenUp.has(e.sourceId)) continue;
        seenUp.add(e.sourceId);
        const pin=node.fixedInputs?.[e.sourceId]
        if(!pin)upIds.push(e.sourceId)
        const src=nodeMap.get(e.sourceId)
        if(src)upNodes.push(pin?{...src,mediaUrl:pin.url,lastFrameUrl:pin.frame}:src)
      }
      const dependsOnNodeIds = upIds.filter((uidVal) => idSet.has(uidVal));

      const textParts: string[] = [];
      let firstFrameUrl: string | undefined;
      let lastFrameUrl: string | undefined;
      const refImageUrls: string[] = [];
      let refAudioUrl: string | undefined;
      const skillRefs: Array<Record<string, unknown>> = [];
      const extraLoras: Array<{ name: string; strength: number; triggerWord?: string; enabled: boolean }> = [];

      for (const up of upNodes) {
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
        if (up.kind === 'image' && up.mediaUrl && (!idSet.has(up.id)||!!node.fixedInputs?.[up.id])) {
          if (!firstFrameUrl) firstFrameUrl = up.mediaUrl;
          else if (!lastFrameUrl) lastFrameUrl = up.mediaUrl;
          refImageUrls.push(up.mediaUrl);
        }
        if (up.kind === 'video' && up.lastFrameUrl && !node.hfOptions?.[node.modelPreset||'']?.mode && !firstFrameUrl && (!idSet.has(up.id)||!!node.fixedInputs?.[up.id])) {
          firstFrameUrl = up.lastFrameUrl;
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

      const prompt=composeStudioPrompt({...node,presets:linkedMaterials(node,upNodes).presets},textParts);
      const presets=isVideo?VIDEO_MODEL_PRESETS:IMAGE_MODEL_PRESETS;
      const preset=node.modelPreset||presets[0].id;
      const defaultSteps=presets.find(p=>p.id===preset)?.steps||s.customWorkflows.find(w=>w.presetId===preset)?.defaultSteps||20;

      return {
        nodeId: node.id,
        projectName: s.projectName,
        kind: isVideo ? 'video' : 'image',
        imageProvider:isVideo||node.imageMode?.startsWith('upscale_')?'hig':provider,
        title: node.title,
        prompt:!isVideo&&provider==='chatgpt'&&!node.imageMode?.startsWith('upscale_')?guidedPrompt(prompt):prompt,
        mode: isVideo ? node.videoMode || 't2v' : node.imageMode?.startsWith('upscale_') ? node.imageMode : firstFrameUrl || lastFrameUrl || refImageUrls.length ? 'edit' : 't2i',
        refVideoUrl:upNodes.find(n=>n.kind==='video'&&n.mediaUrl)?.mediaUrl,
        ...generationSettings(node,preset,defaultSteps),
        ...(!isVideo&&provider==='chatgpt'&&!node.imageMode?.startsWith('upscale_')?{resolution:useChatImageOptions.getState().resolution}:{}),
        sourceMediaUrl: !isVideo && node.imageMode?.startsWith('upscale_')
          ? refImageUrls[0] || firstFrameUrl || node.sourceMediaUrl || node.mediaUrl || undefined
          : node.mediaUrl || firstFrameUrl,
        depthMapUrl: node.depthMapUrl,
        controlImageUrl: node.controlImageUrl,
        firstFrameUrl,
        lastFrameUrl,
        refImageUrls,
        refAudioUrl,
        skillRefs,
        extraLoras,
        dependsOnNodeIds,
        chainInputs: upNodes.flatMap<{id:string;kind:string;url?:string;lastFrameUrl?:string|null}>(up=>{
          if(dependsOnNodeIds.includes(up.id))return [{id:up.id,kind:up.kind,url:undefined,lastFrameUrl:undefined}];
          const url=up.mediaUrl;
          return url && ['image','video'].includes(up.kind)
            ? [{id:up.id,kind:up.kind,url,lastFrameUrl:up.lastFrameUrl}] : [];
        }),
        framePins: node.pinnedRefUrls || [],
      };
    });

    const targets=get().prepareGeneration(steps)
    if(!targets.length)return
    const remap=new Map(steps.map((step,i)=>[step.nodeId,targets[i].nodeId]))
    for(const step of steps){
      step.nodeId=remap.get(step.nodeId)!
      for(const input of step.chainInputs){
        if(step.dependsOnNodeIds.includes(input.id))input.id=remap.get(input.id)!
      }
      step.dependsOnNodeIds=step.dependsOnNodeIds.map(id=>remap.get(id)!)
    }
    const targetNodeIds = targets.map(t=>t.nodeId);
    const submitted=new Set(targetNodeIds)
    setNodesSubmitting(targetNodeIds, true);
    try {
      set((st) => ({
        queueDrawerOpen: true,
        nodes: st.nodes.map((n) =>
          submitted.has(n.id) ? { ...n, status: 'queued', progress: 4, statusMessage: '已加入串行接力队列…', activeJobId: null } : n
        ),
      }));
      const res = await api.generateChain(steps);
      const jobByNode = new Map<string, QueueJobItem>();
      for (const j of res.jobs || []) {
        if (j.nodeId) jobByNode.set(j.nodeId, j);
      }
      set((st) => ({
        nodes: st.nodes.map((n) => {
          const j = jobByNode.get(n.id);
          return j ? { ...n, activeJobId: j.id } : n;
        }),
      }));
      setNodesSubmitting(targetNodeIds, false);
      await get().refreshQueue();
      get().pushToast(`已启动 ${res.count} 个节点的拓扑串行渲染（自动尾帧接力 + 显存清理）`, 'success');
    } catch (err) {
      setNodesSubmitting(targetNodeIds, false);
      set((st) => ({
        nodes: st.nodes.map((n) =>
          submitted.has(n.id) ? { ...n, status: 'failed', progress: 0, statusMessage: (err as Error).message, activeJobId: null } : n
        ),
      }));
      get().pushToast((err as Error).message, 'error');
    }
  },

  setViewport: (panX, panY, zoom) => set({ panX, panY, zoom: clampCanvasZoom(zoom) }),

  setZoom: (nextZoom, centerX, centerY) => {
    const clamped = clampCanvasZoom(nextZoom);
    const { panX, panY, zoom } = get();
    if (centerX !== undefined && centerY !== undefined) {
      const wx = (centerX - panX) / zoom;
      const wy = (centerY - panY) / zoom;
      set({ zoom: clamped, panX: centerX - wx * clamped, panY: centerY - wy * clamped });
    } else {
      set({ zoom: clamped });
    }
  },

  fitView: (vw, vh) => {
    const { nodes } = get();
    if (!nodes.length) {
      set({ panX: 0, panY: 0, zoom: 1 });
      return;
    }
    const minX = Math.min(...nodes.map((n) => n.x)) - 56;
    const minY = Math.min(...nodes.map((n) => n.y)) - 64;
    const maxX = Math.max(...nodes.map((n) => n.x + n.width)) + 56;
    const maxY = Math.max(...nodes.map((n) => n.y + n.height)) + 84;
    const bw = Math.max(300, maxX - minX);
    const bh = Math.max(240, maxY - minY);
    const area=document.querySelector('.fm-stage')?.getBoundingClientRect()
    if(area){
      const zoom=Math.max(.2,Math.min(1.1,area.width/bw,(area.height-100)/bh))
      set({zoom,panX:area.left+(area.width-bw*zoom)/2-minX*zoom,panY:area.top+(area.height-bh*zoom)/2-minY*zoom})
      return
    }
    const z = Math.max(0.18, Math.min(1.15, Math.min((vw - 140) / bw, (vh - 150) / bh)));
    const panX = (vw - bw * z) / 2 - minX * z + 30;
    const panY = (vh - bh * z) / 2 - minY * z;
    set({ panX, panY, zoom: Number(z.toFixed(2)) });
  },

  focusNode: (id,preservedZoom,animate=false) => {
    stopNavigationPan()
    const { nodes, zoom,panX,panY,activeCanvasId,projectId } = get();
    const target = nodes.find((n) => n.id === id);
    if (!target) return;
    const area=document.querySelector('.fm-stage')?.getBoundingClientRect()
    const cx = area?area.left+area.width/2:window.innerWidth / 2 + 120;
    const cy = area?area.top+area.height*0.382:window.innerHeight / 2 - 40;
    const targetZoom = preservedZoom ?? (area?Math.max(.2,Math.min(1.1,(area.width-100)/target.width,(area.height-160)/target.height)):Math.max(0.75, Math.min(1.1, zoom)));
    const destination={
      panX: cx - (target.x + target.width / 2) * targetZoom,
      panY: cy - (target.y + target.height / 2) * targetZoom,
    }
    const selection={selectedNodeIds:[id],selectedEdgeId:null,zoom:targetZoom}
    if(!animate||zoom!==targetZoom){set({...selection,...destination});return}
    set(selection)
    let last={panX,panY}
    navigationPan(last,destination,point=>{
      const s=get()
      if(s.activeCanvasId!==activeCanvasId||s.projectId!==projectId||s.zoom!==zoom||
        s.panX!==last.panX||s.panY!==last.panY||s.selectedNodeIds[0]!==id)return false
      last=point
      set(point)
      return true
    })
  },

  setToolMode: (toolMode) => set({ toolMode }),
  toggleSnapGrid: () => set((s) => ({ snapToGrid: !s.snapToGrid, showGrid: true })),

  addNode: (kind, x, y, overrides) => get().addNodes([{kind,x,y,overrides}])[0],
  addDownstream:(kind,x,y,ids)=>{
    const selected=new Set(ids)
    const inputs=readingOrder(downstreamInputs(get().nodes.filter(n=>selected.has(n.id)),kind))
    if(!inputs.length)return
    let created:CanvasNode|undefined
    get().batchEdit(()=>{
      const target=get().addNode(kind,x,y)
      const incoming=inputs.map((n):CanvasEdge=>({
        id:uid('edge'),sourceId:n.id,targetId:target.id,
        role:n.kind==='image'?(kind==='image'?'ref_image':'first_frame'):n.kind==='audio'?'audio':
          n.kind==='skill'?'skill':n.kind==='lora'?'lora':'context',
        label:n.material?.label??(n.kind==='skill'?'Skill 注入':n.kind==='text'?'提示词':n.kind==='lora'?'LoRA '+(n.loraData?.strength??0.85).toFixed(2)+'x':undefined)
      }))
      const next=inputs.filter(n=>n.kind==='image').length>=2?multiReference(target):target
      const state=get()
      const nodes=next===target?state.nodes:state.nodes.map(n=>n===target?next:n)
      set({nodes,edges:relabelIncomingVisualEdges([...state.edges,...incoming],nodes,target.id)})
      created=next
    })
    return created
  },
  addNodes: (items) => {
    if(!items.length)return []
    const state=get()
    const snap=(value:number)=>state.snapToGrid?Math.round(value/16)*16:value
    const effectiveVramMB=state.comfy.mode==='cloud'
      ? state.comfy.remoteGpu?.vramTotalMB||24000
      : state.comfy.remoteGpu?.vramTotalMB||state.hardware?.gpu?.vramTotalMB||0
    const nodes=state.nodes.slice()
    const added=items.map(({kind,x,y,overrides})=>{
      const settings=kind==='image'&&overrides?.mediaUrl&&overrides.modelPreset==null
        ? {...overrides,modelPreset:assetModel(state.assets,overrides.mediaUrl)}:overrides
      const node=createInitialNode(kind,snap(x),snap(y),nodes,settings,effectiveVramMB)
      nodes.push(node)
      return node
    })
    state.pushHistory()
    set({nodes,selectedNodeIds:added.map(n=>n.id),selectedEdgeId:null})
    return added
  },

  unlinkMaterial: (id,key) => {
    const s=get()
    const sources=new Set(s.nodes.filter(n=>n.material?.key===key).map(n=>n.id))
    for(const e of s.edges)if(e.targetId===id&&sources.has(e.sourceId))s.deleteEdge(e.id)
  },
  openImageEdit:(nodeId,source,working)=>{
    const s=get()
    const n=s.nodes.find(n=>n.id===nodeId&&n.kind==='image'&&n.mediaUrl===source)
    if(!n||n.lockedContent||n.status==='queued'||n.status==='running')return
    const prefix=working.slice(0,working.lastIndexOf('-')+1)
    const existing=s.nodes.find(item=>item.mediaUrl?.startsWith(prefix))
    if(existing){
      s.selectNodes([existing.id])
      return
    }
    const rendered=(n.generation?.url===source&&n.generation.request)||n.versions?.some(v=>v.url===source&&v.job)
    if(rendered||n.modelPreset||assetModel(s.assets,source)!==''){
      const pos=nextTakePosition(n,s.nodes)
      s.addNode('image',pos.x,pos.y,{title:n.title+' · 后期',width:n.width,height:n.height,
        resolution:n.resolution,modelPreset:'',mediaUrl:working,sourceMediaUrl:source,status:'completed'})
      return
    }
    s.pushHistory()
    set({nodes:s.nodes.map(item=>item===n?{...n,modelPreset:'',mediaUrl:working,cloudImport:undefined}:item)})
  },

  updateNode: (id, patch) =>
    set((s) => {
      const index=s.nodes.findIndex(x=>x.id===id)
      const src=s.nodes[index]
      if(src?.kind==='image'&&patch.mediaUrl&&patch.mediaUrl!==src.mediaUrl&&patch.modelPreset===undefined){
        patch={...patch,modelPreset:assetModel(s.assets,patch.mediaUrl)}
      }
      if(!src||Object.keys(patch).every(k=>Object.is(src[k as NodeField],patch[k as NodeField])))return s
      const nextShots=patch.scriptData && new Map(patch.scriptData.shots?.map(t=>[t.id,t]));
      const priorShots=nextShots && new Map(src?.scriptData?.shots?.map(t=>[t.id,t]));
      const nodes=s.nodes.map(n=>{
        if(n.id!==id){
          if(n.shotLink?.script===id&&nextShots&&!n.lockedContent&&!src?.lockedContent){
            const t=nextShots.get(n.shotLink.shot)
            const prev=priorShots?.get(n.shotLink.shot)
            if(t&&(!prev||prev.h3Prompt!==t.h3Prompt||prev.arc!==t.arc||prev.shotNumber!==t.shotNumber||prev.duration!==t.duration))
              return {...n,prompt:t.h3Prompt??n.prompt,title:'镜头 '+t.shotNumber+' · '+t.arc,clipDuration:Math.min(15,Math.max(3,t.duration))}
          }
          if(n.scriptData&&!n.lockedContent&&(patch.prompt!==undefined||patch.clipDuration!==undefined)){
            if(src?.shotLink?.script===n.id&&!src.lockedContent)return {...n,scriptData:{...n.scriptData,shots:n.scriptData.shots.map(t=>t.id===src.shotLink?.shot?{...t,h3Prompt:patch.prompt??t.h3Prompt,duration:patch.clipDuration??t.duration}:t)}}
          }
          return n
        }
        if(!n.lockedContent||patch.lockedContent===false){
          // Older saved canvases have no submission snapshot. Capture before the first draft change.
          if(n.mediaUrl && (n.kind==='image'||n.kind==='video') && n.generation?.url!==n.mediaUrl &&
            settingKeys.some(k=>k in patch && patch[k]!==n[k])){
            return {...n,generation:{url:n.mediaUrl,settings:takeSettings(n)},...patch}
          }
          return {...n,...patch}
        }
        const keep=new Set(['depthMapUrl','controlImageUrl','fixedInputs','scriptData','imageRecipe','prompt','advanced','presets','text','hfOptions','modelPreset','videoMode','imageMode','nativeAudio','clipDuration','resolutionTier','aspect','brief','batchCount','pinnedRefUrls']);
        return {...n,...Object.fromEntries(Object.entries(patch).filter(([k])=>!keep.has(k)))};
      })
      rememberSettings(nodes[index],patch)
      return {nodes,...recordEdit(s,src,nodes[index],patch)}
    }),

  moveNodes: (ids, dx, dy) => {
    if (!ids.length || (!dx && !dy)) return;
    const moving = new Set(ids);
    set(s => ({
      nodes: s.nodes.map(n => moving.has(n.id) && !n.lockedPosition
        ? {...n, x:n.x+dx, y:n.y+dy} : n),
    }));
  },

  duplicateNodes: (ids, options={}) => {
    const { nodes, edges } = options.source ?? get();
    const offset=options.offset ?? {x:48,y:48};
    const pickedIds = new Set(ids);
    const picked = nodes.filter(n => pickedIds.has(n.id));
    if (!picked.length) return [];
    get().pushHistory();
    const idMap = new Map<string, string>();
    const clones: CanvasNode[] = picked.map((n) => {
      const nextId = uid(n.kind);
      idMap.set(n.id, nextId);
      return {
        ...JSON.parse(JSON.stringify(n)),
        id: nextId,
        title: `${n.title} 副本`,
        x: n.x + offset.x,
        y: n.y + offset.y,
        lockedPosition: options.drag ? false : n.lockedPosition,
        groupId: null,
        status: n.mediaUrl ? 'completed' : 'idle',
        progress: n.mediaUrl ? 100 : 0,
      };
    });
    // Only Alt-drag can reuse endpoints in the live canvas. Clipboard IDs
    // may belong to a different project or a deleted node.
    const linked = options.drag && !options.source;
    const existing = new Set(linked ? nodes.map(n => n.id) : []);
    const endpoint = (id: string) => idMap.get(id) ?? (existing.has(id) ? id : undefined);
    for(const n of clones){
      n.activeJobId=null
      n.renderStartedAt=null
      n.trial=undefined
      if (n.shotLink) {
        const script = endpoint(n.shotLink.script);
        n.shotLink = script ? {...n.shotLink, script} : undefined;
      }
      if (n.fixedInputs) {
        n.fixedInputs = Object.fromEntries(Object.entries(n.fixedInputs).flatMap(([key,value]) => {
          const source = endpoint(key);
          return source ? [[source, value]] : [];
        }));
      }
    }
    const clonedEdges: CanvasEdge[] = [];
    const downstream = new Set<string>();
    for (const edge of edges) {
      if (!idMap.has(edge.sourceId) && !idMap.has(edge.targetId)) continue;
      const sourceId = endpoint(edge.sourceId);
      const targetId = endpoint(edge.targetId);
      if (!sourceId || !targetId) continue;
      clonedEdges.push({...edge, id: uid('edge'), sourceId, targetId});
      if (!idMap.has(edge.targetId)) downstream.add(targetId);
    }
    const nextNodes = [...get().nodes, ...clones];
    let nextEdges = [...get().edges, ...clonedEdges];
    for (const target of downstream) {
      nextEdges = relabelIncomingVisualEdges(nextEdges, nextNodes, target);
    }
    set((s) => ({
      nodes: nextNodes,
      edges: nextEdges,
      selectedEdgeId:null,
      selectedNodeIds: clones.map((c) => c.id),
    }));
    return clones.map(n=>n.id);
  },

  alignSelected: (mode) => {
    const { nodes, selectedNodeIds } = get();
    const pickedIds = new Set(selectedNodeIds);
    const picked = nodes.filter(n => pickedIds.has(n.id));
    if (picked.length < 2) return;
    get().pushHistory();
    const pos = new Map<string, { x: number; y: number }>();
    if (mode === 'left') {
      const minX = Math.min(...picked.map((n) => n.x));
      picked.forEach((n) => pos.set(n.id, { x: minX, y: n.y }));
    } else if (mode === 'top') {
      const minY = Math.min(...picked.map((n) => n.y));
      picked.forEach((n) => pos.set(n.id, { x: n.x, y: minY }));
    } else if (mode === 'centerX') {
      const avgCx = picked.reduce((acc, n) => acc + n.x + n.width / 2, 0) / picked.length;
      picked.forEach((n) => pos.set(n.id, { x: Math.round(avgCx - n.width / 2), y: n.y }));
    } else {
      const group=exactGroup(get().groups,selectedNodeIds)
      const order=new Map(group?.nodeIds.map((id,i)=>[id,i]))
      picked.sort((a,b)=>group?order.get(a.id)!-order.get(b.id)!:a.y-b.y||a.x-b.x)
      arrangeMembers(picked,mode,group).forEach((p,id)=>pos.set(id,p))
      if(!group||picked.some(n=>n.lockedPosition))clearFixed(nodes,pos,mode==='column')
    }
    set(s=>{
      const group=exactGroup(s.groups,selectedNodeIds)
      return {
        groups:group&&(mode==='grid'||mode==='row'||mode==='column')
          ?s.groups.map(g=>g===group?{...g,layout:mode,padding:undefined}:g):s.groups,
        nodes:s.nodes.map(n=>pos.has(n.id)&&!n.lockedPosition?{...n,...pos.get(n.id)!}:n)
      }
    })
  },

  deleteNodeById: (id) => {
    get().pushHistory();
    set((s) => ({
      ...regroup(s.nodes.filter(n=>n.id!==id),s.groups,new Set([id])),
      edges: s.edges.filter((e) => e.sourceId !== id && e.targetId !== id),
      selectedNodeIds: s.selectedNodeIds.filter((nid) => nid !== id),
      expandedPanelNodeId: s.expandedPanelNodeId === id ? null : s.expandedPanelNodeId,
    }));
  },

  deleteSelected: () => {
    const cur = get();
    if (!cur.selectedEdgeId && !cur.selectedNodeIds.length) return;
    cur.pushHistory();
    set((s) => {
      if (s.selectedEdgeId) {
        return { edges: s.edges.filter((e) => e.id !== s.selectedEdgeId), selectedEdgeId: null };
      }
      if (!s.selectedNodeIds.length) return s;
      const drop = new Set(s.selectedNodeIds);
      return {
        ...regroup(s.nodes.filter(n=>!drop.has(n.id)),s.groups,drop),
        edges: s.edges.filter((e) => !drop.has(e.sourceId) && !drop.has(e.targetId)),
        selectedNodeIds: [],
        expandedPanelNodeId: drop.has(s.expandedPanelNodeId || '') ? null : s.expandedPanelNodeId,
      };
    });
  },

  selectNodes: (selectedNodeIds) => set({ selectedNodeIds, selectedEdgeId: null }),
  selectEdge: (selectedEdgeId) => set({ selectedEdgeId, selectedNodeIds: selectedEdgeId ? [] : get().selectedNodeIds }),

  addEdge: (sourceId, targetId, role = 'context', label) => {
    if (sourceId === targetId) return;
    const source=get().nodes.find(n=>n.id===sourceId)
    const target=get().nodes.find(n=>n.id===targetId)
    if(target?.material||source?.material&&target?.kind!=='video'&&(target?.kind!=='image'||source.material.key==='rhythm')){
      get().pushToast(source?.material?.key==='rhythm'?'节奏只能连到视频节点':'请从素材右侧连到图片或视频节点','info')
      return
    }
    if(source?.material)label=source.material.label
    if (get().edges.some((e) => e.sourceId === sourceId && e.targetId === targetId)) return;
    get().pushHistory();

    const state = get();
    const srcNode = state.nodes.find((n) => n.id === sourceId);
    const dstNode = state.nodes.find((n) => n.id === targetId);
    const newEdge: CanvasEdge = { id: uid('edge'), sourceId, targetId, role, label };
    const nextEdges = relabelIncomingVisualEdges([...state.edges, newEdge], state.nodes, targetId);

    // Smart Multi-Reference Auto-Upgrade: when 2+ image nodes connect into a Video node still in t2v/i2v,
    // automatically upgrade to Ref2VA while strictly preserving edge connection order (<Picture 1>, <Picture 2>, ...)!
    if (srcNode?.kind === 'image' && dstNode?.kind === 'video') {
      const imgEdges = nextEdges.filter((e) => {
        if (e.targetId !== targetId) return false;
        const n = state.nodes.find((x) => x.id === e.sourceId);
        return n?.kind === 'image';
      });
      if (imgEdges.length >= 2 && (dstNode.videoMode === 't2v' || dstNode.videoMode === 'i2v' || !dstNode.videoMode)) {
        set((s) => ({
          edges: nextEdges,
          nodes: s.nodes.map(n=>n.id===targetId?multiReference(n):n),
        }));

        return;
      }
    }

    set({ edges: nextEdges });
  },

  deleteEdge: (id) => {
    get().pushHistory();
    set((s) => {
      const removed = s.edges.find((e) => e.id === id);
      const remaining = s.edges.filter((e) => e.id !== id);
      const relabeled = removed ? relabelIncomingVisualEdges(remaining, s.nodes, removed.targetId) : remaining;
      return { edges: relabeled, selectedEdgeId: null };
    });
  },

  reorderIncomingEdge: (targetId, edgeId, direction) => {
    const s = get();
    const nodeMap = new Map(s.nodes.map((n) => [n.id, n]));
    const visualIncoming = s.edges.filter((e) => e.targetId === targetId && isVisualUpstreamNode(nodeMap.get(e.sourceId)));
    const curPos = visualIncoming.findIndex((e) => e.id === edgeId);
    const swapPos = curPos + direction;
    if (curPos < 0 || swapPos < 0 || swapPos >= visualIncoming.length) return;

    const edgeA = visualIncoming[curPos];
    const edgeB = visualIncoming[swapPos];
    const idxA = s.edges.findIndex((e) => e.id === edgeA.id);
    const idxB = s.edges.findIndex((e) => e.id === edgeB.id);
    if (idxA < 0 || idxB < 0) return;

    get().pushHistory();
    const swapped = [...s.edges];
    swapped[idxA] = edgeB;
    swapped[idxB] = edgeA;
    const relabeled = relabelIncomingVisualEdges(swapped, s.nodes, targetId);
    set({ edges: relabeled });
  },

  moveIncomingEdge: (targetId, fromEdgeId, toEdgeId) => {
    if (fromEdgeId === toEdgeId) return;
    const s = get();
    const nodeMap = new Map(s.nodes.map((n) => [n.id, n]));
    const visualSlots: number[] = [];
    const visualEdges: CanvasEdge[] = [];
    s.edges.forEach((e, idx) => {
      if (e.targetId === targetId && isVisualUpstreamNode(nodeMap.get(e.sourceId))) {
        visualSlots.push(idx);
        visualEdges.push(e);
      }
    });
    const fromPos = visualEdges.findIndex((e) => e.id === fromEdgeId);
    const toPos = visualEdges.findIndex((e) => e.id === toEdgeId);
    if (fromPos < 0 || toPos < 0 || fromPos === toPos) return;

    get().pushHistory();
    const reordered = [...visualEdges];
    const [moved] = reordered.splice(fromPos, 1);
    reordered.splice(toPos, 0, moved);

    const nextEdges = [...s.edges];
    visualSlots.forEach((slotIdx, i) => {
      nextEdges[slotIdx] = reordered[i];
    });
    set({ edges: relabelIncomingVisualEdges(nextEdges, s.nodes, targetId) });
  },

  groupSelected: () => {
    const { selectedNodeIds, groups } = get();
    if(exactGroup(groups,selectedNodeIds))return
    if (selectedNodeIds.length < 2) {
      get().pushToast('请先框选或 Shift 多选至少 2 个节点再按 Ctrl+G 打组', 'info');
      return;
    }
    get().pushHistory();
    const newGroup: NodeGroup = {
      id: uid('grp'),
      title: `分组 ${groups.length + 1}`,
      nodeIds: [...selectedNodeIds],
      color: '#7A7A7A',
    };
    set(s=>regroup(s.nodes,s.groups,new Set(selectedNodeIds),newGroup))
  },

  ungroupSelected: () => {
    const {selectedNodeIds,nodes,groups}=get()
    const drop=new Set(selectedNodeIds)
    if(!groups.some(g=>g.nodeIds.some(id=>drop.has(id))))return
    get().pushHistory()
    set(regroup(nodes,groups,drop))
  },

  attachNodesToAgent: (ids) => {
    set((s) => ({
      agentAttachedNodeIds: Array.from(new Set([...s.agentAttachedNodeIds, ...ids])),
      agentOpen: true,
    }));
  },

  toggleAttachedNodeForAgent: (id) => {
    const s = get();
    const exists = s.agentAttachedNodeIds.includes(id);
    const node = s.nodes.find((n) => n.id === id);
    const next = exists
      ? s.agentAttachedNodeIds.filter((x) => x !== id)
      : [...s.agentAttachedNodeIds, id];
    set({ agentAttachedNodeIds: next, agentOpen: true });
    if (node) {
      get().pushToast(
        exists ? `已从创作Agent 移除「${node.title}」` : `已拾取「${node.title}」到创作Agent 上下文`,
        'info'
      );
    }
  },

  setAgentPickMode: (agentPickMode) => set({ agentPickMode }),

  attachAssetToAgent: (asset) => {
    set((s) => ({
      agentAttachedAssets: s.agentAttachedAssets.some((a) => a.id === asset.id)
        ? s.agentAttachedAssets
        : [...s.agentAttachedAssets, asset],
      agentOpen: true,
    }));
  },

  removeAttachedAsset: (id) =>
    set((s) => ({ agentAttachedAssets: s.agentAttachedAssets.filter((a) => a.id !== id) })),

  clearAgentAttachments: () => set({ agentAttachedNodeIds: [], agentAttachedAssets: [] }),

  sendSelectedToEditor: (ids, openFull = false) => {
    const state = get();
    const picked = state.nodes.filter((n) => ids.includes(n.id));
    const mediaVideos = picked.filter((n) => n.kind === 'video' && n.mediaUrl);
    const mediaAudios = picked.filter((n) => n.kind === 'audio' && n.audioData?.url);

    let editorNode = state.nodes.find((n) => n.kind === 'editor');
    if (!editorNode) {
      const maxX = picked.length ? Math.max(...picked.map((n) => n.x + n.width)) + 110 : 520;
      const avgY = picked.length ? picked.reduce((a, b) => a + b.y, 0) / picked.length : 180;
      editorNode = state.addNode('editor', maxX, avgY, { title: '剪辑预览' });
    }

    const existingClips = editorNode.editorData?.clips || [];
    const newClips = mediaVideos
      .filter((v) => !existingClips.some((c) => c.sourceNodeId === v.id))
      .map((v) => ({
        id: uid('clip'),
        sourceNodeId: v.id,
        title: v.title,
        url: v.mediaUrl!,
        duration: v.duration || v.clipDuration || 5,
        trimStart: 0,
        trimEnd: v.duration || v.clipDuration || 5,
        speed: 1,
        fadeIn: 0.25,
        fadeOut: 0.25,
        nativeVolume: 1,
        muteNative: false,
      }));

    const existingAudios = editorNode.editorData?.audioTracks || [];
    const newAudios = mediaAudios
      .filter((a) => !existingAudios.some((t) => t.url === a.audioData!.url))
      .map((a) => ({
        id: uid('aud'),
        kind: 'bgm' as const,
        title: a.audioData!.name || a.title,
        url: a.audioData!.url,
        startTime: 0,
        duration: a.audioData!.duration || 10,
        volume: 0.85,
        muted: false,
      }));

    picked.forEach((p) => {
      if (p.id !== editorNode!.id && (p.kind === 'video' || p.kind === 'audio')) {
        state.addEdge(p.id, editorNode!.id, 'timeline', '去剪辑');
      }
    });

    state.updateNode(editorNode.id, {
      editorData: {
        projectTitle: editorNode.editorData?.projectTitle || state.projectName || 'Higgsfield_成片',
        exportResolution: editorNode.editorData?.exportResolution || '1280x720',
        fps: editorNode.editorData?.fps || 24,
        clips: [...existingClips, ...newClips],
        audioTracks: [...existingAudios, ...newAudios],
        exportedUrl: editorNode.editorData?.exportedUrl,
        exportedDuration: editorNode.editorData?.exportedDuration,
      },
    });

    if (openFull) {
      set({ expandedPanelNodeId: editorNode.id, editorDockOpen: false });
    } else {
      set({ editorDockOpen: true, selectedNodeIds: [editorNode.id] });
    }
    state.pushToast(
      newClips.length > 0
        ? `已将 ${newClips.length} 条镜头送入剪辑器轨道`
        : '已打开剪辑器时间线（支持一键汇总全部已生成镜头）',
      'success'
    );
  },

  saveSelectionAsSkill: async (name, ids) => {
    const { nodes, edges } = get();
    const pickedIds = new Set(ids);
    const picked = nodes.filter(n => pickedIds.has(n.id));
    if (!picked.length) return;
    const minX = Math.min(...picked.map((n) => n.x));
    const minY = Math.min(...picked.map((n) => n.y));
    const relNodes = picked.map((n) => ({
      ...JSON.parse(JSON.stringify(n)),
      x: n.x - minX,
      y: n.y - minY,
    }));
    const idSet = new Set(ids);
    const relEdges = edges.filter((e) => idSet.has(e.sourceId) && idSet.has(e.targetId));
    await api.saveSkill({
      name: name.trim() || `自定义 Skill (${picked.length}节点)`,
      description: `包含 ${picked.map((n) => n.title).slice(0, 4).join(' → ')}`,
      nodes: relNodes,
      edges: relEdges,
    });
    await get().refreshSkills();
    get().pushToast(`已保存为本地 Skill「${name.trim() || '自定义 Skill'}」，可在左侧「素材广场 → 我的Skill」一键复用`, 'success');
  },

  instantiateSkill: (skill) => {
    const state = get();
    const cx = (window.innerWidth / 2 - state.panX) / state.zoom - 180;
    const cy = (window.innerHeight / 2 - state.panY) / state.zoom - 120;
    const idMap = new Map<string, string>();
    const spawned: CanvasNode[] = skill.nodes.map((n) => {
      const nextId = uid(n.kind);
      idMap.set(n.id, nextId);
      return {
        ...JSON.parse(JSON.stringify(n)),
        id: nextId,
        x: Math.round(cx + n.x),
        y: Math.round(cy + n.y),
        status: n.mediaUrl ? 'completed' : 'idle',
      };
    });
    const spawnedEdges: CanvasEdge[] = (skill.edges || [])
      .filter((e) => idMap.has(e.sourceId) && idMap.has(e.targetId))
      .map((e) => ({
        ...e,
        id: uid('edge'),
        sourceId: idMap.get(e.sourceId)!,
        targetId: idMap.get(e.targetId)!,
      }));
    set((s) => ({
      nodes: [...s.nodes, ...spawned],
      edges: [...s.edges, ...spawnedEdges],
      selectedNodeIds: spawned.map((n) => n.id),
    }));
  },

  autoLayout: () => {
    const {nodes,groups,edges} = get()
    if (!nodes.length) return
    get().pushHistory('layout')
    set(tidyCanvas(nodes,groups,edges))
  },

  spawnStoryboardPipeline: (story, shots, originNodeId, bible) => get().batchEdit(() => {
    const state = get();
    const baseNode = originNodeId ? state.nodes.find((n) => n.id === originNodeId) : null;
    const maxExistingY = state.nodes.length > 0 && !baseNode
      ? Math.max(...state.nodes.map((n) => n.y + n.height)) + 130
      : 96;
    const baseX = baseNode ? baseNode.x : 110;
    const baseY = baseNode ? Math.max(baseNode.y,...state.nodes.filter(n=>n.id!==baseNode.id && n.x+n.width>baseX+450).map(n=>n.y+n.height+130)) : maxExistingY;

    const cleanTitle = (story || 'Higgsfield_长视频')
      .replace(/^(请|帮我|给我)?(写|生成|做)?(一个|一部)?(\d+\s*(分钟|分|秒))?(的)?/g, '')
      .replace(/(长视频|剧本)?(并)?(搭|搭建)?(流水线)?$/g, '')
      .trim()
      .slice(0, 14) || 'Higgsfield_长视频';

    const effectiveBible = bible || baseNode?.scriptData?.bible || null;

    let scriptNode = baseNode;
    if (!scriptNode) {
      scriptNode = get().addNode('script', baseX, baseY + 90, {
        title: '脚本 · 剧本分镜总控',
        scriptData: {
          story,
          targetDurationSec: shots.reduce((a, b) => a + b.duration, 0),
          shotCount: shots.length,
          shots,
          ...(effectiveBible ? { bible: effectiveBible } : {}),
        },
      });
    }

    // Build up to 4 Character Anchor Image nodes from Production Bible (falling back to Character Library / generic anchor)
    const bibleChars = Array.isArray(effectiveBible?.characters) ? effectiveBible.characters.slice(0, 4) : [];
    const anchorEntries: Array<{ slot: number; name: string; prompt: string; imageUrl?: string }> = [];

    if (bibleChars.length > 0) {
      bibleChars.forEach((bc, idx) => {
        const matchedLib = state.characters.find(
          (c) => [c.name,c.name.split(/[ ·]/)[0]].some(name=>name.trim().toLowerCase()===bc.name?.trim().toLowerCase())
        );
        anchorEntries.push({
          slot: Number(bc.slot) || idx + 1,
          name: bc.name || `角色${idx + 1}`,
          prompt:
            bc.anchorPrompt ||
            matchedLib?.prompt ||
            `${bc.name}，${bc.appearanceLock}，${effectiveBible?.visualStyle || '35mm 实拍电影级角色定妆照'}`,
          imageUrl: matchedLib?.imageUrl,
        });
      });
    } else {
      const names = new Set(shots.flatMap(sh=>String(sh.character||"").split(/[、，,]/).map(x=>x.trim())));
      for(const c of state.characters.filter(c=>(names.has(c.name)||names.has(c.name.split(/[ ·]/)[0]))&&c.name!=="主角").slice(0,4)) anchorEntries.push({slot:anchorEntries.length+1,name:c.name,prompt:c.prompt,imageUrl:c.imageUrl});
    }

    const anchorNodeBySlot = new Map<number, CanvasNode>();
    anchorEntries.forEach((entry, idx) => {
      const aNode = get().addNode('image', baseX + 490, baseY + idx * 270, {
        title: `角色锚点 <Picture ${entry.slot}> · ${entry.name}`,
        prompt: entry.prompt,
        mediaUrl: entry.imageUrl || undefined,
        aspect: '16:9',
      });
      anchorNodeBySlot.set(entry.slot, aNode);
      get().addEdge(scriptNode!.id, aNode.id, 'context', `<Picture ${entry.slot}>`);
    });
    const fallbackAnchorNode = anchorNodeBySlot.get(1) || Array.from(anchorNodeBySlot.values())[0];

    // Unlimited shot spawning — neatly laid out in multi-row grid (4–6 columns per row)
    const visibleShots = Array.isArray(shots) ? shots : [];
    const perRow = visibleShots.length <= 8 ? Math.max(2, Math.ceil(visibleShots.length / 2)) : visibleShots.length <= 15 ? 5 : 6;
    const chapters:number[][]=[]
    let previous=''
    visibleShots.forEach((shot,i)=>{
      const key=shot.location?.trim()||shot.arc?.split(/[ ·，：]/)[0]||''
      if(!i||chapters[chapters.length-1].length>=perRow||key&&previous!==key&&chapters[chapters.length-1].length>=2)chapters.push([])
      chapters[chapters.length-1].push(i)
      previous=key
    })
    const totalRows=Math.max(1,chapters.length)
    const videoNodes: CanvasNode[] = [];

    visibleShots.forEach((shot, idx) => {
      const row=chapters.findIndex(r=>r.includes(idx));
      const col=chapters[row].indexOf(idx);
      const vx = baseX + 910 + col * 405;
      const vy = baseY + row * (totalRows>1?370:290);
      const requested = shot.recommendedMode || (idx ? 'i2v' : 'ref2va');
      const resolvedMode = !fallbackAnchorNode && (!idx || requested==='ref2va') ? 't2v' : requested;
      const vNode = get().addNode('video', vx, vy, {
        title: `镜头 ${shot.shotNumber} · ${shot.arc}`,
        shotLink:{script:scriptNode!.id,shot:shot.id},
        prompt: shot.h3Prompt,
        videoMode: resolvedMode,
        clipDuration: Math.min(15, Math.max(3, Number(shot.duration || 5))),
        aspect: '16:9',
        nativeAudio: true,
      });
      videoNodes.push(vNode);

      // Extract explicitly referenced <Picture N> slots from h3Prompt
      const refMatches = Array.from(String(shot.h3Prompt || '').matchAll(/<Picture\s*(\d+)>/gi)).map((m) => Number(m[1]));
      const uniqueRefSlots = Array.from(new Set(refMatches)).filter((slot) => anchorNodeBySlot.has(slot));

      if (resolvedMode === 'ref2va' || (idx === 0 && resolvedMode !== 't2v')) {
        if (uniqueRefSlots.length > 0) {
          uniqueRefSlots.forEach((slot) => {
            const aNode = anchorNodeBySlot.get(slot)!;
            get().addEdge(aNode.id, vNode.id, 'ref_image', `<Picture ${slot}>`);
          });
        } else if (fallbackAnchorNode) {
          get().addEdge(fallbackAnchorNode.id, vNode.id, 'ref_image', '<Picture 1>');
        }
      } else if (resolvedMode === 'flf2v' || resolvedMode === 'i2v') {
        if (idx > 0 && videoNodes[idx - 1]) {
          get().addEdge(videoNodes[idx - 1].id, vNode.id, 'first_frame', '接上镜尾帧');
        } else if (fallbackAnchorNode) {
          get().addEdge(fallbackAnchorNode.id, vNode.id, 'first_frame', '首帧');
        }
      }
    });

    if(totalRows>1){
      const rows=Array.from({length:totalRows},(_,r)=>({
        id:uid('group'),title:'第 '+(r+1)+' 组 · '+(visibleShots[chapters[r][0]].location||visibleShots[chapters[r][0]].arc||'镜头'),
        color:'#37c9f2',nodeIds:chapters[r].map(i=>videoNodes[i].id)
      }))
      const map=new Map(rows.flatMap(g=>g.nodeIds.map(id=>[id,g.id] as const)))
      set(s=>({groups:[...s.groups,...rows],nodes:s.nodes.map(n=>map.has(n.id)?{...n,groupId:map.get(n.id)}:n)}))
    }
    const editorX = baseX + 910 + perRow * 405 + 30;
    const editorY = baseY + Math.max(0, Math.round(((totalRows - 1) * (totalRows>1?370:290)) / 2));
    const editorNode = get().addNode('editor', editorX, editorY, {
      title: '剪辑器 · 长视频合成导出',
      editorData: {
        projectTitle: cleanTitle,
        exportResolution: '1280x720',
        fps: 24,
        clips: [],
        audioTracks: [],
      },
    });
    // Wire the tail video node of each row into the Editor node so visual flow is clean
    for (let r = 0; r < totalRows; r++) {
      const lastIdxInRow = chapters[r]?.[chapters[r].length-1]??-1;
      if (videoNodes[lastIdxInRow]) {
        get().addEdge(
          videoNodes[lastIdxInRow].id,
          editorNode.id,
          'timeline',
          totalRows === 1 ? '汇入成片' : `汇入第${r + 1}排`
        );
      }
    }

    get().selectNodes([]);
    get().pushToast(
      `已自动生成 ${anchorEntries.length} 个角色锚点 + 全部 ${videoNodes.length} 个 Higgsfield 镜头 + 剪辑器流水线`,
      'success'
    );
  }),

  setExpandedPanelNode: (expandedPanelNodeId) => set({ expandedPanelNodeId }),
  setAgentOpen: (agentOpen) => {
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem('qiyu_creation_agent_open_v1', agentOpen ? '1' : '0');
      }
    } catch {
      // ignore
    }
    set((s) => ({ agentOpen, ...(agentOpen ? {} : { agentPickMode: false }) }));
  },
  setAgentRunning: (agentRunning) => set({ agentRunning }),
  openAssetModal: (assetModalMode, assetModalCallbackNodeId = null) =>
    set({ assetModalOpen: true, assetModalMode, assetModalCallbackNodeId }),
  closeAssetModal: () => set({ assetModalOpen: false, assetModalCallbackNodeId: null }),
  setHardwareModalOpen: (hardwareModalOpen) => set({ hardwareModalOpen }),

  ensureComfyConnected: async () => {
    try {
      const fresh = await api.getComfyStatus();
      set({ comfy: fresh });
      if (fresh.connected) return true;
      get().pushToast('请在 Higgsfield 面板授权登录','error');
      set({activeSidebarTab:'cloud'});
      return false;
    } catch {
      set((st) => ({ comfy: { ...st.comfy, connected: false } }));
      get().pushToast('Hig画布 后端服务未响应，无法连接 ComfyUI，请先确认后台服务已运行', 'error');
      return false;
    }
  },

  forceStopJobs: async (opts = {}) => {
    const { jobId, nodeId, cancelAll } = opts;
    const resetLocalState = (reasonMsg: string, serverJobs?: QueueJobItem[]) => {
      set((st) => {
        const affectedNodeIds = new Set<string>();
        if (nodeId) affectedNodeIds.add(nodeId);
        const nextJobs = serverJobs
          ? serverJobs
          : st.queueJobs.map((j) => {
              const matched = cancelAll || (!jobId && !nodeId) || (jobId && j.id === jobId) || (nodeId && j.nodeId === nodeId);
              if (!matched) return j;
              if (j.nodeId) affectedNodeIds.add(j.nodeId);
              if (j.status === 'running' || j.status === 'queued' || j.status === 'paused_recovery') {
                return { ...j, status: 'cancelled' as const, progress: 0, message: reasonMsg };
              }
              return j;
            });

        // Also include any job's nodeId that was cancelled on server
        if (serverJobs) {
          for (const j of st.queueJobs) {
            const matched = cancelAll || (!jobId && !nodeId) || (jobId && j.id === jobId) || (nodeId && j.nodeId === nodeId);
            if (matched && j.nodeId) affectedNodeIds.add(j.nodeId);
          }
        }

        const nextNodes = st.nodes.map((n) => {
          const isAffected =
            cancelAll ||
            (!jobId && !nodeId) ||
            affectedNodeIds.has(n.id) ||
            (jobId && n.activeJobId === jobId);
          if (!isAffected) return n;
          if (n.status === 'running' || n.status === 'queued') {
            return { ...n, status: 'idle' as const, progress: 0, statusMessage: '', activeJobId: null };
          }
          return n;
        });

        return { queueJobs: nextJobs, nodes: nextNodes };
      });
    };

    try {
      const res = await api.interruptComfy(opts);
      resetLocalState('已手动停止渲染', res.jobs);
      if (!res.jobs) {
        await get().refreshQueue().catch(() => {});
      }
      get().pushToast(cancelAll ? '已终止当前任务并清空所有排队队列' : '已停止渲染任务', 'info');
    } catch {
      // Backend or ComfyUI unreachable (e.g. Failed to fetch) -> NEVER trap the user! Force-reset UI immediately.
      resetLocalState('后端未响应 · 已本地强制终止');
      set((st) => ({ comfy: { ...st.comfy, connected: false } }));
      get().pushToast('后台服务或 ComfyUI 未响应，已在本地强制终止任务并复位节点状态', 'info');
    }
  },
  clearCanvas: () => {
    get().pushHistory();
    set({
      nodes: [],
      edges: [],
      groups: [],
      selectedNodeIds: [],
      selectedEdgeId: null,
      expandedPanelNodeId: null,
      editorDockOpen: false,
    });
  },

  saveToServer: async (quiet = false) => {
    if (!isBootstrapped || writing) {
      get().pushToast('工程正在加载或保存，请稍后重试', 'info');
      return false;
    }
    writing = true;
    const started = revision;
    set({saveStatus:'saving'});
    try {
      await api.saveProject(buildCurrentProjectPayload(get()).payload);
      const current = started === revision;
      set({saveStatus: current ? 'saved' : 'unsaved'});
      saveFailures=0;
      if (!current)queueSmartSave();
      else if (!quiet) get().pushToast('画布工程已手动保存至本地', 'success');
      return current;
    } catch (err) {
      set({saveStatus:'unsaved'});
      if(!quiet||!saveFailures)get().pushToast('保存失败：'+(err as Error).message,'error');
      if(++saveFailures<=4)queueSmartSave(1500*saveFailures);
      return false;
    } finally { writing = false; }
  },

  refreshAutosave: async () => {
    try {
      const res = await api.getAutosaveSettings();
      set({
        autosaveSettings: res.settings,
        autosaveSnapshots: res.snapshots || [],
        autosavesDir: res.autosavesDir || '',
        lastAutosaveAt: res.snapshots?.[0]?.createdAt || get().lastAutosaveAt,
      });
    } catch {
      // ignore transient error
    }
  },

  updateAutosaveSettings: async (patch) => {
    const prevSettings = get().autosaveSettings;
    const optimistic = { ...prevSettings, ...patch };
    set({ autosaveSettings: optimistic });
    try {
      const res = await api.saveAutosaveSettings(patch);
      set({
        autosaveSettings: res.settings,
        autosaveSnapshots: res.snapshots || [],
        autosavesDir: res.autosavesDir || get().autosavesDir,
      });
      scheduleAutosaveInterval();
      if (patch.customDir !== undefined) {
        get().pushToast(
          res.settings.customDir
            ? `备份目录已修改为：${res.autosavesDir}`
            : `已恢复默认备份目录：${res.autosavesDir}`,
          'success'
        );
      } else if (patch.enabled !== undefined) {
        get().pushToast(
          res.settings.enabled
            ? `已开启定时备份（每 ${res.settings.intervalMinutes} 分钟一次，最多保留 ${res.settings.maxFiles} 份）`
            : '已关闭定时备份，智能保存仍然开启',
          'info'
        );
      } else if (patch.intervalMinutes !== undefined) {
        get().pushToast(`定时备份已设为每 ${res.settings.intervalMinutes} 分钟一次（超过 ${res.settings.maxFiles} 份自动清理最早文件）`, 'success');
      }
    } catch (err) {
      set({ autosaveSettings: prevSettings });
      get().pushToast((err as Error).message, 'error');
    }
  },

  triggerAutosaveSnapshot: async (reason = 'auto') => {
    if (writing || !isBootstrapped) {
      if (reason==='manual') get().pushToast('工程正在加载或保存，请稍后重试','info');
      return;
    }
    writing = true;
    const started = revision;
    const s = get();
    set({ saveStatus: 'saving' });
    try {
      const { payload } = buildCurrentProjectPayload(s);
      const res = await api.createAutosaveSnapshot(payload, reason);
      snapshotDirty = started !== revision;
      set({
        saveStatus: snapshotDirty ? 'unsaved' : 'saved',
        autosaveSnapshots: res.snapshots || [],
        autosavesDir: res.autosavesDir || s.autosavesDir,
        lastAutosaveAt: res.snapshot?.createdAt || new Date().toISOString(),
      });
      const prunedNote = res.deleted?.length ? `，已自动清理最早的 ${res.deleted.length} 份旧文件` : '';
      if(reason==='manual')get().pushToast(
        reason === 'manual'
          ? `已创建工程备份快照 (${res.snapshots.length}/${res.settings.maxFiles}${prunedNote})`
          : `已定时自动保存工程 (${res.snapshots.length}/${res.settings.maxFiles}${prunedNote})`,
        'success'
      );
    } catch (err) {
      set({ saveStatus: 'unsaved' });
      get().pushToast(`备份快照失败: ${(err as Error).message}`, 'error');
    } finally { writing = false; }
  },

  restoreAutosaveSnapshot: async (filename) => {
    if(writing) {get().pushToast('请等待当前保存完成','info');return;}
    writing=true;
    try {
      const res = await api.restoreAutosaveSnapshot(filename);
      const restored = res.project as Record<string, unknown>;
      const patch: Partial<StudioState> = {
        autosaveSnapshots: res.snapshots || get().autosaveSnapshots,
        production:readProduction(restored.production),
        restoreId:typeof restored.restoreId==='string'?restored.restoreId:undefined,
        saveStatus: 'saved',
        selectedNodeIds: [],
        selectedEdgeId: null,
        expandedPanelNodeId: null,
      };
      if (typeof restored.projectName === 'string' && restored.projectName) {
        patch.projectName = restored.projectName;
      }
      if (Array.isArray(restored.canvases) && restored.canvases.length > 0) {
        const canvases = restored.canvases as CanvasTabPage[];
        const activeId = (restored.activeCanvasId as string) || canvases[0].id;
        const active = canvases.find((c) => c.id === activeId) || canvases[0];
        patch.canvases = canvases;
        patch.activeCanvasId = active.id;
        patch.nodes = Array.isArray(active.nodes) ? active.nodes : [];
        patch.edges = Array.isArray(active.edges) ? active.edges : [];
        patch.groups = Array.isArray(active.groups) ? active.groups : [];
        patch.panX = active.panX || 0;
        patch.panY = active.panY || 0;
        patch.zoom = active.zoom || 1;
      } else if (Array.isArray(restored.nodes)) {
        const restoredNodes = restored.nodes as CanvasNode[];
        const restoredEdges = (restored.edges as CanvasEdge[]) || [];
        const restoredGroups = (restored.groups as NodeGroup[]) || [];
        patch.nodes = restoredNodes;
        patch.edges = restoredEdges;
        patch.groups = restoredGroups;
        patch.canvases = [{ id: 'canvas-1', name: '画布 1', nodes: restoredNodes, edges: restoredEdges, groups: restoredGroups, panX: 0, panY: 0, zoom: 1 }];
        patch.activeCanvasId = 'canvas-1';
          Object.assign(patch,{panX:0,panY:0,zoom:1});
      }
      applyingProject = true;
      set({...patch, historyPast:[],historyFuture:[],canvasHistories:{}});
      snapshotDirty = false;
      get().pushToast(`已从自动保存快照恢复工程（${res.snapshot.filename}）`, 'success');
    } catch (err) {
      get().pushToast(`恢复快照失败: ${(err as Error).message}`, 'error');
    } finally { writing=false; applyingProject=false; }
  },

  deleteAutosaveSnapshot: async (filename) => {
    try {
      const res = await api.deleteAutosaveSnapshot(filename);
      set({ autosaveSnapshots: res.snapshots || [] });
      get().pushToast('已删除该份自动保存备份', 'info');
    } catch (err) {
      get().pushToast((err as Error).message, 'error');
    }
  },
}));

// Track unsaved edits strictly (auto-save runs ONLY on configured 5/10/30 min schedule when enabled!)
useStudioStore.subscribe((state, prev) => {
  if(state.storyboardOpen!==prev.storyboardOpen){
    const key='hig.storyboard.'+state.projectId
    if(state.storyboardOpen)sessionStorage.setItem(key,'1')
    else sessionStorage.removeItem(key)
  }
  if(state.activeCanvasId!==prev.activeCanvasId||state.projectId!==prev.projectId)sessionStorage.setItem('hig.page.'+state.projectId,state.activeCanvasId)
  if (!isBootstrapped || applyingProject) return;
  const changed =
    state.production !== prev.production ||
    state.nodes !== prev.nodes ||
    state.edges !== prev.edges ||
    state.groups !== prev.groups ||
    state.canvases !== prev.canvases ||
    state.panX !== prev.panX || state.panY !== prev.panY || state.zoom !== prev.zoom ||
    state.projectName !== prev.projectName ||
    state.activeCanvasId !== prev.activeCanvasId;
  if (!changed) return;
  revision++;
  queueSmartSave();
  snapshotDirty = true;
  if (state.saveStatus !== 'unsaved') {
    useStudioStore.setState({ saveStatus: 'unsaved' });
  }
});

// Graceful flush to main project on tab close ONLY when autosave is enabled
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (event) => {
    const st = useStudioStore.getState();
    if (!isBootstrapped || st.saveStatus === 'saved') return;
    const warn = () => {event.preventDefault(); event.returnValue = true;};
    if (writing) return warn();
    try {
      const { payload } = buildCurrentProjectPayload(st);
      const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
      if (!navigator.sendBeacon('/api/project', blob)) warn();
    } catch {
      warn();
    }
  });
}

