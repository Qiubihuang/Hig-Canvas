import {ExpandableText} from '../ExpandableText'
import {skillSource} from '../ChatSkills'
import React, { useRef, useState } from 'react';
import {
  X,
  Upload,
  Save,
  Sparkles,
  ScrollText,
  RefreshCw,
  FolderOpen,
  Trash2,
  Check,
  Sliders,
} from 'lucide-react';
import type { CanvasNode, PromptSkillItem } from '../../types/canvas';
import { useStudioStore } from '../../store/studioStore';
import { api } from '../../services/api';

interface Props {
  node: CanvasNode;
  onClose: () => void;
}

const SAMPLE_SKILL_TEMPLATE = `---
name: 我的专属电影质感 Skill
description: 自定义画面风格、构图光影、镜头语言与可选 LoRA/CFG 参数
targets: t2i, edit, t2v, i2v, flf2v, ref2va
prompt_prefix: Masterpiece cinematic photography, dramatic lighting,
prompt_suffix: ultra-detailed textures, natural motion, film color grading, zero artifacts
negative_prompt: blurry, plastic skin, watermark, text, deformed anatomy
---
# 我的 Skill 创作规范

- 请保持角色面部与服饰细节绝对一致，避免闪烁与畸变。
- 光影注重层次对比与空气透视，运镜平稳自然。
`;

export const SkillPanel: React.FC<Props> = ({ node, onClose }) => {
  const promptSkills = useStudioStore((s) => s.promptSkills);
  const [query,setQuery]=useState('')
  const filtered=promptSkills.filter(sk=>[sk.name,skillSource(sk.id),sk.description,sk.filename].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const updateNode = useStudioStore((s) => s.updateNode);
  const refreshPromptSkills = useStudioStore((s) => s.refreshPromptSkills);
  const pushToast = useStudioStore((s) => s.pushToast);

  const sd = node.skillData || {
    name: node.title,
    rawContent: SAMPLE_SKILL_TEMPLATE,
    strength: 1.0,
    enabled: true,
    useLlmRewrite: true,
  };

  const [nameDraft, setNameDraft] = useState(sd.name || node.title);
  const [filenameDraft, setFilenameDraft] = useState(sd.filename || `${(sd.name || 'my_skill').replace(/\s+/g, '_')}.md`);
  const [contentDraft, setContentDraft] = useState(sd.rawContent || SAMPLE_SKILL_TEMPLATE);
  const [strength, setStrength] = useState(sd.strength ?? 1.0);
  const [useLlmRewrite, setUseLlmRewrite] = useState(sd.useLlmRewrite !== false);
  const [saving, setSaving] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);

  const applySkillItem = (sk: PromptSkillItem) => {
    setNameDraft(sk.name);
    setFilenameDraft(sk.filename);
    setContentDraft(sk.raw);
    updateNode(node.id, {
      title: `Skill · ${sk.name.slice(0, 14)}`,
      skillData: {
        skillId: sk.id,
        filename: sk.filename,
        name: sk.name,
        description: sk.description,
        promptPrefix: sk.promptPrefix,
        promptSuffix: sk.promptSuffix,
        negativePrompt: sk.negativePrompt,
        lora: sk.lora,
        loraStrength: sk.loraStrength,
        cfg: sk.cfg,
        steps: sk.steps,
        rawContent: sk.raw,
        strength,
        enabled: sd.enabled !== false,
        useLlmRewrite,
      },
    });
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const { skill } = await api.uploadPromptSkill(f);
      await refreshPromptSkills();
      applySkillItem(skill);
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
    e.target.value = '';
  };

  const handleSaveToDisk = async () => {
    setSaving(true);
    try {
      const { skill } = await api.savePromptSkill({
        filename: filenameDraft.trim() || `${nameDraft.trim() || 'custom_skill'}.md`,
        name: nameDraft.trim() || '自定义 Skill',
        content: contentDraft,
      });
      await refreshPromptSkills();
      applySkillItem(skill);
    } catch (err) {
      pushToast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleApplyNodeOnly = () => {
    updateNode(node.id, {
      title: `Skill · ${(nameDraft.trim() || '自定义技能').slice(0, 14)}`,
      skillData: {
        ...sd,
        name: nameDraft.trim() || '自定义 Skill',
        filename: filenameDraft.trim(),
        rawContent: contentDraft,
        strength,
        enabled: sd.enabled !== false,
        useLlmRewrite,
      },
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 node-panel-mask flex items-center justify-center p-5 backdrop-blur-sm"
      onMouseDown={onClose}
    >
      <input
        ref={fileRef}
        type="file"
        accept=".md,.txt,.json,text/markdown,text/plain,application/json"
        className="hidden"
        onChange={handleUploadFile}
      />

      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="flex h-[82vh] w-full max-w-[1040px] flex-col overflow-hidden rounded-[22px] border border-white/[0.11] bg-[#161618] shadow-[0_32px_90px_rgba(0,0,0,0.85)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-zinc-300">
              <ScrollText className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 text-[14px] font-semibold text-white">
                <span>编辑技能</span>
              </div>
              <div className="max-w-[320px] truncate text-xs text-zinc-400">{nameDraft}</div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-[12px] font-medium text-zinc-300 hover:bg-white/10"
            >
              <Upload className="h-3.5 w-3.5 shrink-0" /> 导入文件
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.08] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body Split */}
        <div className="flex min-h-0 flex-1">
          {/* Left Library Column: skills/ folder */}
          <div className="flex w-[280px] shrink-0 flex-col border-r border-white/[0.07] bg-[#131315]">
            <div className="flex items-center justify-between border-b border-white/[0.06] px-3.5 py-2.5">
              <span className="flex items-center gap-1.5 text-[12px] font-medium text-zinc-200">
                <FolderOpen className="h-3.5 w-3.5 text-zinc-300" />
                技能库 · {filtered.length}
              </span>
              <button
                type="button"
                onClick={async () => {
                  await refreshPromptSkills();

                }}
                title="刷新技能库"
                className="rounded-md p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>

            <input aria-label="搜索技能" placeholder="搜索名称、来源或描述" value={query}
              onChange={e=>setQuery(e.target.value)}
              className="mx-3 mt-3 rounded-xl bg-white/[.06] px-3 py-2 text-xs text-white outline-none focus:ring-1 focus:ring-white/25"/>
            {!filtered.length&&<p className="p-4 text-xs text-zinc-400">没有匹配的技能</p>}

            <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
              {filtered.map((sk) => {
                const active = filenameDraft === sk.filename;
                return (
                  <div
                    key={sk.id}
                    onClick={() => applySkillItem(sk)}
                    className={`group cursor-pointer rounded-xl border p-2.5 transition-all ${
                      active
                        ? 'border-white/20 bg-white/10'
                        : 'border-white/[0.06] bg-white/[0.02] hover:border-white/[0.15] hover:bg-white/[0.05]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="min-w-0">
                        <div className="truncate text-[12px] font-medium text-zinc-100">{sk.name}</div>
                        <div className="text-[11px] text-zinc-500">{skillSource(sk.id)}</div>
                      </div>
                      <button
                        type="button"
                        title="删除 Skill 文件"
                        onClick={async (e) => {
                          e.stopPropagation();
                          await api.deletePromptSkill(sk.id);
                          await refreshPromptSkills();
                          pushToast(`已删除 ${sk.name}`, 'info');
                        }}
                        className="rounded p-1 text-zinc-500 opacity-0 group-hover:opacity-100 hover:bg-rose-500/15 hover:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                    <div className="mt-1 line-clamp-2 text-[10.5px] text-zinc-400">{sk.description}</div>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {sk.lora && (
                        <span className="rounded bg-ui-500/20 px-1.5 py-0.5 text-[9.5px] text-ui-300">LoRA</span>
                      )}
                      {sk.promptPrefix && (
                        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9.5px] text-zinc-300">提示词注入</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Markdown / Parameter Editor */}
          <div className="flex min-w-0 flex-1 flex-col p-4">
            <div className="mb-3 grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">Skill 名称</label>
                <input
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  className="w-full rounded-xl border border-white/[0.09] bg-black/35 px-3 py-1.5 text-[12.5px] text-white outline-none focus:border-white/20 select-text"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">本地文件名（自动热加载保存）</label>
                <input
                  value={filenameDraft}
                  onChange={(e) => setFilenameDraft(e.target.value)}
                  className="w-full rounded-xl border border-white/[0.09] bg-black/35 px-3 py-1.5 text-[12.5px] text-zinc-200 outline-none focus:border-white/20 select-text"
                />
              </div>
            </div>

            {/* Injection Settings Bar */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3.5 py-2 text-[12px]">
              <div className="flex items-center gap-3">
                <span className="flex items-center gap-1 text-zinc-300">
                  <Sliders className="h-3.5 w-3.5 text-zinc-300" />
                  注入强度：{strength.toFixed(1)}x
                </span>
                <input
                  type="range"
                  min={0.2}
                  max={1.5}
                  step={0.1}
                  value={strength}
                  onChange={(e) => setStrength(Number(e.target.value))}
                  className="w-28 accent-zinc-200"
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-zinc-200">
                <input
                  type="checkbox"
                  checked={useLlmRewrite}
                  onChange={(e) => setUseLlmRewrite(e.target.checked)}
                  className="accent-zinc-200"
                />
                <Sparkles className="h-3.5 w-3.5 text-ui-400" />
                <span>已配大模型 API / Ollama 时自动按 Skill 智能改写提示词</span>
              </label>
            </div>

            <div className="mb-1.5 flex items-center justify-between text-[11px] text-zinc-400">
              <span>Skill 内容（支持 YAML frontmatter：`prompt_prefix` / `prompt_suffix` / `negative_prompt` / `lora` / `lora_strength` / `cfg` / `steps` + Markdown 规则正文）</span>
            </div>

            <ExpandableText caption="技能正文" grow
              value={contentDraft}
              onChange={(e) => setContentDraft(e.target.value)}
              spellCheck={false}
              className="min-h-0 flex-1 resize-none rounded-2xl border border-white/[0.09] bg-black/45 p-3.5 font-mono text-[12px] leading-relaxed text-zinc-100 outline-none focus:border-white/20 select-text"
            />

            <div className="mt-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1 text-[11px] text-zinc-500">
                支持 Markdown、TXT 和 JSON
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveToDisk}
                  className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/[0.12] bg-white/[0.06] px-3.5 py-2 text-[12px] text-zinc-100 hover:bg-white/[0.12]"
                >
                  <Save className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
                  <span>{saving ? '保存中…' : '保存到技能库'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleApplyNodeOnly}
                  className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-white px-4 py-2 text-[12px] font-semibold text-zinc-950 hover:bg-zinc-200"
                >
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  <span>应用到节点</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
