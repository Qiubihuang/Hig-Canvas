import {exactGroup,groupBox,groupPadding} from '../groupLayout'
import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  FolderPlus,
  Copy,
  Group,
  Download,
  MessageSquarePlus,
  ScrollText,
  Clapperboard,
  Plus,
  Ungroup,
  Check,
  X,
  Play,
} from 'lucide-react';
import type { CanvasNode } from '../types/canvas';
import { useStudioStore } from '../store/studioStore';
import { api } from '../services/api';

const colors=['#7A7A7A','#E74C3C','#F28A2E','#F4B740','#2ECC71','#08B6DD','#3B82F6','#8B5CF6','#F63B97','#E6E6E6']
const colorNames=['灰色','红色','橙色','黄色','绿色','青色','蓝色','紫色','粉色','白色']
const layouts={grid:'宫格排列',row:'水平排列',column:'垂直排列'} as const
function ArrangementIcon({mode}:{mode:keyof typeof layouts}){
 return <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
   {mode==='grid'?Array.from({length:9},(_,i)=><rect key={i} x={1+i%3*5} y={1+Math.floor(i/3)*5} width="4" height="4" rx="1.15" opacity={i===4?1:(i===3||i===5) ? 0.7 : 0.32}/>)
   :<g transform={mode==='column'?'rotate(90 8 8)':undefined}>
    <path d="M1 8h14" stroke="currentColor" opacity=".5"/><rect x="3" y="3" width="2.5" height="10" rx="1.25"/><rect x="10" y="4" width="2.5" height="8" rx="1.25"/>
   </g>}
 </svg>
}

interface Props {
  selectedNodes: CanvasNode[];
  panX: number;
  panY: number;
  zoom: number;
  onAddDownstreamFromSelection: (worldX: number, worldY: number, anchorNode: CanvasNode) => void;
}

/**
 * Exact LibTV Multi-Selection Dashed Bounding Box + Floating Action Pill Bar
 * Matches user reference: 排列下拉 | 保存到资产 | 创建副本 | 打组 v | 下载 | 添加到Chat | 创建为Skill | [去剪辑]
 */
export const MultiSelectToolbar: React.FC<Props> = ({
  selectedNodes,
  panX,
  panY,
  zoom,
  onAddDownstreamFromSelection,
}) => {
  const alignSelected = useStudioStore((s) => s.alignSelected);
  const duplicateNodes = useStudioStore((s) => s.duplicateNodes);
  const groupSelected = useStudioStore((s) => s.groupSelected);
  const ungroupSelected = useStudioStore((s) => s.ungroupSelected);
  const attachNodesToAgent = useStudioStore((s) => s.attachNodesToAgent);
  const sendSelectedToEditor = useStudioStore((s) => s.sendSelectedToEditor);
  const runSelectedChain = useStudioStore((s) => s.runSelectedChain);
  const saveSelectionAsSkill = useStudioStore((s) => s.saveSelectionAsSkill);
  const refreshAssets = useStudioStore((s) => s.refreshAssets);
  const pushToast = useStudioStore((s) => s.pushToast);
  const edges = useStudioStore((s) => s.edges);
  const activeSidebarTab = useStudioStore((s) => s.activeSidebarTab);

  const [openDrop, setOpenDrop] = useState<null | 'align' | 'color' | 'group' | 'skill'>(null);
  const [skillName, setSkillName] = useState('');

  useEffect(() => {
    if (!openDrop) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest(`[data-ms-drop="${openDrop}"]`)) {
        setOpenDrop(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenDrop(null);
    };
    window.addEventListener('mousedown', onOutside, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onOutside, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [openDrop]);

  const groups=useStudioStore(s=>s.groups)
  const drag=React.useRef<{x:number,y:number,p:number[],corner:number}|null>(null)
  const selectionKey=selectedNodes.map(n=>n.id).join('|')
  useEffect(()=>setOpenDrop(null),[selectionKey])
  if (selectedNodes.length < 2) return null;

  const ids = selectedNodes.map((n) => n.id);
  const group=exactGroup(groups,ids)
  const {x:minX,y:minY,width,height}=groupBox(selectedNodes,group)
  const maxX=minX+width,maxY=minY+height
  function patchGroup(patch:Partial<import('../types/canvas').NodeGroup>){
    useStudioStore.setState(s=>({groups:s.groups.map(g=>g.id===group?.id?{...g,...patch}:g)}))
  }
  const boxLeft = panX + minX * zoom;
  const boxTop = panY + minY * zoom;
  const boxW = (maxX - minX) * zoom;
  const boxH = (maxY - minY) * zoom;

  const minSafeLeft = activeSidebarTab ? 392 : 74;
  const estimatedBarW = Math.min(group?536:740, window.innerWidth - minSafeLeft - 16);
  const idealBarLeft = boxLeft + boxW / 2 - estimatedBarW / 2;
  const barLeft = Math.max(minSafeLeft, Math.min(idealBarLeft, window.innerWidth - estimatedBarW - 16));
  const barTop = Math.max(58, Math.min(boxTop - (group?70:50), window.innerHeight - 104));

  const hasGrouped = selectedNodes.some((n) => Boolean(n.groupId));
  const chainableCount = selectedNodes.filter((n) => n.kind === 'video' || n.kind === 'image').length;
  const rightmostNode = [...selectedNodes].sort((a, b) => b.x + b.width - (a.x + a.width))[0];

  const handleSaveToAssets = async () => {
    const withMedia = selectedNodes.filter((n) => n.mediaUrl || n.audioData?.url || n.directorData?.snapshotUrl);
    if (withMedia.length === 0) {
      pushToast('选中节点暂无已生成的图片/视频/音频，请先生成后再保存到资产库', 'info');
      return;
    }
    let count = 0;
    for (const n of withMedia) {
      const url = n.mediaUrl || n.audioData?.url || n.directorData?.snapshotUrl;
      if (!url) continue;
      const type = n.kind === 'video' ? 'video' : n.kind === 'audio' ? 'audio' : 'image';
      await api
        .bookmarkAsset({
          name: n.title,
          type,
          url,
          resolution: n.resolution,
          duration: n.duration,
          prompt: n.prompt,
        })
        .catch(() => {});
      count += 1;
    }
    await refreshAssets();
    pushToast(`已将 ${count} 个节点素材保存到「资产库 → 我保存的」`, 'success');
  };

  const handleDownloadSelected = () => {
    const withMedia = selectedNodes.filter((n) => n.mediaUrl || n.audioData?.url);
    if (withMedia.length > 0) {
      withMedia.forEach((n) => {
        const url = n.mediaUrl || n.audioData?.url;
        if (!url) return;
        const a = document.createElement('a');
        a.href = url;
        a.download = `${n.title.replace(/[^\w\u4e00-\u9fa5-]+/g, '_')}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      });
      pushToast(`已触发下载 ${withMedia.length} 个选中素材文件`, 'success');
      return;
    }
    // Otherwise export selected subgraph JSON
    const idSet = new Set(ids);
    const bundle = {
      exportedAt: new Date().toISOString(),
      nodes: selectedNodes,
      edges: edges.filter((e) => idSet.has(e.sourceId) && idSet.has(e.targetId)),
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `libtv_subgraph_${selectedNodes.length}nodes.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('已导出选中子图 JSON 工程文件', 'success');
  };

  const handleCreateSkill = async () => {
    const finalName = skillName.trim() || `多镜头 Skill (${selectedNodes.length}节点)`;
    await saveSelectionAsSkill(finalName, ids);
    setSkillName('');
    setOpenDrop(null);
  };

  return (
    <>
      {/* Dashed Selection Bounding Frame (Screen Space overlay synced to World) */}
      <div
        style={{ left: boxLeft, top: boxTop, width: boxW, height: boxH }}
        className={'pointer-events-none fixed z-20 '+(group?'':'rounded-[12px] border border-dashed border-white/50 bg-white/[0.05]')}
      >
        {group&&!group.collapsed&&[0,1,2,3].map(corner=><button key={corner} type="button" aria-label="调整分组边界"
          className="group-corner" style={{left:corner%2?'100%':0,top:corner>1?'100%':0,cursor:corner===0||corner===3?'nwse-resize':'nesw-resize'}}
          onPointerDown={e=>{
            if(e.button!==0)return
            e.preventDefault();e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId)
            useStudioStore.getState().pushHistory()
            drag.current={x:e.clientX,y:e.clientY,p:group.padding??groupPadding,corner}
          }} onPointerMove={e=>{
            const d=drag.current
            if(!d||d.corner!==corner)return
            const p=[...d.p],i=corner%2?2:0,j=corner>1?3:1
            p[i]=Math.max(12,p[i]+(i===0?-1:1)*(e.clientX-d.x)/zoom)
            p[j]=Math.max(12,p[j]+(j===1?-1:1)*(e.clientY-d.y)/zoom)
            patchGroup({padding:p})
          }} onLostPointerCapture={()=>{drag.current=null}}/>)}
        {/* External Right `+` Port on selection frame */}
        <button
          type="button"
          title="从选区向右扩展下游节点"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onAddDownstreamFromSelection(maxX + 80, (minY + maxY) / 2 - 90, rightmostNode);
          }}
          className="pointer-events-auto absolute -right-11 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-[#1D1D20] text-zinc-200 shadow-lg transition-all hover:scale-110 hover:border-sky-400/70 hover:text-white"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>

      {/* LibTV Multi-Selection Floating Action Pill Bar */}
      <div
        style={{ left: barLeft, top: barTop, width:estimatedBarW, maxWidth: `calc(100vw - ${minSafeLeft + 16}px)` }}
        onMouseDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className="selection-bar fixed z-[38] flex items-center text-[12px] text-zinc-200"
        data-grouped={!!group}
      >
        {group&&<div data-ms-drop="color" className="relative">
          <button title="分组颜色" aria-label="分组颜色" aria-expanded={openDrop==='color'} onClick={()=>setOpenDrop(openDrop==='color'?null:'color')}>
            <span className="group-tint" style={{background:group.color?.startsWith('#')?group.color:colors[0]}}/>
          </button>
          {openDrop==='color'&&<div className="group-popup group-colors">
            {colors.map((color,i)=><button type="button" key={color} aria-label={colorNames[i]} aria-pressed={group.color===color}
              style={{backgroundColor:color}} onClick={()=>{
                if(group.color!==color){useStudioStore.getState().pushHistory();patchGroup({color})}
                setOpenDrop(null)
              }}/>)}
          </div>}
        </div>}
        <div className="relative" data-ms-drop="align">
          <button aria-label="排列方式" aria-expanded={openDrop==='align'} onClick={()=>setOpenDrop(openDrop==='align'?null:'align')}>
            <ArrangementIcon mode={group?.layout||'grid'}/><ChevronDown size={12} className={openDrop==='align'?'rotate-180':''}/>
          </button>
          {openDrop==='align'&&<div className="group-popup group-arrange">
            {(Object.keys(layouts) as Array<keyof typeof layouts>).map(mode=>
              <button key={mode} onClick={()=>{alignSelected(mode);setOpenDrop(null)}}>
                <ArrangementIcon mode={mode}/>{layouts[mode]}
              </button>)}
          </div>}
        </div>
        <div className="h-4 w-px bg-white/[0.09]" />

        {group?<><button disabled={!chainableCount} onClick={()=>runSelectedChain(ids)} title="按连线顺序生成，可能消耗积分"><Play size={15}/>整组执行</button>
          <button onClick={ungroupSelected}><Ungroup size={15}/>解组</button></>:<>
        {/* 2. 保存到资产 */}
        <button
          type="button"
          onClick={handleSaveToAssets}
          className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-zinc-200 transition-colors hover:bg-white/[0.09] hover:text-white"
        >
          <FolderPlus className="h-3.5 w-3.5 text-zinc-400" />
          <span>保存到资产</span>
        </button>

        {/* 3. 创建副本 */}
        <button
          type="button"
          onClick={() => duplicateNodes(ids)}
          className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-zinc-200 transition-colors hover:bg-white/[0.09] hover:text-white"
        >
          <Copy className="h-3.5 w-3.5 text-zinc-400" />
          <span>创建副本</span>
        </button>

        {/* 4. 打组 v (with sky-blue dot) */}
        <div className="relative" data-ms-drop="group" style={{display:"flex"}}>
          <button
            type="button"
            onClick={groupSelected}
            className="relative flex h-8 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-zinc-200 transition-colors hover:bg-white/[0.09] hover:text-white"
          >
            <Group className="h-3.5 w-3.5 text-zinc-400" />
            <span>打组</span>
            </button><button title="分组选项" onClick={()=>setOpenDrop(openDrop==='group'?null:'group')}><ChevronDown size={12}/>
            <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-sky-400" />
          </button>
          {openDrop === 'group' && (
            <div className="absolute left-0 top-[calc(100%+8px)] z-50 w-[156px] rounded-[14px] libtv-glass p-1.5 text-[12px]">
              <button
                type="button"
                onClick={() => { groupSelected(); setOpenDrop(null); }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-zinc-200 hover:bg-white/[0.08]"
              >
                <Group className="h-3.5 w-3.5 text-sky-400" />
                <span>打组 (Ctrl+G)</span>
              </button>
              <button
                type="button"
                disabled={!hasGrouped}
                onClick={() => { ungroupSelected(); setOpenDrop(null); }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-zinc-200 hover:bg-white/[0.08] disabled:opacity-40"
              >
                <Ungroup className="h-3.5 w-3.5 text-zinc-400" />
                <span>取消打组</span>
              </button>
              {chainableCount>=2&&<button type="button" className="flex w-full items-center gap-2 rounded-lg p-2 hover:bg-white/10"
                onClick={()=>{setOpenDrop(null);runSelectedChain(ids)}}><Play size={14}/>串行渲染</button>}
            </div>
          )}
        </div>

        </>}
        {/* 5. 下载 / 导出 */}
        <button
          type="button"
          onClick={handleDownloadSelected}
          title="下载选中素材或导出子图 JSON"
          className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-300 transition-colors hover:bg-white/[0.09] hover:text-white"
        >
          <Download className="h-3.5 w-3.5" />
        </button>

        <div className="h-4 w-px bg-white/[0.09]" />

        {!group&&<>
        {/* 6. 添加到Chat */}
        <button
          type="button"
          data-keep-agent="true"
          onClick={() => attachNodesToAgent(ids)}
          className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-zinc-200 transition-colors hover:bg-white/[0.09] hover:text-white"
        >
          <MessageSquarePlus className="h-3.5 w-3.5 text-zinc-400" />
          <span>添加到Chat</span>
        </button>

        </>}
        {/* 7. 创建为Skill */}
        <div className="relative" data-ms-drop="skill">
          <button
            type="button"
            onClick={() => setOpenDrop(openDrop === 'skill' ? null : 'skill')}
            className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-zinc-200 transition-colors hover:bg-white/[0.09] hover:text-white"
          >
            <ScrollText className="h-3.5 w-3.5 text-zinc-400" />
            <span>{group?'保存为 Skill':'创建为Skill'}</span>
          </button>
          {openDrop === 'skill' && (
            <div className="absolute right-0 top-[calc(100%+10px)] z-50 w-[264px] rounded-[16px] libtv-glass p-3 text-[12px]">
              <div className="mb-1.5 font-medium text-zinc-100">保存选区为可复用 Skill</div>
              <div className="mb-2 text-[11px] text-zinc-400">
                将当前 {selectedNodes.length} 个节点与连线保存，随时在「素材广场 → 我的Skill」一键生成。
              </div>
              <input
                autoFocus
                value={skillName}
                onChange={(e) => setSkillName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleCreateSkill()}
                placeholder={`如：H3 双镜头接续模板 (${selectedNodes.length}节点)`}
                className="w-full rounded-lg border border-white/10 bg-black/35 px-2.5 py-1.5 text-[12px] text-white outline-none focus:border-sky-400/60 select-text"
              />
              <div className="mt-2.5 flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setOpenDrop(null)}
                  className="flex items-center gap-1 rounded-lg bg-white/[0.07] px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-white/[0.12]"
                >
                  <X className="h-3 w-3" /> 取消
                </button>
                <button
                  type="button"
                  onClick={handleCreateSkill}
                  className="flex items-center gap-1 rounded-lg bg-sky-500 px-3 py-1 text-[11px] font-medium text-zinc-950 hover:bg-sky-400"
                >
                  <Check className="h-3 w-3" /> 保存 Skill
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 9. White Primary Pill: 去剪辑 */}
        <button
          type="button"
          onClick={() => sendSelectedToEditor(ids, false)}
          className="ml-1 flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full bg-zinc-100 px-3.5 text-[12px] font-semibold text-zinc-950 shadow transition-colors hover:bg-white"
        >
          <Clapperboard className="h-3.5 w-3.5" />
          <span>去剪辑</span>
        </button>
      </div>
    </>
  );
};
