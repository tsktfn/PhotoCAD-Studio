/* Step 4 · 3D→2D 蓝/红/橙 闭环比对 — the delivered solid is projected back with OCCT HLR and laid over the drawing:
   blue = 2D reference (the drawing), red = 3D HLR visible, red dashed = 3D HLR hidden, orange = deviation explained
   by a cited engineering assumption. Two tracks score it: visible_recall, raw_draw_score, explained_draw_score. */
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { Lightbox } from '../components/Lightbox';
import { ZoomStage, type FocusRect, type Xf } from '../components/PanZoom';
import { ConfirmationStatusPill } from '../components/ConfirmationCard';
import { Pill, Segmented } from '../components/ui';
import { PART_LABEL, pct, STATUS_CN, VIEW_CN } from './data';
import { cidOf } from './confirm';
import { lightOf } from './Step3Parts';
import { focusCard, gotoStep, selectPart, useDwg } from './store';
import type { ClosedLoopPart, OverlayBox } from './types';

type CmpMode = 'slider' | 'side' | 'overlay' | 'multi';
const MV = { w: 1440, h: 1080 };
const OV = { w: 1620, h: 680 };
interface Layout {
  cw: number;
  ch: number;
  mv: { x: number; y: number } | null;
  ov: { x: number; y: number } | null;
}
const LAYOUT: Record<CmpMode, Layout> = {
  slider: { cw: 1620, ch: 1080, mv: { x: 90, y: 0 }, ov: { x: 0, y: 200 } },
  side: { cw: MV.w + 40 + OV.w, ch: 1080, mv: { x: 0, y: 0 }, ov: { x: MV.w + 40, y: 200 } },
  overlay: { cw: OV.w, ch: OV.h, mv: null, ov: { x: 0, y: 0 } },
  multi: { cw: MV.w, ch: MV.h, mv: { x: 0, y: 0 }, ov: null },
};
const PACK1 = 'tlj300-01-01';
const isAsm = (id: string) => /^ASM-\d+$/.test(id);

export function Step4ClosedLoop() {
  const s = useDwg();
  const d = s.data!;
  const parts = d.closedLoop;
  const pid = parts.some((p) => p.part_id === s.part) ? s.part : 'TLJ300-01-01-04';
  const p = parts.find((x) => x.part_id === pid)!;
  const [mode, setMode] = useState<CmpMode>('slider');
  const [split, setSplit] = useState(0.5);
  const [focus, setFocus] = useState<FocusRect | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [lb, setLb] = useState<number | null>(null);
  const boxes = p.overlay_annotations.boxes;
  const asmBoxes = boxes.map((b, i) => ({ b, i })).filter(({ b }) => b.assumption_ids.some(isAsm));

  useEffect(() => {
    setActive(null);
    setFocus(null);
  }, [pid]);

  const L = LAYOUT[mode];
  const locate = (i: number) => {
    let m = mode;
    if (m === 'multi') {
      m = 'overlay';
      setMode(m);
    }
    if (m === 'slider') setSplit(0);
    const o = LAYOUT[m].ov!;
    const b = boxes[i];
    const pad = 70;
    setActive(i);
    setFocus({ x: o.x + b.x - pad, y: o.y + b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2, nonce: Date.now() });
  };
  const nextAsm = () => {
    if (!asmBoxes.length) return;
    const k = active == null ? 0 : (asmBoxes.findIndex((x) => x.i === active) + 1) % asmBoxes.length;
    locate(asmBoxes[k].i);
  };
  const asmIds = [...new Set(asmBoxes.flatMap(({ b }) => b.assumption_ids.filter(isAsm)))];
  const asmCard = asmIds[0] ? s.items[cidOf(PACK1, asmIds[0])] : undefined;

  const light = [
    { src: p.track_b.multiview_png, thumb: p.track_b.multiview_png, title: `${pid} · 4 视图 OCCT HLR 渲染`, caption: 'GB 第一角投影 + 等轴测' },
    { src: p.track_b.overlay_png, thumb: p.track_b.overlay_png, title: `${pid} · 3D→2D 三色闭环叠图`, caption: '蓝 = 2D 参考 · 红 = 3D HLR 可见 · 红虚 = 隐藏 · 橙 = 已解释 ASM' },
  ];

  return (
    <div className="page">
      <div className="page-main">
        <div className="page-head">
          <div>
            <div className="eyebrow mono">工作流 03 · STEP 04 · 3D→2D 闭环</div>
            <h1>蓝 / 红 / 橙 闭环比对</h1>
            <p className="lede">
              把 SolidWorks 交付的实体用 OCCT HLR 重新投影成二维，与原图逐视图叠合：蓝是图纸，红是三维投影，橙是被已确认工程假设解释掉的偏差。
              9 件全部闭环通过，其中 04 号件因 6-Ø13 人工改字判为 pass+ASM。
            </p>
          </div>
          <div className="page-actions">
            <button type="button" className="btn" onClick={() => gotoStep(3)}>
              <Icon name="arrowLeft" size={14} /> 三维复核台
            </button>
          </div>
        </div>

        <div className="dwg-pchips" role="group" aria-label="零件">
          {parts.map((x) => {
            const l = lightOf(x);
            return (
              <button key={x.part_id} type="button" className={`dwg-pchip ${x.part_id === pid ? 'on' : ''}`} onClick={() => selectPart(x.part_id)} aria-pressed={x.part_id === pid}>
                <span className={`dwg-dot l-${l}`} />
                <span className="mono">{PART_LABEL(x.part_id)}</span>
                <span className="mono tiny t-dim">{pct(x.explained_draw_score)}</span>
              </button>
            );
          })}
        </div>

        <div className="dwg-tracks">
          <TrackCard
            title="Track A"
            sub={`主视图 ${VIEW_CN[p.track_a.view] ?? p.track_a.view} · 轮廓 / 包络`}
            visible_recall={p.track_a.visible_recall}
            raw={p.track_a.raw_draw_score}
            explained={p.track_a.explained_draw_score}
            verdict={p.track_a.verdict}
            cited={p.track_a.cited_assumption_ids}
            extra={[
              ['包络误差', `${p.track_a.extents_error_mm.toFixed(3)} mm`],
              ['未解释误差', `${p.track_a.unexplained_error_mm.toFixed(3)} mm`],
            ]}
          />
          <TrackCard
            title="Track B"
            sub={`全部参考视图 HLR 叠图 · ${p.reference_views.map((v) => VIEW_CN[v] ?? v).join(' / ')}`}
            visible_recall={p.track_b.visible_recall}
            raw={p.track_b.raw_draw_score}
            explained={p.track_b.explained_draw_score}
            verdict={p.track_b.verdict}
            cited={p.track_b.cited_assumption_ids}
            extra={[
              ['最低视图分', pct(p.track_b.min_draw_score)],
              ['未解释误差', `${p.track_b.unexplained_error_mm.toFixed(3)} mm`],
            ]}
          />
        </div>

        {asmCard ? (
          <div className="dwg-callout">
            <div className="dwg-callout-b">
              <div className="small strong">
                {pid} 正视图：原始 {pct(p.track_b.view_details.front?.raw_draw_score ?? p.raw_draw_score, 2)} → 解释后 {pct(p.track_b.view_details.front?.explained_draw_score ?? p.explained_draw_score, 2)}
              </div>
              <div className="small t-dim">
                {asmBoxes.length} 处橙框引用 {asmIds.join(', ')}：标注 Ø13（人工改字）与图面 Ø14 的差异由该工程假设解释，未签核前保持 pass+ASM。
              </div>
            </div>
            <ConfirmationStatusPill status={asmCard.record.status} />
            <button type="button" className="btn btn-sm" onClick={() => focusCard(asmCard.confirmation_id)}>
              <Icon name="hand" size={14} /> {asmCard.record.status === 'pending_user' ? `去签核 ${asmIds[0]}` : `${STATUS_CN[asmCard.record.status]} · 查看`}
            </button>
          </div>
        ) : null}

        <div className="dwg-cmp-bar">
          <Segmented<CmpMode>
            size="sm"
            ariaLabel="对比方式"
            value={mode}
            onChange={(m) => {
              setMode(m);
              setFocus(null);
            }}
            options={[
              { value: 'slider', label: '滑块对比' },
              { value: 'side', label: '并排' },
              { value: 'overlay', label: '三色叠图' },
              { value: 'multi', label: '4 视图渲染' },
            ]}
          />
          {asmBoxes.length ? (
            <button type="button" className="btn btn-sm dwg-btn-orange" onClick={nextAsm}>
              <Icon name="eye" size={14} /> 定位 {asmIds.join('/')} ×{asmBoxes.length}
              {active != null && asmBoxes.some((x) => x.i === active) ? <span className="mono"> · {asmBoxes.findIndex((x) => x.i === active) + 1}/{asmBoxes.length}</span> : null}
            </button>
          ) : (
            <span className="small t-dim">本件无 ASM 橙框</span>
          )}
          <div className="dwg-legend small">
            <span><i className="lg-blue" />2D 参考</span>
            <span><i className="lg-red" />3D 可见</span>
            <span><i className="lg-red dash" />3D 隐藏</span>
            <span><i className="lg-orange dash" />已解释 ASM</span>
          </div>
          <button type="button" className="btn btn-ghost btn-sm dwg-push" onClick={() => setLb(mode === 'multi' ? 0 : 1)}>
            <Icon name="external" size={14} /> 全屏
          </button>
        </div>

        <CompareStage key={`${pid}.${mode}`} part={p} layout={L} mode={mode} split={split} onSplit={setSplit} focus={focus} active={active} onBox={locate} />

        {active != null ? <BoxCaption part={p} box={boxes[active]} idx={active} /> : <div className="small t-dim dwg-cap">滚轮缩放 · 拖动平移 · 双击放大 · 点击橙框查看它引用的工程假设</div>}

        <section className="dwg-sec">
          <header className="dwg-sec-h">
            <h3>逐视图分数 · Track B</h3>
          </header>
          <table className="fit-table dwg-table">
            <thead>
              <tr>
                <th>视图</th>
                <th>visible_recall</th>
                <th>raw_draw_score</th>
                <th>explained_draw_score</th>
                <th>判定</th>
                <th>引用</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(p.track_b.view_details).map(([v, x]) => (
                <tr key={v}>
                  <td>
                    {VIEW_CN[v] ?? v} <span className="mono tiny t-dim">{v}</span>
                    {p.hidden_reference_views.includes(v) ? <span className="tiny t-dim"> · 含隐藏线</span> : null}
                  </td>
                  <td className="mono">{pct(x.visible_recall, 2)}</td>
                  <td className="mono">{pct(x.raw_draw_score, 2)}</td>
                  <td className="mono strong">{pct(x.explained_draw_score, 2)}</td>
                  <td>
                    <Verdict v={x.verdict} />
                  </td>
                  <td>
                    <Cited ids={x.cited_assumption_ids} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <aside className="inspector">
        <section className="panel">
          <header className="panel-h">
            <h3 className="mono">{PART_LABEL(pid)}</h3>
            <Verdict v={p.verdict} />
          </header>
          <div className="panel-b">
            <div className="kv">
              <span className="kv-k">overall_score</span>
              <span className="kv-v mono">{pct(p.overall_score, 2)}</span>
            </div>
            <div className="kv">
              <span className="kv-k">visible_recall</span>
              <span className="kv-v mono">{pct(p.visible_recall, 2)}</span>
            </div>
            <div className="kv">
              <span className="kv-k">raw → explained</span>
              <span className="kv-v mono">
                {pct(p.raw_draw_score, 2)} → {pct(p.explained_draw_score, 2)}
              </span>
            </div>
            <div className="kv">
              <span className="kv-k">未解释误差</span>
              <span className="kv-v mono">{p.unexplained_error_mm.toFixed(3)} mm</span>
            </div>
            <div className="kv">
              <span className="kv-k">参考视图</span>
              <span className="kv-v mono">{p.reference_views.join(', ')}</span>
            </div>
            <div className="kv">
              <span className="kv-k">审计记录</span>
              <span className="kv-v mono">{p.audit_ledger_records}</span>
            </div>
          </div>
        </section>
        <section className="panel">
          <header className="panel-h">
            <h3>已解释偏差</h3>
            <span className="mono tiny t-dim">{p.track_b.explained_deviations.length} 处</span>
          </header>
          <div className="panel-b">
            {p.track_b.explained_deviations.length ? (
              groupDeviations(p).map((g) => (
                <div key={`${g.id}.${g.view}`} className="dwg-dev">
                  <div className="dwg-dev-h">
                    <Cited ids={[g.id]} />
                    <span className="small">
                      {VIEW_CN[g.view] ?? g.view} ×{g.n}
                    </span>
                    <span className="mono tiny t-dim">{g.samples} 个三维采样点</span>
                  </div>
                  <div className="tiny t-dim dwg-wrap">{g.reason}</div>
                </div>
              ))
            ) : (
              <div className="small t-dim">无 — 本件三维投影与图纸直接吻合。</div>
            )}
          </div>
        </section>
        <section className="panel">
          <header className="panel-h">
            <h3>橙框（自动检出）</h3>
            <span className="mono tiny t-dim">{boxes.length} 处</span>
          </header>
          <div className="panel-b">
            {boxes.length ? (
              <ul className="dwg-boxes">
                {boxes.map((b, i) => (
                  <li key={i}>
                    <button type="button" className={`dwg-boxbtn ${active === i ? 'on' : ''}`} onClick={() => locate(i)}>
                      <span className="mono">#{i + 1}</span>
                      <span>{VIEW_CN[b.view] ?? b.view}</span>
                      <span className="mono tiny">{b.assumption_ids.join(', ') || '—'}</span>
                      <span className="mono tiny t-dim">
                        {b.x},{b.y} · {b.w}×{b.h}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="small t-dim">叠图中没有橙色解释墨迹。</div>
            )}
            <p className="tiny t-dim dwg-p">框坐标由准备脚本从叠图的橙色墨迹中自动检出（色相阈值 + 连通域），按渲染器固定面板顺序映射到视图。</p>
          </div>
        </section>
      </aside>
      {lb != null ? <Lightbox items={light} index={lb} onIndex={setLb} onClose={() => setLb(null)} /> : null}
    </div>
  );
}

/** One row per (assumption, view): ASM-0005 explains 6 holes in the front view, listed once with ×6. */
function groupDeviations(p: ClosedLoopPart) {
  const m = new Map<string, { id: string; view: string; n: number; samples: number; reason: string }>();
  for (const e of p.track_b.explained_deviations) {
    const k = `${e.assumption_id}|${e.view_name}`;
    const g = m.get(k) ?? { id: e.assumption_id, view: e.view_name, n: 0, samples: 0, reason: e.reason };
    g.n += 1;
    g.samples += e.covered_3d_samples;
    m.set(k, g);
  }
  return [...m.values()];
}

function TrackCard({
  title, sub, visible_recall, raw, explained, verdict, cited, extra,
}: { title: string; sub: string; visible_recall: number; raw: number; explained: number; verdict: string; cited: string[]; extra: [string, string][] }) {
  return (
    <section className="dwg-track">
      <header className="dwg-track-h">
        <div>
          <div className="strong">{title}</div>
          <div className="tiny t-dim">{sub}</div>
        </div>
        <Verdict v={verdict} />
      </header>
      <div className="dwg-track-m">
        <Metric k="visible_recall" v={visible_recall} />
        <Metric k="raw_draw_score" v={raw} />
        <Metric k="explained_draw_score" v={explained} strong />
      </div>
      <div className="dwg-track-f">
        {extra.map(([k, v]) => (
          <span key={k} className="tiny">
            <span className="t-dim">{k}</span> <span className="mono">{v}</span>
          </span>
        ))}
        <span className="tiny t-dim">引用</span>
        <Cited ids={cited} />
      </div>
    </section>
  );
}

function Metric({ k, v, strong }: { k: string; v: number; strong?: boolean }) {
  return (
    <div className={`dwg-metric ${strong ? 'strong' : ''}`}>
      <div className="mono tiny t-dim">{k}</div>
      <div className="dwg-metric-v mono">{v.toFixed(4)}</div>
      <div className="dwg-metric-b">
        <i style={{ width: `${Math.max(0, Math.min(1, v)) * 100}%` }} />
      </div>
    </div>
  );
}

function Verdict({ v }: { v: string }) {
  if (v === 'pass')
    return (
      <Pill tone="ok" icon="check">
        pass
      </Pill>
    );
  if (v === 'pass_with_explained_deviations')
    return (
      <Pill tone="warn" icon="hand" title="pass_with_explained_deviations">
        pass+ASM
      </Pill>
    );
  return <Pill tone="bad">{v}</Pill>;
}

function Cited({ ids }: { ids: string[] }) {
  const s = useDwg();
  if (!ids.length) return <span className="tiny t-dim">—</span>;
  return (
    <span className="dwg-cited">
      {ids.map((id) => {
        const cid = cidOf(PACK1, id);
        const it = isAsm(id) ? s.items[cid] : undefined;
        return it ? (
          <button key={id} type="button" className={`dwg-asm-link r-${it.assumption.risk_level} s-${it.record.status}`} onClick={() => focusCard(cid)} title={`${it.assumption.customer_question_zh}（${STATUS_CN[it.record.status]}）`}>
            {id}
            <span>{STATUS_CN[it.record.status]}</span>
          </button>
        ) : (
          <span key={id} className="dwg-std mono tiny" title="国家标准简化画法：不需要客户签核">
            {id.startsWith('GB-T-4459') ? 'GB/T 4459.1 简化画法' : id}
          </span>
        );
      })}
    </span>
  );
}

function BoxCaption({ part, box, idx }: { part: ClosedLoopPart; box: OverlayBox; idx: number }) {
  const s = useDwg();
  const ids = box.assumption_ids;
  return (
    <div className="dwg-cap dwg-cap-on">
      <span className="mono strong">#{idx + 1}</span>
      <span className="small">
        {VIEW_CN[box.view] ?? box.view}视图 · {part.part_id}
      </span>
      <Cited ids={ids} />
      {ids.filter(isAsm).map((id) => {
        const it = s.items[cidOf(PACK1, id)];
        return it ? (
          <span key={id} className="small t-dim dwg-wrap">
            {it.assumption.customer_question_zh}
          </span>
        ) : null;
      })}
    </div>
  );
}

/* ---------------- compare stage ---------------- */
function CompareStage({
  part, layout, mode, split, onSplit, focus, active, onBox,
}: {
  part: ClosedLoopPart;
  layout: Layout;
  mode: CmpMode;
  split: number;
  onSplit: (v: number) => void;
  focus: FocusRect | null;
  active: number | null;
  onBox: (i: number) => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState(false);

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const r = wrap.current?.getBoundingClientRect();
      if (!r) return;
      onSplit(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)));
    };
    const up = () => setDrag(false);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [drag, onSplit]);

  const img = (src: string, alt: string, at: { x: number; y: number }, w: number, h: number, xf: Xf) => (
    <img
      className="zs-img"
      src={src}
      alt={alt}
      draggable={false}
      width={w}
      height={h}
      style={{ transform: `translate(${xf.tx + at.x * xf.s}px, ${xf.ty + at.y * xf.s}px) scale(${xf.s})`, imageRendering: xf.s > 2 ? 'pixelated' : 'auto' }}
    />
  );
  const hotspots = (xf: Xf, at: { x: number; y: number }) =>
    part.overlay_annotations.boxes.map((b, i) => (
      <button
        key={i}
        type="button"
        className={`dwg-hot ${b.assumption_ids.some(isAsm) ? 'asm' : 'std'} ${active === i ? 'on' : ''}`}
        style={{ left: xf.tx + (at.x + b.x) * xf.s, top: xf.ty + (at.y + b.y) * xf.s, width: b.w * xf.s, height: b.h * xf.s }}
        title={`${b.assumption_ids.join(', ')} · ${b.view}`}
        aria-label={`橙框 ${i + 1} ${b.assumption_ids.join(', ')}`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => onBox(i)}
      />
    ));

  return (
    <div ref={wrap} className={`dwg-cmp m-${mode}`}>
      <ZoomStage
        cw={layout.cw}
        ch={layout.ch}
        focus={focus}
        className="dwg-zs"
        render={(xf) => (
          <>
            {layout.mv ? <div className="dwg-layer">{img(part.track_b.multiview_png, `${part.part_id} 4 视图渲染`, layout.mv, MV.w, MV.h, xf)}</div> : null}
            {layout.ov ? (
              <div className="dwg-layer" style={mode === 'slider' ? { clipPath: `inset(0 0 0 ${split * 100}%)` } : undefined}>
                {mode === 'slider' ? <div className="dwg-layer-bg" style={{ left: `${split * 100}%` }} /> : null}
                {img(part.track_b.overlay_png, `${part.part_id} 三色闭环叠图`, layout.ov, OV.w, OV.h, xf)}
                {hotspots(xf, layout.ov)}
              </div>
            ) : null}
          </>
        )}
        overlay={
          mode === 'slider' ? (
            <>
              <div className={`dwg-split ${drag ? 'drag' : ''}`} style={{ left: `${split * 100}%` }}>
                <button
                  type="button"
                  className="dwg-split-h"
                  aria-label="拖动对比分隔线"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    setDrag(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowLeft') onSplit(Math.max(0, split - 0.05));
                    if (e.key === 'ArrowRight') onSplit(Math.min(1, split + 0.05));
                  }}
                >
                  <Icon name="arrowLeft" size={11} />
                  <Icon name="arrowRight" size={11} />
                </button>
              </div>
              <span className="dwg-tag l">4 视图渲染</span>
              <span className="dwg-tag r">三色叠图</span>
            </>
          ) : null
        }
      />
    </div>
  );
}
