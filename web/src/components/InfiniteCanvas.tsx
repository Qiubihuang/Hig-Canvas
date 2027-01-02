import {exactGroup,groupBox,groupDragIds} from '../groupLayout'
import {NODE_DEFAULTS} from '../data/presets'
import {NodeFocusRing,WireCurve,WireHighlight,makeBezier} from './WireCurve'
import {cloudMime,dropCloudAssets} from './CloudAssets'
import {materialCard,materialInfo,materialMime} from '../data/material'
import {mediaSize,sourceSize,imageResolution,videoResolution} from '../videoSize'
import {alignCards} from '../geometry'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {createPortal} from 'react-dom'
import { Plus, Scissors } from 'lucide-react';
import { useStudioStore } from '../store/studioStore';
import type { CanvasNode, CanvasEdge, NodeKind } from '../types/canvas';
import { EmptyCanvasGuide } from './EmptyCanvasGuide';
import { AddNodeMenu } from './AddNodeMenu';
import { AddContextMenu } from './AddContextMenu';
import { BottomToolbar } from './BottomToolbar';
import { LeftSidebar } from './LeftSidebar';
import {useFilm} from './production/layout'
import { MultiSelectToolbar } from './MultiSelectToolbar';
const BottomEditorDock = React.lazy(() => import('./BottomEditorDock').then(({ BottomEditorDock }) => ({ default: BottomEditorDock })));
import { NodeCard, NodeSymbol } from './NodeCard';
import { ImageActions } from './ImageActions'
import { NodeFloatingConsole } from './NodeFloatingConsole';
const AgentDrawer = React.lazy(() => import('./AgentDrawer').then(({ AgentDrawer }) => ({ default: AgentDrawer })));
const AssetHistoryModal = React.lazy(() => import('./AssetHistoryModal').then(({ AssetHistoryModal }) => ({ default: AssetHistoryModal })));
const HardwareWorkflowModal = React.lazy(() => import('./HardwareWorkflowModal').then(({ HardwareWorkflowModal }) => ({ default: HardwareWorkflowModal })));
const RenderQueueDrawer = React.lazy(() => import('./RenderQueueDrawer').then(({ RenderQueueDrawer }) => ({ default: RenderQueueDrawer })));
const VideoToolsModal = React.lazy(() => import('./VideoToolsModal').then(({ VideoToolsModal }) => ({ default: VideoToolsModal })));
import {CompareModal,CompareBoundary} from './CompareModal'
const ImageLightboxModal = React.lazy(() => import('./ImageLightboxModal').then(({ ImageLightboxModal }) => ({ default: ImageLightboxModal })));
import { CanvasMinimap } from './CanvasMinimap';
const ScriptPanel = React.lazy(() => import('./panels/ScriptPanel').then(({ ScriptPanel }) => ({ default: ScriptPanel })));
const EditorPanel = React.lazy(() => import('./panels/EditorPanel').then(({ EditorPanel }) => ({ default: EditorPanel })));
const AudioPanel = React.lazy(() => import('./panels/AudioPanel').then(({ AudioPanel }) => ({ default: AudioPanel })));
const SkillPanel = React.lazy(() => import('./panels/SkillPanel').then(({ SkillPanel }) => ({ default: SkillPanel })));
import { api } from '../services/api';

interface AddMenuState {
  screenX: number;
  screenY: number;
  worldX: number;
  worldY: number;
}

interface ContextMenuState {
  inputs?:CanvasNode[]
  screenX: number;
  screenY: number;
  anchorNode: CanvasNode;
  direction: 'upstream' | 'downstream';
}

interface DragWireState {
  downX:number;downY:number;
  anchorNode: CanvasNode;
  side: 'left' | 'right';
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  moved: boolean;
}

// Keep node contents local. Only a reference to this copy goes to the OS clipboard.
let copied: {token:string;nodes:CanvasNode[];edges:CanvasEdge[];lastX?:number;lastY?:number;repeat:number}|undefined

// Stable identity for memoized cards, always dispatch to the latest committed viewport.
function useCanvasEvent<A extends unknown[]>(handler:(...args:A)=>void) {
  const latest=useRef(handler)
  React.useLayoutEffect(()=>{latest.current=handler},[handler])
  return useCallback((...args:A)=>latest.current(...args),[])
}
const Sidebar=React.memo(LeftSidebar)
const Assistant=React.memo(AgentDrawer)
const Minimap=React.memo(function Minimap(){
  const open=useStudioStore(s=>s.minimapOpen)
  return open?<CanvasMinimap/>:null
})

// Delay module loading until first use; retain drafts when the user closes a panel.
function useOpened(open:boolean){
  const [opened,setOpened]=useState(open)
  useEffect(()=>{if(open)setOpened(true)},[open])
  return opened||open
}
const Dialogs=React.memo(function Dialogs(){
  const assets=useOpened(useStudioStore(s=>s.assetModalOpen))
  const hardware=useOpened(useStudioStore(s=>s.hardwareModalOpen))
  const video=useOpened(useStudioStore(s=>s.videoToolsModal.open))
  const compare=useStudioStore(s=>s.compareModal)
  const preview=useOpened(useStudioStore(s=>!!s.imagePreviewModal))
  return <>
    <React.Suspense fallback={null}><RenderQueueDrawer/></React.Suspense>
    {compare&&createPortal(<CompareBoundary><CompareModal/></CompareBoundary>,document.body)}
    <React.Suspense fallback={null}>
      {assets&&<AssetHistoryModal/>}
      {hardware&&<HardwareWorkflowModal/>}
      {video&&<VideoToolsModal/>}
      {preview&&<ImageLightboxModal/>}
    </React.Suspense>
  </>
})

export const InfiniteCanvas: React.FC<{suspended?:boolean}> = ({suspended}) => {
  const nodes = useStudioStore((s) => s.nodes);
  const edges = useStudioStore((s) => s.edges);
  const groups = useStudioStore((s) => s.groups);
  const selectedNodeIds = useStudioStore((s) => s.selectedNodeIds);
  const selectedEdgeId = useStudioStore((s) => s.selectedEdgeId);
  const panX = useStudioStore((s) => s.panX);
  const panY = useStudioStore((s) => s.panY);
  const zoom = useStudioStore((s) => s.zoom);
  const toolMode = useStudioStore((s) => s.toolMode);
  const expandedPanelNodeId = useStudioStore((s) => s.expandedPanelNodeId);
  const storyboardOpen=useStudioStore(s=>s.storyboardOpen)
  const managed=useFilm(s=>s.enabled)
  const reviewing=useFilm(s=>s.enabled&&s.mode!=='canvas')
  const locatedNode=useFilm(s=>s.enabled?s.locatedNode:undefined)
  const agentPickMode = useStudioStore((s) => s.agentPickMode);
  const setAgentPickMode = useStudioStore((s) => s.setAgentPickMode);
  const toggleAttachedNodeForAgent = useStudioStore((s) => s.toggleAttachedNodeForAgent);
  const toasts = useStudioStore((s) => s.toasts);
  const projectName = useStudioStore((s) => s.projectName);

  const setViewport = useStudioStore((s) => s.setViewport);
  const setZoom = useStudioStore((s) => s.setZoom);
  const fitView = useStudioStore((s) => s.fitView);
  const setToolMode = useStudioStore((s) => s.setToolMode);
  const addNode = useStudioStore((s) => s.addNode);
  const moveNodes = useStudioStore((s) => s.moveNodes);
  const selectNodes = useStudioStore((s) => s.selectNodes);
  const selectEdge = useStudioStore((s) => s.selectEdge);
  const addEdge = useStudioStore((s) => s.addEdge);
  const deleteSelected = useStudioStore((s) => s.deleteSelected);
  const duplicateNodes = useStudioStore((s) => s.duplicateNodes);
  const groupSelected = useStudioStore((s) => s.groupSelected);
  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);
  const saveToServer = useStudioStore((s) => s.saveToServer);
  const pushHistory = useStudioStore((s) => s.pushHistory);
  const toggleMinimap = useStudioStore((s) => s.toggleMinimap);
  const setExpandedPanelNode = useStudioStore((s) => s.setExpandedPanelNode);
  const openAssetModal = useStudioStore((s) => s.openAssetModal);
  const pushToast = useStudioStore((s) => s.pushToast);
  const refreshAssets = useStudioStore((s) => s.refreshAssets);
  const refreshPromptSkills = useStudioStore((s) => s.refreshPromptSkills);

  const canvasRef = useRef<HTMLDivElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const pendingUploadPos = useRef<{ x: number; y: number }>({ x: 240, y: 180 });

  const [editingGroup,editGroup]=useState<string|null>(null)
  const [addMenu, setAddMenu] = useState<AddMenuState | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [dragWire, setDragWire] = useState<DragWireState | null>(null);
  const [connectStartNodeId, setConnectStartNodeId] = useState<string | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);

  // Panning / dragging / marquee refs
  const panDrag = useRef<{ active: boolean; sx: number; sy: number; ox: number; oy: number }>({
    active: false, sx: 0, sy: 0, ox: 0, oy: 0,
  });
  const nodeDrag = useRef<{ active: boolean; ids: string[]; lx: number; ly: number; copy?:boolean; pushed: boolean }>({
    active: false, ids: [], lx: 0, ly: 0, pushed: false,
  });
  const suppressPortClickRef = useRef(false);
  const [marquee, setMarquee] = useState<null | { x1: number; y1: number; x2: number; y2: number }>(null);

  const screenToWorld = useCallback(
    (sx: number, sy: number) => ({
      x: (sx - panX) / zoom,
      y: (sy - panY) / zoom,
    }),
    [panX, panY, zoom]
  );

  // Dedicated Fullscreen Video Cinema Shortcuts (capture phase so Space never double-toggles or triggers canvas pan!)
  useEffect(() => {
    const getFullscreenVideo = (): HTMLVideoElement | null => {
      const fsEl =
        document.fullscreenElement ||
        (document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement ||
        null;
      if (!fsEl) return null;
      if (fsEl instanceof HTMLVideoElement) return fsEl;
      return fsEl.querySelector('video');
    };

    const onFullscreenKeyDown = (e: KeyboardEvent) => {
      const video = getFullscreenVideo();
      if (!video) return;
      // Leave Escape to browser so native fullscreen exit always works immediately
      if (e.key === 'Escape') return;

      const keyLow = e.key.toLowerCase();
      if (e.code === 'Space' || keyLow === 'k') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (video.paused) {
          video.play().catch(() => {});
        } else {
          video.pause();
        }
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopImmediatePropagation();
        const step = e.shiftKey ? 5 : 2;
        video.currentTime = Math.max(0, video.currentTime - step);
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopImmediatePropagation();
        const step = e.shiftKey ? 5 : 2;
        const dur = Number.isFinite(video.duration) ? video.duration : video.currentTime + step;
        video.currentTime = Math.min(dur, video.currentTime + step);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopImmediatePropagation();
        video.muted = false;
        video.volume = Math.min(1, Number((video.volume + 0.1).toFixed(2)));
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopImmediatePropagation();
        video.volume = Math.max(0, Number((video.volume - 0.1).toFixed(2)));
        return;
      }
      if (keyLow === 'm') {
        e.preventDefault();
        e.stopImmediatePropagation();
        video.muted = !video.muted;
        return;
      }
      if (keyLow === 'f') {
        e.preventDefault();
        e.stopImmediatePropagation();
        document.exitFullscreen?.().catch(() => {});
        return;
      }
      if ((e.key === ',' || e.key === '.') && video.paused) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const frame = 1 / 24;
        const dur = Number.isFinite(video.duration) ? video.duration : Infinity;
        video.currentTime = Math.max(0, Math.min(dur, video.currentTime + (e.key === '.' ? frame : -frame)));
      }
    };

    window.addEventListener('keydown', onFullscreenKeyDown, true);
    return () => window.removeEventListener('keydown', onFullscreenKeyDown, true);
  }, []);

  // Global keyboard shortcuts (Ctrl+G group, Delete, V/C tool modes, Space pan)
  useEffect(() => {
    const isEditing = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      return ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable;
    };


    const pointer={x:window.innerWidth/2,y:window.innerHeight/2}
    const track=(e:MouseEvent)=>{pointer.x=e.clientX;pointer.y=e.clientY}
    function canvasClipboard(e:ClipboardEvent){
      if(suspended||reviewing||e.defaultPrevented||!e.clipboardData||isEditing(e.target)||document.fullscreenElement||
         document.querySelector('dialog[open],.fixed.inset-0:not(.pointer-events-none):not(dialog)'))return
      const st=useStudioStore.getState()
      if(e.type==='copy'){
        if(!st.selectedNodeIds.length||window.getSelection()?.toString())return
        const ids=new Set(st.selectedNodeIds)
        const nodes=st.nodes.filter(n=>ids.has(n.id))
        if(!nodes.length)return
        const edges=st.edges.filter(e=>ids.has(e.sourceId)&&ids.has(e.targetId))
        const token='HiggCanvas:'+crypto.randomUUID()
        copied={token,...structuredClone({nodes,edges}),repeat:0}
        e.clipboardData.setData('application/x-higg-canvas',token)
        e.clipboardData.setData('text/plain',nodes.map(n=>n.prompt || n.text || n.title || n.kind).join('\n'))
        e.preventDefault()
      }else{
        if(!copied||e.clipboardData.getData('application/x-higg-canvas')!==copied.token){
          const images=Array.from(e.clipboardData.files).filter(file=>file.type.startsWith('image/'))
          if(!images.length){
            for(const item of Array.from(e.clipboardData.items)){
              if(item.kind!=='file'||!item.type.startsWith('image/'))continue
              const file=item.getAsFile()
              if(file)images.push(file)
            }
          }
          if(!images.length)return
          e.preventDefault()
          pasteImages(images,pointer.x,pointer.y)
          return
        }
        e.preventDefault()
        const x=(pointer.x-st.panX)/st.zoom,y=(pointer.y-st.panY)/st.zoom
        copied.repeat=copied.lastX===x&&copied.lastY===y?copied.repeat+1:0
        copied.lastX=x;copied.lastY=y
        const ns=copied.nodes
        const cx=(Math.min(...ns.map(n=>n.x))+Math.max(...ns.map(n=>n.x+n.width)))/2
        const cy=(Math.min(...ns.map(n=>n.y))+Math.max(...ns.map(n=>n.y+n.height)))/2+24
        const step=32*copied.repeat/st.zoom
        st.duplicateNodes(ns.map(n=>n.id),{source:copied,offset:{x:x-cx+step,y:y-cy+step}})
      }
    }
    window.addEventListener('mousemove',track)
    window.addEventListener('copy',canvasClipboard)
    window.addEventListener('paste',canvasClipboard)
    return ()=>{
      window.removeEventListener('mousemove',track)
      window.removeEventListener('copy',canvasClipboard)
      window.removeEventListener('paste',canvasClipboard)
    }
  },[suspended,reviewing])

  useEffect(()=>{
    const isEditing = (el: EventTarget|null) => el instanceof HTMLElement && (['INPUT','TEXTAREA','SELECT'].includes(el.tagName)||el.isContentEditable)
    const onKeyDown = (e: KeyboardEvent) => {
      // Never trigger canvas shortcuts (Delete, Space pan, M minimap, etc.) while watching a fullscreen video!
      if (document.fullscreenElement || e.defaultPrevented || e.isComposing) return;
      const layout=useFilm.getState()
      if(layout.enabled&&layout.mode!=='canvas'&&!((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'))return
      // A closed native dialog stays mounted and has no layout box.
      const overlays = Array.from(document.querySelectorAll<HTMLElement>(
        'dialog[open], .fixed.inset-0:not(.pointer-events-none):not(dialog)'
      )).filter(el => el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible');
      if (overlays.length) {
        if(e.key==='Escape'&&expandedPanelNodeId&&overlays.length===1&&overlays[0].matches('.node-panel-mask:not(.script-mask)')){
          e.preventDefault()
          setExpandedPanelNode(null)
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') e.preventDefault();
        return;
      }
      if (e.code === 'Space' && !isEditing(e.target)) {
        setSpaceDown(true);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveToServer().catch(() => {});
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        if(e.shiftKey)useStudioStore.getState().ungroupSelected();else groupSelected();
        return;
      }
      if (isEditing(e.target)) return;
      if(e.key==='Escape'){setDragWire(null);setContextMenu(null)}
      if (e.key === 'Escape' && expandedPanelNodeId) {
        e.preventDefault();
        setExpandedPanelNode(null);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        selectNodes(nodes.map((n) => n.id));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && selectedNodeIds.length > 0) {
        e.preventDefault();
        duplicateNodes(selectedNodeIds);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+' || e.key === '-')) {
        // Intercept browser-level page zoom so Ctrl+ / Ctrl- zooms the canvas instead of shrinking the desktop UI chrome!
        e.preventDefault();
        const curZoom = useStudioStore.getState().zoom;
        const factor = e.key === '-' ? 0.85 : 1.18;
        setZoom(curZoom * factor, window.innerWidth / 2, window.innerHeight / 2);
        return;
      }
      if ((e.ctrlKey||e.metaKey)&&e.key==='0') {
        e.preventDefault()
        fitView(canvasRef.current?.clientWidth||window.innerWidth,window.innerHeight)
        return
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteSelected();
      } else if (!e.ctrlKey&&!e.metaKey&&e.key.toLowerCase() === 'v') {
        setToolMode('select');
      } else if (!e.ctrlKey&&!e.metaKey&&e.key.toLowerCase()==='h') {
        setToolMode('hand');
      } else if (!e.ctrlKey&&!e.metaKey&&e.key.toLowerCase() === 'c') {
        setToolMode('connect');
      } else if (e.key.toLowerCase() === 'm') {
        toggleMinimap();
      } else if (e.altKey&&e.shiftKey&&e.code==='KeyF') {
        e.preventDefault()
        window.dispatchEvent(new Event('canvas-tidy'))
      } else if (e.key.toLowerCase() === 'f' && selectedNodeIds.length === 1) {
        const vid = document.querySelector<HTMLVideoElement>(
          `video[data-canvas-video="true"][data-node-id="${selectedNodeIds[0]}"]`
        );
        if (vid) {
          e.preventDefault();
          vid.controls = true;
          vid.requestFullscreen?.().catch(() => {
            vid.controls = false;
          });
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceDown(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [deleteSelected, duplicateNodes, expandedPanelNodeId, groupSelected, nodes, redo, saveToServer, selectNodes, selectedNodeIds, setExpandedPanelNode, setToolMode, setZoom, toggleMinimap, undo]);

  // Store-backed fields share history across inline and expanded editors.
  // Drafts (chat, searches, unsaved changes) keep the browser's own undo stack.
  useEffect(()=>{
    function historyKey(e:KeyboardEvent){
      if(e.defaultPrevented||e.isComposing||e.altKey||!(e.ctrlKey||e.metaKey)||document.fullscreenElement)return
      const key=e.key.toLowerCase()
      if(key!=='z'&&key!=='y')return
      const target=e.target
      if(!(target instanceof HTMLElement))return
      const scope=target.closest<HTMLElement>('[data-history-node]')??
        (target===document.body?document.querySelector<HTMLElement>('.node-panel-mask[data-history-node],[data-open-editor][data-history-node]'):null)
      const id=scope?.dataset.historyNode
      if(!id)return
      if(target.closest('input:not([type=range]):not([type=checkbox]),textarea,select')&&!target.closest('textarea[data-history-node],dialog[data-history-node]'))return
      const s=useStudioStore.getState()
      const forward=key==='y'||e.shiftKey
      const step=forward?s.historyFuture[0]:s.historyPast[s.historyPast.length-1]
      // Never undo another node (or the node's creation) while typing.
      e.preventDefault()
      e.stopPropagation()
      if(step?.edit?.id!==id)return
      const old=target instanceof HTMLTextAreaElement?target.value:null
      if(forward)s.redo()
      else s.undo()
      if(old!==null&&target instanceof HTMLTextAreaElement)requestAnimationFrame(()=>{
        if(document.activeElement!==target||target.value===old)return
        const value=target.value
        let n=0
        while(n<Math.min(old.length,value.length)&&old[old.length-1-n]===value[value.length-1-n])n++
        target.setSelectionRange(value.length-n,value.length-n)
      })
    }
    window.addEventListener('keydown',historyKey,true)
    return ()=>window.removeEventListener('keydown',historyKey,true)
  },[])

  // Global guard: NEVER let Ctrl/Cmd+Wheel trigger browser-level page zoom in desktop app mode (keeps UI chrome crisp at 100%)
  useEffect(() => {
    const preventBrowserZoom = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
      }
    };
    window.addEventListener('wheel', preventBrowserZoom, { passive: false });
    return () => window.removeEventListener('wheel', preventBrowserZoom);
  }, []);

  // Wheel scrolls the viewport. Modified wheel zooms around the pointer.
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onNativeWheel = (e: WheelEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      const zoomGesture = e.ctrlKey || e.metaKey;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1;
      // Pinch and modified wheel belong to the world, even over focused or scrollable nodes.
      // Floating editors, drawers and dialogs live outside the world.
      if (zoomGesture) {
        if (target !== el && !target?.closest('[data-canvas-world]')) return;
        e.preventDefault();
        if (panDrag.current.active || nodeDrag.current.active || !e.deltaY) return;
        const delta = Math.max(-300, Math.min(300, e.deltaY * unit));
        setZoom(useStudioStore.getState().zoom * Math.exp(-delta / 1000), e.clientX, e.clientY);
        return;
      }
      if (
        target?.closest(
          '[data-studio-editor], [data-sidebar-drawer], [data-asset-menu], [data-hotkeys-popover], [data-console-pop], [data-prompt-editor], .fixed.inset-0, textarea, select'
        )
      ) {
        return;
      }
      // Also skip if hovering a scrollable overlay drawer (e.g. RenderQueueDrawer, AgentDrawer)
      let cur: Element | null = target;
      while (cur && cur !== el) {
        const style = window.getComputedStyle(cur);
        if (
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          cur.scrollHeight > cur.clientHeight + 2
        ) {
          return;
        }
        cur = cur.parentElement;
      }
      e.preventDefault();
      if (panDrag.current.active || nodeDrag.current.active) return;
      const {panX,panY,zoom,setViewport} = useStudioStore.getState();
      setViewport(panX - e.deltaX * unit, panY - e.deltaY * unit, zoom);
    };
    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', onNativeWheel);
  }, [setZoom]);

  const [guides,setGuides]=useState<{x?:number;y?:number}>({})
  const motion=useRef({frame:0,rx:0,ry:0,bypass:false,dx:0,dy:0,ids:[] as string[],pan:null as [number,number,number]|null});
  const flushMotion=()=>{
    const m=motion.current;
    cancelAnimationFrame(m.frame);m.frame=0;
    if(m.pan)useStudioStore.getState().setViewport(...m.pan);
    if(m.dx||m.dy){
      const state=useStudioStore.getState()
      const dx=m.dx-m.rx,dy=m.dy-m.ry
      const snap=state.snapToGrid&&!m.bypass?alignCards(state.nodes,m.ids,folded,dx,dy,state.zoom):{}
      m.rx=snap.ox??0;m.ry=snap.oy??0
      setGuides(prev=>prev.x===snap.x&&prev.y===snap.y?prev:snap)
      state.moveNodes(m.ids,dx+m.rx,dy+m.ry)
    }
    m.dx=m.dy=0;m.pan=null;
  };
  const scheduleMotion=()=>{
    if(!motion.current.frame)motion.current.frame=requestAnimationFrame(flushMotion);
    document.body.classList.add('studio-moving');
  };
  const finishMotion=()=>{flushMotion();motion.current.rx=motion.current.ry=0;setGuides(v=>v.x!=null||v.y!=null?{}:v);document.body.classList.remove('studio-moving','canvas-panning')};
  useEffect(()=>()=>{cancelAnimationFrame(motion.current.frame);document.body.classList.remove('studio-moving','canvas-panning')},[]);
  // Mouse-up over another overlay or outside the window may never reach the canvas.
  useEffect(() => {
    const reset = () => {
      nodeDrag.current.active = false;
      finishMotion();panDrag.current.active = false;
      setDragWire(null);
      setMarquee(null);
      setSpaceDown(false);
    };
    const release = (e: MouseEvent) => {
      if (!(e.target instanceof Node) || !canvasRef.current?.contains(e.target)) reset();
    };
    window.addEventListener('blur', reset);
    window.addEventListener('mouseup', release);
    return () => {
      window.removeEventListener('blur', reset);
      window.removeEventListener('mouseup', release);
    };
  }, []);

  // Canvas background mousedown (Pan or Marquee Select)
  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    setAddMenu(null);
    setContextMenu(null);
    setConnectStartNodeId(null);

    const middleOrRight = e.button === 1 || e.button === 2;
    if (middleOrRight || spaceDown || toolMode==='hand') {
      document.body.classList.add('canvas-panning');
      panDrag.current = { active: true, sx: e.clientX, sy: e.clientY, ox: panX, oy: panY };
      return;
    }

    if (e.button === 0) {
      selectNodes([]);
      selectEdge(null);
      setMarquee({ x1: e.clientX, y1: e.clientY, x2: e.clientX, y2: e.clientY });
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent) => {
    if (!e.buttons && (panDrag.current.active || nodeDrag.current.active || marquee || dragWire)) {
      finishMotion();panDrag.current.active = false;
      nodeDrag.current.active = false;
      setDragWire(null);
      setMarquee(null);
      return;
    }
    if (panDrag.current.active) {
      const dx = e.clientX - panDrag.current.sx;
      const dy = e.clientY - panDrag.current.sy;
      motion.current.pan=[panDrag.current.ox+dx,panDrag.current.oy+dy,zoom];scheduleMotion();
      return;
    }

    if (nodeDrag.current.active) {
      const dx = (e.clientX - nodeDrag.current.lx) / zoom;
      const dy = (e.clientY - nodeDrag.current.ly) / zoom;
      const drag=nodeDrag.current
      if(!drag.pushed && drag.copy && Math.hypot(dx,dy)*zoom<4)return
      if (!nodeDrag.current.pushed && (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5)) {
        nodeDrag.current.pushed = true;
        if(drag.copy){
          drag.ids=duplicateNodes(drag.ids,{offset:{x:0,y:0},drag:true})
        }else{
          selectNodes(drag.ids)
          pushHistory()
        }
      }
      if (!nodeDrag.current.pushed) return;
      nodeDrag.current.lx = e.clientX;
      nodeDrag.current.ly = e.clientY;
      motion.current.bypass=e.ctrlKey||e.metaKey;motion.current.ids=nodeDrag.current.ids;motion.current.dx+=dx;motion.current.dy+=dy;scheduleMotion();
      return;
    }

    if (dragWire) {
      const w = screenToWorld(e.clientX, e.clientY);
      const dist = Math.hypot(e.clientX - dragWire.downX, e.clientY - dragWire.downY);
      setDragWire({ ...dragWire, curX: w.x, curY: w.y, moved: dragWire.moved || dist > 4 });
      return;
    }

    if (marquee) {
      setMarquee((m) => (m ? { ...m, x2: e.clientX, y2: e.clientY } : null));
    }
  };

  const connectPairSmart = (srcNode: CanvasNode, dstNode: CanvasNode) => {
    const role =
      srcNode.kind === 'skill'
        ? 'skill'
        : srcNode.kind === 'lora'
          ? 'lora'
          : srcNode.kind === 'image'
            ? 'first_frame'
            : srcNode.kind === 'audio'
              ? 'audio'
              : 'context';
    const label =
      srcNode.kind === 'skill'
        ? 'Skill 注入'
        : srcNode.kind === 'lora'
          ? `LoRA ${(srcNode.loraData?.strength ?? 0.85).toFixed(2)}x`
          : srcNode.kind === 'text'
            ? srcNode.material?.label||'提示词'
            : srcNode.kind === 'audio'
              ? '32kHz'
              : undefined;
    addEdge(srcNode.id, dstNode.id, role, label);
  };

  const handleCanvasMouseUp = (e: React.MouseEvent) => {
    finishMotion();panDrag.current.active = false;
    nodeDrag.current.active = false;

    if (dragWire) {
      if (dragWire.moved) {
        suppressPortClickRef.current = true;
        window.setTimeout(() => { suppressPortClickRef.current = false; }, 120);
        const w=screenToWorld(e.clientX,e.clientY)
        const hitNode=targetAt(w.x,w.y)
        if (hitNode) {
          if (dragWire.side === 'right') {
            connectPairSmart(dragWire.anchorNode, hitNode);
          } else {
            connectPairSmart(hitNode, dragWire.anchorNode);
          }
        } else {
          // Released wire in empty space -> open type-aware AddContextMenu at cursor!
          setContextMenu({
            screenX: e.clientX,
            screenY: e.clientY,
            anchorNode: dragWire.anchorNode,
            direction: dragWire.side === 'left' ? 'upstream' : 'downstream',
          });
        }
      }
      setDragWire(null);
    }

    if (marquee) {
      const minSx = Math.min(marquee.x1, marquee.x2);
      const maxSx = Math.max(marquee.x1, marquee.x2);
      const minSy = Math.min(marquee.y1, marquee.y2);
      const maxSy = Math.max(marquee.y1, marquee.y2);
      if (maxSx - minSx > 8 || maxSy - minSy > 8) {
        const p1 = screenToWorld(minSx, minSy);
        const p2 = screenToWorld(maxSx, maxSy);
        const intersects = (box: Pick<CanvasNode,'x'|'y'|'width'|'height'>) =>
          box.x+box.width>=p1.x && box.x<=p2.x && box.y+box.height>=p1.y && box.y<=p2.y
        const hits = nodes.filter(n=>!folded.has(n.id) && intersects(n)).map(n=>n.id)
        for (const g of groups) {
          if (!g.collapsed) continue
          const members=g.nodeIds.map(id=>byId.get(id)).filter((n):n is CanvasNode=>!!n)
          if (members.length && intersects(groupBox(members,g))) hits.push(...members.map(n=>n.id))
        }
        selectNodes(hits);
      }
      setMarquee(null);
    }
  };

  // Double-click blank canvas -> exact LibTV `添加节点` menu
  const handleDoubleClick = (e: React.MouseEvent) => {
    const w = screenToWorld(e.clientX, e.clientY);
    setContextMenu(null);
    setAddMenu({ screenX: e.clientX, screenY: e.clientY, worldX: w.x, worldY: w.y });
  };

  const handleMouseDownCard = (e: React.MouseEvent, node: CanvasNode) => {
    e.stopPropagation();
    setAddMenu(null);
    setContextMenu(null);

    if (agentPickMode) {
      toggleAttachedNodeForAgent(node.id);
      return;
    }

    if (toolMode === 'connect') {
      if (!connectStartNodeId) {
        setConnectStartNodeId(node.id);
        pushToast(`已选连线起点「${node.title}」，请点击目标节点完成连接`, 'info');
      } else if (connectStartNodeId !== node.id) {
        addEdge(connectStartNodeId, node.id, 'context');
        setConnectStartNodeId(null);
      }
      return;
    }

    if(e.altKey&&e.button===0){
      e.preventDefault()
      const ids=!activeGroup&&selectedNodeIds.includes(node.id)?selectedNodeIds:[node.id]
      nodeDrag.current={active:true,ids,lx:e.clientX,ly:e.clientY,pushed:false,copy:true}
      return
    }
    if(e.button===0&&useFilm.getState().locatedNode)useFilm.setState({locatedNode:undefined})
    let nextSelected = selectedNodeIds;
    if (e.shiftKey) {
      nextSelected = selectedNodeIds.includes(node.id)
        ? selectedNodeIds.filter((id) => id !== node.id)
        : [...selectedNodeIds, node.id];
      selectNodes(nextSelected);
    } else if (activeGroup || e.altKey || !selectedNodeIds.includes(node.id)) {
      nextSelected = [node.id];
      selectNodes(nextSelected);
    }

    nodeDrag.current = { active: true, ids: nextSelected, lx: e.clientX, ly: e.clientY, pushed: false };
  };

  const handleClickPort = (e: React.MouseEvent, node: CanvasNode, side: 'left' | 'right') => {
    if (suppressPortClickRef.current) return;
    setAddMenu(null);
    setContextMenu({
      screenX: e.clientX,
      screenY: e.clientY,
      anchorNode: node,
      direction: side === 'left' ? 'upstream' : 'downstream',
    });
  };

  const handleStartDragPort = (_e: React.MouseEvent, node: CanvasNode, side: 'left' | 'right') => {
    if(_e.button!==0)return;
    setContextMenu(null);setAddMenu(null);
    const startX = side === 'left' ? node.x - 16 : node.x + node.width + 16;
    const startY = node.y + 24 + node.height / 2;
    setDragWire({ downX:_e.clientX,downY:_e.clientY,anchorNode: node, side, startX, startY, curX: startX, curY: startY, moved: false });
  };

  const handleDropOnPort = (e: React.MouseEvent, targetNode: CanvasNode) => {
    if (!dragWire || !dragWire.moved || dragWire.anchorNode.id === targetNode.id) return;
    e.stopPropagation();
    suppressPortClickRef.current = true;
    window.setTimeout(() => { suppressPortClickRef.current = false; }, 120);
    if (dragWire.side === 'right') {
      connectPairSmart(dragWire.anchorNode, targetNode);
    } else {
      connectPairSmart(targetNode, dragWire.anchorNode);
    }
    setDragWire(null);
  };

  const handleQuickCreate = (kind: 'script' | 'image' | 'video' | 'audio') => {
    const cx = (window.innerWidth / 2 - panX) / zoom - 170;
    const cy = (window.innerHeight / 2 - panY) / zoom - 150;
    const created = addNode(kind, cx, cy);
    if(kind==='audio')selectNodes([created.id]);
    if (kind === 'script') {
      setExpandedPanelNode(created.id);
    }
  };

  useEffect(()=>{
    const receive=(e:Event)=>void ingestExternalFiles((e as CustomEvent<File[]>).detail,360,280,true);
    window.addEventListener('studio-import',receive);
    return ()=>window.removeEventListener('studio-import',receive);
  });
  const pasteImages=useCanvasEvent((files:File[],sx:number,sy:number)=>{
    const point=screenToWorld(sx,sy)
    void ingestExternalFiles(files,point.x,point.y)
  })
  const ingestExternalFiles = async (files: File[], worldX: number, worldY: number, asScript=false) => {
    if (!files.length) return;
    const mediaOnly=files.every(f=>/^(image|video)\//.test(f.type)||/\.(png|jpe?g|webp|gif|avif|mp4|webm|mov|mkv|m4v)$/i.test(f.name))
    const columns=Math.min(4,Math.ceil(Math.sqrt(files.length)))
    let left=0,top=0,rowHeight=0,firstWidth=0
    let placedCount = 0;
    let uploadedAssets = false;
    let uploadedSkills = false;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      const isSkillFile = ['md', 'txt', 'json'].includes(ext) || file.type === 'text/markdown' || file.type === 'application/json';
      const isLoraFile = ext === 'safetensors';
      const isScriptDocFile = (asScript && ['txt','md'].includes(ext)) || ['xlsx', 'xls', 'csv', 'docx', 'pdf'].includes(ext);
      const wx = Math.round(worldX + (asScript ? (i%3)*430 : i*44));
      const wy = Math.round(worldY + (asScript ? Math.floor(i/3)*380 : i*34));

      try {
        if (isScriptDocFile) {
          pushToast(`正在解析剧本文档「${file.name}」…`, 'info');
          const res = await api.importScriptDoc(file);
          const parsedShots = (res.shots || []) as unknown as import('../types/canvas').ScriptShot[];
          const dur = res.totalDurationSec || res.recommendedDurationSec || 60;
          const cnt = parsedShots.length || res.recommendedShotCount || 6;
          const scNode = addNode('script', wx - 160, wy - 110, {
            title: `脚本 · ${res.title.slice(0, 14)}`,
            scriptData: {
              story: res.story,
              targetDurationSec: dur,
              shotCount: cnt,
              shots: parsedShots,
            },
          });
          setExpandedPanelNode(scNode.id);
          pushToast(res.summary, 'success');
          placedCount += 1;
        } else if (isLoraFile) {
          pushToast(`正在导入 LoRA「${file.name}」至本地权重仓…`, 'info');
          const res = await api.uploadLora(file);
          await useStudioStore.getState().refreshComfy();
          const targetNode = nodes.find(
            (n) =>
              (n.kind === 'image' || n.kind === 'video') &&
              worldX >= n.x &&
              worldX <= n.x + n.width &&
              worldY >= n.y &&
              worldY <= n.y + n.height + 28
          );
          const lx = targetNode ? Math.max(40, targetNode.x - 420) : wx - 160;
          const ly = targetNode ? targetNode.y : wy - 100;
          const shortTitle = file.name.replace(/\.safetensors$/i, '').slice(0, 16);
          const loraNode = addNode('lora', lx, ly, {
            title: `LoRA · ${shortTitle}`,
            loraData: {
              loraName: res.loraName,
              strength: 0.85,
              triggerWord: '',
              enabled: true,
            },
          });
          if (targetNode) {
            addEdge(loraNode.id, targetNode.id, 'lora', 'LoRA 0.85x');
            pushToast(`已导入 LoRA「${shortTitle}」并自动挂载到「${targetNode.title}」`, 'success');
          } else {
            pushToast(`已导入 LoRA「${shortTitle}」并放入画布，右侧 + 连线即可生效`, 'success');
          }
          placedCount += 1;
        } else if (isSkillFile) {
          // Smart JSON classifier: never misclassify ComfyUI workflow JSONs or workflow packs as Skills!
          if (/\.json$/i.test(file.name)) {
            let parsedJson: Record<string, unknown> | null = null;
            try {
              parsedJson = JSON.parse(await file.text()) as Record<string, unknown>;
            } catch {
              parsedJson = null;
            }

            if (parsedJson && typeof parsedJson === 'object' && !Array.isArray(parsedJson)) {
              // 1) Shareable Qiyu Studio workflow pack
              if (parsedJson.format === 'qiyu-studio-workflow-pack' && Array.isArray(parsedJson.workflows)) {
                const packRes = await api.importCustomWorkflowPack(parsedJson);
                await useStudioStore.getState().refreshCustomWorkflows();
                useStudioStore.getState().setSidebarTab('workflows');
                pushToast(`已导入工作流分享包（共 ${packRes.count} 套），可在左侧「工作流」或节点模型下拉框切换`, 'success');
                placedCount += 1;
                continue;
              }

              // 2) ComfyUI Standard UI-Format workflow JSON OR API-Format workflow JSON
              const looksLikeComfyUi =
                Array.isArray(parsedJson.nodes) && (Array.isArray(parsedJson.links) || parsedJson.last_node_id !== undefined);
              const looksLikeComfyApi =
                !looksLikeComfyUi &&
                Object.values(parsedJson).some(
                  (v) =>
                    Boolean(v) &&
                    typeof v === 'object' &&
                    !Array.isArray(v) &&
                    typeof (v as Record<string, unknown>).class_type === 'string' &&
                    Boolean((v as Record<string, unknown>).inputs)
                );
              if (looksLikeComfyUi || looksLikeComfyApi) {
                const analyzed = await api.analyzeCustomWorkflow(parsedJson);
                const a = analyzed.analysis;
                const effectiveGraph = analyzed.promptGraph ?? parsedJson;
                const wfLabel =
                  file.name.replace(/\.json$/i, '').slice(0, 40) ||
                  (a.kind === 'video' ? '自定义视频工作流' : '自定义生图工作流');
                const savedRes = await api.saveCustomWorkflow({
                  kind: a.kind,
                  label: wfLabel,
                  tag: '自定义',
                  desc: analyzed.convertedFromUi
                    ? `画布 JSON 自动转换导入（${a.nodeCount} 节点）`
                    : `拖入画布自动导入（${a.nodeCount} 节点）`,
                  defaultSteps: a.defaultSteps,
                  mappings: a.mappings,
                  promptGraph: effectiveGraph,
                });
                await useStudioStore.getState().refreshCustomWorkflows();
                const wf = savedRes.workflow;
                const created = addNode(wf.kind, wx - 160, wy - 100, {
                  title: wf.label,
                  modelPreset: wf.presetId,
                });
                if (created.advanced) {
                  useStudioStore.getState().updateNode(created.id, {
                    advanced: { ...created.advanced, steps: wf.defaultSteps },
                  });
                }
                if (analyzed.missingNodes && analyzed.missingNodes.length > 0) {
                  pushToast(
                    `已自动转换并导入「${wf.label}」！（注意：当前 ComfyUI 缺少 ${analyzed.missingNodes.length} 个插件节点：${analyzed.missingNodes.slice(0, 3).join(', ')}）`,
                    'info'
                  );
                } else {
                  pushToast(
                    analyzed.convertedFromUi
                      ? `已自动将 ComfyUI 画布 JSON 转为 API 工作流「${wf.label}」并在画布创建节点！`
                      : `已识别为 ComfyUI API 工作流「${wf.label}」并自动映射端口，已在画布创建节点！`,
                    'success'
                  );
                }
                placedCount += 1;
                continue;
              }
            }
          }

          const { skill } = await api.uploadPromptSkill(file);
          uploadedSkills = true;
          // If dropped directly onto an existing Image or Video node, place to its left & auto-wire!
          const targetNode = nodes.find(
            (n) =>
              (n.kind === 'image' || n.kind === 'video' || n.kind === 'script') &&
              worldX >= n.x &&
              worldX <= n.x + n.width &&
              worldY >= n.y &&
              worldY <= n.y + n.height + 28
          );
          const sx = targetNode ? Math.max(40, targetNode.x - 420) : wx - 160;
          const sy = targetNode ? targetNode.y : wy - 100;
          const skNode = addNode('skill', sx, sy, {
            title: `Skill · ${skill.name.slice(0, 14)}`,
            skillData: {
              skillId: skill.id,
              filename: skill.filename,
              name: skill.name,
              description: skill.description,
              promptPrefix: skill.promptPrefix,
              promptSuffix: skill.promptSuffix,
              negativePrompt: skill.negativePrompt,
              lora: skill.lora,
              loraStrength: skill.loraStrength,
              cfg: skill.cfg,
              steps: skill.steps,
              rawContent: skill.raw,
              strength: 1.0,
              enabled: true,
              useLlmRewrite: true,
            },
          });
          if (targetNode) {
            addEdge(skNode.id, targetNode.id, 'skill', 'Skill 注入');
          }
          placedCount += 1;
        } else {
          const metadata=mediaOnly?(/^(video\/)/.test(file.type)||/\.(mp4|webm|mov|mkv|m4v)$/i.test(file.name)?videoResolution(file):imageResolution(file)):undefined
          const res = await api.uploadFile(file, projectName);
          uploadedAssets = true;
          const a = res.asset;
          if (a.type === 'video'||a.type==='image') {
            const resolution=(await metadata)||a.resolution
            const dims=sourceSize(resolution)
            const size=dims?mediaSize(dims.w,dims.h):mediaSize(16,9)
            if(placedCount===0){left=worldX-size.width/2;top=worldY-size.height/2}
            if(placedCount&&placedCount%columns===0){
              left=worldX-firstWidth/2;top+=rowHeight+82;rowHeight=0
            }
            if(!placedCount)firstWidth=size.width
            addNode(a.type,mediaOnly?left:wx-size.width/2,mediaOnly?top:wy-size.height/2,{
              title:a.name.slice(0,20),mediaUrl:a.url,resolution,status:'completed',
              ...(a.type==='image'?{modelPreset:''}:{}),
              ...(dims?size:{}),...(a.type==='video'?{duration:a.duration}:{})
            })
            left+=size.width+64
            rowHeight=Math.max(rowHeight,size.height)
          } else if (a.type === 'audio') {
            addNode('audio', wx - 160, wy - 85, {
              title: a.name.slice(0, 20),
              audioData: {
                url: a.url,
                name: a.name,
                duration: a.duration || 0,
                sampleRate: 32000,
                channels: 2,
                peaks: res.peaks || [],
                trimStart: 0,
                trimEnd: a.duration || 0,
                volumeDb: 0,
              },
            });
          }
          placedCount += 1;
        }
      } catch (err) {
        pushToast(`导入「${file.name}」失败: ${(err as Error).message}`, 'error');
      }
    }

    if (uploadedAssets) await refreshAssets();
    if (uploadedSkills) await refreshPromptSkills();
    if (placedCount > 0 && !mediaOnly) {
      pushToast(
        placedCount === 1
          ? `已导入「${files[0].name}」并放置到画布`
          : `已批量拖入 ${placedCount} 个文件到画布`,
        'success'
      );
    }
  };

  const handleLocalUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (!files.length) return;
    const { x, y } = pendingUploadPos.current;
    await ingestExternalFiles(files, x + 150, y + 90);
    e.target.value = '';
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')&&!e.dataTransfer.types.includes(cloudMime)&&!e.dataTransfer.types.includes(materialMime)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDropFiles = async (e: React.DragEvent) => {
    e.preventDefault();
    const cloud=e.dataTransfer.getData(cloudMime)
    if(cloud){
      if((e.target as Element).closest('[data-sidebar-drawer],[data-sidebar-rail],[data-board]'))return
      let row
      try{row=JSON.parse(cloud)}catch{return}
      if(typeof row?.id==='string')dropCloudAssets(row.type,row.id,screenToWorld(e.clientX,e.clientY))
      return
    }
    const data=e.dataTransfer.getData(materialMime)
    if(data){
      if((e.target as Element).closest('[data-sidebar-drawer],[data-sidebar-rail],[data-board]'))return
      let material
      try{material=JSON.parse(data)}catch{return}
      if(!materialInfo(material))return
      const {x,y}=screenToWorld(e.clientX,e.clientY)
      const target=[...nodes].reverse().find(n=>!folded.has(n.id)&&x>=n.x&&x<=n.x+n.width&&y>=n.y&&y<=n.y+n.height+24)
      if(target&&(target.kind==='image'||target.kind==='video')){
        if(material.key==='rhythm'&&target.kind!=='video'){pushToast('节奏只适用于视频节点','info');return}
        if(target.lockedContent){pushToast('请先解锁节点','info');return}
        pushHistory()
        useStudioStore.getState().unlinkMaterial(target.id,material.key)
        useStudioStore.getState().updateNode(target.id,{presets:{...target.presets,[material.key]:material.label}})
        selectNodes([target.id])
      }else{
        addNode('text',x-205.5,y-139.5,materialCard({key:material.key,label:material.label}))
      }
      return
    }
    const files = e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
    if (!files.length) return;
    const w = screenToWorld(e.clientX, e.clientY);
    await ingestExternalFiles(files, w.x, w.y);
  };

  // Single selected video/image node gets the LibTV signature floating console right below it
  const activeConsoleNode = useMemo(() => {
    if (selectedNodeIds.length !== 1 || selectedNodeIds[0]===locatedNode) return null;
    const n = nodes.find((item) => item.id === selectedNodeIds[0]);
    if (!n || (n.kind !== 'audio' && n.kind !== 'video' && n.kind !== 'image')) return null;
    return n;
  }, [nodes, selectedNodeIds, locatedNode]);

  const selectedIds=useMemo(()=>new Set(selectedNodeIds),[selectedNodeIds])
  const cardDown=useCanvasEvent(handleMouseDownCard)
  const portClick=useCanvasEvent(handleClickPort)
  const portStart=useCanvasEvent(handleStartDragPort)
  const portDrop=useCanvasEvent(handleDropOnPort)
  const upload=useCanvasEvent(()=>{
    pendingUploadPos.current = {
      x:(window.innerWidth / 2 - panX) / zoom - 150,
      y:(window.innerHeight / 2 - panY) / zoom - 90,
    }
    uploadInputRef.current?.click()
  })
  const selectedNodesList = useMemo(
    () => selectedIds.size ? nodes.filter(n => selectedIds.has(n.id)) : [],
    [nodes, selectedIds]
  );

  const expandedNode = useMemo(
    () => (expandedPanelNodeId ? nodes.find((n) => n.id === expandedPanelNodeId) || null : null),
    [nodes, expandedPanelNodeId]
  );

  // Viewport Frustum Culling for silky 60fps on massive 100+ shot storyboards
  const visibleNodes = useMemo(() => {
    if(suspended)return [];
    const pad = 180 / Math.max(zoom,0.5);
    const minX = -panX / zoom - pad;
    const minY = -panY / zoom - pad;
    const maxX = (window.innerWidth - panX) / zoom + pad;
    const maxY = (window.innerHeight - panY) / zoom + pad;
    return nodes.filter(
      (n) =>
        (selectedIds.size===1&&selectedIds.has(n.id)) ||
        (n.x + n.width >= minX && n.x <= maxX && n.y + n.height >= minY && n.y <= maxY)
    );
  }, [nodes, panX, panY, zoom, selectedIds,suspended]);

  // Dot grid styling synced to pan & zoom
  const activeGroup=useMemo(()=>exactGroup(groups,selectedNodeIds),[groups,selectedNodeIds])
  const openSelectionMenu=(screenX:number,screenY:number,inputs:CanvasNode[])=>{
    if(!inputs.length)return
    setAddMenu(null)
    setContextMenu({screenX,screenY,anchorNode:inputs[0],inputs,direction:'downstream'})
  }
  const folded=useMemo(()=>new Set(groups.filter(g=>g.collapsed).flatMap(g=>g.nodeIds)),[groups]);
  const [,redrawStyle]=React.useReducer((x:number)=>x+1,0)
  useEffect(()=>{const refresh=()=>redrawStyle();window.addEventListener('desk-display',refresh);return ()=>window.removeEventListener('desk-display',refresh)},[])
  const wireMode=localStorage.getItem('wire-mode')||'自动';
  const simple=zoom<.53&&localStorage.getItem('simple')!=='off';
  const byId=useMemo(()=>new Map(nodes.map(n=>[n.id,n])),[nodes])
  const [wireFront,setWireFront]=useState<SVGGElement|null>(null)
  const ringId=React.useId().replace(/:/g,'')+'-node-ring'
  const focused=!suspended&&selectedNodeIds.length===1&&!folded.has(selectedNodeIds[0])
    ?byId.get(selectedNodeIds[0]):undefined
  const anchor=dragWire?.anchorNode.id
  const targetAt=(x:number,y:number)=>[...nodes].reverse().find(n=>n.id!==anchor&&!folded.has(n.id)&&x>=n.x-28&&x<=n.x+n.width+28&&y>=n.y+10&&y<=n.y+n.height+38)
  const target=dragWire?.moved?targetAt(dragWire.curX,dragWire.curY):undefined
  const endX=target?(dragWire?.side==='right'?target.x-16:target.x+target.width+16):dragWire?.curX??0
  const endY=target?target.y+24+target.height/2:dragWire?.curY??0
  const {inputs,outputs,bundleByEdge}=useMemo(()=>{
    const inputs=new Set<string>()
    const outputs=new Map<string,number>()
    const bundles=new Map<string,string[]>()
    const bundleByEdge=new Map<string,string[]>()
    const groupByNode=new Map(groups.flatMap(g=>g.nodeIds.map(id=>[id,g.id] as const)))
    for(const edge of edges){
      const {sourceId,targetId}=edge
      inputs.add(targetId)
      outputs.set(sourceId,(outputs.get(sourceId)??0)+1)
      const from=groupByNode.get(sourceId),to=groupByNode.get(targetId)
      if(from===to)continue
      const key=(from||sourceId)+'|'+(to||targetId)
      const bundle=bundles.get(key)??[]
      bundle.push(edge.id)
      bundles.set(key,bundle)
      bundleByEdge.set(edge.id,bundle)
    }
    return {inputs,outputs,bundleByEdge}
  },[edges,groups])
  const margin=96/zoom
  const left=-panX/zoom-margin,right=(window.innerWidth-panX)/zoom+margin
  const top=-panY/zoom-margin,bottom=(window.innerHeight-panY)/zoom+margin
  const gridStep = 16 * zoom
  const [openPorts,setOpenPorts]=useState(()=>new Set<string>())
  const onPortsChange=useCallback((id:string,open:boolean)=>{
    setOpenPorts(prev=>{
      if(prev.has(id)===open)return prev
      const next=new Set(prev)
      if(open)next.add(id)
      else next.delete(id)
      return next
    })
  },[])

  return (
    <div
      ref={canvasRef} data-drawing={dragWire?.moved||undefined}
      style={{backgroundColor:'#1a1a1a'}} data-hand={toolMode==='hand'||undefined}
      data-canvas-surface="" data-production={managed?(reviewing?'preview':'canvas'):undefined}
      onMouseDownCapture={e=>{
        if(e.button!==1 && !(e.button===0 && toolMode==='hand')) return;
        const target=e.target as Element;
        if(target!==e.currentTarget && !target.closest('[data-canvas-world]')) return;
        e.preventDefault();
        e.stopPropagation();
        handleCanvasMouseDown(e);
      }}
      onMouseDown={handleCanvasMouseDown}
      onMouseMove={handleCanvasMouseMove}
      onMouseUp={handleCanvasMouseUp}
      onDoubleClick={handleDoubleClick}
      onContextMenu={(e) => e.preventDefault()}
      onDragOver={handleDragOver}
      onDrop={handleDropFiles}
      className={`relative h-screen w-screen overflow-hidden ${spaceDown ? 'cursor-grab' : toolMode === 'connect' ? 'cursor-crosshair' : 'cursor-default'}`}
    >
      <svg aria-hidden="true" className="absolute inset-0 pointer-events-none" width="100%" height="100%">
        <pattern id="canvas-dots" patternUnits="userSpaceOnUse" x={panX%gridStep} y={panY%gridStep}
          width={gridStep} height={gridStep} patternTransform={'translate('+(-gridStep/2)+' '+(-gridStep/2)+')'}>
          <circle cx={zoom/2} cy={zoom/2} r={zoom/2} fill="#474747"/>
        </pattern>
        <rect width="100%" height="100%" fill="url(#canvas-dots)"/>
      </svg>
      <input
        data-board-upload="" ref={uploadInputRef}
        type="file"
        multiple
        accept="image/*,video/*,audio/*,.md,.txt,.json"
        className="hidden"
        onChange={handleLocalUpload}
      />

      {/* Exact LibTV Top Bar + Left Vertical Icon Rail + Slide-out Glass Drawer */}
      <Sidebar onTriggerUpload={upload}/>

      {guides.x!=null&&<div className="align-x" style={{left:panX+guides.x*zoom}}/>}
      {guides.y!=null&&<div className="align-y" style={{top:panY+guides.y*zoom}}/>}
      {/* World Transform Layer */}
      <div
        style={{ transform: `translate(${panX}px, ${panY}px) scale(${zoom})`, transformOrigin: '0 0' }}
        data-canvas-world=""
        className="absolute left-0 top-0 h-0 w-0"
      >
        {/* Node Groups Backdrop */}
        {groups.map((grp) => {
          const members=grp.nodeIds.map(id=>byId.get(id)).filter((n):n is CanvasNode=>!!n)
          if(!members.length)return null
          const fullySelected=members.every(n=>selectedIds.has(n.id))
          const box=groupBox(members,grp)
          const tint=/^#[0-9a-f]{6}$/i.test(grp.color)?grp.color.toUpperCase():'#7A7A7A'
          const updateGroup=(patch:Partial<typeof grp>)=>{
            pushHistory()
            useStudioStore.setState(s=>({groups:s.groups.map(g=>g.id===grp.id?{...g,...patch}:g)}))
          }
          return (
            <div
              key={grp.id}
              style={{left:box.x,top:box.y,width:box.width,height:box.height,backgroundColor:tint+'1A',borderColor:tint+'33'}}
              data-selected={fullySelected}
              onMouseDown={e=>{
                if(e.button!==0 || e.shiftKey || spaceDown) return;
                e.stopPropagation();
                const ids=groupDragIds(members,selectedIds,selectedNodeIds);
                if(!fullySelected)selectNodes(ids);
                nodeDrag.current={active:true,ids,lx:e.clientX,ly:e.clientY,pushed:false,copy:e.altKey};
              }}
              onDoubleClick={e=>e.stopPropagation()}
              className="canvas-group pointer-events-auto cursor-move absolute"
            >
              {!fullySelected&&<button type="button" title="使用分组创建下游节点" className="group-output"
                onMouseDown={e=>e.stopPropagation()}
                onClick={e=>{e.stopPropagation();openSelectionMenu(e.clientX,e.clientY,members)}}>
                <Plus size={16}/>
              </button>}
              <div className="canvas-group-title" style={{backgroundColor:tint==='#08B6DD'?'#014a5a':'color-mix(in srgb, '+tint+' 40%, black)'}} title="拖动整组，双击组名重命名">
                <button type="button" title={grp.collapsed?'展开分组':'折叠分组'} onClick={()=>{
                  if(nodeDrag.current.pushed)return
                  updateGroup({collapsed:!grp.collapsed})
                  selectNodes([])
                }}>{grp.collapsed?'▸':'▾'}</button>
                {editingGroup===grp.id?<input autoFocus defaultValue={grp.title} aria-label="分组名称"
                  className="rounded bg-[#212121] px-2 py-1 text-white outline-none"
                  onFocus={e=>e.target.select()} onMouseDown={e=>e.stopPropagation()}
                  onKeyDown={e=>{
                    e.stopPropagation()
                    if(e.key==='Escape'){e.currentTarget.value=grp.title;e.currentTarget.blur()}
                    if(e.key==='Enter'&&!e.nativeEvent.isComposing)e.currentTarget.blur()
                  }}
                  onBlur={e=>{
                    const title=e.target.value.trim()
                    if(title&&title!==grp.title)updateGroup({title})
                    editGroup(null)
                  }}/>:
                  <span onDoubleClick={e=>{e.stopPropagation();editGroup(grp.id)}}>{grp.title}</span>}
              </div>
              {grp.collapsed&&<div className="px-4 text-lg text-zinc-300">失败 {members.filter(n=>n.status==='failed').length} · 运行 {members.filter(n=>n.status==='running').length}</div>}
            </div>
          );
        })}

        <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width={1} height={1} shapeRendering="geometricPrecision" strokeLinecap="round">
          {!suspended&&edges.map((edge) => {
            const near=selectedIds.has(edge.sourceId)||selectedIds.has(edge.targetId);
            if(folded.has(edge.sourceId)||folded.has(edge.targetId)||wireMode==='隐藏'||(!near&&selectedEdgeId!==edge.id&&wireMode==='选中相关'))return null;
            const bundle=wireMode==='自动'&&!selectedNodeIds.length&&!selectedEdgeId?bundleByEdge.get(edge.id):undefined
            if(bundle&&bundle[0]!==edge.id)return null
            const src = byId.get(edge.sourceId);
            const dst = byId.get(edge.targetId);
            if (!src || !dst) return null;
            // Include reverse-curve handles and both possible port offsets.
            const x1=src.x+src.width,x2=dst.x
            const y1=src.y+24+src.height/2,y2=dst.y+24+dst.height/2
            if(Math.max(y1,y2)<top||Math.min(y1,y2)>bottom)return null
            const reach=16+6.25*Math.sqrt(Math.max(0,x1-x2+32))
            if(Math.max(x1,x2)+reach<left||Math.min(x1,x2)-reach>right)return null
            const active=selectedEdgeId===edge.id
            const label=bundle&&bundle.length>1?bundle.length+' 条关联，点击剪断其中一条':edge.label
            return <WireCurve key={edge.id} start={src.x+src.width} end={dst.x}
              y1={y1} y2={y2}
              sourceOpen={openPorts.has(src.id)} targetOpen={openPorts.has(dst.id)}>
              {(d,mx,my)=><g className={'wire'+(active?' active':'')+(near?' near':'')} style={{pointerEvents:dragWire?'none':'auto'}}
               onMouseDown={e=>{e.stopPropagation();selectEdge(edge.id)}} onDoubleClick={e=>e.stopPropagation()}>
              <title>{label||'连接'}</title>
              <path d={d} fill="none" stroke="transparent" strokeWidth={20} vectorEffect="non-scaling-stroke"/>
              <path className="wire-line" d={d} fill="none" vectorEffect="non-scaling-stroke"/>
              {/* Leave hit testing and snip controls behind cards. Only paint the selected links above. */}
              {(near||active)&&wireFront&&createPortal(<g>
                <path d={d} fill="none" stroke="#071c3c" strokeOpacity={.54} strokeWidth={3.4/zoom}/>
                <path d={d} fill="none" stroke="#2491ff" strokeWidth={1.65/zoom}/>
                <WireHighlight d={d} zoom={zoom} length={Math.hypot(x2-x1,y2-y1)}/>
              </g>,wireFront,edge.id)}
              <g transform={`translate(${mx} ${my}) scale(${1/zoom})`}>
                <g className="wire-snip" role="button" aria-label="剪断连线" onMouseDown={e=>e.stopPropagation()} onClick={e=>{
                  e.stopPropagation()
                  const path=e.currentTarget.closest('.wire')?.querySelector('.wire-line')
                  if(path&&path.parentElement&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
                    const ghost=path.cloneNode() as SVGPathElement
                    ghost.setAttribute('class','wire-cut')
                    ghost.setAttribute('pathLength','100')
                    path.parentElement.parentElement?.appendChild(ghost)
                    window.setTimeout(()=>ghost.remove(),230)
                  }
                  useStudioStore.getState().deleteEdge(edge.id)
                }}>
                  <circle r="13" fill="#1b1b1b" stroke="#444"/>
                  <Scissors x={-7} y={-7} width={14} height={14} color="#ddd" transform="rotate(-25)"/>
                </g>
              </g>
            </g>}
            </WireCurve>
          })}

          {/* Live Drag Wire Preview */}
          {dragWire && dragWire.moved && (
            <path
              d={
                dragWire.side === 'right'
                  ? makeBezier(dragWire.startX, dragWire.startY, endX, endY)
                  : makeBezier(endX, endY, dragWire.startX, dragWire.startY)
              }
              fill="none"
              stroke="#eee" vectorEffect="non-scaling-stroke" strokeWidth={1.2} strokeDasharray="5 5" className="wire-preview"
            />
          )}
        </svg>

        {/* Canvas Nodes (Frustum-Culled for 100+ Node Smoothness) */}
        {visibleNodes.filter(n=>!folded.has(n.id)).map(node => {
          const compact = simple && !(selectedIds.size === 1 && selectedIds.has(node.id))
          // Keep media mounted across zoom levels so decoded frames and playback survive.
          const hasPreview = node.material || (node.mediaUrl && (node.kind === 'image' || node.kind === 'video'))
          return compact && !hasPreview ? (
          <div key={node.id} title={node.title} onMouseDown={e=>handleMouseDownCard(e,node)}
            className="absolute pointer-events-auto select-none cursor-grab"
            style={{left:node.x,top:node.y,width:node.width}}>
            <div className="mb-1.5 flex h-[18px] items-center justify-between gap-1 px-0.5">
              <div className="node-caption"><NodeSymbol kind={node.kind}/><span className="truncate">{node.title}</span></div>
            </div>
            <div className={"overflow-hidden rounded-[10px] border bg-[#242424] "+(selectedIds.has(node.id)?"border-white/65":node.status==='failed'?"border-red-400/60":"border-white/[0.04]")} style={{height:node.height}}>
              <div className="grid h-full place-items-center text-white/20"><NodeSymbol kind={node.kind} className="h-10 w-10"/></div>
            </div>
          </div>
        ):(
          <NodeCard
            key={node.id}
            node={node}
            compact={compact}
            selected={!activeGroup&&selectedIds.has(node.id)}
            hasInput={inputs.has(node.id)} outputCount={outputs.get(node.id)??0}
            onPortsChange={onPortsChange}
            isConnectSource={connectStartNodeId === node.id}
            isWireDragging={Boolean(dragWire?.moved && (node.id===anchor||node.id===target?.id))}
            onMouseDownCard={cardDown}
            onClickPort={portClick}
            onStartDragPort={portStart}
            onDropOnPort={portDrop}
          />
          )
        })}
        <svg aria-hidden="true" className="pointer-events-none absolute left-0 top-0 z-40 overflow-visible"
          width={1} height={1} fill="none" strokeLinecap="round">
          <g ref={setWireFront}/>
          {focused&&<NodeFocusRing node={focused} zoom={zoom} id={ringId}/>}
        </svg>
      </div>

      {/* Marquee Selection Box */}
      {marquee && (
        <div
          style={{
            left: Math.min(marquee.x1, marquee.x2),
            top: Math.min(marquee.y1, marquee.y2),
            width: Math.abs(marquee.x2 - marquee.x1),
            height: Math.abs(marquee.y2 - marquee.y1),
          }}
          className="pointer-events-none fixed z-30 rounded-lg border border-ui-400/70 bg-ui-400/10"
        />
      )}

      {/* Empty Canvas Guide (when 0 nodes) */}
      {!managed&&nodes.length === 0 && <EmptyCanvasGuide onQuickCreate={handleQuickCreate} />}

      {/* Multi-Selection Dashed Frame + LibTV Floating Action Bar (when 2+ nodes selected) */}
      <MultiSelectToolbar
        selectedNodes={storyboardOpen||reviewing?[]:selectedNodesList}
        panX={panX}
        panY={panY}
        zoom={zoom}
        onAddDownstreamFromSelection={openSelectionMenu}
      />

      {!reviewing&&!storyboardOpen&&!suspended&&activeConsoleNode?.kind==='image'&&activeConsoleNode.mediaUrl&&
        <ImageActions key={activeConsoleNode.id} node={activeConsoleNode}
          x={panX+(activeConsoleNode.x+activeConsoleNode.width/2)*zoom}
          y={panY+activeConsoleNode.y*zoom-34*zoom}/>}
      {/* Signature LibTV Bottom Floating Console for selected Video / Image node */}
      {!reviewing&&!storyboardOpen&&!suspended&&activeConsoleNode?.kind==='audio'&&(
        <React.Suspense fallback={null}>
          <AudioPanel key={activeConsoleNode.id} node={activeConsoleNode}
            x={panX+(activeConsoleNode.x+activeConsoleNode.width/2)*zoom}
            y={panY+activeConsoleNode.y*zoom}
            bottom={panY+(activeConsoleNode.y+activeConsoleNode.height)*zoom}/>
        </React.Suspense>
      )}
      {!reviewing&&!storyboardOpen&&!suspended&&activeConsoleNode && activeConsoleNode.kind!=='audio' && (
        <NodeFloatingConsole
          node={activeConsoleNode}
          screenX={panX + (activeConsoleNode.x + activeConsoleNode.width / 2) * zoom}
          screenBottomY={panY + (activeConsoleNode.y + activeConsoleNode.height + 24) * zoom}
        />
      )}

      {/* Sleek Bottom Editor Preview Dock (triggered by left rail 剪辑器 or 去剪辑) */}
      <React.Suspense fallback={null}>
        <BottomEditorDock />
      </React.Suspense>

      {/* Double-click `添加节点` Menu */}
      {addMenu && (
        <AddNodeMenu
          x={addMenu.screenX}
          y={addMenu.screenY}
          onSelectNode={(kind: NodeKind) => {
            addNode(kind, addMenu.worldX - 160, addMenu.worldY - 90);
          }}
          onUploadFile={() => {
            pendingUploadPos.current = { x: addMenu.worldX - 150, y: addMenu.worldY - 90 };
            uploadInputRef.current?.click();
          }}
          onOpenHistory={() => openAssetModal('history')}
          onClose={() => setAddMenu(null)}
        />
      )}

      {/* Port `+` Type-Aware `添加上下文` Menu */}
      {contextMenu && (
        <AddContextMenu
          x={contextMenu.screenX}
          y={contextMenu.screenY}
          anchorNode={contextMenu.anchorNode}
          inputs={contextMenu.inputs}
          direction={contextMenu.direction}
          existingNodes={nodes}
          onCreateAndConnect={(kind: NodeKind) => {
            const anchor = contextMenu.anchorNode;
            if(contextMenu.inputs){
              const inputs=contextMenu.inputs.map(n=>byId.get(n.id)).filter((n):n is CanvasNode=>!!n)
              if(!inputs.length)return
              const box=groupBox(inputs,exactGroup(groups,inputs.map(n=>n.id)))
              const created=useStudioStore.getState().addDownstream(kind,box.x+box.width+110,
                box.y+(box.height-NODE_DEFAULTS[kind].height)/2,inputs.map(n=>n.id))
              if(created){
                const right=panX+(created.x+created.width)*zoom
                if(right>window.innerWidth-48)setViewport(panX-(right-(window.innerWidth-72)),panY,zoom)
              }
              return
            }
            const offset = contextMenu.direction === 'upstream' ? -(anchor.width + 110) : anchor.width + 110;
            const targetX = anchor.x + offset;
            const created = addNode(kind, targetX, anchor.y);
            if (contextMenu.direction === 'upstream') {
              addEdge(
                created.id,
                anchor.id,
                kind === 'skill' ? 'skill' : kind === 'lora' ? 'lora' : kind === 'image' ? 'first_frame' : kind === 'audio' ? 'audio' : 'context',
                kind === 'skill' ? 'Skill 注入' : kind === 'lora' ? 'LoRA 0.85x' : undefined
              );
              // Ensure newly created upstream node stays comfortably inside the visible viewport
              const screenLeft = panX + created.x * zoom;
              if (screenLeft < 48) {
                setViewport(panX + (72 - screenLeft), panY, zoom);
              }
            } else {
              addEdge(
                anchor.id,
                created.id,
                anchor.kind === 'skill' ? 'skill' : anchor.kind === 'lora' ? 'lora' : anchor.kind === 'image' ? 'first_frame' : 'context',
                anchor.kind === 'skill' ? 'Skill 注入' : anchor.kind === 'lora' ? `LoRA ${(anchor.loraData?.strength ?? 0.85).toFixed(2)}x` : undefined
              );
              const screenRight = panX + (created.x + created.width) * zoom;
              if (screenRight > window.innerWidth - 48) {
                setViewport(panX - (screenRight - (window.innerWidth - 72)), panY, zoom);
              }
            }
          }}
          onConnectExisting={(existingId) => {
            if (contextMenu.direction === 'upstream') {
              addEdge(existingId, contextMenu.anchorNode.id, 'ref_image', '参考');
            } else {
              addEdge(contextMenu.anchorNode.id, existingId, 'context');
            }
          }}
          onClose={() => setContextMenu(null)}
        />
      )}

      {/* Minimal Bottom-Left Toolbar + Bottom-Right `创作Agent` + Toggleable Minimap */}
      <BottomToolbar onFitView={() => fitView(canvasRef.current?.clientWidth||window.innerWidth, window.innerHeight)} />
      {!managed&&!storyboardOpen&&<Minimap />}

      {/* Creation Agent Drawer */}
      <React.Suspense fallback={null}>
        <Assistant storyboard={storyboardOpen} />
      </React.Suspense>

      {/* Active Canvas Pick Mode Banner */}
      {agentPickMode && (
        <div
          data-keep-agent="true"
          className="fixed top-[60px] left-1/2 z-[45] flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-ui-400/50 bg-[#222222]/95 px-4 py-1.5 text-[12px] text-ui-100 shadow-[0_12px_36px_rgba(210,210,210,0.28)] backdrop-blur-xl"
        >
          <span className="h-2 w-2 animate-pulse rounded-full bg-ui-400" />
          <span>画布拾取模式：点击任意画布节点即可加入创作Agent上下文</span>
          <button
            type="button"
            onClick={() => setAgentPickMode(false)}
            className="rounded-full bg-white/10 px-2 py-0.5 text-[10.5px] text-white hover:bg-white/20"
          >
            完成
          </button>
        </div>
      )}

      {/* Asset History, Hardware, Render Queue, Video Tools & Lightbox Modals */}
      <Dialogs/>

      {/* Decoupled Full Workspace Panels (Script / Multi-Track Editor / Audio) */}
      {expandedNode && (
        <React.Suspense fallback={<div role="status" className="fixed top-1/2 left-1/2 z-[9999] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-white/10 bg-[#18181b]/95 px-4 py-2 text-xs text-zinc-200 shadow-xl">正在加载工作台面板…</div>}>
          {(expandedNode.kind === 'script' || expandedNode.kind === 'script_legacy') && (
            <ScriptPanel node={expandedNode} onClose={() => setExpandedPanelNode(null)} />
          )}
          {expandedNode.kind === 'editor' && (
            <EditorPanel node={expandedNode} onClose={() => setExpandedPanelNode(null)} />
          )}

          {expandedNode.kind === 'skill' && (
            <SkillPanel node={expandedNode} onClose={() => setExpandedPanelNode(null)} />
          )}
        </React.Suspense>
      )}

      {/* Subtle Floating Toasts (top-right below TopHeader so they never overlap CanvasMinimap, AgentDrawer, or modal buttons) */}
      <div className="pointer-events-none fixed top-[58px] right-5 z-[95] flex flex-col items-end gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`rounded-xl border px-3.5 py-2 text-[12px] shadow-xl backdrop-blur-xl ${
              t.tone === 'error'
                  ? 'border-rose-400/35 bg-[#2A161A]/95 text-rose-200'
                  : 'border-white/10 bg-[#1E1E1F]/95 text-zinc-200'
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
};
