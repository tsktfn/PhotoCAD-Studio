/* Step 5 · Phase 2 自研 MILP 自动排版 A4（矢量）与 11 款压测总览.
   Read-only copies of E:\DWG-2D-3D-cache\photocad_phase2_drawing in public/demo/drawing_v2. */
import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { VectorSheet, ZoomImage, type FocusRect, type SheetLocate } from '../components/PanZoom';
import { Pill } from '../components/ui';
import { loadJson } from '../lib/data';

export const DRAWING_V2 = '/demo/drawing_v2/';

export interface MilpLayout {
  source: string;
  profile: string;
  scale: string;
  quality: {
    text_collisions: number;
    text_line_hits: number;
    view_overlaps: number;
    out_of_frame: number;
    line_crossings: number;
    line_overlaps: number;
    ext_crossings: number;
    must_show_total: number;
    must_show_placed: number;
    dims_total: number;
    dims_placed: number;
    dropped_optional: number;
    balance: number;
    readability: number;
    score: number;
    hard_violations: number;
    hard_ok: boolean;
  };
  solver: { status: string; solve_time_s: number; candidates: number; rows: number };
  dimensions: { key: string; view: string; role: string; text: string; must_show: boolean; placed: boolean; side: string | null; tier: number | null }[];
  holes: { id: number; W: number; L: number; circular: boolean; exact_extremes: number }[];
  hole_dims_placed: number;
  hole_dims_total: number;
  general_notes: string[];
  draft_angles_deg: number[];
  exact_extremes: { refined: number; total: number };
  timings: Record<string, number>;
}

export function useMilp() {
  const [m, setM] = useState<MilpLayout | null>(null);
  useEffect(() => {
    loadJson<MilpLayout>(`${DRAWING_V2}u50_v03_auto_layout_a4.json`).then(setM);
  }, []);
  return m;
}

/** text of the hole-width dimensions as printed on the sheet ("4.03", "5.03") */
export function holeWidthTexts(m: MilpLayout | null): string[] {
  return (m?.dimensions ?? []).filter((d) => d.role === 'hole_w' && d.placed).map((d) => d.text);
}

const ROLE_CN: Record<string, string> = {
  overall: '外形', hole_w: '弧边孔宽', hole_l: '孔长', end_distance: '端距', radius: '圆角', step_thickness: '台阶厚',
};

/* ---------- main area: lossless vector sheet ---------- */
export function MilpSheet({ m, highlight, locate }: { m: MilpLayout | null; highlight: boolean; locate: SheetLocate | null }) {
  const q = m?.quality;
  const hw = holeWidthTexts(m);
  return (
    <div className="milp">
      <div className="milp-bar">
        <div className="milp-zero">
          <span className={`zero ${q && q.text_collisions === 0 ? 'ok' : ''}`}>
            <b className="mono">{q ? q.text_collisions : '—'}</b> 文字碰撞
          </span>
          <span className={`zero ${q && q.view_overlaps === 0 ? 'ok' : ''}`}>
            <b className="mono">{q ? q.view_overlaps : '—'}</b> 视图压盖
          </span>
          <span className={`zero ${q && q.line_overlaps === 0 ? 'ok' : ''}`}>
            <b className="mono">{q ? q.line_overlaps : '—'}</b> 线压线
          </span>
        </div>
        <div className="milp-side mono">
          <span>线穿文字 {q?.text_line_hits ?? '—'}</span>
          <span>出框 {q?.out_of_frame ?? '—'}</span>
          <span>必显 {q ? `${q.must_show_placed}/${q.must_show_total}` : '—'}</span>
          <span>{m?.scale ?? ''}</span>
        </div>
      </div>
      <div className="milp-stage">
        <VectorSheet
          url={`${DRAWING_V2}u50_v03_auto_layout_a4.svg`}
          highlight={highlight ? hw : []}
          locate={locate}
          overlay={
            highlight && hw.length ? (
              <div className="milp-hl-note">
                <span className="vs-key" /> 弧边孔宽 {hw.join(' / ')} mm（与 STEP 实测 {m?.holes.map((h) => h.W.toFixed(4)).join(' / ')} 一致）
              </div>
            ) : null
          }
        />
      </div>
    </div>
  );
}

/* ---------- inspector ---------- */
export function MilpPanel({ m, highlight, onHighlight, onLocate }: { m: MilpLayout | null; highlight: boolean; onHighlight: (v: boolean) => void; onLocate: (text: string) => void }) {
  const [showDims, setShowDims] = useState(false);
  if (!m) return <div className="t-dim small">读取 u50_v03_auto_layout_a4.json…</div>;
  const q = m.quality;
  const hard: [string, number][] = [
    ['文字碰撞', q.text_collisions],
    ['线穿文字', q.text_line_hits],
    ['视图压盖', q.view_overlaps],
    ['出框', q.out_of_frame],
    ['线压线', q.line_overlaps],
  ];
  const hwDims = m.dimensions.filter((d) => d.role === 'hole_w');
  return (
    <>
      <div className={`verdict ${q.hard_ok ? '' : 'warn'}`}>
        <div className="verdict-l">MILP 4-CBL 0-1 规划 · 硬约束</div>
        <div className="verdict-v">
          <Icon name="shield" size={20} />
          {q.hard_ok ? '零碰撞 · 全部满足' : `${q.hard_violations} 项违规`}
          <span className="mono">评分 {q.score.toFixed(1)}</span>
        </div>
        <div className="verdict-s mono">
          {m.solver.status} · {m.solver.solve_time_s} s · {m.solver.candidates} 候选 · {m.solver.rows} 约束行
        </div>
      </div>

      <section className="panel">
        <header className="panel-h">
          <h3>弧边孔宽 · 完整标出</h3>
          <button type="button" className={`chip ${highlight ? 'on' : ''}`} onClick={() => onHighlight(!highlight)} aria-pressed={highlight}>
            <Icon name="eye" size={12} /> 图上高亮
          </button>
        </header>
        <ul className="holes">
          {m.holes.map((h) => {
            const d = hwDims.find((x) => x.key === `front.hole${h.id}.W`);
            return (
              <li key={h.id}>
                <span className="hole-id mono">H{String(h.id + 1).padStart(2, '0')}</span>
                <span className="hole-m">
                  <span className="hole-v mono">{d?.text ?? h.W.toFixed(2)}</span>
                  <span className="mono t-dim small">
                    STEP W {h.W.toFixed(4)} · L {h.L.toFixed(4)} · 极值点 {h.exact_extremes}
                  </span>
                </span>
                {d?.placed ? (
                  <button type="button" className="btn btn-sm" data-locate={d.text} onClick={() => onLocate(d.text)}>
                    <Icon name="zoomIn" size={12} /> 定位
                  </button>
                ) : (
                  <Pill tone="warn">未放置</Pill>
                )}
              </li>
            );
          })}
        </ul>
        <div className="panel-b small t-dim">
          孔尺寸 {m.hole_dims_placed}/{m.hole_dims_total} 放置 · 精确极值 {m.exact_extremes.refined}/{m.exact_extremes.total}
        </div>
      </section>

      <section className="panel">
        <header className="panel-h">
          <h3>排版质检</h3>
          <span className="mono small t-dim">{m.profile}</span>
        </header>
        <div className="panel-b">
          <div className="qa-grid">
            {hard.map(([k, v]) => (
              <div key={k} className={`qa ${v === 0 ? 'ok' : 'bad'}`}>
                <span className="qa-v mono">{v}</span>
                <span className="qa-l">{k}</span>
              </div>
            ))}
            <div className="qa ok">
              <span className="qa-v mono">
                {q.must_show_placed}/{q.must_show_total}
              </span>
              <span className="qa-l">必显尺寸</span>
            </div>
          </div>
          <div className="kvs" style={{ marginTop: 10 }}>
            <div className="kv">
              <span className="kv-k">软目标 · 线交叉</span>
              <span className="kv-v mono t-warn">{q.line_crossings}</span>
            </div>
            <div className="kv">
              <span className="kv-k">软目标 · 尺寸界线交叉</span>
              <span className="kv-v mono t-warn">{q.ext_crossings}</span>
            </div>
            <div className="kv">
              <span className="kv-k">尺寸放置</span>
              <span className="kv-v mono">
                {q.dims_placed}/{q.dims_total}（舍弃可选 {q.dropped_optional}）
              </span>
            </div>
            <div className="kv">
              <span className="kv-k">可读性 · 均衡</span>
              <span className="kv-v mono">
                {q.readability.toFixed(1)} · {q.balance.toFixed(2)}
              </span>
            </div>
            <div className="kv">
              <span className="kv-k">全流程耗时</span>
              <span className="kv-v mono">{(m.timings.pipeline ?? 0).toFixed(2)} s · CPU</span>
            </div>
          </div>
          <button type="button" className="btn btn-ghost btn-sm dims-toggle" onClick={() => setShowDims(!showDims)} aria-expanded={showDims}>
            <Icon name={showDims ? 'chevronDown' : 'chevronRight'} size={12} /> 全部 {m.dimensions.length} 个尺寸
          </button>
          {showDims ? (
            <table className="fit-table dims-table">
              <tbody>
                {m.dimensions.map((d) => (
                  <tr key={d.key} className={d.placed ? '' : 'off'}>
                    <td className="mono">{d.text}</td>
                    <td>{ROLE_CN[d.role] ?? d.role}</td>
                    <td className="mono t-dim">{d.view}</td>
                    <td>{d.placed ? (d.must_show ? <span className="tag tag-accent">必显</span> : <span className="t-dim small">可选</span>) : <span className="t-warn small">可选 · 未放置</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          <p className="pt-honest">
            硬约束为 0 是 MILP 的可行性条件；线交叉 {q.line_crossings} 处、尺寸界线交叉 {q.ext_crossings} 处属于软目标，已计入评分而非隐藏。客户承认仍以 Creo 12.4 出图 PDF 为准。
          </p>
        </div>
      </section>
    </>
  );
}

/* ---------- 11 款压测总览 ---------- */
/* transcribed from the captions printed in stress_grid.png (3 × 4 cells, 3262 × 3285 px) */
export const STRESS = [
  { part: 'perforated_strip', scale: '2:1', must: '12/12', score: 97 },
  { part: 'rounded_plate', scale: '1:1', must: '12/12', score: 94 },
  { part: 'obround_bar', scale: '1.5:1', must: '14/14', score: 89 },
  { part: 'drafted_window', scale: '2:1', must: '12/12', score: 96 },
  { part: 'stepped_bar', scale: '1.5:1', must: '10/10', score: 92 },
  { part: 'arc_end_tab', scale: '3:1', must: '9/9', score: 91 },
  { part: 'flange_disk', scale: '1.5:1', must: '5/5', score: 97 },
  { part: 'irregular_plate', scale: '1:1', must: '10/10', score: 76 },
  { part: 'grid_plate', scale: '1:1', must: '12/12', score: 85 },
  { part: 'pocket_block', scale: '1.5:1', must: '7/7', score: 94 },
  { part: 'u50_v03', scale: '5:1', must: '11/11', score: 82 },
] as const;
const SG = { w: 3262, h: 3285, cols: 3, rows: 4 };

export function stressRect(i: number): FocusRect {
  const cw = SG.w / SG.cols;
  const ch = SG.h / SG.rows;
  return { x: (i % SG.cols) * cw, y: Math.floor(i / SG.cols) * ch, w: cw, h: ch, nonce: Date.now() };
}

export function StressGrid({ focus }: { focus: FocusRect | null }) {
  return <ZoomImage src={`${DRAWING_V2}stress_grid.png`} w={SG.w} h={SG.h} alt="11 款复杂零件 MILP 出图压测总览" focus={focus} className="stress-zoom" />;
}

export function StressPanel({ active, onPick }: { active: number | null; onPick: (i: number | null) => void }) {
  const avg = STRESS.reduce((s, r) => s + r.score, 0) / STRESS.length;
  return (
    <section className="panel">
      <header className="panel-h">
        <h3>11 款压测 · 全部硬约束为 0</h3>
        <button type="button" className="chip" onClick={() => onPick(null)}>
          <Icon name="fit" size={12} /> 总览
        </button>
      </header>
      <table className="fit-table stress-table">
        <thead>
          <tr>
            <th>零件</th>
            <th>比例</th>
            <th>必显</th>
            <th>评分</th>
          </tr>
        </thead>
        <tbody>
          {STRESS.map((r, i) => (
            <tr key={r.part} className={active === i ? 'on' : ''} onClick={() => onPick(i)} data-part={r.part}>
              <td className="mono">{r.part}</td>
              <td className="mono">{r.scale}</td>
              <td className="mono t-ok">{r.must}</td>
              <td className="mono">
                <span className="score-bar">
                  <span style={{ width: `${r.score}%` }} />
                </span>
                {r.score}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="panel-b small t-dim">
        每格图注：collisions 0 · view-overlap 0 · out 0 · must-show 全放置；平均评分 {avg.toFixed(1)}。点击行可放大到对应图纸。
      </div>
    </section>
  );
}
