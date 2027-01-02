import {previewUrl} from './PreviewTile'
import {addEntry} from '../store/production'
import {ChatSkills} from './ChatSkills'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  ArrowUp, CodeXml, Hexagon, Cloud, Triangle,
  ArrowRight,
  Sparkles,
  Loader2,
  Wand2,
  Upload,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  ScrollText,
  Brain,
  ChevronDown,
  ChevronRight,
  Trash2,
  Edit3,
  MessageSquarePlus,
  Network,
  SlidersHorizontal,
  Plug,
  PanelRight,
  Minus,
  Plus,
  Box,
  BookMarked,
  Hand,
  Clapperboard,
  FileText,
  Square,
  Check,
  Undo2,
  Link2,
  Layers,
  Film,
  Image as ImageIcon,
  AudioLines,
  Workflow,
  Copy,
  Server,
  Terminal,
  Play,
} from 'lucide-react';
import { useStudioStore } from '../store/studioStore';
import { api, type AgentTaskResult } from '../services/api';
import type { CustomWorkflowItem, McpServerItem, ScriptBible, ScriptShot } from '../types/canvas';

type AgentCreativeMode = 'auto' | 'original' | 'adapt' | 'direct';
type DrawerSubView = 'chat' | 'api' | 'skills';

interface AgentActionItem {
  type: string;
  label: string;
  payload: Record<string, unknown>;
}

function ReplyText({text}:{text:string}) {
  const inline = (line:string) => line.split(/(\*\*[^*]+\*\*)/g).map((part,i) =>
    part.startsWith('**') && part.endsWith('**') ? <strong key={i} className="font-semibold text-white">{part.slice(2,-2)}</strong> : part)
  return <div className="space-y-3">{text.trim().split(/\n\s*\n/).map((block,i)=>
    <div key={i} className="space-y-1">{block.split('\n').map((line,j)=>{
      const item = line.match(/^\s*[-*•]\s+(.+)/)
      if(item) return <div key={j} className="flex gap-2"><span aria-hidden>•</span><span className="min-w-0">{inline(item[1])}</span></div>
      if(/^#{1,6}\s/.test(line)) return <div key={j} className="font-semibold text-white">{inline(line.replace(/^#+\s+/,''))}</div>
      return <div key={j}>{inline(line)}</div>
    })}</div>
  )}</div>
}

interface ChatMsg {
  skillNames?: string[];
  id: string;
  taskId?: string;
  adviceOnly?: boolean;
  role: 'user' | 'assistant';
  text: string;
  thinking?: string;
  provider?: string;
  usedFallback?: boolean;
  fallbackReason?: string | null;
  actions?: AgentActionItem[];
  appliedKeys?: Record<number, boolean>;
}

interface AgentSession {
  id: string;
  title: string;
  mode: AgentCreativeMode;
  updatedAt: number;
  messages: ChatMsg[];
}

interface AttachedDocument {
  id: string;
  filename: string;
  sourceType: string;
  story: string;
  shotCount?: number;
}

interface MentionCandidate {
  key: string;
  category: 'node' | 'workflow' | 'asset' | 'skill';
  id: string;
  label: string;
  sub: string;
  thumbUrl?: string;
  mediaKind?: 'image' | 'video' | 'audio' | 'other';
}

const SESSIONS_STORAGE_KEY = 'qiyu_creation_agent_sessions_v1';
const ACTIVE_SESSION_STORAGE_KEY = 'qiyu_creation_agent_active_session_v1';
const ACTIVE_TASK_STORAGE_KEY = 'qiyu_creation_agent_active_task_v1';
const DOCKED_STORAGE_KEY = 'qiyu_creation_agent_docked_v1';

const LLM_PRESETS = [
  { label: 'DeepSeek V4.1 Flash', providerName: 'DeepSeek V4.1', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-flash' },
  { label: 'DeepSeek V4 Pro', providerName: 'DeepSeek V4 Pro', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-v4-pro' },
  { label: '硅基流动 V4.1', providerName: 'SiliconFlow', baseUrl: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V4.1-Flash' },
  { label: '通义千问 Qwen4', providerName: 'Qwen DashScope', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen4-max' },
  { label: '豆包 Seed 2.1', providerName: 'Volcengine Ark', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-seed-2-1-pro-260915' },
  { label: 'MiniMax M4', providerName: 'MiniMax', baseUrl: 'https://api.minimax.chat/v1', model: 'MiniMax-M4' },
  { label: 'OpenAI / 中转', providerName: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-6' },
];

const VIRAL_ORIGINAL_PRESETS = [
  {
    skillId: 'storyboard_cinema_h3',
    label: '电影写实短片',
    desc: '35mm 电影质感 · 三幕弧光与声画同步',
    prompt: '请按电影写实叙事风格，帮我原创一部 30 秒（6 镜）高质感悬疑短片：先设定统一主角与场景光影，再生成可用于画布的分镜脚本。主题：',
  },
  {
    skillId: 'storyboard_manju_fast',
    label: '漫剧 / 爽文快切',
    desc: '前 3 秒黄金钩子 · 强情绪反转节奏',
    prompt: '请按漫剧爽文快切节奏，帮我原创一段 30 秒（6–8 镜）高反转短剧剧本：前 3 秒强视觉钩子 + 结尾强悬念，并输出一键画布流水线。题材：',
  },
  {
    skillId: 'storyboard_wuxia_action',
    label: '古风武侠打斗',
    desc: '四拍拆招防糊化 · 水墨意境兵器拟音',
    prompt: '请按古风武侠动作规范（起势/发力/碰撞/余韵四拍拆解），帮我原创一段 30 秒（6 镜）江湖对决短片并输出一键画布流水线。场景与招式：',
  },
  {
    skillId: 'storyboard_commercial_tvc',
    label: '高端商业 TVC',
    desc: '棚拍微距材质 · 高级节拍质感大片',
    prompt: '请按高端商业大片 TVC 规范，帮我策划一条 20 秒（4 镜）产品/品牌视觉广告分镜并输出一键画布流水线。产品主题：',
  },
];

function createFreshSession(mode: AgentCreativeMode = 'auto'): AgentSession {
  return {
    id: `sess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: '新对话',
    mode,
    updatedAt: Date.now(),
    messages: [],
  };
}

function loadSavedSessions(): AgentSession[] {
  try {
    const raw = localStorage.getItem(SESSIONS_STORAGE_KEY);
    if (!raw) return [createFreshSession()];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.slice(0, 25);
    }
  } catch {
    // ignore corrupted local storage
  }
  return [createFreshSession()];
}

function formatSessionTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

export const AgentDrawer: React.FC<{storyboard?:boolean}> = ({storyboard=false}) => {
  const mcpEditing=useStudioStore(s=>s.mcpEditing)
  const agentOpen = useStudioStore((s) => s.agentOpen) || storyboard;
  const setAgentOpen = useStudioStore((s) => s.setAgentOpen);
  const setAgentRunning = useStudioStore((s) => s.setAgentRunning);
  const agentPickMode = useStudioStore((s) => s.agentPickMode);
  const setAgentPickMode = useStudioStore((s) => s.setAgentPickMode);
  const nodes = useStudioStore((s) => s.nodes);
  const edges = useStudioStore((s) => s.edges);
  const selectedNodeIds = useStudioStore((s) => s.selectedNodeIds);
  const assets = useStudioStore((s) => s.assets);
  const customWorkflows = useStudioStore((s) => s.customWorkflows);
  const agentAttachedNodeIds = useStudioStore((s) => s.agentAttachedNodeIds);
  const agentAttachedAssets = useStudioStore((s) => s.agentAttachedAssets);
  const attachNodesToAgent = useStudioStore((s) => s.attachNodesToAgent);
  const toggleAttachedNodeForAgent = useStudioStore((s) => s.toggleAttachedNodeForAgent);
  const attachAssetToAgent = useStudioStore((s) => s.attachAssetToAgent);
  const removeAttachedAsset = useStudioStore((s) => s.removeAttachedAsset);
  const clearAgentAttachments = useStudioStore((s) => s.clearAgentAttachments);
  const promptSkills = useStudioStore((s) => s.promptSkills);
  const skillsDir = useStudioStore((s) => s.skillsDir);
  const llmConfig = useStudioStore((s) => s.llmConfig);
  const saveLlmConfig = useStudioStore((s) => s.saveLlmConfig);
  const refreshPromptSkills = useStudioStore((s) => s.refreshPromptSkills);
  const refreshAssets = useStudioStore((s) => s.refreshAssets);
  const addNode = useStudioStore((s) => s.addNode);
  const updateNode = useStudioStore((s) => s.updateNode);
  const addEdge = useStudioStore((s) => s.addEdge);
  const focusNode = useStudioStore((s) => s.focusNode);
  const batchEdit = useStudioStore((s) => s.batchEdit);
  const undo = useStudioStore((s) => s.undo);
  const spawnStoryboardPipeline = useStudioStore((s) => s.spawnStoryboardPipeline);
  const pushToast = useStudioStore((s) => s.pushToast);

  // Multi-session state (persisted in localStorage)
  const [sessions, setSessions] = useState<AgentSession[]>(() => loadSavedSessions());
  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    const saved = loadSavedSessions();
    try {
      const remembered = localStorage.getItem(ACTIVE_SESSION_STORAGE_KEY);
      if (remembered && saved.some((s) => s.id === remembered)) return remembered;
    } catch {
      // ignore
    }
    return saved[0]?.id || '';
  });
  const [sessionMenuOpen, setSessionMenuOpen] = useState(false);

  // Layout & awareness controls
  const [docked, setDocked] = useState<boolean>(() => {
    try {
      return localStorage.getItem(DOCKED_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [canvasAware, setCanvasAware] = useState<boolean>(true);
  const [subView, setSubView] = useState<DrawerSubView>('chat');
  const [showPresetPicker, setShowPresetPicker] = useState(false);

  // Local explicit attachments (workflows, skills, uploaded story documents)
  const [attachedWorkflowIds, setAttachedWorkflowIds] = useState<string[]>([]);
  const [attachedSkillIds, setAttachedSkillIds] = useState<string[]>([]);
  const [attachedDocs, setAttachedDocs] = useState<AttachedDocument[]>([]);
  const [uploadingAttach, setUploadingAttach] = useState(false);

  // Composer & @ mention popover state
  const [input, setInput] = useState('');
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState('');
  const [mentionStartIdx, setMentionStartIdx] = useState<number | null>(null);
  const [mentionCursor, setMentionCursor] = useState(0);

  // Streaming & persistent background task state (survives F5 page reload!)
  type Connection = {profile?:string,state:'verified'|'failed'|'login',model:string,effort:string,time:number,reason?:string}
  type Client = {id:string,label:string,installed:boolean,profile?:string,connection?:Connection,loginSite?:'cn'|'global'|null,loginPending?:boolean}
  const [clients,setClients]=useState<Client[]>([])
  const [choice,choose]=useState(()=>localStorage.getItem('hig.chatClient')||'')
  const [refreshKey,refreshClients]=useState(0)
  const [clientStatus,statusFor]=useState<Record<string,string>>({})
  const lastAction=useRef<Record<string,number>>({})
  const [legacyBridge,setLegacyBridge]=useState(false)
  const localChecks=useRef<Record<string,Connection>>({})
  const [clientTesting,setClientTesting]=useState('')
  const [apiOpen,setApiOpen]=useState(false)
  const [models,setModels]=useState<Record<string,string>>(()=>Object.fromEntries(
    ['codex','workbuddy','trae'].map(id=>[id,localStorage.getItem('hig.model.'+id)||''])
  ))
  const [efforts,setEfforts]=useState<Record<string,string>>(()=>Object.fromEntries(Object.keys(models).map(id=>[id,localStorage.getItem('hig.effort.'+id)||''])))
  const [platform,openPlatform]=useState('')
  type Catalog={time:number,items:{id:string,efforts:string[]}[]}
  const [lists,setLists]=useState<Record<string,Catalog>>(()=>{
    const data:Record<string,Catalog>={}
    for(const id of Object.keys(models)){
      try{
        const saved=JSON.parse(localStorage.getItem('hig.catalog.v1.'+id)||'null')
        if(saved?.items?.length&&saved.items.every((m:any)=>typeof m.id==='string'&&Array.isArray(m.efforts)))data[id]=saved
      }catch{}
    }
    return data
  })
  const pending=useRef(new Set<string>())
  const [loading,setLoading]=useState<Record<string,boolean>>({})
  const [failed,setFailed]=useState<Record<string,boolean>>({})
  const catalog=lists[platform]?.items
  const [draftModel,draft]=useState('')
  const [leftward,setLeftward]=useState(true)
  const [compact,setCompact]=useState(false)
  const [edge,setEdge]=useState(0)
  const [levelTop,setLevelTop]=useState(0)
  const delay=useRef<number>()
  function cancelHover(){window.clearTimeout(delay.current)}
  useEffect(()=>cancelHover,[])
  async function readModels(id:string,refresh=false){
    if(!id||pending.current.has(id)||(!refresh&&Date.now()-lists[id]?.time<1800000))return
    pending.current.add(id)
    setLoading(v=>({...v,[id]:true}))
    try{
      const res=await fetch('/api/agent/clients/'+id+'/models'+(refresh?'?refresh=1':''),{signal:AbortSignal.timeout(20000)})
      const items=await res.json()
      if(!res.ok||!Array.isArray(items)||!items.length)throw Error()
      const value={items,time:Date.now()}
      setLists(v=>({...v,[id]:value}))
      setFailed(v=>({...v,[id]:false}))
      try{localStorage.setItem('hig.catalog.v1.'+id,JSON.stringify(value))}catch{}
    }catch{setFailed(v=>({...v,[id]:true}))}
    finally{pending.current.delete(id);setLoading(v=>({...v,[id]:false}))}
  }
  const levels:Record<string,string>={minimal:'极低',low:'低',medium:'中',high:'高',xhigh:'极高',max:'最大',ultra:'超高'}
  function saveEffort(id:string,value:string){
    setEfforts(prev=>({...prev,[id]:value}))
    localStorage.setItem('hig.effort.'+id,value)
  }
  async function manageClient(id:string,action:'setup'|'test',selectAfter=false,site?:'cn'|'global'){
    if(clientTesting)return
    lastAction.current[id]=Date.now()
    setClientTesting(id)
    statusFor(prev=>({...prev,[id]:action==='test'?'验证中…':site?'等待浏览器授权…':'正在打开…'}))
    function recordCheck(ok:boolean,reason?:string){
      const connection:Connection={profile:clients.find(c=>c.id===id)?.profile,state:ok?'verified':reason?.includes('重新登录')?'login':'failed',time:Date.now(),model:models[id],effort:efforts[id],reason}
      localChecks.current[id]=connection
      setClients(prev=>prev.map(c=>c.id===id?{...c,connection}:c))
    }
    try{
      const response=await fetch('/api/agent/clients/'+id+'/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-Hig-Chat':'1'},body:JSON.stringify({model:models[id],effort:efforts[id],site})})
      const result=await response.json()
      if(action==='test'){
        recordCheck(response.ok && result.ok===true,result.error)
        if(response.ok && result.ok && selectAfter) switchClient(id)
      }
      statusFor(prev=>({...prev,[id]:result.ok && action==='test' ? '' : result.message||result.error||'请重启画布服务'}))
    }catch{
      const reason='无法联系画布服务，请检查后台是否运行。'
      if(action==='test')recordCheck(false,reason)
      statusFor(prev=>({...prev,[id]:reason}))
    }
    finally{setClientTesting('');refreshClients(n=>n+1)}
  }
  useEffect(()=>{
    if(!agentOpen||subView!=='api')return
    const refresh=()=>refreshClients(n=>n+1)
    window.addEventListener('focus',refresh)
    const timer=setInterval(refresh,8000)
    return ()=>{window.removeEventListener('focus',refresh);clearInterval(timer)}
  },[agentOpen,subView])
  const [busy, setBusy] = useState(false);
  const [bridgeError,bridgeFail]=useState(false)
  const [paste,setPaste]=useState(false)
  useEffect(()=>{
    if(!agentOpen)return
    const c=new AbortController()
    fetch('/api/agent/clients',{signal:c.signal}).then(r=>r.json()).then(data=>{
      if(!Array.isArray(data.clients))throw Error()
      setLegacyBridge(data.clients.some((c:Client)=>!('connection' in c)))
      setClients(data.clients.map((c:Client)=>{
        const local=localChecks.current[c.id]
        return local && local.profile===c.profile && (!c.connection || c.connection.time<local.time) ? {...c,connection:local} : c
      }))
      statusFor(prev=>Object.fromEntries(Object.entries(prev).filter(([id])=>
        id===clientTesting || !data.clients.some((c:Client)=>c.id===id && c.connection && c.connection.time>lastAction.current[id])
      )))
      bridgeFail(false)
    }).catch(()=>{if(!c.signal.aborted)bridgeFail(true)})
    return ()=>c.abort()
  },[agentOpen,refreshKey,busy,subView])

  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [activeTaskSessionId, setActiveTaskSessionId] = useState<string | null>(null);
  const [streamStatus, setStreamStatus] = useState('');
  const [streamThinking, setStreamThinking] = useState('');
  const [streamChars, setStreamChars] = useState(0);
  const [collapsedThinking, setCollapsedThinking] = useState<Record<string, boolean>>({});
  const streamAbortRef = useRef<AbortController | null>(null);
  const activeTaskIdRef = useRef<string | null>(null);
  const sessionsRef = useRef<AgentSession[]>(sessions);
  sessionsRef.current = sessions;

  // API & Skill Config state
  const [cfgEnabled, setCfgEnabled] = useState(false);
  const [cfgProvider, setCfgProvider] = useState('DeepSeek V4.1');
  const [cfgBaseUrl, setCfgBaseUrl] = useState('https://api.deepseek.com/v1');
  const [cfgApiKey, setCfgApiKey] = useState('');
  const [cfgModel, setCfgModel] = useState('deepseek-flash');
  const [activeSkillIds, setActiveSkillIds] = useState<string[]>([]);
  const [testing, setTesting] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [remoteModels, setRemoteModels] = useState<string[]>([]);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);

  // MCP Client Server Management state
  const [mcpServers, setMcpServers] = useState<McpServerItem[]>([]);
  const [mcpLoading, setMcpLoading] = useState(false);
  const [mcpBusyId, setMcpBusyId] = useState<string | null>(null);
  const [mcpExpandedId, setMcpExpandedId] = useState<string | null>(null);
  const [mcpTestBusyKey, setMcpTestBusyKey] = useState<string | null>(null);
  const [mcpTestOutput, setMcpTestOutput] = useState<{ key: string; ok: boolean; text: string } | null>(null);
  const [mcpFormOpen, setMcpFormOpen] = useState(false);
  const [mcpName, setMcpName] = useState('');
  const [mcpTransport, setMcpTransport] = useState<'http' | 'stdio'>('http');
  const [mcpUrl, setMcpUrl] = useState('');
  const [mcpAuthToken, setMcpAuthToken] = useState('');
  const [mcpCommand, setMcpCommand] = useState('');
  const [mcpArgs, setMcpArgs] = useState('');
  const [mcpSaving, setMcpSaving] = useState(false);

  const drawerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const msgEndRef = useRef<HTMLDivElement>(null);
  const [library,showLibrary]=useState(false)
  const [adviceOnly,setAdviceOnly]=useState(()=>localStorage.getItem('hig.adviceOnly')==='true')
  const [handMenu,showHand]=useState(false)
  const skillUploadRef = useRef<HTMLInputElement>(null);
  const universalUploadRef = useRef<HTMLInputElement>(null);
  const storyUploadRef = useRef<HTMLInputElement>(null);

  // Ensure active session always resolves cleanly
  const activeSession = useMemo(() => {
    return sessions.find((s) => s.id === activeSessionId) || sessions[0] || createFreshSession();
  }, [sessions, activeSessionId]);

  const messages = activeSession.messages;
  const activeMode = activeSession.mode;

  const attachedNodes = useMemo(
    () => nodes.filter((n) => agentAttachedNodeIds.includes(n.id)),
    [nodes, agentAttachedNodeIds]
  );
  const attachedWorkflows = useMemo(
    () => customWorkflows.filter((w) => attachedWorkflowIds.includes(w.id)),
    [customWorkflows, attachedWorkflowIds]
  );
  const attachedMentionSkills = useMemo(
    () => promptSkills.filter((s) => attachedSkillIds.includes(s.id)),
    [promptSkills, attachedSkillIds]
  );

  // Persist sessions & docked state
  useEffect(() => {
    try {
      const compact = sessions.slice(0, 25).map((s) => ({
        ...s,
        messages: s.messages.slice(-40),
      }));
      localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // ignore quota error
    }
  }, [sessions]);

  useEffect(() => {
    try {
      if (activeSessionId) localStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, activeSessionId);
    } catch {}
  }, [activeSessionId]);

  useEffect(() => {
    setAgentRunning(busy);
  }, [busy, setAgentRunning]);

  useEffect(() => {
    try {
      localStorage.setItem(DOCKED_STORAGE_KEY, docked ? '1' : '0');
    } catch {}
  }, [docked]);

  useEffect(() => {
    if (!llmConfig) return;
    setCfgEnabled(Boolean(llmConfig.enabled));
    setCfgProvider(llmConfig.providerName || 'DeepSeek V4.1');
    setCfgBaseUrl(llmConfig.baseUrl || 'https://api.deepseek.com/v1');
    setCfgApiKey('');
    setCfgModel(llmConfig.model || 'deepseek-flash');
    setActiveSkillIds(Array.isArray(llmConfig.activeAgentSkillIds) ? llmConfig.activeAgentSkillIds : []);
  }, [llmConfig]);

  // Outside click & Escape handling (disabled when docked or in Canvas Pick Mode!)
  useEffect(() => {
    if (!agentOpen) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (drawerRef.current?.contains(target)) return;
      if (target?.closest('[data-agent-toggle]') || target?.closest('[data-keep-agent],dialog,.sb-large,.fixed.inset-0')) return;
      if (sessionMenuOpen) setSessionMenuOpen(false);
      if (mentionOpen) setMentionOpen(false);
      if (storyboard || docked || agentPickMode || target?.closest('[data-agent-image]')) return;
      if(target?.closest('[data-canvas-surface]')&&drawerRef.current?.querySelector('[data-pending-image]'))return;
      setAgentOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape'||e.defaultPrevented||document.querySelector('dialog[open],.node-panel-mask,.sb-large,[data-open-editor],.expansion-shade,.look-mask')) return;
      if (mentionOpen) {
        setMentionOpen(false);
      } else if (sessionMenuOpen) {
        setSessionMenuOpen(false);
      } else if (agentPickMode) {
        setAgentPickMode(false);
      } else if (subView !== 'chat') {
        setSubView('chat');
      } else if (!storyboard && !docked) {
        setAgentOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onOutside, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [storyboard, agentOpen, docked, agentPickMode, subView, mentionOpen, sessionMenuOpen, setAgentOpen, setAgentPickMode]);

  useEffect(() => {
    msgEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, busy, streamThinking, streamStatus]);

  useEffect(() => {
    return () => {
      // Only close local browser SSE listener on unmount/refresh; NEVER cancel the server task!
      streamAbortRef.current?.abort();
    };
  }, []);

  const appendAssistantResultToSession = useCallback(
    (targetSessionId: string, taskId: string, res: AgentTaskResult) => {
      setSessions((prev) => {
        const hasTarget = prev.some((s) => s.id === targetSessionId);
        const resolvedId = hasTarget ? targetSessionId : prev[0]?.id;
        if (!resolvedId) return prev;
        return prev.map((s) => {
          if (s.id !== resolvedId) return s;
          if (taskId && s.messages.some((m) => m.taskId === taskId)) return s;
          const assistantMsg: ChatMsg = {
            id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            taskId,
            role: 'assistant',
            text: res.reply,
            thinking: res.thinking,
            provider: res.provider,
            usedFallback: res.usedFallback,
            fallbackReason: res.fallbackReason,
            actions: s.messages[s.messages.length-1]?.adviceOnly ? [] : res.actions || [],
            appliedKeys: {},
          };
          return {
            ...s,
            updatedAt: Date.now(),
            messages: [...s.messages, assistantMsg],
          };
        });
      });
    },
    []
  );

  const attachToTask = useCallback(
    async (taskId: string, targetSessionId: string, options?: { isRecovery?: boolean }) => {
      streamAbortRef.current?.abort();
      const ac = new AbortController();
      streamAbortRef.current = ac;
      activeTaskIdRef.current = taskId;
      setActiveTaskId(taskId);
      setActiveTaskSessionId(targetSessionId);
      setBusy(true);
      setStreamStatus(options?.isRecovery ? '正在续接后台创作Agent 推演…' : '正在连接创作Agent…');
      if (!options?.isRecovery) {
        setStreamThinking('');
        setStreamChars(0);
      }
      try {
        localStorage.setItem(
          ACTIVE_TASK_STORAGE_KEY,
          JSON.stringify({ taskId, sessionId: targetSessionId, updatedAt: Date.now() })
        );
      } catch {}

      let terminalReached = false;
      try {
        await api.attachAgentTaskStream(taskId, {
          signal: ac.signal,
          onSnapshot: (task) => {
            if (task.streamStatus) setStreamStatus(task.streamStatus);
            setStreamThinking(task.thinking || '');
            setStreamChars(Number(task.chars || 0));
          },
          onStatus: (st) => setStreamStatus(st),
          onThinkingDelta: (delta) => setStreamThinking((prev) => prev + delta),
          onProgress: (chars) => setStreamChars(chars),
          onCancelled: () => {
            terminalReached = true;
            try {
              localStorage.removeItem(ACTIVE_TASK_STORAGE_KEY);
            } catch {}
          },
          onError: (errMsg) => {
            terminalReached = true;
            try {
              localStorage.removeItem(ACTIVE_TASK_STORAGE_KEY);
            } catch {}
            appendAssistantResultToSession(targetSessionId,taskId,{reply:errMsg,provider:'system',actions:[]})
            pushToast(errMsg, 'error');
          },
          onDone: (res) => {
            terminalReached = true;
            appendAssistantResultToSession(targetSessionId, taskId, res);
            try {
              localStorage.removeItem(ACTIVE_TASK_STORAGE_KEY);
            } catch {}
            if (!options?.isRecovery) {
              clearAgentAttachments();
              setAttachedWorkflowIds([]);
              setAttachedDocs([]);
            }
          },
        });
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          pushToast((err as Error).message, 'error');
        }
      } finally {
        if (streamAbortRef.current === ac) {
          streamAbortRef.current = null;
          if (!ac.signal.aborted || terminalReached) {
            activeTaskIdRef.current = null;
            setActiveTaskId(null);
            setActiveTaskSessionId(null);
            setBusy(false);
            setStreamStatus('');
            setStreamThinking('');
            setStreamChars(0);
          }
        }
      }
    },
    [appendAssistantResultToSession, clearAgentAttachments, pushToast]
  );

  // Seamless Reload Recovery: reconnect to any running background Agent task OR recover replies completed while refreshing!
  useEffect(() => {
    let disposed = false;
    const recoverTasks = async () => {
      try {
        const res = await api.listAgentTasks();
        if (disposed || !Array.isArray(res.tasks) || res.tasks.length === 0) return;

        let savedTracker: { taskId?: string; sessionId?: string } | null = null;
        try {
          const raw = localStorage.getItem(ACTIVE_TASK_STORAGE_KEY);
          if (raw) savedTracker = JSON.parse(raw);
        } catch {}

        const currentSessions = sessionsRef.current;
        const sessionIds = new Set(currentSessions.map((s) => s.id));

        // 1. Recover any task that finished while the page was refreshing!
        let recoveredCompleted = 0;
        for (const task of res.tasks) {
          if (task.status !== 'completed' || !task.result) continue;
          const matchesSaved = savedTracker?.taskId === task.id;
          const matchesKnownSession = Boolean(task.sessionId && sessionIds.has(task.sessionId));
          if (!matchesSaved && !matchesKnownSession) continue;

          const targetSessId =
            (task.sessionId && sessionIds.has(task.sessionId) ? task.sessionId : null) ||
            (savedTracker?.sessionId && sessionIds.has(savedTracker.sessionId) ? savedTracker.sessionId : null) ||
            currentSessions[0]?.id;
          if (!targetSessId) continue;

          const sessObj = currentSessions.find((s) => s.id === targetSessId);
          if (sessObj && sessObj.messages.some((m) => m.taskId === task.id)) continue;

          appendAssistantResultToSession(targetSessId, task.id, task.result);
          recoveredCompleted += 1;
          if (matchesSaved) {
            try {
              localStorage.removeItem(ACTIVE_TASK_STORAGE_KEY);
            } catch {}
          }
        }
        if (recoveredCompleted > 0) {
          pushToast(`已自动恢复刷新期间完成的 ${recoveredCompleted} 条创作Agent 回复`, 'success');
        }

        // 2. Re-attach immediately to any still-running background task (zero interruption on F5!)
        const runningTask =
          (savedTracker?.taskId && res.tasks.find((t) => t.id === savedTracker?.taskId && t.status === 'running')) ||
          res.tasks.find((t) => t.status === 'running');

        if (runningTask && !disposed) {
          const targetSessId =
            (runningTask.sessionId && sessionIds.has(runningTask.sessionId) ? runningTask.sessionId : null) ||
            (savedTracker?.sessionId && sessionIds.has(savedTracker.sessionId) ? savedTracker.sessionId : null) ||
            currentSessions[0]?.id ||
            '';
          if (targetSessId && sessionIds.has(targetSessId)) {
            setActiveSessionId(targetSessId);
          }
          setAgentOpen(true);
          pushToast('已自动续接后台运行中的创作Agent 推演', 'info');
          attachToTask(runningTask.id, targetSessId, { isRecovery: true });
        }
      } catch {
        // Backend still starting up or unreachable; non-fatal
      }
    };
    recoverTasks();
    return () => {
      disposed = true;
    };
  }, [appendAssistantResultToSession, attachToTask, pushToast, setAgentOpen]);

  const refreshMcpServers = async () => {
    setMcpLoading(true);
    try {
      const res = await api.getMcpServers();
      setMcpServers(res.servers || [])
      setEndpoint(res.studioMcpEndpoint)
      setMcpError(false)
    } catch {
      setMcpError(true)
    } finally {
      setMcpLoading(false);
    }
  };

  useEffect(() => {
    if (agentOpen) {
      refreshMcpServers();
    }
  }, [agentOpen, subView]);

  const totalConnectedMcpTools = useMemo(
    () => mcpServers.reduce((sum, srv) => sum + (srv.connected && srv.enabled ? srv.tools.length : 0), 0),
    [mcpServers]
  );

  const [endpoint,setEndpoint]=useState('')
  const [mcpError,setMcpError]=useState(false)

  const handleSaveMcpServer = async () => {
    const cleanName = mcpName.trim();
    if (!cleanName) {
      pushToast('请填写 MCP 服务名称', 'error');
      return;
    }
    if (mcpTransport === 'http' && !/^https?:\/\//i.test(mcpUrl.trim())) {
      pushToast('HTTP MCP 地址需以 http:// 或 https:// 开头', 'error');
      return;
    }
    if (mcpTransport === 'stdio' && !mcpCommand.trim()) {
      pushToast('Stdio MCP 请填写可执行命令（如 npx / python / node）', 'error');
      return;
    }
    setMcpSaving(true);
    try {
      const parsedArgs = mcpArgs
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      const res = await api.saveMcpServer({
        name: cleanName,
        transport: mcpTransport,
        enabled: true,
        autoConnect: true,
        ...(mcpTransport === 'http'
          ? {
              url: mcpUrl.trim(),
              ...(mcpAuthToken.trim()
                ? { bearerToken: mcpAuthToken.trim().replace(/^Bearer\s+/i, '') }
                : {}),
            }
          : { command: mcpCommand.trim(), args: parsedArgs }),
      });
      await refreshMcpServers();
      setMcpFormOpen(false);
      setMcpName('');
      setMcpUrl('');
      setMcpAuthToken('');
      setMcpCommand('');
      setMcpArgs('');
      if (res.server?.connected) {
        setMcpExpandedId(res.server.id);
        pushToast(`MCP「${res.server.name}」已连接，发现 ${res.server.tools.length} 个工具`, 'success');
      } else {
        const errMsg = res.server?.error;
        pushToast(
          errMsg
            ? `已保存 MCP，但连接失败：${errMsg}`
            : `已保存 MCP「${cleanName}」`,
          errMsg ? 'error' : 'info'
        );
      }
    } catch (err) {
      pushToast((err as Error).message, 'error');
    } finally {
      setMcpSaving(false);
    }
  };

  const handleToggleMcpConnect = async (srv: McpServerItem) => {
    setMcpBusyId(srv.id);
    try {
      if (srv.connected) {
        await api.disconnectMcpServer(srv.id);
        pushToast(`已断开 MCP「${srv.name}」`, 'info');
      } else {
        const res = await api.connectMcpServer(srv.id);
        setMcpExpandedId(srv.id);
        pushToast(`已连接 MCP「${srv.name}」，可用 ${res.server?.tools?.length || 0} 个工具`, 'success');
      }
      await refreshMcpServers();
    } catch (err) {
      pushToast(`MCP 操作失败：${(err as Error).message}`, 'error');
      await refreshMcpServers();
    } finally {
      setMcpBusyId(null);
    }
  };

  const handleToggleMcpEnabled = async (srv: McpServerItem) => {
    setMcpBusyId(srv.id);
    try {
      await api.saveMcpServer({ id: srv.id, name: srv.name, transport: srv.transport, enabled: !srv.enabled, autoConnect: !srv.enabled });
      await refreshMcpServers();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    } finally {
      setMcpBusyId(null);
    }
  };

  const handleDeleteMcpServer = async (srv: McpServerItem) => {
    setMcpBusyId(srv.id);
    try {
      await api.deleteMcpServer(srv.id);
      await refreshMcpServers();
      pushToast(`已删除 MCP「${srv.name}」`, 'info');
    } catch (err) {
      pushToast((err as Error).message, 'error');
    } finally {
      setMcpBusyId(null);
    }
  };

  const handleTestMcpTool = async (serverId: string, toolName: string) => {
    const key = `${serverId}:${toolName}`;
    setMcpTestBusyKey(key);
    setMcpTestOutput(null);
    try {
      const res = await api.callMcpTool(serverId, toolName, {});
      setMcpTestOutput({
        key,
        ok: true,
        text: (res.text || JSON.stringify(res.raw || {}, null, 2)).slice(0, 800),
      });
    } catch (err) {
      setMcpTestOutput({
        key,
        ok: false,
        text: (err as Error).message,
      });
    } finally {
      setMcpTestBusyKey(null);
    }
  };

  // Build searchable @ mention candidates across Nodes, Custom Workflows, Assets, Skills
  const mentionCandidates = useMemo<MentionCandidate[]>(() => {
    if (!mentionOpen) return [];
    const q = mentionQuery.trim().toLowerCase();
    const list: MentionCandidate[] = [];

    for (const n of nodes) {
      const label = n.title || n.kind;
      const sub = `${n.kind}${n.clipDuration ? ` · ${n.clipDuration}s` : ''}`;
      if (!q || label.toLowerCase().includes(q) || n.kind.toLowerCase().includes(q)) {
        list.push({
          key: `node:${n.id}`,
          category: 'node',
          id: n.id,
          label,
          sub,
          thumbUrl: n.mediaUrl || undefined,
          mediaKind: n.kind === 'image' ? 'image' : n.kind === 'video' ? 'video' : n.kind === 'audio' ? 'audio' : 'other',
        });
      }
    }

    for (const wf of customWorkflows) {
      if (!q || wf.label.toLowerCase().includes(q) || wf.kind.toLowerCase().includes(q)) {
        list.push({
          key: `wf:${wf.id}`,
          category: 'workflow',
          id: wf.id,
          label: wf.label,
          sub: `自定义${wf.kind === 'video' ? '视频' : '生图'}工作流`,
        });
      }
    }

    for (const a of assets.slice(0, 20)) {
      if (!q || a.name.toLowerCase().includes(q) || a.type.toLowerCase().includes(q)) {
        list.push({
          key: `asset:${a.id}`,
          category: 'asset',
          id: a.id,
          label: a.name,
          sub: `资产 · ${a.type}${a.resolution ? ` ${a.resolution}` : ''}`,
          thumbUrl: a.type === 'image' || a.type === 'video' ? a.url : undefined,
          mediaKind: a.type,
        });
      }
    }

    for (const sk of promptSkills) {
      if (!q || sk.name.toLowerCase().includes(q) || sk.description.toLowerCase().includes(q)) {
        list.push({
          key: `skill:${sk.id}`,
          category: 'skill',
          id: sk.id,
          label: sk.name,
          sub: '导演/提示词 Skill',
        });
      }
    }

    return list.slice(0, 28);
  }, [nodes, customWorkflows, assets, promptSkills, mentionQuery, mentionOpen]);

  useEffect(() => {
    if (mentionCursor >= mentionCandidates.length) {
      setMentionCursor(0);
    }
  }, [mentionCandidates.length, mentionCursor]);



  const isApiConnected = Boolean(llmConfig?.enabled && llmConfig?.hasApiKey)
  const chatClient=choice||(isApiConnected?'api':clients.find(c=>c.installed)?.id||'manual')
  const currentClient=clients.find(c=>c.id===chatClient)
  function connectionFor(id:string){
    const client=clients.find(c=>c.id===id)
    if(bridgeError)return {state:'unknown',label:'服务不可用'}
    if(!client?.installed)return {state:'unknown',label:client?'未安装':'检测中'}
    const last=client.connection
    const age=last ? Date.now()-last.time : Infinity
    if(client.loginPending)return {state:'pending',label:'等待授权'}
    if(id==='workbuddy'&&last?.state==='login')return {state:'login',label:'需重新授权'}
    if(!last || age>=(last.state==='verified'?604800000:300000) || last.model!==models[id] || last.effort!==efforts[id])return {state:'unknown',label:client.loginSite?'授权已保存 · 待验证':'待验证'}
    if(last.state==='login')return {state:'login',label:'授权未通过'}
    if(last.state==='verified' && age>=1800000)return {state:'recent',label:'上次可用'}
    if(last.state==='failed')return {state:'failed',label:'验证失败'}
    return {state:'verified',label:id==='workbuddy'?'上次验证通过':'已连接'}
  }
  const currentStatus=currentClient && connectionFor(chatClient)
  const assistantNames:Record<string,string>={codex:'Codex',workbuddy:'WorkBuddy',trae:'TRAE',manual:'手动对话',offline:'离线规则',api:'自建 API'}
  const assistantLabel=(id:string)=>assistantNames[id]+(id==='api'?' · '+(isApiConnected?llmConfig?.model:'未配置'):
    models[id]?' · '+models[id]+(efforts[id]?' · '+levels[efforts[id]]:''):'')
  function switchClient(id:string){
    choose(id)
    localStorage.setItem('hig.chatClient',id)
    setPaste(false)
    if(id==='api'&&!isApiConnected){setApiOpen(true);setSubView('api')}
  }
  const modelMenu=useRef<HTMLDivElement>(null)
  const closingMenu=useRef(false)
  const modelTrigger=useRef<HTMLButtonElement>(null)
  const [menuOpen,setMenuOpen]=useState(false)
  useEffect(()=>{
    if(!menuOpen)return
    if(!modelMenu.current){setMenuOpen(false);return}
    const close=()=>modelMenu.current?.hidePopover()
    const scroll=(e:Event)=>{if(!modelMenu.current?.contains(e.target as Node))close()}
    window.addEventListener('resize',close)
    window.addEventListener('scroll',scroll,true)
    if(busy||!agentOpen||subView!=='chat')close()
    return ()=>{window.removeEventListener('resize',close);window.removeEventListener('scroll',scroll,true)}
  },[menuOpen,busy,agentOpen,subView])
  useEffect(()=>{
    if(agentOpen)return
    setMenuOpen(false)
    setMentionOpen(false)
    setSessionMenuOpen(false)
    showLibrary(false)
  },[agentOpen])
  const boardPreviewId=useStudioStore(s=>s.boardPreviewId)
  const candidate=agentOpen&&!agentPickMode?storyboard?boardPreviewId:selectedNodeIds.length===1?selectedNodeIds[0]:undefined:undefined
  const [ignored,ignore]=useState<string>()
  const attached=!!candidate&&agentAttachedNodeIds.includes(candidate)
  useEffect(()=>{
    if(!candidate||attached)ignore(candidate)
    else if(ignored!==candidate)ignore(undefined)
  },[candidate,attached,ignored])
  const preview=!attached&&candidate&&candidate!==ignored
    ?nodes.find(n=>n.id===candidate&&n.kind==='image'&&n.mediaUrl):undefined
  function confirmImage(){
    if(preview){
      ignore(preview.id)
      attachNodesToAgent([preview.id])
    }
    textareaRef.current?.focus()
  }
  const imageDraft=useStudioStore(s=>s.agentImageDraft)
  useEffect(()=>{
    if(!agentOpen||!imageDraft||!useStudioStore.getState().agentImageDraft)return
    useStudioStore.setState({agentImageDraft:''})
    setSubView('chat')
    prepareDraft('direct',imageDraft)
  },[agentOpen,imageDraft])

  if(!agentOpen)return null

  function picker(){
    const options=catalog?.find(m=>m.id===draftModel)?.efforts||[]
    const badge=(id:string)=>{
      const Icon=id==='codex'?Hexagon:id==='workbuddy'?CodeXml:id==='trae'?Triangle:id==='api'?Cloud:Sparkles
      const tone='text-ui-200'
      return <Icon className={'h-4 w-4 shrink-0 '+tone} strokeWidth={2.2}/>
    }
    const panel='flex flex-col overflow-auto rounded-2xl border border-white/10 bg-[#242424] p-1.5 shadow-[0_10px_36px_#0008] max-h-[72vh]'
    const row='flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] leading-5 transition-colors hover:bg-white/10 focus-visible:bg-white/10 disabled:opacity-40'
    const tick=<Check className="h-4 w-4 shrink-0 text-white"/>
    const modelLabel=chatClient==='api'?(isApiConnected?llmConfig?.model:'配置 API'):
      chatClient in models?models[chatClient]||'自动选择':assistantNames[chatClient]
    function later(fn:()=>void){cancelHover();delay.current=window.setTimeout(fn,115)}
    function browse(id:string){
      cancelHover();openPlatform(id);draft('');void readModels(id)
    }
    function preview(id:string,y:number){
      cancelHover();draft(id);setLevelTop(Math.max(8,Math.min(innerHeight-334,y-54)))
    }
    function apply(id:string,model:string,effort:string){
      cancelHover()
      if(id!=='api'){
        setModels(prev=>({...prev,[id]:model}))
        localStorage.setItem('hig.model.'+id,model)
        saveEffort(id,effort)
        statusFor(prev=>({...prev,[id]:''}))
      }
      modelMenu.current?.hidePopover()
      modelTrigger.current?.focus()
      switchClient(id)
    }
    function toggle(){
      const menu=modelMenu.current,anchor=modelTrigger.current
      if(!menu||!anchor)return
      if(menu.matches(':popover-open')){menu.hidePopover();return}
      const rect=anchor.getBoundingClientRect()
      const left=rect.right>innerWidth/2
      const small=innerWidth<660||window.matchMedia('(hover: none)').matches
      const x=small?Math.max(8,Math.min(innerWidth-268,rect.right-260)):left?Math.max(426,rect.right-200):Math.min(innerWidth-626,rect.left)
      setCompact(small)
      setLeftward(left)
      setEdge(x)
      Object.assign(menu.style,{left:x+'px',bottom:Math.max(8,Math.min(innerHeight-230,innerHeight-rect.top+6))+'px'})
      cancelHover()
      openPlatform('')
      draft('')
      menu.showPopover()
      setMenuOpen(true)
      menu.ontoggle=()=>setMenuOpen(menu.matches(':popover-open'))
      menu.querySelector<HTMLButtonElement>('button[aria-pressed=true]:enabled')?.focus({preventScroll:true})
      if(!menu.contains(document.activeElement))menu.querySelector<HTMLButtonElement>('button:enabled')?.focus()
    }
    return <>
      <button type="button" ref={modelTrigger} aria-haspopup="menu" aria-expanded={menuOpen} disabled={busy||!!clientTesting}
        title={assistantLabel(chatClient)+' · '+chatHint}
        onPointerDown={()=>{closingMenu.current=!!modelMenu.current?.matches(':popover-open')}}
        onClick={e=>{if(!e.detail||!closingMenu.current)toggle();closingMenu.current=false}}
        onMouseDown={e=>e.preventDefault()}
        className="flex min-w-0 items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-white/[.08] aria-expanded:bg-white/10 disabled:opacity-60">
         {badge(chatClient)}<span className="truncate">{modelLabel}</span>
        {currentStatus&&<span className="client-dot" data-state={currentStatus.state} aria-label={currentStatus.label}/>}
      </button>
      <div ref={modelMenu} {...{popover:'auto'}} aria-label="选择对话模型"
        className="fixed inset-auto m-0 overflow-visible border-0 bg-transparent p-0 text-white"
        style={{width:compact?260:200,maxWidth:'95vw'}}
        onKeyDown={e=>{
          e.stopPropagation()
          if(e.key==='Escape'||e.key==='Tab'){modelMenu.current?.hidePopover();modelTrigger.current?.focus();return}
          if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return
          e.preventDefault()
          const items=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'))
          const index=items.indexOf(document.activeElement as HTMLButtonElement)
          items[e.key==='Home'?0:e.key==='End'?items.length-1:(index+(e.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus()
        }}>
        {(!compact||!platform)&&<div className={panel}>
          <div className="px-3 py-2 text-[11px] text-zinc-400">对话助手</div>
          {['codex','workbuddy','trae','api'].map(id=>{
            const missing=id!=='api'&&!clients.some(c=>c.id===id&&c.installed)
            return <div key={id} className="flex items-center"><button type="button" disabled={missing||busy}
              onKeyDown={e=>{if(id!=='api'&&e.key==='ArrowRight'){e.preventDefault();browse(id)}}} aria-pressed={id===chatClient}
              onPointerEnter={e=>{if(e.pointerType==='mouse'&&!compact)later(()=>browse(missing||id==='api'?'':id))}}
              onClick={()=>{
                cancelHover()
                modelMenu.current?.hidePopover()
                modelTrigger.current?.focus()
                switchClient(id)
              }}
              className={row+(platform===id?' bg-white/10':'')+(id==='api'?' border-t border-white/10':'')}>
              {badge(id)}{assistantNames[id]}<span className="ml-auto"/>
              {id!=='api'&&<span className="client-state" data-state={connectionFor(id).state}>{connectionFor(id).label}</span>}
              {id===chatClient&&tick}
            </button>
            {compact&&!missing&&id!=='api'&&<button type="button" className="shrink-0 rounded-lg px-2 py-2 text-xs text-zinc-400 hover:bg-white/10" onClick={()=>browse(id)}>选型号</button>}
            </div>
          })}
        </div>}
        {platform&&<div key={platform} onPointerEnter={cancelHover} className={panel}
          style={compact?{}:{position:'absolute',bottom:0,width:254,left:leftward?-254:200,maxHeight:'min(480px,65vh)'}}>
          <div className="flex items-center gap-2 px-2 py-1 text-xs text-zinc-300">
            {compact&&<button onClick={()=>browse('')}>返回</button>}{badge(platform)}{assistantNames[platform]}
            <button type="button" disabled={loading[platform]} className="ml-auto rounded-lg p-1.5 hover:bg-white/10" title="刷新模型列表" onClick={()=>readModels(platform,true)}>
              <RefreshCw className={'h-3.5 w-3.5 '+(loading[platform]?'animate-spin':'')}/>
            </button>
          </div>
          {failed[platform]&&<p className="p-2 text-xs text-amber-300">{catalog?'刷新失败，使用缓存':'读取失败，请刷新或在设置中填写型号'}</p>}
          {!catalog&&loading[platform]&&<p className="p-2 text-xs text-zinc-400">正在读取型号…</p>}
          <div className="min-h-0 overflow-y-auto" style={{scrollbarWidth:'thin',colorScheme:'dark'}} onScroll={()=>{cancelHover();draft('')}}>
            {Array.from(new Set(['',...(catalog||[]).map(m=>m.id),...(models[platform]?[models[platform]]:[])])).map(id=>{
              const has=catalog?.some(m=>m.id===id&&m.efforts.length)
              return <button key={id} type="button" className={row+(id&&draftModel===id?' bg-white/10':'')} title={id}
                onPointerEnter={e=>{if(e.pointerType==='mouse'&&!compact){const y=e.currentTarget.getBoundingClientRect().top;later(()=>preview(id,y))}}}
                onClick={e=>{if(has&&(compact||!e.detail||draftModel!==id))preview(id,e.currentTarget.getBoundingClientRect().top)
                  else apply(platform,id,has&&id===models[platform]?efforts[platform]:'')}}>
                <span className="truncate">{id||'自动选择'}</span><span className="ml-auto"/>
                {models[platform]===id&&tick}
              </button>
            })}
          </div>
          {!!options.length&&<div className={panel} onPointerEnter={cancelHover}
            style={compact?{maxHeight:'26vh',flexShrink:0}:{position:'fixed',left:edge+(leftward?-418:454),top:levelTop,width:164,maxHeight:'90vh'}}>
            <div className="truncate px-2 py-1 text-[11px] text-zinc-400" title={draftModel}>{draftModel}</div>
            <div className="px-2 pb-1 text-xs text-zinc-200">思考强度</div>
            {['',...options].map(level=><button key={level} type="button" title={level} className={row+' shrink-0'} onClick={()=>apply(platform,draftModel,level)}>
              {levels[level]||'自动'}<span className="ml-auto"/>{(models[platform]===draftModel?efforts[platform]:'')===level&&tick}
            </button>)}
          </div>}
        </div>}
      </div>
    </>
  }
  function settingsPicker(){
    return <label className="relative flex min-w-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[.04] px-2.5 py-1.5 text-xs text-zinc-100 hover:bg-white/10 focus-within:ring-1 focus-within:ring-ui-400" title={assistantLabel(chatClient)+' · '+chatHint}>
      <Sparkles className="h-3.5 w-3.5 shrink-0 text-ui-300"/>
      <span className="truncate">{assistantLabel(chatClient)}</span><ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400"/>
      <select aria-label="选择对话助手和模型" disabled={busy||!!clientTesting} value={chatClient} className="absolute inset-0 h-full w-full cursor-pointer bg-[#222] text-white opacity-0" onChange={e=>switchClient(e.target.value)}>
        <optgroup label="本机账号">{Object.keys(models).map(id=>{
          const installed=clients.some(c=>c.id===id&&c.installed)
          return <option key={id} value={id} disabled={!installed}>{assistantLabel(id)} · {connectionFor(id).label}</option>
        })}</optgroup>
        {['api','manual','offline'].map(id=><option key={id} value={id}>{assistantLabel(id)}</option>)}

      </select>
    </label>
  }
  const chatHint=chatClient==='manual'?'发送时复制文字任务到剪贴板，图片请在外部助手中另附。':
    chatClient==='offline'?'离线规则 · 无大模型':chatClient==='api'?(isApiConnected?'自定义 API · '+llmConfig?.model:'请点右侧滑块配置 API'):
    !currentClient?.installed?'未检测到命令行，请安装、登录后重启服务或选手动对话':
    connectionFor(chatClient).label+' · '+((chatClient==='codex'||chatClient==='trae')?'发送文字及最多 4 张引用的本地图片':'发送文字上下文')+' · 使用所选账号额度'

  const updateCurrentSession = (updater: (prev: AgentSession) => AgentSession) => {
    setSessions((prev) =>
      prev.map((s) => (s.id === activeSession.id ? updater(s) : s))
    );
  };

  const handleNewSession = () => {
    const fresh = createFreshSession('auto');
    setSessions((prev) => [fresh, ...prev].slice(0, 25));
    setActiveSessionId(fresh.id);
    setSubView('chat');
    setSessionMenuOpen(false);
    setShowPresetPicker(false);
    setAttachedWorkflowIds([]);
    setAttachedSkillIds([]);
    setAttachedDocs([]);
    clearAgentAttachments();
  };

  const handleDeleteSession = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSessions((prev) => {
      const remaining = prev.filter((s) => s.id !== id);
      if (remaining.length === 0) {
        const fresh = createFreshSession();
        setActiveSessionId(fresh.id);
        return [fresh];
      }
      if (activeSession.id === id) {
        setActiveSessionId(remaining[0].id);
      }
      return remaining;
    });
  };

  const setCreativeMode = (nextMode: AgentCreativeMode) => {
    updateCurrentSession((s) => ({
      ...s,
      mode: s.mode === nextMode ? 'auto' : nextMode,
    }));
  };

  const handleSaveSettings = async (clearKey = false) => {
    try {
      await saveLlmConfig({
        enabled: clearKey ? false : cfgEnabled,
        providerName: cfgProvider,
        baseUrl: cfgBaseUrl.trim(),
        ...(clearKey ? { clearApiKey: true, apiKey: '' } : cfgApiKey.trim() ? { apiKey: cfgApiKey.trim() } : {}),
        model: cfgModel.trim(),
        activeAgentSkillIds: activeSkillIds,
      });
      setCfgApiKey('');
      pushToast(clearKey ? '已清除保存的 API Key' : `已保存模型配置（${cfgModel.trim()}）`, 'success');
      if (!clearKey && cfgEnabled) setSubView('chat');
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  };

  const handleFetchModels = async () => {
    setFetchingModels(true);
    setTestResult(null);
    try {
      const res = await api.fetchLlmModels({
        baseUrl: cfgBaseUrl.trim(),
        ...(cfgApiKey.trim() ? { apiKey: cfgApiKey.trim() } : {}),
      });
      if (res.ok && res.models.length > 0) {
        setRemoteModels(res.models);
        pushToast(`已从接口实时拉取 ${res.models.length} 个可用模型`, 'success');
      } else {
        setTestResult({ ok: false, msg: res.error || '未能拉取模型列表，可直接手动填写模型名' });
      }
    } catch (err) {
      setTestResult({ ok: false, msg: (err as Error).message });
    } finally {
      setFetchingModels(false);
    }
  };

  const handleTestLlm = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testLlmConnection({
        enabled: true,
        providerName: cfgProvider,
        baseUrl: cfgBaseUrl.trim(),
        ...(cfgApiKey.trim() ? { apiKey: cfgApiKey.trim() } : {}),
        model: cfgModel.trim(),
      });
      if (res.ok) {
        setTestResult({ ok: true, msg: `${res.provider} 连接成功 (${res.latencyMs}ms)` });
      } else {
        setTestResult({ ok: false, msg: res.error || '连接失败' });
      }
    } catch (err) {
      setTestResult({ ok: false, msg: (err as Error).message });
    } finally {
      setTesting(false);
    }
  };

  const toggleAgentSkill = async (id: string) => {
    const next = activeSkillIds.includes(id) ? activeSkillIds.filter((x) => x !== id) : [...activeSkillIds, id];
    setActiveSkillIds(next);
    await saveLlmConfig({ activeAgentSkillIds: next }).catch(() => {});
  };

  const handleUploadAttachment = async (file: File, forceAdaptMode = false) => {
    setUploadingAttach(true);
    try {
      const ext = file.name.toLowerCase().split('.').pop() || '';
      const isDoc = ['xlsx', 'xls', 'csv', 'docx', 'pdf', 'txt', 'md'].includes(ext);
      if (isDoc) {
        const res = await api.importScriptDoc(file);
        const docItem: AttachedDocument = {
          id: `doc-${Date.now()}`,
          filename: res.filename || file.name,
          sourceType: res.sourceType || ext,
          story: res.story || '',
          shotCount: res.shots?.length || 0,
        };
        setAttachedDocs((prev) => [...prev.filter((d) => d.filename !== docItem.filename), docItem]);
        if (forceAdaptMode) {
          prepareDraft('adapt',`请根据《${docItem.filename}》改编短片剧本，保留主要人物关系与关键情节，按镜头列出画面、对白和时长。`);
        }
        pushToast(`已解析并挂载文档「${docItem.filename}」`, 'success');
      } else {
        const res = await api.uploadFile(file);
        await refreshAssets();
        if (res.asset) {
          attachAssetToAgent(res.asset);
        }
      }
      textareaRef.current?.focus();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    } finally {
      setUploadingAttach(false);
    }
  };

  const selectMentionCandidate = (cand: MentionCandidate) => {
    if (cand.category === 'node') {
      if (!agentAttachedNodeIds.includes(cand.id)) {
        attachNodesToAgent([cand.id]);
      }
    } else if (cand.category === 'workflow') {
      setAttachedWorkflowIds((prev) => (prev.includes(cand.id) ? prev : [...prev, cand.id]));
    } else if (cand.category === 'asset') {
      const found = assets.find((a) => a.id === cand.id);
      if (found) attachAssetToAgent(found);
    } else if (cand.category === 'skill') {
      setAttachedSkillIds((prev) => (prev.includes(cand.id) ? prev : [...prev, cand.id]));
    }

    if (mentionStartIdx !== null) {
      const el = textareaRef.current;
      const endPos = el ? el.selectionStart : input.length;
      const nextText = `${input.slice(0, mentionStartIdx)}${input.slice(endPos)}`;
      setInput(nextText);
      window.requestAnimationFrame(() => {
        if (el) {
          const pos = mentionStartIdx;
          el.focus();
          el.setSelectionRange(pos, pos);
        }
      });
    } else {
      textareaRef.current?.focus();
    }
    setMentionOpen(false);
    setMentionQuery('');
    setMentionStartIdx(null);
  };

  const handleInputChange = (val: string, caretPos: number) => {
    setInput(val);
    const before = val.slice(0, caretPos);
    const match = before.match(/(?:^|[\s，。；：！？])@([^\s@]{0,24})$/);
    if (match) {
      const atIdx = before.lastIndexOf('@');
      setMentionStartIdx(atIdx);
      setMentionQuery(match[1] || '');
      setMentionOpen(true);
      setMentionCursor(0);
    } else if (mentionOpen && mentionStartIdx !== null) {
      setMentionOpen(false);
      setMentionStartIdx(null);
      setMentionQuery('');
    }
  };

  const handleStopStream = async () => {
    const taskId = activeTaskIdRef.current || activeTaskId;
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    activeTaskIdRef.current = null;
    setActiveTaskId(null);
    setActiveTaskSessionId(null);
    setBusy(false);
    setStreamStatus('');
    setStreamThinking('');
    setStreamChars(0);
    try {
      localStorage.removeItem(ACTIVE_TASK_STORAGE_KEY);
    } catch {}
    if (taskId) {
      try {
        await api.cancelAgentTask(taskId);
      } catch {
        // ignore if already finished
      }
    }
    pushToast('已中止本次创作Agent 推演', 'info');
  };

  const send = async () => {
    const raw = input.trim();
    if (!raw || busy || uploadingAttach || clientTesting) return;
    const effectiveMode = activeMode;
    const effectiveAware = canvasAware;
    const effectiveAttachedNodes = attachedNodes;
    const effectiveExtraSkillIds = attachedSkillIds;

    const contextLabels: string[] = [];
    if (effectiveAttachedNodes.length) {
      contextLabels.push(`[引用节点: ${effectiveAttachedNodes.map((n) => `@${n.title}`).join(', ')}]`);
    }
    if (attachedWorkflows.length) {
      contextLabels.push(`[引用本地工作流: ${attachedWorkflows.map((w) => `@${w.label}`).join(', ')}]`);
    }
    if (agentAttachedAssets.length) {
      contextLabels.push(`[引用素材: ${agentAttachedAssets.map((a) => `@${a.name}`).join(', ')}]`);
    }
    if (attachedDocs.length) {
      contextLabels.push(`[挂载文档: ${attachedDocs.map((d) => d.filename).join(', ')}]`);
    }

    const displayUserText = raw;
    if(adviceOnly)contextLabels.push('[仅文字建议] 请在回复正文给出完整建议，actions 返回空数组，不生成画布操作。')
    const backendMessage = contextLabels.length ? `${contextLabels.join('\n')}\n${raw}` : raw;
    const historyPayload = messages.slice(-10).map((m) => ({ role: m.role, text: m.text }));

    if(chatClient==='manual'){
      try{
        await navigator.clipboard.writeText(JSON.stringify({
          instruction:'你是影视创作助手。请用中文回复。若要新建画布节点请输出 JSON {"reply":"说明","actions":[{"type":"create_node","label":"创建镜头","payload":{"kind":"image","title":"镜头1","prompt":"提示词"}}]}，kind 可选 image/video/text。',
          skills:attachedMentionSkills.map(({name,body,promptPrefix,promptSuffix})=>({name,body,promptPrefix,promptSuffix})),
          mode:effectiveMode,message:backendMessage,history:historyPayload,
          references:effectiveAttachedNodes.map(n=>({title:n.title,text:n.text,prompt:n.prompt})),
          documents:attachedDocs.map(d=>d.story),
          canvas:effectiveAware?nodes.slice(0,30).map(n=>({title:n.title,prompt:n.prompt})):undefined
        }))
        setPaste(true)
        pushToast('已复制创作任务，粘贴到外部助手后将回复导回这里。','success')
      }catch{pushToast('无法写入剪贴板，请允许访问剪贴板','error');return}
    }else if(chatClient==='api'&&!isApiConnected){setApiOpen(true);setSubView('api');return}
    else if(chatClient!=='offline'&&chatClient!=='api'&&!currentClient?.installed){
      pushToast('未检测到所选命令行，请切换对话方式','error');return
    }
    const userMsg: ChatMsg = { id: `u-${Date.now()}`, role: 'user', adviceOnly, skillNames: effectiveExtraSkillIds.map(id=>attachedMentionSkills.find(sk=>sk.id===id)?.name || id), text: displayUserText };
    const nextTitle =
      activeSession.messages.length === 0
        ? raw.replace(/\s+/g, ' ').slice(0, 16)
        : activeSession.title;

    updateCurrentSession((s) => ({
      ...s,
      title: nextTitle,
      mode: effectiveMode,
      updatedAt: Date.now(),
      messages: [...s.messages, userMsg],
    }));

    setInput('');
    setAttachedSkillIds([]);
    setMentionOpen(false);
    setShowPresetPicker(false);
    setSubView('chat');
    if(chatClient==='manual')return
    setBusy(true);
    setStreamStatus('正在连接创作Agent…');
    setStreamThinking('');
    setStreamChars(0);

    const targetSessionId = activeSession.id;
    try {
      const started = await api.startAgentTask({
        chatClient,
        chatModel:models[chatClient],
        chatEffort:efforts[chatClient],
        sessionId: targetSessionId,
        userMessageId: userMsg.id,
        displayMessage: displayUserText,
        message: backendMessage,
        mode: effectiveMode,
        extraSkillIds: effectiveExtraSkillIds,
        history: historyPayload,
        canvasSummary: {
          canvasAware: effectiveAware,
          nodeCount: nodes.length,
          nodes: effectiveAware
            ? nodes.slice(0, 30).map((n) => ({
                id: n.id,
                kind: n.kind,
                title: n.title,
                status: n.status || 'idle',
                videoMode: n.videoMode,
                imageMode: n.imageMode,
                modelPreset: n.modelPreset,
                clipDuration: n.clipDuration,
                hasMedia: Boolean(n.mediaUrl),
                prompt: (n.prompt || '').slice(0, 500),
                text: (n.text || '').slice(0, 400),
              }))
            : [],
          edges: effectiveAware
            ? edges.slice(0, 30).map((e) => ({
                sourceId: e.sourceId,
                targetId: e.targetId,
                role: e.role,
                label: e.label,
              }))
            : [],
          customWorkflows: customWorkflows.slice(0, 12).map((w) => ({
            id: w.id,
            presetId: w.presetId,
            label: w.label,
            kind: w.kind,
            desc: w.desc,
          })),
          attachedNodes: effectiveAttachedNodes.map((n) => ({
            mediaUrl:chatClient==='codex'&&n.kind==='image'?n.mediaUrl:undefined,
            id: n.id,
            title: n.title,
            kind: n.kind,
            status: n.status,
            videoMode: n.videoMode,
            imageMode: n.imageMode,
            modelPreset: n.modelPreset,
            clipDuration: n.clipDuration,
            prompt: n.prompt,
            text: n.text,
          })),
          attachedWorkflows: attachedWorkflows.map((w) => ({
            id: w.id,
            presetId: w.presetId,
            label: w.label,
            kind: w.kind,
            desc: w.desc,
          })),
          attachedAssets: agentAttachedAssets.map((a) => ({
            id: a.id,
            name: a.name,
            type: a.type,
            url: a.url,
            duration: a.duration,
            resolution: a.resolution,
            prompt: a.prompt,
          })),
          attachedDocuments: attachedDocs.map((d) => ({
            filename: d.filename,
            sourceType: d.sourceType,
            story: d.story,
            shotCount: d.shotCount,
          })),
        },
      });
      await attachToTask(started.task.id, targetSessionId, { isRecovery: false });
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        pushToast((err as Error).message, 'error');
      }
      setBusy(false);
      setStreamStatus('');
    }
  };

  // 4 Real Empty-State Starter Handlers
  function prepareDraft(mode:AgentCreativeMode,prompt:string){
    updateCurrentSession(s=>({...s,mode}))
    setShowPresetPicker(false)
    setMentionOpen(false)
    setInput(prev=>prev.includes(prompt)?prev:prev.trim()?prev+'\n\n'+prompt:prompt)
    requestAnimationFrame(()=>{
      const el=textareaRef.current
      if(!el)return
      el.focus()
      el.setSelectionRange(el.value.length,el.value.length)
      el.scrollTop=el.scrollHeight
    })
  }

  const handleSenseCanvasEntry = () => {
    setCanvasAware(true)
    prepareDraft('direct',nodes.length
      ? '请分析当前画布的节点与连线，检查提示词、镜头衔接和素材引用，按优先级给出修改建议。'
      : '请提供三个短片创意，分别说明故事主线、画面风格和镜头安排。')
  }

  const mediaTargets = (
      selectedNodeIds.length > 0
        ? nodes.filter((n) => selectedNodeIds.includes(n.id))
        : nodes
    ).filter((n) => n.kind === 'video' || n.kind === 'image');

  const handleBatchOptimizeEntry = () => {
    if (!mediaTargets.length) {
      pushToast('请先选择图片或视频节点，或取消选择以优化整个画布。','info')
      return
    }
    const ids=mediaTargets.map(n=>n.id).filter(id=>!agentAttachedNodeIds.includes(id))
    if(ids.length)attachNodesToAgent(ids)
    setCanvasAware(true)
    prepareDraft('direct','请逐一优化引用的图片和视频节点提示词，保留原意和人物特征。图片重点描述构图、光影和材质，视频补充动作、运镜和节奏。请列出修改建议，并通过 batch_update_nodes 提供可供我确认的修改。')
  };

  const handleCaptureSelectedNodes = () => {
    if (selectedNodeIds.length > 0) {
      attachNodesToAgent(selectedNodeIds);
      return;
    }
    const mediaNodes = nodes.filter((n) => n.kind === 'image' || n.kind === 'video' || n.kind === 'script');
    if (mediaNodes.length > 0) {
      attachNodesToAgent(mediaNodes.slice(0, 8).map((n) => n.id));
    } else {
      pushToast('画布上暂无可选节点，请先在画布添加节点', 'info');
    }
  };

  const markActionApplied = (msgId: string, actionIdx: number) => {
    updateCurrentSession((s) => ({
      ...s,
      messages: s.messages.map((m) =>
        m.id === msgId ? { ...m, appliedKeys: { ...(m.appliedKeys || {}), [actionIdx]: true } } : m
      ),
    }));
  };

  const executeAction = (msgId: string, actionIdx: number, act: AgentActionItem) => {
    if (act.type === 'spawn_pipeline') {
      const bd = act.payload.breakdown as { shots: ScriptShot[]; bible?: ScriptBible | null };
      spawnStoryboardPipeline(String(act.payload.story || ''), bd?.shots || [], undefined, bd?.bible || null);
      markActionApplied(msgId, actionIdx);
    } else if (act.type === 'batch_update_nodes') {
      const updates = Array.isArray(act.payload.updates)
        ? (act.payload.updates as Array<{
            nodeId: string;
            title?: string;
            prompt?: string;
            text?: string;
            clipDuration?: number;
          }>)
        : [];
      if (!updates.length) return;
      let appliedCount = 0;
      batchEdit(()=>{
        for (const u of updates) {
          const target = nodes.find((n) => n.id === u.nodeId);
          if (!target) continue;
          const patch: Record<string, unknown> = {};
          if (typeof u.prompt === 'string' && u.prompt.trim()) {
            if (target.kind === 'text') patch.text = u.prompt.trim();
            else patch.prompt = u.prompt.trim();
          } else if (typeof u.text === 'string' && u.text.trim()) {
            patch.text = u.text.trim();
          }
          if (typeof u.title === 'string' && u.title.trim()) patch.title = u.title.trim();
          if (typeof u.clipDuration === 'number' && u.clipDuration >= 1 && u.clipDuration <= 15) {
            patch.clipDuration = Math.round(u.clipDuration);
          }
          updateNode(u.nodeId, patch);
          appliedCount += 1;
        }
      })
      if (appliedCount > 0) {
        markActionApplied(msgId, actionIdx);
        pushToast(`已一次性批量更新 ${appliedCount} 个画布节点（支持 Ctrl+Z 撤销）`, 'success');
      } else {
        pushToast('未匹配到可更新的画布节点（可能已被删除）', 'error');
      }
    } else if (act.type === 'update_node') {
      const nodeId = String(act.payload.nodeId || '');
      const target = nodes.find((n) => n.id === nodeId);
      if (!target) {
        pushToast(`未找到目标节点 (${nodeId})，可能已被删除`, 'error');
        return;
      }
      const patch: Record<string, unknown> = {};
      if (typeof act.payload.prompt === 'string' && act.payload.prompt.trim()) {
        if (target.kind === 'text') patch.text = act.payload.prompt;
        else patch.prompt = act.payload.prompt;
      }
      if (typeof act.payload.title === 'string' && act.payload.title.trim()) {
        patch.title = act.payload.title.trim();
      }
      if (typeof act.payload.clipDuration === 'number' && act.payload.clipDuration >= 1 && act.payload.clipDuration <= 15) {
        patch.clipDuration = Math.round(act.payload.clipDuration);
      }
      if (typeof act.payload.videoMode === 'string' && ['t2v', 'i2v', 'flf2v', 'ref2va'].includes(act.payload.videoMode)) {
        patch.videoMode = act.payload.videoMode;
      }
      updateNode(nodeId, patch);
      focusNode(nodeId);
      markActionApplied(msgId, actionIdx);
      pushToast(`已更新节点「${(patch.title as string) || target.title}」`, 'success');
    } else if (act.type === 'connect_nodes') {
      const srcId = String(act.payload.sourceId || '');
      const dstId = String(act.payload.targetId || '');
      if (!nodes.some((n) => n.id === srcId) || !nodes.some((n) => n.id === dstId)) {
        pushToast('源节点或目标节点已不存在，无法连线', 'error');
        return;
      }
      const role = (act.payload.role as 'context' | 'first_frame' | 'ref_image' | 'timeline') || 'context';
      addEdge(srcId, dstId, role, typeof act.payload.label === 'string' ? act.payload.label : undefined);
      markActionApplied(msgId, actionIdx);
      pushToast('已自动完成画布节点连线', 'success');
    } else if (act.type === 'spawn_node') {
      const kind = (act.payload.nodeType as 'video' | 'image' | 'audio' | 'text' | 'script') || 'video';
      const customPreset =
        typeof act.payload.modelPreset === 'string' && act.payload.modelPreset.trim()
          ? act.payload.modelPreset.trim()
          : undefined;
      batchEdit(()=>{
        const created = addNode(kind, 220 + nodes.length * 42, 160 + nodes.length * 32, {
          ...(typeof act.payload.title === 'string' && act.payload.title.trim() ? { title: act.payload.title.trim() } : {}),
          ...(kind === 'text'
            ? { text: String(act.payload.prompt || act.payload.text || '') }
            : kind === 'script'
              ? { scriptData: { story: String(act.payload.prompt || ''), targetDurationSec: 30, shotCount: 6, shots: [] } }
              : { prompt: String(act.payload.prompt || '') }),
          ...(typeof act.payload.clipDuration === 'number'
            ? { clipDuration: Math.max(1, Math.min(15, Math.round(act.payload.clipDuration))) }
            : {}),
          ...(customPreset ? { modelPreset: customPreset } : {}),
        });
        if (created?.id) {
          const upstreamId = typeof act.payload.connectFromNodeId === 'string' ? act.payload.connectFromNodeId : '';
          if (upstreamId && nodes.some((n) => n.id === upstreamId)) {
            const connectRole = (act.payload.connectRole as 'ref_image' | 'first_frame' | 'context') || 'context';
            addEdge(upstreamId, created.id, connectRole);
          }
          focusNode(created.id);
        }
      })
      markActionApplied(msgId, actionIdx);
      pushToast(
        customPreset ? `已绑定工作流并在画布创建节点` : '创作Agent 已在画布创建节点',
        'success'
      );
    }
  };

  return (
    <div
      ref={drawerRef} data-board={storyboard||undefined} id="creation-assistant"
      data-layout={storyboard?'board':docked?'split':'floating'}
      className="fixed z-[44] flex flex-col overflow-hidden libtv-glass"
      onDoubleClick={e=>e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {docked&&!storyboard&&<div className="agent-divider" title="拖动调整对话宽度，双击重置"
        onDoubleClick={()=>document.documentElement.style.removeProperty('--assistant-size')}
        onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))
          document.documentElement.style.setProperty('--assistant-size',Math.min(innerWidth-300,Math.max(380,innerWidth-e.clientX))+'px')}}/>}
      {library&&<ChatSkills refresh={refreshPromptSkills} items={promptSkills} selected={attachedSkillIds}
        close={()=>showLibrary(false)} upload={()=>skillUploadRef.current?.click()}
        choose={id=>{
          setAttachedSkillIds(ids=>ids.includes(id)?ids.filter(x=>x!==id):[...ids,id])
          showLibrary(false)
          requestAnimationFrame(()=>textareaRef.current?.focus())
        }}/>}
      {/* Hidden File Inputs */}
      <input
        ref={skillUploadRef}
        type="file"
        accept=".md,.txt,.json"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          try {
            const file=library?new File([f],'import_'+Date.now()+'_'+f.name,{type:f.type}):f
            const { skill } = await api.uploadPromptSkill(file);
            const mine=JSON.parse(localStorage.getItem('hig.mySkills')||'[]')
            localStorage.setItem('hig.mySkills',JSON.stringify([...new Set([...mine,skill.id])]))
            if(library){
              await refreshPromptSkills()
              setAttachedSkillIds(ids=>[...new Set([...ids,skill.id])])
              showLibrary(false)
              pushToast('已导入并引用「'+skill.name+'」','success')
              return
            }
            await refreshPromptSkills();
            const next = [...new Set([...activeSkillIds, skill.id])];
            setActiveSkillIds(next);
            await saveLlmConfig({ activeAgentSkillIds: next });
            pushToast(`已上传并启用外部 Skill「${skill.name}」`, 'success');
          } catch (err) {
            pushToast((err as Error).message, 'error');
          }
          e.target.value = '';
        }}
      />
      <input
        ref={universalUploadRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,.mp4,.mp3,.wav,.docx,.pdf,.xlsx,.xls,.csv,.txt,.md"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadAttachment(f, false);
          e.target.value = '';
        }}
      />
      <input
        ref={storyUploadRef}
        type="file"
        accept=".docx,.pdf,.xlsx,.xls,.csv,.txt,.md"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadAttachment(f, true);
          e.target.value = '';
        }}
      />

      {/* Minimalist Top Bar (Matches Reference Aesthetic — Every Icon 100% Real!) */}
      <div className="agent-heading relative flex items-center justify-between border-b border-white/[0.07] px-3.5 py-2.5">
        {/* Left: Multi-Session Dropdown (`新对话 v`) */}
        <div className="relative min-w-0">
          <button
            type="button"
            onClick={() => setSessionMenuOpen((v) => !v)}
            className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] font-medium text-zinc-100 hover:bg-white/[0.06] transition-colors max-w-[190px]"
            title="切换历史对话或新建会话"
          >
            <span className="truncate">{activeSession.title || '新对话'}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          </button>

          {sessionMenuOpen && (
            <div className="absolute left-0 top-9 z-50 w-[268px] overflow-hidden rounded-2xl border border-white/[0.11] bg-[#18181d]/[0.92] shadow-[0_20px_60px_rgba(0,0,0,0.8)] backdrop-blur-xl">
              <div className="flex items-center justify-between border-b border-white/[0.07] px-3 py-2">
                <span className="text-[11px] font-medium text-zinc-400">历史会话 ({sessions.length})</span>
                <button
                  type="button"
                  onClick={handleNewSession}
                  className="flex items-center gap-1 rounded-md bg-ui-500/20 px-2 py-0.5 text-[10.5px] font-medium text-ui-200 hover:bg-ui-500/30"
                >
                  <Plus className="h-3 w-3" /> 新对话
                </button>
              </div>
              <div className="max-h-[260px] divide-y divide-white/[0.05] overflow-y-auto py-1">
                {sessions.map((s) => (
                  <div
                    key={s.id}
                    onClick={() => {
                      setActiveSessionId(s.id);
                      setSessionMenuOpen(false);
                      setSubView('chat');
                    }}
                    className={`group flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-[11.5px] transition-colors ${
                      s.id === activeSession.id
                        ? 'bg-ui-500/15 text-white'
                        : 'text-zinc-300 hover:bg-white/[0.05]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">{s.title || '新对话'}</div>
                      <div className="text-[10px] text-zinc-500">
                        {s.messages.length} 条消息 · {formatSessionTime(s.updatedAt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => handleDeleteSession(s.id, e)}
                      className="rounded p-1 text-zinc-500 opacity-0 group-hover:opacity-100 hover:bg-white/10 hover:text-rose-400"
                      title="删除会话"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: 6 Real Minimalist Icon Controls */}
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={handleNewSession}
            title="新建对话"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.08] hover:text-white transition-colors"
          >
            <MessageSquarePlus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setCanvasAware(value => !value)}
            aria-label="画布感知"
            data-live-mode={canvasAware}
            aria-pressed={canvasAware}
            aria-description={canvasAware ? '已开启，读取 '+nodes.length+' 个节点与连线' : '已关闭，自由对话'}
            className="awareness-toggle relative flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-white"
          >
            <Network className="h-4 w-4" />
            <span aria-hidden="true">{canvasAware?'画布感知已开启 · '+nodes.length+' 个节点':'画布感知已关闭 · 自由对话'}</span>
          </button>
          <button
            type="button"
            onClick={() => setSubView((v) => (v === 'api' ? 'chat' : 'api'))}
            aria-label="助手设置" aria-pressed={subView==='api'} title="助手设置"
            className={`relative flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
              subView === 'api'
                ? 'bg-ui-500/[0.22] text-ui-200'
                : 'text-zinc-400 hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setSubView((v) => (v === 'skills' ? 'chat' : 'skills'))}
            aria-label="创作规则与 MCP" aria-pressed={subView==='skills'}
            title="创作规则与 MCP"
            className={`relative flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
              subView === 'skills'
                ? 'bg-ui-500/[0.22] text-ui-200'
                : chatClient==='api' && totalConnectedMcpTools > 0
                  ? 'bg-ui-500/15 text-ui-300 hover:bg-ui-500/25'
                  : 'text-zinc-400 hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <Plug className="h-4 w-4" />
          </button>
          <button
            type="button"
            hidden={storyboard} style={storyboard?{display:"none"}:undefined} onClick={() => setDocked((v) => !v)}
            aria-pressed={docked}
            title={docked ? '切换为右下角悬浮窗' : '停靠为右侧全高边栏'}
            className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
              docked
                ? 'bg-white/[0.12] text-white'
                : 'text-zinc-400 hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <PanelRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            style={storyboard?{display:"none"}:undefined} onClick={() => setAgentOpen(false)}
            title="收起创作Agent"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.08] hover:text-white transition-colors"
          >
            <Minus className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Sub-View: API Config */}
      {subView === 'api' ? (
        <div className="flex-1 space-y-3.5 overflow-y-auto p-4 text-[12px]">
          <div className="flex items-center justify-between">
            <span className="font-medium text-white">对话助手设置</span>
            <button
              type="button"
              onClick={() => setSubView('chat')}
              className="rounded-lg bg-white/[0.06] px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-white/[0.12] hover:text-white"
            >
              返回对话
            </button>
          </div>
          <div className="flex items-center justify-between gap-3"><span className="shrink-0 text-zinc-400">当前助手</span>{settingsPicker()}</div>
          <section className="client-list">
            <div className="flex justify-between"><strong>本机账号</strong><button className="client-refresh" onClick={()=>refreshClients(n=>n+1)}>重新检测</button></div>
            <p className="text-zinc-400">沿用本机登录。验证会发送测试短句，消耗少量额度。</p>
            {legacyBridge&&!bridgeError&&<p className="text-[var(--hig-warning)]">正在使用旧版服务。关闭旧服务窗口，再运行「启动画布.cmd」以启用快捷登录和状态同步。</p>}
            {bridgeError&&<p role="alert">无法连接画布服务，请重启画布后重新检测。</p>}
            {clients.map(c=>{
              const status=connectionFor(c.id)
              const current=chatClient===c.id
              const verified=status.state==='verified'||status.state==='recent'
              const working=clientTesting===c.id||!!c.loginPending
              const locked=busy||!!clientTesting||bridgeError||!!c.loginPending
              const checked=verified&&!working&&c.connection ? new Date(c.connection.time) : null
              const currentTime=checked?.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})
              const shortDate=checked?.toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'})
              const statusLabel=working?(clientStatus[c.id]||status.label):status.state==='verified'&&c.id!=='workbuddy'?'验证通过':status.label
              return <div key={c.id} className="client-account" data-current={current}>
                <div className="client-heading">
                  <strong>{assistantNames[c.id]}</strong>
                  {c.id==='workbuddy'&&c.installed&&<span className="text-xs text-neutral-400">{c.loginSite==='cn'?'微信 · 独立登录':c.loginSite==='global'?'国际站 · 独立登录':'共享配置'}</span>}
                  {current&&<span className="client-current"><Check size={13}/>当前</span>}
                  <span role="status" aria-atomic="true" data-state={working?'pending':status.state} className="client-state ml-auto">
                    {statusLabel}
                    {checked&&<time dateTime={checked.toISOString()} title={checked.toLocaleString('zh-CN')}>
                      {checked.toDateString()!==new Date().toDateString()&&shortDate+' '}{currentTime}
                    </time>}
                  </span>
                </div>
                {c.installed&&<input aria-label={c.label+' 模型 ID'} disabled={busy||!!clientTesting} maxLength={100}
                  title={models[c.id]||'填写模型 ID'} placeholder="模型 ID（可选）" className="client-model" value={models[c.id]||''} onChange={e=>{
                    const value=e.target.value.trim()
                    saveEffort(c.id,'');setModels(prev=>({...prev,[c.id]:value}))
                    localStorage.setItem('hig.model.'+c.id,value)
                    statusFor(prev=>({...prev,[c.id]:''}))
                  }}/>}
                <div className="client-actions">
                  {c.id==='workbuddy'&&c.installed&&'loginSite' in c ? <>
                    <button disabled={locked} onClick={()=>manageClient(c.id,'setup',false,'cn')}>{c.loginSite==='cn'?'微信重新授权':'微信登录'}</button>
                    <button disabled={locked} title="Google / GitHub" onClick={()=>manageClient(c.id,'setup',false,'global')}>国际站登录</button>
                  </> : <button disabled={locked} onClick={()=>manageClient(c.id,'setup')}>
                    {!c.installed?'安装':status.state==='login'?'重新授权':verified?'账号设置':'登录账号'}
                  </button>}
                  {c.installed&&<button disabled={locked} onClick={()=>manageClient(c.id,'test')}>
                    {verified?'重新验证':status.state==='login'?'重试连接':'验证连接'}
                  </button>}
                  {c.installed&&!current&&<button disabled={locked} className="ml-auto"
                    onClick={()=>verified?switchClient(c.id):manageClient(c.id,'test',true)}>
                    {verified?'选用':'验证并选用'}
                  </button>}
                </div>
              {!working&&<p data-state={status.state} className="client-detail">{clientStatus[c.id]||
                (status.state==='failed'||status.state==='login'?c.connection?.reason:
                c.id==='workbuddy'&&c.installed&&!c.loginSite?'登录后画布将独立保存腾讯 CLI 授权，避免和桌面端同时续期。':'')}</p>}
            </div>})}
          </section>
          <details open={apiOpen} onToggle={e=>setApiOpen(e.currentTarget.open)}>
            <summary className="cursor-pointer rounded-xl bg-white/[.04] p-3 text-zinc-200 hover:bg-white/[.08]">自建 API <span className="ml-2 text-zinc-400">{isApiConnected?llmConfig?.model:'可选'}</span></summary>
          <div className="rounded-2xl border border-white/[0.08] bg-black/30 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-zinc-300">启用自定义云端推理（实时 SSE 流式思考）</span>
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-300">
                <input
                  type="checkbox"
                  checked={cfgEnabled}
                  onChange={(e) => setCfgEnabled(e.target.checked)}
                  className="accent-ui-400"
                />
                启用
              </label>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {LLM_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setCfgEnabled(true);
                    setCfgProvider(p.providerName);
                    setCfgBaseUrl(p.baseUrl);
                    setCfgModel(p.model);
                    setTestResult(null);
                  }}
                  className={`rounded-lg border px-2 py-1 text-[10.5px] transition-colors ${
                    cfgBaseUrl === p.baseUrl && cfgModel === p.model
                      ? 'border-ui-400/55 bg-ui-500/20 text-ui-100'
                      : 'border-white/[0.08] bg-white/[0.04] text-zinc-300 hover:border-ui-400/40 hover:text-white'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="space-y-2 pt-0.5">
              <div>
                <div className="mb-1 text-[10.5px] text-zinc-400">API Base URL</div>
                <input
                  value={cfgBaseUrl}
                  onChange={(e) => setCfgBaseUrl(e.target.value)}
                  placeholder="https://api.deepseek.com/v1"
                  className="w-full rounded-lg border border-white/10 bg-black/45 px-2.5 py-1.5 font-mono text-[11px] text-white outline-none focus:border-ui-400/60 select-text"
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between text-[10.5px] text-zinc-400">
                  <span>API Key（仅存本机后端，不明文下发）</span>
                  {llmConfig?.hasApiKey && (
                    <button
                      type="button"
                      onClick={() => handleSaveSettings(true)}
                      className="text-[10px] text-rose-300/80 hover:text-rose-200 hover:underline"
                    >
                      清除密钥
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  value={cfgApiKey}
                  onChange={(e) => setCfgApiKey(e.target.value)}
                  placeholder={
                    llmConfig?.hasApiKey
                      ? `已保存 (${llmConfig.apiKeyPreview || '••••••••'})，留空保持不变`
                      : 'sk-...'
                  }
                  className="w-full rounded-lg border border-white/10 bg-black/45 px-2.5 py-1.5 text-[11.5px] text-white outline-none focus:border-ui-400/60 select-text"
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between text-[10.5px] text-zinc-400">
                  <span>模型名称 Model</span>
                  <button
                    type="button"
                    disabled={fetchingModels}
                    onClick={handleFetchModels}
                    className="flex items-center gap-1 text-[10px] text-ui-300 hover:text-ui-200 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-2.5 w-2.5 ${fetchingModels ? 'animate-spin' : ''}`} />
                    <span>{fetchingModels ? '拉取中…' : '拉取最新模型'}</span>
                  </button>
                </div>
                <input
                  value={cfgModel}
                  onChange={(e) => setCfgModel(e.target.value)}
                  placeholder="deepseek-flash / deepseek-v4-pro / qwen4-max"
                  className="w-full rounded-lg border border-white/10 bg-black/45 px-2.5 py-1.5 font-mono text-[11px] text-white outline-none focus:border-ui-400/60 select-text"
                />
                {remoteModels.length > 0 && (
                  <select
                    value={remoteModels.includes(cfgModel) ? cfgModel : ''}
                    onChange={(e) => {
                      if (e.target.value) setCfgModel(e.target.value);
                    }}
                    className="mt-1.5 w-full rounded-lg border border-ui-400/30 bg-[#181a22] px-2 py-1 font-mono text-[11px] text-ui-100 outline-none"
                  >
                    <option value="">— 从接口实时返回的 {remoteModels.length} 个模型中选择 —</option>
                    {remoteModels.map((m) => (
                      <option key={m} value={m} className="bg-[#181a22]">
                        {m}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {testResult && (
              <div
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] ${
                  testResult.ok ? 'bg-ui-500/15 text-ui-200' : 'bg-rose-500/15 text-rose-200'
                }`}
              >
                {testResult.ok ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> : <AlertCircle className="h-3.5 w-3.5 shrink-0" />}
                <span className="break-words">{testResult.msg}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={testing}
                onClick={handleTestLlm}
                className="rounded-lg border border-white/10 bg-white/[0.05] px-3 py-1.5 text-[11.5px] text-zinc-200 hover:bg-white/[0.12] disabled:opacity-50"
              >
                {testing ? '测试中…' : '测试连接'}
              </button>
              <button
                type="button"
                onClick={() => handleSaveSettings(false)}
                className="rounded-lg bg-ui-500 px-3.5 py-1.5 text-[11.5px] font-semibold text-zinc-950 hover:bg-ui-400"
              >
                保存并生效
              </button>
            </div>
          </div>
          </details>
        </div>
      ) : subView === 'skills' ? (
        /* Sub-View: MCP Servers + External Skills & Local Engine Capabilities */
        <div className="flex-1 space-y-3.5 overflow-y-auto p-4 text-[12px]">
          <div className="flex items-center justify-between">
            <span className="font-medium text-white">创作规则与 MCP</span>
            <button
              type="button"
              onClick={() => setSubView('chat')}
              className="rounded-lg bg-white/[0.06] px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-white/[0.12] hover:text-white"
            >
              返回对话
            </button>
          </div>
          {/* Hot-Reload External Skills */}
          <div className="rounded-2xl border border-white/[0.08] bg-black/30 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-medium text-white">
                <ScrollText className="h-3.5 w-3.5 text-zinc-300" />
                <span>创作规则 ({promptSkills.length})</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => refreshPromptSkills()}
                  className="rounded-md bg-white/[0.05] p-1 text-zinc-400 hover:text-white"
                  title="刷新 skills/ 目录"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => skillUploadRef.current?.click()}
                  className="flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[10.5px] text-zinc-300 hover:bg-white/10"
                >
                  <Upload className="h-3 w-3" /> 上传 Skill
                </button>
              </div>
            </div>
            <div className="text-[10px] text-zinc-500">
              勾选后用于后续模型对话，临时使用可在输入框键入 @。<span className="ml-1" title={skillsDir || 'skills/'}>已选 {activeSkillIds.length} 项</span>
            </div>
            <div className="space-y-1.5 max-h-[260px] overflow-y-auto">
              {!promptSkills.length && <p className="py-2 text-zinc-400">暂无规则，可上传常用的剧本或分镜写作要求。</p>}
              {promptSkills.map((sk) => {
                const checked = activeSkillIds.includes(sk.id);
                return (
                  <label
                    key={sk.id}
                    className={`flex cursor-pointer items-start gap-2 rounded-xl border p-2 transition-colors ${
                      checked
                        ? 'border-white/20 bg-white/10'
                        : 'border-white/[0.06] bg-white/[0.02] hover:border-white/[0.15]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleAgentSkill(sk.id)}
                      className="mt-0.5 accent-zinc-200"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11.5px] font-medium text-zinc-100">{sk.name}</div>
                      <div className="line-clamp-1 text-[10px] text-zinc-400">{sk.description}</div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <details className="group rounded-2xl border border-white/10 bg-black/20">
            <summary className="flex cursor-pointer list-none items-center gap-2 p-3.5 font-medium text-zinc-100">
              <Server className="h-4 w-4 text-zinc-400"/>外部 MCP 工具
              <span className="ml-auto text-[11px] font-normal text-zinc-400">{mcpError?'状态获取失败':mcpLoading?'刷新中…':chatClient!=='api'||!isApiConnected?'仅自建 API 可调用':totalConnectedMcpTools+' 个工具可用'}</span>
              <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180"/>
            </summary>
            <div className="space-y-2.5 px-3.5 pb-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-medium text-white">
                <span>已配置 {mcpServers.length} 个服务</span>
                {totalConnectedMcpTools > 0 && (
                  <span className="rounded-full bg-ui-500/20 px-1.5 py-0.5 text-[10px] font-medium text-ui-300">
                    {totalConnectedMcpTools} 工具在线
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => refreshMcpServers()}
                  disabled={mcpLoading}
                  title="刷新 MCP 服务器状态"
                  className="rounded-md bg-white/[0.05] p-1 text-zinc-400 hover:text-white"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${mcpLoading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setMcpFormOpen((v) => !v)}
                  className="flex items-center gap-1 rounded-md bg-ui-500/20 px-2 py-1 text-[10.5px] font-medium text-ui-200 hover:bg-ui-500/30"
                >
                  <Plus className="h-3 w-3" /> {mcpFormOpen ? '收起' : '添加 MCP'}
                </button>
              </div>
            </div>

            <div className="text-[10.5px] leading-relaxed text-zinc-400">
              {chatClient==='api'&&isApiConnected?'当前自建 API 可按需调用已启用的工具。':'当前对话不调用外部工具。请在助手设置中配置并选用自建 API。'}只接入可信服务，工具可能读取文件或向外部发送数据。
            </div>

            {/* Collapsible Add MCP Server Form */}
            {mcpFormOpen && (
              <div className="rounded-xl border border-white/10 bg-[#14161b] p-3 space-y-2.5">
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <div className="mb-1 text-[10px] text-zinc-400">服务名称</div>
                    <input
                      value={mcpName}
                      onChange={(e) => setMcpName(e.target.value)}
                      placeholder="例如：项目文档检索"
                      className="w-full rounded-lg border border-white/10 bg-black/50 px-2.5 py-1.5 text-[11px] text-white outline-none focus:border-ui-400/50 select-text"
                    />
                  </div>
                  <div>
                    <div className="mb-1 text-[10px] text-zinc-400">传输协议</div>
                    <select
                      value={mcpTransport}
                      onChange={(e) => setMcpTransport(e.target.value as 'http' | 'stdio')}
                      className="w-full rounded-lg border border-white/10 bg-black/60 px-2 py-1.5 text-[11px] text-white outline-none"
                    >
                      <option value="http" className="bg-[#16181e]">HTTP / SSE</option>
                      <option value="stdio" className="bg-[#16181e]">Stdio 本地进程</option>
                    </select>
                  </div>
                </div>

                {mcpTransport === 'http' ? (
                  <div className="space-y-2">
                    <div>
                      <div className="mb-1 text-[10px] text-zinc-400">MCP Endpoint URL</div>
                      <input
                        value={mcpUrl}
                        onChange={(e) => setMcpUrl(e.target.value)}
                        placeholder="https://example.com/mcp"
                        className="w-full rounded-lg border border-white/10 bg-black/50 px-2.5 py-1.5 font-mono text-[11px] text-white outline-none focus:border-ui-400/50 select-text"
                      />
                    </div>
                    <div>
                      <div className="mb-1 text-[10px] text-zinc-400">Authorization Token（可选）</div>
                      <input
                        type="password"
                        value={mcpAuthToken}
                        onChange={(e) => setMcpAuthToken(e.target.value)}
                        placeholder="留空或填写 Bearer Token"
                        className="w-full rounded-lg border border-white/10 bg-black/50 px-2.5 py-1.5 text-[11px] text-white outline-none focus:border-ui-400/50 select-text"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div>
                      <div className="mb-1 text-[10px] text-zinc-400">启动命令 Command</div>
                      <input
                        value={mcpCommand}
                        onChange={(e) => setMcpCommand(e.target.value)}
                        placeholder="npx / node / python / uvx"
                        className="w-full rounded-lg border border-white/10 bg-black/50 px-2.5 py-1.5 font-mono text-[11px] text-white outline-none focus:border-ui-400/50 select-text"
                      />
                    </div>
                    <div>
                      <div className="mb-1 text-[10px] text-zinc-400">命令行参数 Args（空格分隔）</div>
                      <input
                        value={mcpArgs}
                        onChange={(e) => setMcpArgs(e.target.value)}
                        placeholder="例如：server.js"
                        className="w-full rounded-lg border border-white/10 bg-black/50 px-2.5 py-1.5 font-mono text-[11px] text-white outline-none focus:border-ui-400/50 select-text"
                      />
                    </div>
                  </div>
                )}

                <div className="flex justify-end gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setMcpFormOpen(false)}
                    className="rounded-lg bg-white/[0.06] px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-white/[0.12]"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={mcpSaving}
                    onClick={handleSaveMcpServer}
                    className="flex items-center gap-1 rounded-lg bg-ui-400 px-3 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-ui-300 disabled:opacity-50"
                  >
                    {mcpSaving && <Loader2 className="h-3 w-3 animate-spin" />}
                    保存并连接
                  </button>
                </div>
              </div>
            )}

            {/* Configured MCP Servers List */}
            {mcpServers.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-3 py-3 text-center text-[11px] text-zinc-500">
                暂无外部服务
              </div>
            ) : (
              <div className="space-y-1.5">
                {mcpServers.map((srv) => {
                  const isBusy = mcpBusyId === srv.id;
                  const isExpanded = mcpExpandedId === srv.id;
                  return (
                    <div
                      key={srv.id}
                      className={`rounded-xl border p-2.5 transition-colors ${
                        srv.connected
                          ? 'border-ui-400/35 bg-ui-500/[0.07]'
                          : 'border-white/[0.08] bg-white/[0.025]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={srv.enabled}
                            disabled={isBusy}
                            onChange={() => handleToggleMcpEnabled(srv)}
                            className="accent-ui-400 shrink-0"
                            title="启用 / 停用该 MCP"
                          />
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              srv.connected ? 'bg-[var(--hig-accent)]' : srv.error ? 'bg-[var(--hig-warning)]' : 'bg-zinc-500'
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-[11.5px] font-medium text-zinc-100">{srv.name}</span>
                              <span className="shrink-0 rounded bg-white/10 px-1 py-0.2 text-[9px] uppercase text-zinc-400">
                                {srv.transport}
                              </span>
                            </div>
                            <div className="truncate font-mono text-[10px] text-zinc-500">
                              {srv.transport === 'http'
                                ? srv.url
                                : `${srv.command || ''} ${(srv.args || []).join(' ')}`.trim()}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleMcpConnect(srv)}
                            className={`rounded-lg px-2 py-1 text-[10.5px] font-medium transition-colors disabled:opacity-45 ${
                              srv.connected
                                ? 'bg-white/[0.08] text-zinc-200 hover:bg-rose-500/20 hover:text-rose-200'
                                : 'bg-ui-500/25 text-ui-200 hover:bg-ui-500/35'
                            }`}
                          >
                            {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : srv.connected ? '断开' : '连接'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDeleteMcpServer(srv)}
                            title="删除该 MCP 服务"
                            className="rounded-lg p-1 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-300"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      {srv.error && !srv.connected && (
                        <div className="mt-1.5 rounded-lg bg-rose-500/15 px-2 py-1 text-[10px] text-rose-200 break-words">
                          错误：{srv.error}
                        </div>
                      )}

                      {srv.connected && srv.tools.length > 0 && (
                        <div className="mt-2 border-t border-white/[0.06] pt-1.5">
                          <button
                            type="button"
                            onClick={() => setMcpExpandedId(isExpanded ? null : srv.id)}
                            className="flex w-full items-center justify-between text-[10.5px] text-ui-200/90 hover:text-ui-100"
                          >
                            <span>已发现 {srv.tools.length} 个可调用工具</span>
                            {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                          </button>
                          {isExpanded && (
                            <div className="mt-1.5 space-y-1">
                              {srv.tools.map((tool) => {
                                const tKey = `${srv.id}:${tool.name}`;
                                const tBusy = mcpTestBusyKey === tKey;
                                return (
                                  <div
                                    key={tool.name}
                                    className="rounded-lg border border-white/[0.06] bg-black/35 px-2 py-1.5"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="truncate font-mono text-[10.5px] font-medium text-ui-200">
                                        {tool.name}
                                      </span>
                                      <button
                                        type="button"
                                        disabled={tBusy}
                                        onClick={() => handleTestMcpTool(srv.id, tool.name)}
                                        className="flex shrink-0 items-center gap-0.5 rounded bg-white/10 px-1.5 py-0.5 text-[9.5px] text-zinc-200 hover:bg-ui-500/25 hover:text-ui-100"
                                      >
                                        {tBusy ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : <Play className="h-2.5 w-2.5" />}
                                        试调
                                      </button>
                                    </div>
                                    {tool.description && (
                                      <div className="mt-0.5 text-[10px] text-zinc-400">{tool.description}</div>
                                    )}
                                    {mcpTestOutput?.key === tKey && (
                                      <pre
                                        className={`mt-1.5 max-h-[110px] overflow-auto rounded bg-black/60 p-1.5 font-mono text-[9.5px] whitespace-pre-wrap select-text ${
                                          mcpTestOutput.ok ? 'text-ui-200' : 'text-rose-300'
                                        }`}
                                      >
                                        {mcpTestOutput.text}
                                      </pre>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            </div>
          </details>
          <details className="group rounded-2xl border border-white/10 bg-black/20">
            <summary className="flex cursor-pointer list-none items-center gap-2 p-3.5 font-medium text-zinc-100">
              <Terminal className="h-4 w-4 text-zinc-400"/>让其他应用连接 Hig 画布
              <ChevronDown className="ml-auto h-4 w-4 transition-transform group-open:rotate-180"/>
            </summary>
            <div className="space-y-2 px-3.5 pb-3.5 text-[11px] text-zinc-400">
              <p>将下方地址添加到可信的本机 MCP 客户端。默认可读取已保存节点和技能正文。</p>
              <label className="flex cursor-pointer items-center justify-between rounded-xl bg-white/5 p-3 text-sm text-zinc-100">
                允许本机 MCP 编辑当前画布
                <input type="checkbox" className="accent-ui-400" checked={mcpEditing} onChange={e=>useStudioStore.setState({mcpEditing:e.target.checked})}/>
              </label>
              <p>本机客户端可编辑节点和连线、读写项目记录与定稿。节点编辑可用 Ctrl+Z 撤销。切换画布、刷新或断开后自动关闭。Codex 离线归档无需此权限。</p>
              {endpoint&&!mcpError?<div className="flex items-center gap-2 rounded-lg bg-black/30 p-2">
                <code className="min-w-0 flex-1 select-text break-all text-zinc-200">{endpoint}</code>
                <button type="button" className="flex shrink-0 items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-white hover:bg-white/15" onClick={async()=>{
                  try {await navigator.clipboard.writeText(endpoint);pushToast('已复制画布 MCP 地址','success')}
                  catch {pushToast('复制失败，请手动选择地址复制','error')}
                }}><Copy className="h-3 w-3"/>复制</button>
              </div>:<button disabled={mcpLoading} onClick={refreshMcpServers}>{mcpLoading?'正在获取地址…':'重新获取地址'}</button>}
            </div>
          </details>
        </div>
      ) : (
        /* Main Chat View */
        <>
          {busy && activeTaskSessionId && activeTaskSessionId !== activeSession.id && (
            <div className="mx-3 mt-2 flex items-center justify-between gap-2 rounded-xl border border-ui-400/35 bg-ui-500/15 px-3 py-1.5 text-[11px] text-ui-100">
              <span className="flex items-center gap-1.5 truncate">
                <Loader2 className="h-3 w-3 shrink-0 animate-spin text-ui-300" />
                <span className="truncate">{streamStatus || '后台会话正在推演中…'}</span>
              </span>
              <button
                type="button"
                onClick={() => setActiveSessionId(activeTaskSessionId)}
                className="shrink-0 rounded-md bg-ui-500/30 px-2 py-0.5 text-[10.5px] font-medium text-white hover:bg-ui-500/45"
              >
                切回查看
              </button>
            </div>
          )}
          {(bridgeError || chatClient==='manual') && <div className="flex items-center justify-between gap-2 px-4 py-1 text-[11px] text-zinc-400">
            <button className="shrink-0 text-ui-300"  onClick={()=>setSubView('api')}>助手设置</button><span>{bridgeError?'重启画布后端以启用命令行助手':chatHint}</span>
            {chatClient==='manual'&&<button className="shrink-0 text-ui-300" onClick={()=>setPaste(!paste)}>{paste?'收起':'粘回回复'}</button>}
          </div>}
          {chatClient==='manual'&&paste&&<form className="px-4" onSubmit={e=>{
            e.preventDefault()
            const raw=String(new FormData(e.currentTarget).get('answer')||'').trim()
            if(!raw)return
            let reply=raw
            const actions:AgentTaskResult['actions']=[]
            try{
              const parsed=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1))
              if(typeof parsed.reply==='string')reply=parsed.reply
              for(const a of (Array.isArray(parsed.actions)?parsed.actions:[]).slice(0,30)){
                const p=a?.payload
                if(a?.type==='create_node'&&['image','video','text'].includes(p?.kind)&&typeof p.prompt==='string')
                  actions.push({type:'spawn_node',label:String(a.label||'创建节点'),payload:{nodeType:p.kind,title:String(p.title||'新节点'),prompt:p.prompt}})
              }
            }catch{}
            appendAssistantResultToSession(activeSession.id,'',{reply,actions,provider:'手动导入',usedFallback:false})
            setPaste(false)
          }}>
            <textarea name="answer" required placeholder="将外部助手的回复粘贴到这里" className="w-full rounded bg-[#282828] p-2 text-[length:var(--writing-size)] leading-[1.9]"/>
            <button className="text-xs text-ui-300">导入回复</button>
          </form>}
          <div className="agent-feed min-h-0 flex-1 overflow-y-auto px-4 py-3 text-[12.5px]">
            {messages.length === 0 ? (
              !storyboard ? <div className="agent-welcome">
                <div className="agent-orb" aria-hidden="true"/>
                <h3>让 创作Agent 辅助你的无限创意</h3>
                {([
                  [MessageSquarePlus,'帮我做一个10秒的创意视频','direct'],
                  [Workflow,'帮我做一个韦斯安德森风格创意短片','direct'],
                  [ImageIcon,'生成一个3D卡通的青蛙形象','auto'],
                  [ScrollText,'生成一个剧本，风格是校园青春疼痛文学，1分钟以内','original']
                ] as const).map(([Icon,label,mode])=>
                  <button key={label} disabled={busy} title={label} onClick={()=>prepareDraft(mode,label)}>
                    <Icon size={15}/><span className="truncate">{label}</span><ArrowRight size={15}/>
                  </button>)}
              </div> :
              <div className={storyboard?"flex min-h-full flex-col justify-end py-4":"flex h-full flex-col justify-center py-4"}>
                <div className="mb-7 flex flex-col items-center text-center">
                  <div className="agent-orb mb-4 h-14 w-14 shadow-[0_0_40px_rgba(56,189,248,0.38)]" />
                  <h3 className="text-[16px] font-semibold tracking-tight text-white">
                    让 创作Agent 辅助你的无限创意
                  </h3>
                  <p className="mt-1.5 text-[11px] text-zinc-500">
                    {canvasAware?'已开启画布感知 · '+nodes.length+' 个节点':'自由对话'}
                  </p>
                </div>

                <div className="space-y-1">
                  <p className="px-3 pb-1 text-[11px] text-zinc-400">选择后生成可编辑草稿，确认发送后才会开始对话。</p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSenseCanvasEntry}
                    className="group flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-[13px] text-zinc-300 transition-colors hover:bg-white/[0.05] hover:text-white disabled:opacity-40"
                  >
                    <span className="flex items-center gap-3">
                      <Network className="h-4 w-4 text-zinc-400 group-hover:text-ui-300" />
                      <span>分析当前画布</span>
                      {nodes.length > 0 && (
                        <span className="rounded-full bg-white/[0.06] px-1.5 py-0.2 text-[10px] text-zinc-400">
                          {nodes.length} 节点
                        </span>
                      )}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-zinc-600 transition-transform group-hover:translate-x-0.5 group-hover:text-zinc-300" />
                  </button>

                  <div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setShowPresetPicker((v) => !v)}
                      className="group flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-[13px] text-zinc-300 transition-colors hover:bg-white/[0.05] hover:text-white disabled:opacity-40"
                    >
                      <span className="flex items-center gap-3">
                        <ScrollText className="h-4 w-4 text-zinc-400 group-hover:text-ui-300" />
                        <span>创作原创剧本</span>
                      </span>
                      <ArrowRight
                        className={`h-3.5 w-3.5 text-zinc-600 transition-transform group-hover:text-zinc-300 ${
                          showPresetPicker ? 'rotate-90 text-ui-300' : 'group-hover:translate-x-0.5'
                        }`}
                      />
                    </button>
                    {showPresetPicker && (
                      <div className="mt-1 mb-1.5 grid grid-cols-2 gap-1.5 px-2">
                        {VIRAL_ORIGINAL_PRESETS.map((p) => (
                          <button
                            key={p.skillId}
                            type="button"
                            onClick={() => {
                              if(p.skillId!=='storyboard_cinema_h3' && promptSkills.some(sk=>sk.id===p.skillId)){
                                setAttachedSkillIds(prev=>prev.includes(p.skillId)?prev:[...prev,p.skillId])
                              }
                              prepareDraft('original',p.prompt)
                            }}
                            className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-2 text-left transition-colors hover:border-ui-400/45 hover:bg-ui-500/[0.12]"
                          >
                            <div className="text-[11.5px] font-medium text-zinc-100">{p.label}</div>
                            <div className="mt-0.5 text-[10px] text-zinc-500">{p.desc}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={busy || uploadingAttach}
                    onClick={() => storyUploadRef.current?.click()}
                    className="group flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-[13px] text-zinc-300 transition-colors hover:bg-white/[0.05] hover:text-white disabled:opacity-40"
                  >
                    <span className="flex items-center gap-3">
                      <Edit3 className="h-4 w-4 text-zinc-400 group-hover:text-ui-300" />
                      <span>上传文档改编</span>
                      <span className="text-[10px] text-zinc-500">.docx / .pdf / .xlsx / .txt</span>
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-zinc-600 transition-transform group-hover:translate-x-0.5 group-hover:text-zinc-300" />
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleBatchOptimizeEntry}
                    className="group flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-[13px] text-zinc-300 transition-colors hover:bg-white/[0.05] hover:text-white disabled:opacity-40"
                  >
                    <span className="flex items-center gap-3">
                      <Clapperboard className="h-4 w-4 text-zinc-400 group-hover:text-ui-300" />
                      <span>批量优化提示词</span>
                      {mediaTargets.length > 0 && (
                        <span className="rounded-full bg-ui-500/15 px-1.5 py-0.2 text-[10px] text-ui-200">
                          {mediaTargets.length} 镜头
                        </span>
                      )}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-zinc-600 transition-transform group-hover:translate-x-0.5 group-hover:text-zinc-300" />
                  </button>
                </div>
              </div>
            ) : (
              /* Conversation Feed */
              <div className="space-y-6">
                {messages.map((m) => {
                  const isThinkingOpen = !collapsedThinking[m.id];
                  return (
                    <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                      {m.role === 'assistant' && m.thinking && (
                        <div className="mb-1.5 w-[95%] overflow-hidden rounded-xl border border-ui-400/20 bg-ui-500/[0.07]">
                          <button
                            type="button"
                            onClick={() =>
                              setCollapsedThinking((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                            }
                            className="flex w-full items-center justify-between px-2.5 py-1.5 text-[11px] text-ui-200/90 hover:bg-ui-500/10"
                          >
                            <span className="flex items-center gap-1.5 font-medium">
                              <Brain className="h-3.5 w-3.5 text-ui-300" />
                              <span>导演思考过程</span>
                            </span>
                            {isThinkingOpen ? (
                              <ChevronDown className="h-3.5 w-3.5 text-ui-300/80" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 text-ui-300/80" />
                            )}
                          </button>
                          {isThinkingOpen && (
                            <div className="max-h-[160px] overflow-y-auto border-t border-ui-400/15 px-3 py-2 text-[11px] leading-relaxed text-ui-100/80 whitespace-pre-wrap select-text">
                              {m.thinking}
                            </div>
                          )}
                        </div>
                      )}

                      <div className={'min-w-0 select-text whitespace-pre-wrap [overflow-wrap:anywhere] text-[14px] leading-[1.85] text-zinc-100 '+(m.role==='user'?'max-w-[92%] rounded-2xl bg-[#232323] px-4 py-3':'w-full')}>
                        {m.role==='user' ? <>{m.skillNames?.map((name,i)=>
                          <span key={i} title={name} className="mr-1 inline-flex h-6 max-w-[138px] items-center gap-1 rounded-lg border border-white/20 px-1.5 align-middle text-[13px]">
                            <BookMarked className="h-3.5 w-3.5 shrink-0"/><span className="truncate">{name}</span>
                          </span>)}{m.text}</> : <ReplyText text={m.text}/>}
                        {m.text?.trim()&&<button type="button" title="摘录到当前项目的关键对话" className="mt-1 flex items-center gap-1 rounded px-1 py-1 text-[11px] text-neutral-400 hover:bg-white/10 hover:text-white"
                          onClick={()=>{
                            const s=useStudioStore.getState()
                            try{
                              useStudioStore.setState({production:addEntry(s.production,m.role==='user'?'user':'assistant',m.text)})
                              s.pushToast('已记录到「'+s.projectName+'」','success')
                            }catch(err){s.pushToast((err as Error).message,'error')}
                          }}><BookMarked size={12}/>记录到项目</button>}
                        {m.role === 'assistant' && m.provider && m.provider !== 'system' && (
                          <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                            <button type="button" title="复制回复" className="rounded p-1 hover:bg-white/10 hover:text-white" onClick={async()=>{
                              try { await navigator.clipboard.writeText(m.text); pushToast('已复制回复','success') }
                              catch { pushToast('复制失败，请检查剪贴板权限','error') }
                            }}><Copy className="h-3.5 w-3.5"/></button>
                            <span>{m.provider.replace(/ · 默认模型$/, '')}</span>
                            {m.usedFallback && (
                              <button
                                type="button"
                                onClick={() => setSubView('api')}
                                className="text-ui-300 underline decoration-ui-400/40 hover:text-ui-200"
                              >
                                选择对话助手 →
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Real Executable Canvas Action Cards */}
                      {m.actions && m.actions.length > 0 && (
                        <div className="mt-2 flex w-[95%] flex-col gap-1.5">
                          {m.actions.map((act, idx) => {
                            const isApplied = Boolean(m.appliedKeys?.[idx]);
                            const batchList =
                              act.type === 'batch_update_nodes' && Array.isArray(act.payload.updates)
                                ? (act.payload.updates as Array<{ nodeId: string; title?: string; reason?: string }>)
                                : [];
                            return (
                              <div
                                key={idx}
                                className="overflow-hidden rounded-xl border border-white/[0.09] bg-black/30"
                              >
                                {batchList.length > 0 && (
                                  <div className="max-h-[110px] divide-y divide-white/[0.05] overflow-y-auto px-3 py-1.5 text-[10.5px]">
                                    {batchList.map((u, ui) => (
                                      <div key={ui} className="flex items-center justify-between gap-2 py-1">
                                        <span className="truncate font-medium text-zinc-200">
                                          {u.title || u.nodeId}
                                        </span>
                                        {u.reason && (
                                          <span className="truncate text-[10px] text-zinc-400">{u.reason}</span>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                                <div className="flex items-center gap-1.5 p-1.5">
                                  <button
                                    type="button"
                                    onClick={() => executeAction(m.id, idx, act)}
                                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11.5px] font-medium transition-all ${
                                      isApplied
                                        ? 'border-ui-400/35 bg-ui-500/15 text-ui-200 hover:bg-ui-500/25'
                                        : act.type === 'batch_update_nodes' || act.type === 'update_node'
                                          ? 'border-ui-400/40 bg-gradient-to-r from-ui-500/20 to-ui-500/20 text-ui-100 hover:from-ui-500/30 hover:to-ui-500/30'
                                          : 'border-ui-400/40 bg-gradient-to-r from-ui-500/[0.22] to-ui-500/[0.22] text-ui-100 hover:from-ui-500/[0.32] hover:to-ui-500/[0.32]'
                                    }`}
                                  >
                                    {isApplied ? (
                                      <Check className="h-3.5 w-3.5" />
                                    ) : act.type === 'batch_update_nodes' ? (
                                      <Layers className="h-3.5 w-3.5" />
                                    ) : act.type === 'update_node' ? (
                                      <Edit3 className="h-3.5 w-3.5" />
                                    ) : act.type === 'connect_nodes' ? (
                                      <Link2 className="h-3.5 w-3.5" />
                                    ) : (
                                      <Wand2 className="h-3.5 w-3.5" />
                                    )}
                                    <span>{isApplied ? `已执行 · ${act.label}` : act.label}</span>
                                  </button>
                                  {isApplied && (
                                    <button
                                      type="button"
                                      onClick={() => undo()}
                                      title="撤销本次画布修改 (Ctrl+Z)"
                                      className="flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.06] px-2 py-1.5 text-[11px] text-zinc-200 hover:bg-white/[0.12]"
                                    >
                                      <Undo2 className="h-3 w-3" />
                                      撤销
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Live SSE Streaming Thinking Box */}
                {busy && (!activeTaskSessionId || activeTaskSessionId === activeSession.id) && (
                  <div role="status" className="flex items-center gap-2 py-1 text-xs text-zinc-400">
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin"/>
                    <span>{streamStatus || '正在生成回复…'}</span>
                    {streamChars>0 && <span>{streamChars} 字</span>}
                  </div>
                )}
                <div ref={msgEndRef} />
              </div>
            )}
          </div>

          {/* Bottom Composer Area (3 Mode Pills + Context Chips + @ Mention Popover + Multi-line Box) */}
          <div className="agent-compose relative px-3.5 pb-3 pt-1.5 space-y-2">
            {/* Floating @ Mention Popover */}
            {mentionOpen && (
              <div className="absolute left-3.5 right-3.5 bottom-[158px] z-50 overflow-hidden rounded-2xl border border-white/[0.12] bg-[#18181d]/[0.92] shadow-[0_20px_60px_rgba(0,0,0,0.85)] backdrop-blur-xl">
                <div className="flex items-center justify-between border-b border-white/[0.07] px-3 py-1.5 text-[10.5px] text-zinc-400">
                  <span>
                    @ 引用画布节点 / 本地工作流 / 资产 / Skill
                    {mentionQuery ? `（筛选：“${mentionQuery}”）` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMentionOpen(false)}
                    className="rounded p-0.5 text-zinc-500 hover:text-zinc-200"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
                <div className="max-h-[220px] overflow-y-auto p-1.5">
                  {mentionCandidates.length === 0 ? (
                    <div className="py-5 text-center text-[11px] text-zinc-500">
                      未匹配到节点、工作流或素材
                    </div>
                  ) : (
                    mentionCandidates.map((c, idx) => (
                      <button
                        key={c.key}
                        type="button"
                        onMouseEnter={() => setMentionCursor(idx)}
                        onClick={() => selectMentionCandidate(c)}
                        className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-[11.5px] transition-colors ${
                          idx === mentionCursor ? 'bg-ui-500/20 text-white' : 'text-zinc-300 hover:bg-white/[0.05]'
                        }`}
                      >
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-black/40">
                          {c.thumbUrl && c.mediaKind === 'image' ? (
                            <img src={c.thumbUrl} alt="" className="h-full w-full object-cover" />
                          ) : c.thumbUrl && c.mediaKind === 'video' ? (
                            <video src={c.thumbUrl} muted className="h-full w-full object-cover" />
                          ) : c.category === 'workflow' ? (
                            <Workflow className="h-3.5 w-3.5 text-ui-300" />
                          ) : c.category === 'skill' ? (
                            <Sparkles className="h-3.5 w-3.5 text-ui-300" />
                          ) : c.mediaKind === 'audio' ? (
                            <AudioLines className="h-3.5 w-3.5 text-ui-300" />
                          ) : c.mediaKind === 'video' ? (
                            <Film className="h-3.5 w-3.5 text-ui-300" />
                          ) : (
                            <ImageIcon className="h-3.5 w-3.5 text-zinc-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">{c.label}</div>
                          <div className="truncate text-[10px] text-zinc-500">{c.sub}</div>
                        </div>
                        <span className="shrink-0 rounded bg-white/[0.06] px-1.5 py-0.5 text-[9.5px] text-zinc-400">
                          {c.category === 'node'
                            ? '节点'
                            : c.category === 'workflow'
                              ? '工作流'
                              : c.category === 'asset'
                                ? '素材'
                                : 'Skill'}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* 3 Creative Mode Pills above Composer (Matches Reference Layout!) */}
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'original', label: '剧本原创', icon: ScrollText },
                  { id: 'adapt', label: '剧本改编', icon: Edit3 },
                  { id: 'direct', label: '导演执导', icon: Clapperboard },
                ] as const
              ).map((m) => {
                const Icon = m.icon;
                const active = activeMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={active} onClick={() => setCreativeMode(m.id)}
                    className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                      active
                        ? 'border-ui-400/50 bg-ui-500/[0.18] text-ui-100'
                        : 'border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:border-white/[0.18] hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>

            <div onClick={e=>{if(e.target===e.currentTarget)confirmImage()}} className="agent-input rounded-2xl border border-white/[0.1] bg-[#19191d]/90 p-2.5 transition-colors focus-within:border-white/[0.22]">
              <div className="agent-writing flex flex-wrap items-start gap-1" onClick={e=>{
                if((e.target as Element).closest('span.agent-ref'))textareaRef.current?.focus()
                else if(e.target===e.currentTarget||e.target===textareaRef.current)confirmImage()
              }}>
                {attachedNodes.map(n=><span key={'node:'+n.id} className="agent-ref" title={n.title}>
                  {n.kind==='image'&&n.mediaUrl?<img src={previewUrl(n.mediaUrl,true)||n.mediaUrl} alt=""/>:<Workflow/>}
                  <span>{n.title}</span>
                </span>)}
                {attachedWorkflows.map((wf:CustomWorkflowItem)=><span key={'wf:'+wf.id} className="agent-ref" title={wf.label}>
                  <Workflow/><span>{wf.label}</span>
                </span>)}
                {agentAttachedAssets.map(a=><span key={'asset:'+a.id} className="agent-ref" title={a.name}>
                  {a.type==='image'?<img loading="lazy" decoding="async" src={previewUrl(a.url)||a.url} alt=""/>:a.type==='video'?<video src={a.url} muted preload="metadata"/>:<FileText/>}
                  <span>{a.name}</span>
                </span>)}
                {attachedDocs.map(d=><span key={'doc:'+d.id} className="agent-ref" title={d.filename}>
                  <FileText/><span>{d.filename}</span>
                </span>)}
                {attachedSkillIds.map(id=>{
                  const name=attachedMentionSkills.find(x=>x.id===id)?.name||id
                  return <span key={id} title={name} className="agent-ref"><BookMarked/><span>{name}</span></span>
                })}
                {preview&&<button type="button" className="agent-ref" data-pending-image=""
                  title={'点击输入区引用 '+preview.title} onClick={confirmImage}>
                  <img src={previewUrl(preview.mediaUrl!,true)||preview.mediaUrl} alt=""/><span>{preview.title}</span>
                </button>}
              <textarea
                ref={textareaRef}
                rows={3}
                value={input}
                onChange={(e) => handleInputChange(e.target.value, e.target.selectionStart)}
                onKeyDown={(e) => {
                  if(preview&&e.key==='Escape'&&!e.nativeEvent.isComposing){e.stopPropagation();ignore(preview.id);return}
                  if(e.nativeEvent.isComposing||e.nativeEvent.keyCode===229)return
                  const back=e.key==='Backspace'&&e.currentTarget.selectionEnd===0
                  const emptyEnter=e.key==='Enter'&&!e.shiftKey&&!input&&!mentionOpen
                  if(back||emptyEnter){
                    // Remove the rightmost inline reference before touching the canvas.
                    const skill=attachedSkillIds[attachedSkillIds.length-1]
                    const doc=attachedDocs[attachedDocs.length-1]
                    const asset=agentAttachedAssets[agentAttachedAssets.length-1]
                    const flow=attachedWorkflows[attachedWorkflows.length-1]
                    const node=attachedNodes[attachedNodes.length-1]
                    if(preview||skill||doc||asset||flow||node){
                      e.preventDefault()
                      e.stopPropagation()
                      if(e.repeat)return
                      if(preview)ignore(preview.id)
                      else if(skill)setAttachedSkillIds(v=>v.slice(0,-1))
                      else if(doc)setAttachedDocs(v=>v.slice(0,-1))
                      else if(asset)removeAttachedAsset(asset.id)
                      else if(flow)setAttachedWorkflowIds(v=>v.filter(id=>id!==flow.id))
                      else if(node){ignore(node.id);toggleAttachedNodeForAgent(node.id)}
                      return
                    }
                  }
                  if (mentionOpen && mentionCandidates.length > 0) {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setMentionCursor((c) => (c + 1) % mentionCandidates.length);
                      return;
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setMentionCursor((c) => (c - 1 + mentionCandidates.length) % mentionCandidates.length);
                      return;
                    }
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      selectMentionCandidate(mentionCandidates[mentionCursor]);
                      return;
                    }
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setMentionOpen(false);
                      return;
                    }
                  }
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send();
                  }
                }}
                placeholder={preview||attachedNodes.length||attachedDocs.length||agentAttachedAssets.length||attachedWorkflows.length||attachedSkillIds.length?"":"开始你的创作，或者 @ 引用工作流/节点/资源"}
                className="min-w-[72px] flex-1 basis-20 resize-none bg-transparent px-1 text-[12.5px] leading-6 text-zinc-100 placeholder-zinc-500 outline-none select-text"
              />

              </div>
              {/* Bottom Tool Row: + | ⬡ | ImageCapture | ✋ PickMode     [↑ / ■] */}
              <div className="mt-1.5 flex items-center justify-between">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={uploadingAttach}
                    onClick={() => universalUploadRef.current?.click()}
                    title="上传参考图片、音频或剧本文档 (.docx / .pdf / .xlsx / .txt)"
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
                  >
                    {uploadingAttach ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-4 w-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMentionStartIdx(null);
                      setMentionQuery('');
                      setMentionOpen((v) => !v);
                    }}
                    aria-expanded={mentionOpen}
                    title="引用画布节点 / 本地自定义工作流 / 资产 / Skill (也可直接输入 @)"
                    className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                      mentionOpen
                        ? 'bg-ui-500/[0.22] text-ui-200'
                        : 'text-zinc-400 hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    <span className="relative"><Box className="h-4 w-4"/><Sparkles className="absolute -bottom-0.5 -right-1 h-2 w-2 fill-ui-300 text-ui-300"/></span>
                  </button>
                  <button
                    type="button"
                    onClick={()=>{setMentionOpen(false);showLibrary(true);void refreshPromptSkills(60_000)}}
                    title="技能" aria-label="技能" aria-expanded={library}
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/10 hover:text-white">
                    <BookMarked className="h-4 w-4"/>
                  </button>
                  <div className="relative" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))showHand(false)}}>
                    <button type="button" aria-expanded={handMenu} aria-pressed={agentPickMode || adviceOnly} data-live-mode={agentPickMode} onClick={()=>showHand(!handMenu)} title={adviceOnly?'仅文字建议':'手动生成'}
                      className={'flex h-7 w-7 items-center justify-center rounded-lg hover:bg-white/10 '+(agentPickMode?'text-ui-300':'text-zinc-300')}>
                      {adviceOnly?<MessageSquarePlus className="h-4 w-4"/>:<Hand className="h-4 w-4"/>}
                    </button>
                    {handMenu&&<div className="absolute bottom-full left-0 z-50 mb-2 w-44 rounded-xl border border-white/10 bg-[#252525] p-1.5 text-xs text-white shadow-xl">
                      {['手动生成','仅文字建议'].map((name,i)=><button key={name} type="button" aria-pressed={adviceOnly===!!i}
                        className="flex w-full items-center justify-between rounded-lg p-2 hover:bg-white/10" onClick={()=>{
                          setAdviceOnly(!!i);localStorage.setItem('hig.adviceOnly',String(!!i));showHand(false)
                        }}>{name}{adviceOnly===!!i&&<Check size={14} className="text-ui-300"/>}</button>)}
                      <div className="my-1 border-t border-white/10"/>
                      <button className="w-full rounded-lg p-2 text-left hover:bg-white/10" onClick={()=>{showHand(false);handleCaptureSelectedNodes()}}>引用{selectedNodeIds.length?'选中节点':'画布素材'}</button>
                      <button className="w-full rounded-lg p-2 text-left hover:bg-white/10" onClick={()=>{showHand(false);setAgentPickMode(!agentPickMode)}}>{agentPickMode?'结束点选':'从画布点选'}</button>
                    </div>}
                  </div>
                </div>
                <div className="ml-auto mr-2 flex min-w-0 max-w-[55%] pl-1">{picker()}</div>
                {busy ? (
                  <button
                    type="button"
                    onClick={handleStopStream}
                    title="停止本次 Agent 生成"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-100 text-black hover:bg-white transition-colors"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    <span className="sr-only">停止</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!input.trim()||uploadingAttach}
                    onClick={() => send()}
                    title="发送 (Enter 发送，Shift+Enter 换行)"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-200 text-zinc-950 transition-colors hover:bg-white disabled:bg-white/[0.12] disabled:text-zinc-500"
                  >
                    <ArrowUp className="h-4 w-4 stroke-[2.2]" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
