import {StorageSettings} from './StorageSettings'
import {createPortal} from 'react-dom'
import {CanvasUpdate} from './CanvasUpdate'
import {CloudComputeDrawer} from './CloudComputeDrawer'
import {HardDrive} from 'lucide-react'
import React, { useEffect, useState } from 'react';
import {
  X,
  Settings,
  Clock,
  Eraser,
  SlidersHorizontal,
  Cpu,
  FolderOpen,
  Save,
  RotateCcw,
  Trash2,
  Download,
  Archive,
  Loader2,
  Check,
  Cloud,
  KeyRound,
  Wifi,
  Power,
  Terminal,
  Grid,
  Map as MapIcon,
} from 'lucide-react';
import { useStudioStore } from '../store/studioStore';
import { api } from '../services/api';
export type SettingsModalTab='cloud'|'autosave'|'storage'|'canvas'|'update'
interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsModalTab;
  onOpenFolderPicker: (initialDir: string, onPicked: (dir: string) => void) => void;
  onClose: () => void;
}

export class SettingsBoundary extends React.Component<{close:()=>void,children:React.ReactNode}> {
  state={failed:false}
  static getDerivedStateFromError(){return {failed:true}}
  render(){
    return createPortal(this.state.failed?<div className="fixed inset-0 z-[300] grid place-items-center bg-black/60">
      <div role="alert" className="rounded-xl bg-neutral-900 p-5 text-sm text-white">设置暂时无法打开
        <button className="ml-4" onClick={this.props.close}>返回画布</button>
      </div>
    </div>:this.props.children,document.body)
  }
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialTab = 'cloud',
  onOpenFolderPicker,
  onClose,
}) => {
  const autosaveSettings = useStudioStore((s) => s.autosaveSettings);
  const autosaveSnapshots = useStudioStore((s) => s.autosaveSnapshots);
  const autosavesDir = useStudioStore((s) => s.autosavesDir);
  const refreshAutosave = useStudioStore((s) => s.refreshAutosave);
  const updateAutosaveSettings = useStudioStore((s) => s.updateAutosaveSettings);
  const triggerAutosaveSnapshot = useStudioStore((s) => s.triggerAutosaveSnapshot);
  const restoreAutosaveSnapshot = useStudioStore((s) => s.restoreAutosaveSnapshot);
  const deleteAutosaveSnapshot = useStudioStore((s) => s.deleteAutosaveSnapshot);
  const saveToServer = useStudioStore((s) => s.saveToServer);
  const snapToGrid = useStudioStore((s) => s.snapToGrid);
  const toggleSnapGrid = useStudioStore((s) => s.toggleSnapGrid);
  const minimapOpen = useStudioStore((s) => s.minimapOpen);
  const toggleMinimap = useStudioStore((s) => s.toggleMinimap);
  const toolMode = useStudioStore((s) => s.toolMode);
  const setToolMode = useStudioStore((s) => s.setToolMode);
  const pushToast = useStudioStore((s) => s.pushToast);

  const [tab, setTab] = useState<SettingsModalTab>(initialTab);
  const [dirDraft, setDirDraft] = useState('');
  const [savingDir, setSavingDir] = useState(false);
  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    refreshAutosave();
  },[open,initialTab,refreshAutosave]);
  useEffect(() => {
    setDirDraft(autosaveSettings.customDir || autosavesDir || '');
  }, [autosaveSettings.customDir, autosavesDir]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleApplyDir = async (nextDir: string) => {
    setSavingDir(true);
    try {
      await updateAutosaveSettings({ customDir: nextDir.trim() });
    } finally {
      setSavingDir(false);
    }
  };

  const navItems: Array<{ id: SettingsModalTab; label: string; Icon: React.ComponentType<{ className?: string }> }> = [
    {id:'cloud',label:'生成账号',Icon:Cloud},
    {id:'storage',label:'存储管理',Icon:HardDrive},
    {id:'autosave',label:'保存与备份',Icon:Clock},
    { id: 'canvas', label: '画布与快捷键', Icon: SlidersHorizontal },
    {id:'update',label:'软件更新',Icon:Download},
  ];
  return (
    <div
      onMouseDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[85] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
    >
      <div className="flex h-[580px] max-h-[88vh] w-[780px] max-w-[94vw] flex-col overflow-hidden rounded-2xl border border-white/[0.12] bg-[#16171b]/[0.95] shadow-[0_28px_80px_rgba(0,0,0,0.85)] backdrop-blur-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-white">
            <Settings className="h-4 w-4 text-ui-400" />
            <span>系统设置 · Hig画布</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1">
          {/* Left Tab Rail */}
          <div className="w-[178px] shrink-0 border-r border-white/[0.07] bg-black/25 p-2.5 space-y-1">
            {navItems.map(({ id, label, Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[12px] transition-colors ${
                    active
                      ? 'bg-ui-500/[0.18] text-ui-100 font-medium border border-ui-400/30'
                      : 'border border-transparent text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100'
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-ui-300' : 'text-zinc-500'}`} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* Right Content Panel */}
          <div className="flex-1 overflow-y-auto p-5 text-[12px] space-y-4">
            {/* TAB 1: AUTOSAVE & PATHS */}
            {tab==='update'&&<CanvasUpdate save={()=>saveToServer(true)}/>}
            {tab==='cloud'&&<CloudComputeDrawer embedded/>}
            {tab==='storage'&&<StorageSettings/>}
            {tab === 'autosave' && (
              <>
                <div className="rounded-2xl border border-white/10 bg-white/[.035] p-4">
                  <div className="text-sm font-semibold">智能自动保存 <span className="ml-2 text-xs text-ui-300">已启用</span></div>
                  <p className="mt-2 leading-5 text-zinc-400">编辑停顿约 0.8 秒后保存当前项目。拖动时暂缓写入，切换浏览器标签时尝试立即保存。Ctrl + S 可随时手动保存。</p>
                </div>
                <IdleSetting/>
                <div className="rounded-2xl border border-white/[0.08] bg-black/30 p-4 space-y-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[13px] font-medium text-white">定时备份历史版本</div>
                      <div className="mt-0.5 text-[11px] text-zinc-400">
                        {autosaveSettings.enabled
                          ? `已开启：每 ${autosaveSettings.intervalMinutes} 分钟自动留档备份，超过 ${autosaveSettings.maxFiles} 份自动清理最早第 1 份`
                          : '已关闭定时备份，当前项目仍会智能保存'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => updateAutosaveSettings({ enabled: !autosaveSettings.enabled })}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        autosaveSettings.enabled ? 'bg-ui-500' : 'bg-white/15'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                          autosaveSettings.enabled ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Interval */}
                  <div className="space-y-1.5 border-t border-white/[0.06] pt-3">
                    <div className="text-[11px] text-zinc-400">备份间隔</div>
                    <div className="grid grid-cols-3 gap-2">
                      {([5, 10, 30] as const).map((mins) => {
                        const active = autosaveSettings.enabled && autosaveSettings.intervalMinutes === mins;
                        return (
                          <button
                            key={mins}
                            type="button"
                            onClick={() => updateAutosaveSettings({ enabled: true, intervalMinutes: mins })}
                            className={`rounded-xl border py-2 text-[11.5px] font-medium transition-colors ${
                              active
                                ? 'border-ui-400/55 bg-ui-500/20 text-ui-100'
                                : 'border-white/[0.08] bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09] hover:text-white'
                            }`}
                          >
                            {mins} 分钟一次
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Rolling Retention Count */}
                  <div className="space-y-1.5 border-t border-white/[0.06] pt-3">
                    <div className="flex items-center justify-between text-[11px] text-zinc-400">
                      <span>循环保留快照上限</span>
                      <span className="text-zinc-500">超出自动清理最早的第 1 份</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {[3, 5, 10].map((cnt) => {
                        const active = autosaveSettings.maxFiles === cnt;
                        return (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => updateAutosaveSettings({ maxFiles: cnt })}
                            className={`rounded-xl border py-1.5 text-[11.5px] font-medium transition-colors ${
                              active
                                ? 'border-ui-400/50 bg-ui-500/20 text-ui-100'
                                : 'border-white/[0.08] bg-white/[0.04] text-zinc-300 hover:bg-white/[0.09] hover:text-white'
                            }`}
                          >
                            最多保留 {cnt} 份
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Custom Save Directory (Uses Instant Zero-Hang In-App Folder Browser!) */}
                  <div className="space-y-2 border-t border-white/[0.06] pt-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11.5px] font-medium text-zinc-200">历史备份目录（支持自定义路径）</span>
                      {autosaveSettings.customDir && (
                        <button
                          type="button"
                          onClick={() => handleApplyDir('')}
                          className="text-[11px] text-ui-300 hover:text-ui-200 hover:underline"
                        >
                          恢复默认目录
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        value={dirDraft}
                        onChange={(e) => setDirDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && dirDraft.trim()) {
                            handleApplyDir(dirDraft);
                          }
                        }}
                        placeholder="输入或浏览选择本地文件夹，如 D:\QiyuBackups"
                        className="min-w-0 flex-1 rounded-xl border border-white/[0.12] bg-black/50 px-3 py-2 font-mono text-[11px] text-zinc-100 placeholder-zinc-500 outline-none focus:border-ui-400/60 select-text"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onOpenFolderPicker(dirDraft || autosavesDir || '', async (pickedPath) => {
                            setDirDraft(pickedPath);
                            await handleApplyDir(pickedPath);
                          })
                        }
                        className="flex shrink-0 items-center gap-1.5 rounded-xl border border-ui-400/35 bg-ui-500/[0.18] px-3 py-2 text-[11.5px] font-medium text-ui-100 hover:bg-ui-500/[0.28]"
                      >
                        <FolderOpen className="h-3.5 w-3.5 text-ui-300" />
                        <span>浏览目录</span>
                      </button>
                      {dirDraft.trim() !== (autosavesDir || '').trim() && (
                        <button
                          type="button"
                          disabled={savingDir}
                          onClick={() => handleApplyDir(dirDraft)}
                          className="flex shrink-0 items-center gap-1 rounded-xl bg-ui-500 px-3 py-2 text-[11.5px] font-semibold text-zinc-950 hover:bg-ui-400 disabled:opacity-50"
                        >
                          {savingDir ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                          <span>应用</span>
                        </button>
                      )}
                    </div>
                    <div className="text-[10.5px] text-zinc-500">
                      当前生效目录：<span className="font-mono text-zinc-300 break-all">{autosavesDir || '默认目录'}</span>
                    </div>
                  </div>
                </div>

                {/* Quick Actions + Snapshots History */}
                <div className="rounded-2xl border border-white/[0.08] bg-black/30 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12.5px] font-medium text-white">
                      历史快照 ({autosaveSnapshots.length}/{autosaveSettings.maxFiles})
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => saveToServer()}
                        className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-white/10"
                      >
                        <Save className="h-3 w-3" /> 立即保存
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerAutosaveSnapshot('manual')}
                        className="flex items-center gap-1 rounded-lg border border-ui-400/35 bg-ui-500/20 px-2.5 py-1 text-[11px] font-medium text-ui-100 hover:bg-ui-500/30"
                      >
                        <Clock className="h-3 w-3" /> 立即备份快照
                      </button>
                      <a
                        href="/api/backup/export"
                        download
                        className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-white/10"
                      >
                        <Download className="h-3 w-3" /> 导出 JSON
                      </a>
                      <a
                        href="/api/backup/export-zip"
                        download
                        className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[11px] text-ui-300 hover:bg-white/10"
                      >
                        <Archive className="h-3 w-3" /> 导出完整包
                      </a>
                    </div>
                  </div>

                  {autosaveSnapshots.length === 0 ? (
                    <div className="rounded-xl bg-white/[0.02] py-4 text-center text-[11px] text-zinc-500">
                      当前目录暂无备份快照，点击上方「立即备份快照」或等待定时保存生成
                    </div>
                  ) : (
                    <div className="max-h-[180px] space-y-1.5 overflow-y-auto pr-0.5">
                      {autosaveSnapshots.map((snap, idx) => {
                        const d = new Date(snap.createdAt);
                        const labelTime = Number.isFinite(d.getTime())
                          ? `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`
                          : snap.filename;
                        return (
                          <div
                            key={snap.filename}
                            className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 text-[11.5px] text-zinc-100">
                                <span className="font-mono">{labelTime}</span>
                                {idx === 0 && (
                                  <span className="rounded bg-ui-500/20 px-1.5 py-0.5 text-[9.5px] text-ui-300">最新</span>
                                )}
                                <span className="text-[10.5px] text-zinc-400 truncate">{snap.projectName}</span>
                              </div>
                              <div className="text-[10px] text-zinc-500">
                                {snap.nodeCount} 节点 · {snap.sizeKB} KB · {snap.reason === 'manual' ? '手动快照' : '定时自动'}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  restoreAutosaveSnapshot(snap.filename);
                                  onClose();
                                }}
                                className="flex items-center gap-1 rounded-lg bg-ui-500/20 px-2 py-1 text-[10.5px] text-ui-200 hover:bg-ui-500/35"
                              >
                                <RotateCcw className="h-3 w-3" /> 恢复
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteAutosaveSnapshot(snap.filename)}
                                className="rounded-lg p-1.5 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-300"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
            {tab === 'canvas' && (
              <>
                <div className="rounded-2xl border border-white/[0.08] bg-black/30 p-4 space-y-3">
                  <div className="text-[13px] font-medium text-white">画布操作偏好</div>
                  <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <Grid className="h-4 w-4 text-ui-400" />
                      <div>
                        <div className="font-medium text-zinc-100">节点网格自动吸附</div>
                        <div className="text-[10.5px] text-zinc-400">拖动节点时按 24px 网格自动对齐排布</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleSnapGrid()}
                      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                        snapToGrid ? 'bg-ui-500' : 'bg-white/15'
                      }`}
                    >
                      <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${snapToGrid ? 'translate-x-4' : 'translate-x-1'}`} />
                    </button>
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <MapIcon className="h-4 w-4 text-ui-400" />
                      <div>
                        <div className="font-medium text-zinc-100">显示画布缩略小地图</div>
                        <div className="text-[10.5px] text-zinc-400">在画布左下角显示全局鸟瞰导航图（快捷键 M）</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleMinimap()}
                      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                        minimapOpen ? 'bg-ui-500' : 'bg-white/15'
                      }`}
                    >
                      <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${minimapOpen ? 'translate-x-4' : 'translate-x-1'}`} />
                    </button>
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2.5">
                    <div>
                      <div className="font-medium text-zinc-100">默认鼠标工具模式</div>
                      <div className="text-[10.5px] text-zinc-400">随时可用 V（选择框选）或 C（快捷连线）切换</div>
                    </div>
                    <div className="flex items-center gap-1 rounded-lg bg-black/40 p-1">
                      <button
                        type="button"
                        onClick={() => setToolMode('select')}
                        className={`rounded-md px-2.5 py-1 text-[11px] ${toolMode === 'select' ? 'bg-ui-500/25 text-ui-200 font-medium' : 'text-zinc-400 hover:text-white'}`}
                      >
                        选择 (V)
                      </button>
                      <button
                        type="button"
                        onClick={() => setToolMode('connect')}
                        className={`rounded-md px-2.5 py-1 text-[11px] ${toolMode === 'connect' ? 'bg-ui-500/25 text-ui-200 font-medium' : 'text-zinc-400 hover:text-white'}`}
                      >
                        连线 (C)
                      </button>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-white/[0.08] bg-black/30 p-4 space-y-2">
                  <div className="text-[13px] font-medium text-white">常用画布 & 视频全屏快捷键</div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] text-zinc-400">
                    <div><span className="font-mono text-zinc-200">Ctrl + S</span> · 立即保存工程</div>
                    <div><span className="font-mono text-zinc-200">Ctrl + Z / Y</span> · 撤销 / 重做</div>
                    <div><span className="font-mono text-zinc-200">空格 + 拖动</span> · 平移无限画布</div>
                    <div><span className="font-mono text-zinc-200">单选视频按 F</span> · 一键全屏看片</div>
                    <div><span className="font-mono text-zinc-200">全屏 · 空格 / K</span> · 播放 / 暂停</div>
                    <div><span className="font-mono text-zinc-200">全屏 · ← / →</span> · 快退 / 快进 2s（Shift 5s）</div>
                    <div><span className="font-mono text-zinc-200">全屏 · , / .</span> · 暂停时逐帧前后步进</div>
                    <div><span className="font-mono text-zinc-200">全屏 · ↑ / ↓ / M</span> · 音量调节 / 静音</div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

function IdleSetting(){
  const [enabled,set]=useState<boolean>()
  const [pending,busy]=useState(false)
  const [error,warn]=useState(false)
  async function sync(value?:boolean){
    busy(true);warn(false)
    try{
      const r=await fetch('/api/system/idle',value===undefined?{cache:'no-store'}:{
        method:'POST',headers:{'Content-Type':'application/json','X-Hig-Idle':'1'},body:JSON.stringify({enabled:value})
      })
      const result=await r.json()
      if(!r.ok||typeof result.enabled!=='boolean')throw Error()
      set(result.enabled)
    }catch{warn(true)}finally{busy(false)}
  }
  useEffect(()=>{void sync()},[])
  return <div className="rounded-2xl border border-white/10 bg-white/[.035] p-4">
    <label className="flex justify-between text-sm font-semibold">闲置 6 小时后关闭画布服务
      <input type="checkbox" checked={!!enabled} disabled={pending||enabled===undefined} onChange={e=>sync(e.target.checked)} style={{accentColor:'var(--hig-accent)'}}/>
    </label>
    <p className="mt-2 leading-5 text-zinc-400">所有标签页均闲置或已关闭时生效。保存、生成和对话期间暂缓关闭。重新启动需先启用书签启动。</p>
    {error&&<button onClick={()=>sync()}>无法同步设置，点击重试</button>}
  </div>
}
