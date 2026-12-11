/* Workflow 02 · 在线参数重解 (v0.5): edit the nominal dimensions of a plate, the distorted sketch is redrawn and
   re-solved at once (PhotoCAD-Core when importable, else a local deterministic solver), outline + table refresh live. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AppCtx } from '../App';
import { Icon } from '../components/Icon';
import { Btn, KV, Pill, Switch } from '../components/ui';
import {
  DEFAULTS, LABEL, LIMITS, ParamError, afterSvg, beforeSvg, solve, type LiveResult, type ParamKey, type Params, type SolveRequest,
} from '../lib/sketchLive';

const KEYS: ParamKey[] = ['length', 'width', 'hole_d', 'pitch', 'corner_r', 'thickness'];
const STEP: Record<ParamKey, number> = { length: 0.5, width: 0.5, hole_d: 0.1, pitch: 0.5, corner_r: 0.1, thickness: 0.1 };
const SLIDER: Record<ParamKey, [number, number]> = { length: [20, 160], width: [12, 100], hole_d: [1, 30], pitch: [2, 140], corner_r: [0, 20], thickness: [0.5, 12] };
const PRESETS: { id: string; label: string; p: Partial<Params> }[] = [
  { id: 'base', label: '60 × 40 基准', p: DEFAULTS },
  { id: 'long', label: '长板 120 × 36', p: { length: 120, width: 36, hole_d: 10, pitch: 84, corner_r: 6 } },
  { id: 'square', label: '方板 50 × 50 · 直角', p: { length: 50, width: 50, hole_d: 12, pitch: 24, corner_r: 0 } },
];
const ENGINE_TONE: Record<string, 'ok' | 'info' | 'warn'> = { photocad_core: 'ok', local_deterministic: 'info', browser_local: 'warn' };
const sci = (v: number) => (v === 0 ? '0' : Math.abs(v) >= 0.01 ? v.toFixed(4) : v.toExponential(2));

interface Hist {
  at: string;
  p: string;
  status: string;
  residual: number;
  ms: number;
  engine: string;
}

export function Sketch2DLive({ ctx, tabs }: { ctx: AppCtx; tabs: ReactNode }) {
  const [p, setP] = useState<Params>(DEFAULTS);
  const [draft, setDraft] = useState<Record<ParamKey, string>>(Object.fromEntries(KEYS.map((k) => [k, String(DEFAULTS[k])])) as Record<ParamKey, string>);
  const [inject, setInject] = useState(false);
  const [skew, setSkew] = useState(1.3);
  const [rot, setRot] = useState(3);
  const [res, setRes] = useState<LiveResult | null>(null);
  const [err, setErr] = useState<{ field: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [rtt, setRtt] = useState<number | null>(null);
  const [hist, setHist] = useState<Hist[]>([]);
  const req = useRef(0);
  const apiOnline = ctx.apiOnline === true;

  const body: SolveRequest = useMemo(() => ({ ...p, inject_conflict: inject, skew, rot_deg: rot, seed: 7 }), [p, inject, skew, rot]);

  useEffect(() => {
    if (ctx.apiOnline == null) return;
    const id = ++req.current;
    setBusy(true);
    const t = setTimeout(async () => {
      const out = await solve(body, apiOnline);
      if (id !== req.current) return;
      setBusy(false);
      setRtt(out.ms);
      if (out.result) {
        const r = out.result;
        setRes(r);
        setErr(null);
        setHist((h) =>
          [
            {
              at: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
              p: `${r.params.length}×${r.params.width} Ø${r.params.hole_d} P${r.params.pitch} R${r.params.corner_r}${r.inject_conflict ? ' +矛盾' : ''}`,
              status: r.status,
              residual: r.residual,
              ms: r.solve_ms,
              engine: r.engine.name,
            },
            ...h,
          ].slice(0, 8),
        );
      } else if (out.error instanceof ParamError) {
        setErr({ field: out.error.field, message: out.error.message });
      } else {
        setErr({ field: '', message: String(out.error ?? '求解失败') });
      }
    }, 220);
    return () => clearTimeout(t);
  }, [body, apiOnline, ctx.apiOnline]);

  const setParam = (k: ParamKey, raw: string) => {
    setDraft((d) => ({ ...d, [k]: raw }));
    const v = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(v)) setP((q) => ({ ...q, [k]: v }));
  };
  const applyPreset = (q: Partial<Params>) => {
    const next = { ...DEFAULTS, ...q };
    setP(next);
    setDraft(Object.fromEntries(KEYS.map((k) => [k, String(next[k])])) as Record<ParamKey, string>);
  };
  const before = useMemo(() => (res ? beforeSvg(res.before) : ''), [res]);
  const after = useMemo(() => (res ? afterSvg(res) : ''), [res]);
  const download = () => {
    if (!res) return;
    const blob = new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${afterSvg(res, { standalone: true })}`], { type: 'image/svg+xml' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const q = res.params;
    a.download = `plate_${q.length}x${q.width}_D${q.hole_d}_P${q.pitch}_R${q.corner_r}_solved.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const conflict = res?.conflicts[0] ?? null;
  const eng = res?.engine;

  return (
    <div className="page">
      <div className="page-main">
        {tabs}
        <div className="page-head">
          <div>
            <div className="eyebrow mono">工作流 02 · 在线参数重解 · input_sketch_2d</div>
            <h1>改名义尺寸 → 实时 1:1 重新求解</h1>
            <p className="lede">
              修改总长、总宽、孔径、孔距、圆角：系统按新尺寸画出一张故意失真的手绘示意图（横向拉伸、剪切、旋转、抖动），写成 DXF 后交给求解器，按标注还原 1:1 几何。
            </p>
          </div>
          <div className="page-actions">
            {eng ? (
              <Pill tone={ENGINE_TONE[eng.name] ?? 'info'} icon={eng.name === 'photocad_core' ? 'link' : 'server'} title={eng.reason ?? eng.module}>
                {eng.label}
              </Pill>
            ) : null}
            <Btn kind="primary" icon="download" onClick={download} disabled={!res}>
              下载求解 SVG
            </Btn>
          </div>
        </div>

        <div className="sk-live-params" data-testid="sk-live-params">
          {KEYS.map((k) => {
            const bad = err?.field === k || (k === 'pitch' && err?.field === 'pitch');
            return (
              <label key={k} className={`sk-param ${bad ? 'bad' : ''}`}>
                <span className="sk-param-l">{LABEL[k]}</span>
                <span className="sk-param-in">
                  <input
                    type="number"
                    className="mono"
                    value={draft[k]}
                    min={LIMITS[k][0]}
                    max={LIMITS[k][1]}
                    step={STEP[k]}
                    onChange={(e) => setParam(k, e.target.value)}
                    data-param={k}
                    aria-label={LABEL[k]}
                  />
                  <span className="t-dim">mm</span>
                </span>
                <input
                  type="range"
                  className="range"
                  min={SLIDER[k][0]}
                  max={SLIDER[k][1]}
                  step={STEP[k]}
                  value={Math.min(SLIDER[k][1], Math.max(SLIDER[k][0], p[k]))}
                  onChange={(e) => setParam(k, e.target.value)}
                  aria-label={`${LABEL[k]} 滑块`}
                />
              </label>
            );
          })}
          <div className="sk-param sk-param-x">
            <span className="sk-param-l">手绘失真</span>
            <span className="small mono">横向 ×{skew.toFixed(2)} · 旋转 {rot.toFixed(1)}°</span>
            <input type="range" className="range" min={0.8} max={1.6} step={0.05} value={skew} onChange={(e) => setSkew(Number(e.target.value))} aria-label="横向拉伸" />
            <input type="range" className="range" min={-8} max={8} step={0.5} value={rot} onChange={(e) => setRot(Number(e.target.value))} aria-label="旋转" />
          </div>
        </div>
        <div className="sk-live-bar">
          <div className="chips">
            {PRESETS.map((q) => (
              <button key={q.id} type="button" className="chip" onClick={() => applyPreset(q.p)}>
                {q.label}
              </button>
            ))}
          </div>
          <div className="sk-live-sw">
            <Switch id="sk-inject" checked={inject} onChange={setInject} label="注入矛盾标注" desc={`右边距标注 +5 mm，与总长不再闭合`} />
          </div>
        </div>
        {err ? (
          <div className="sk-live-err" role="alert">
            <Icon name="warn" size={14} /> {err.message}
            <span className="t-dim small">（保留上一次有效求解）</span>
          </div>
        ) : null}

        <div className="ba sk-live-ba">
          <figure className="paper">
            <figcaption>
              <span className="ba-tag before">BEFORE</span> 按新尺寸绘制的失真示意图 · 不按比例{res?.dxf ? ` · ${res.dxf.name}` : ''}
            </figcaption>
            <div className={`sk-svg-box ${busy ? 'busy' : ''}`} dangerouslySetInnerHTML={{ __html: before }} />
          </figure>
          <figure className="paper">
            <figcaption>
              <span className="ba-tag after">AFTER</span> 按标注 1:1 求解 · 尺寸由求解几何实测标注
            </figcaption>
            <div className={`sk-svg-box ${busy ? 'busy' : ''}`} data-testid="sk-live-after" dangerouslySetInnerHTML={{ __html: after }} />
          </figure>
        </div>

        <div className="summary-bar case-metrics">
          <div className={`sb-item ${res && res.residual < 1e-6 ? 't-ok' : 't-warn'}`}>
            <span className="sb-v mono">{res ? sci(res.residual) : '—'}</span>
            <span className="sb-l">最大约束残差 mm</span>
          </div>
          <div className="sb-item t-ok">
            <span className="sb-v mono">{res ? res.dof_final : '—'}</span>
            <span className="sb-l">剩余自由度</span>
          </div>
          <div className="sb-item">
            <span className="sb-v mono">{res?.truth_error?.max_err != null ? sci(res.truth_error.max_err) : '—'}</span>
            <span className="sb-l">对真值最大误差 mm</span>
          </div>
          <div className="sb-item">
            <span className="sb-v mono">{res ? res.solve_ms.toFixed(1) : '—'}</span>
            <span className="sb-l">求解 ms{rtt != null ? ` · 往返 ${rtt.toFixed(0)}` : ''}</span>
          </div>
          <div className="sb-msg">
            {busy ? <Pill tone="info">求解中…</Pill> : res ? res.status === 'solved' ? <Pill tone="ok" icon="check">solved</Pill> : <Pill tone="warn" icon="hand">conflict · 待确认</Pill> : null}
          </div>
        </div>

        {conflict ? (
          <section className="sk-live-conflict">
            <div className="sk-live-conflict-h">
              <Icon name="hand" size={16} />
              <span className="strong">标注矛盾 · {conflict.conflict_id}</span>
              <span className="mono t-dim small">残差 {conflict.max_residual.toFixed(4)} mm</span>
              <Btn size="sm" icon="check" onClick={() => setInject(false)}>
                采纳推荐：撤回错误标注
              </Btn>
            </div>
            <p className="small">
              {conflict.alternatives.length} 个候选：把其中一个标注视为笔误，其余标注即可闭合。推荐{' '}
              <b>
                {conflict.alternatives[0]?.name ?? ''} {conflict.alternatives[0]?.label}
              </b>{' '}
              → 其余标注推出 <span className="mono">{conflict.alternatives[0]?.implied_value.toFixed(4)} mm</span>；需客户确认，系统不静默改值。
            </p>
            <details>
              <summary>{eng?.name === 'photocad_core' ? 'PhotoCAD-Core 原始冲突说明' : '求解器原始说明'}</summary>
              <p className="mono">{conflict.explanation}</p>
            </details>
            <table className="fit-table">
              <thead>
                <tr>
                  <th>候选</th>
                  <th>视为笔误的标注</th>
                  <th>其余标注推出</th>
                  <th>相对改动</th>
                </tr>
              </thead>
              <tbody>
                {conflict.alternatives.map((a, i) => (
                  <tr key={a.alt_id} className={i === 0 ? 'sel' : ''}>
                    <td className="mono">
                      {a.alt_id} {i === 0 ? <Pill tone="accent">推荐</Pill> : null}
                    </td>
                    <td className="mono">
                      {a.name ? `${a.name} ` : ''}
                      {a.label}
                    </td>
                    <td className="mono">{a.implied_value.toFixed(4)} mm</td>
                    <td className="mono">{a.relative_change != null ? `${(a.relative_change * 100).toFixed(1)}%` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}
      </div>

      <aside className="inspector">
        <section className="panel">
          <header className="panel-h">
            <h3>参数表 · 名义 vs 求解</h3>
            {res ? <span className="mono small t-dim">{res.engine.name}</span> : null}
          </header>
          <table className="fit-table sk-table" data-testid="sk-live-table">
            <thead>
              <tr>
                <th>尺寸</th>
                <th>标注</th>
                <th>求解</th>
                <th>Δ</th>
              </tr>
            </thead>
            <tbody>
              {(res?.table ?? []).map((r) => (
                <tr key={r.key} title={r.note}>
                  <td>{r.label}</td>
                  <td className={`mono ${r.labelled !== r.nominal ? 't-warn' : ''}`}>{r.labelled}</td>
                  <td className="mono">{r.solved != null ? r.solved.toFixed(4) : '—'}</td>
                  <td className={`mono ${r.delta != null && Math.abs(r.delta) > 1e-6 ? 't-warn' : 't-ok'}`}>{r.delta != null ? sci(r.delta) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="panel">
          <header className="panel-h">
            <h3>求解引擎</h3>
            {eng ? <Pill tone={ENGINE_TONE[eng.name] ?? 'info'}>{eng.name === 'photocad_core' ? '真实调用' : '本地确定性'}</Pill> : null}
          </header>
          <div className="panel-b">
            <div className="kvs">
              <KV k="模块" v={eng?.module ?? '—'} />
              {eng?.root ? <KV k="Core 路径（只读导入）" v={eng.root} /> : null}
              {eng?.import_ms != null ? <KV k="首次导入" v={`${eng.import_ms} ms`} /> : null}
              {eng?.reason && eng.name !== 'photocad_core' ? <KV k="未用 Core 的原因" v={eng.reason} mono={false} /> : null}
              <KV k="Core 状态" v={res?.core_status ?? '—'} />
              <KV k="约束数" v={res ? `${res.constraints.length} 个带值约束` : '—'} />
              <KV k="DXF" v={res?.dxf ? `${res.dxf.name} · ${(res.dxf.bytes / 1024).toFixed(1)} KB（.cache/sketch2d_live）` : '—'} />
            </div>
          </div>
        </section>

        <section className="panel">
          <header className="panel-h">
            <h3>重解记录</h3>
            <span className="mono small t-dim">{hist.length}</span>
          </header>
          <ul className="mini-ledger sk-hist">
            {hist.map((h, i) => (
              <li key={i}>
                <span className="mono t-dim">{h.at}</span>
                <span className="mono">{h.p}</span>
                <span className={`mono ${h.status === 'solved' ? 't-ok' : 't-warn'}`}>{h.status}</span>
                <span className="mono t-dim">{h.ms.toFixed(0)} ms</span>
              </li>
            ))}
          </ul>
        </section>

        <div className="honest">
          <div className="honest-h">
            <Icon name="warn" size={14} /> 说明
          </div>
          <ul>
            <li>失真示意图由系统按名义尺寸生成（带随机抖动的仿手绘），用来演示“图不按比例、只认标注”；真实客户图纸请走归档样例与冲突复核卡。</li>
            <li>PhotoCAD-Core 只读导入、不写字节码；DXF 写在 Studio 的 .cache/sketch2d_live。Core 不可导入时改用本地确定性求解器，并在引擎卡上注明。</li>
            <li>求解 SVG 为 1:1 毫米单位，尺寸数值取自求解后的几何，而非直接回填输入值。</li>
          </ul>
        </div>
      </aside>
    </div>
  );
}
