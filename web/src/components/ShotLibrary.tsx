import { useEffect, useState } from 'react';

const groups: Record<string, string> = {
  camera: '运镜', data: '数据', effects: '特效', interaction: '交互',
  opening: '开场', outro: '收尾', rhythm: '节奏', transition: '转场',
  typography: '文字', 'ui-entrance': '界面入场',
};
type Shot = { id: string; category: string; prompt: string; use: string };

export function ShotLibrary({ target, apply }: {
  target?: string;
  apply: (title: string, prompt: string) => void;
}) {
  const [shots, setShots] = useState<Shot[]>([]);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    fetch('/shotcraft/shots.json', { signal: controller.signal })
      .then(res => res.json())
      .then(data => {
        if (!Array.isArray(data) || !data.length) throw Error();
        setShots(data);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [attempt]);
  const visible = shots.filter(s => (!category || s.category === category)
    && [s.id, groups[s.category], s.prompt, s.use].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="mb-4 text-xs">
    <div className="mb-2 flex items-center justify-between">
      <strong>镜头库 · {visible.length}/{shots.length}</strong>
      <span className="max-w-[60%] truncate text-zinc-400">{target ? '追加到 ' + target : '点击创建文本节点'}</span>
    </div>
    {failed ? <button onClick={() => retry(n => n + 1)}>镜头库加载失败，点击重试</button> :
      <div className="mb-2 flex gap-2">
        <input aria-label="搜索镜头" placeholder="搜索镜头，如烟雾、推近" value={query}
          onChange={e => setQuery(e.target.value)} className="min-w-0 flex-1 rounded-lg bg-white/5 p-2" />
        <select aria-label="镜头分类" className="rounded-lg bg-zinc-800 px-1" value={category}
          onChange={e => setCategory(e.target.value)}>
          <option value="">全部分类</option>
          {Object.entries(groups).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>}
    <div className="max-h-[44vh] library-grid library-grid-wide overflow-y-auto overscroll-contain [scrollbar-width:thin] [color-scheme:dark]">
      {!!shots.length && !visible.length && <p>没有匹配的镜头，请更换关键词或分类。</p>}
      {visible.map(s => <button key={s.id} type="button" title={s.id}
        className="block w-full rounded-xl bg-white/5 p-3 text-left leading-relaxed text-zinc-100 transition-colors hover:bg-white/10 focus-visible:outline-white/60"
        onClick={() => apply(groups[s.category] + ' · ' + s.id, s.prompt)}>
        <span className="mr-2 inline-block rounded-md bg-white/[.07] px-1.5 py-0.5 align-middle text-[10.5px] font-medium leading-4 text-zinc-300">{groups[s.category]}</span>{s.prompt}
        <span className="mt-1 block text-[11px] text-zinc-400">适用场景 · {s.use}</span>
      </button>)}
    </div>
  </section>;
}
