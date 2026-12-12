/* Step 5 · one drawing, three drafting standards (v0.5): GB/T 4458 × JIS B 0001 × ASME Y14.5.
   Sheets, compliance and layout reports are read-only copies of E:\DWG-2D-3D-cache\photocad_phase2_drawing_std;
   /api/drawing-std/standards (or the static standards_summary.json) condenses them. The SVGs are shown inline. */
import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { Lightbox } from '../components/Lightbox';
import { VectorSheet } from '../components/PanZoom';
import { KV, Segmented } from '../components/ui';
import { call } from '../lib/api';
import { loadJson } from '../lib/data';
import { CREO_STDS, CreoLivePanel, CreoLiveStage, KEY_DIMS, creoSheetFor, nm, type CreoLiveDoc, type StdSource } from './CreoLive';

export type StdKey = 'gb_t_a4' | 'jis_b0001_a4' | 'asme_y14_5_a4';
export type StdPart = 'u50' | 'mech_part';

export interface StdSheet {
  part: StdPart;
  standard: StdKey;
  family: string;
  short: string;
  name: string;
  basis: string;
  projection: 'first_angle' | 'third_angle';
  projection_cn: string;
  projection_symbol: { circles_side: 'left' | 'right'; cone_left_end_h: number; cone_right_end_h: number };
  language: string;
  language_name: string;
  general_tolerance: string;
  border_mm: number[];
  margins_lbrt: number[];
  binding_margin: boolean;
  title_block: { layout: string; box_mm: number[] };
  scale: string;
  orientation: string;
  text_orientation: string;
  dim_text_placement: string;
  diameter_symbol: string;
  count_format: string;
  section_label_placement: string;
  cutting_plane: string;
  line_thick_mm: number;
  line_thin_mm: number;
  text_height_mm: number;
  view_labels: Record<string, string | null>;
  general_notes: string[];
  compliance: { compliant: boolean; summary: Record<string, number>; failed: string[]; checks: { id: string; status: string; rule: string; detail: string }[] };
  hard: Record<string, number>;
  soft: { line_crossings: number; ext_crossings: number };
  dims: { placed: number; total: number; must_show: string };
  score: number;
  solver: { status: string; solve_time_s: number; candidates: number; rows: number };
  svg: string;
}
export interface StdDoc {
  schema: string;
  standards: StdKey[];
  parts: { part: StdPart; label: string; sheets: StdSheet[]; comparison_png: string | null; comparison_web: string | null }[];
  totals: { sheets: number; compliant: number; hard_violations: number };
  values_origin: string;
}

export function useStandards() {
  const [doc, setDoc] = useState<StdDoc | null>(null);
  const [src, setSrc] = useState<'api' | 'static' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    call<StdDoc>('GET', '/api/drawing-std/standards', undefined, 5000).then(async (r) => {
      if (!alive) return;
      if (r.ok && r.json) {
        setDoc(r.json);
        setSrc('api');
        return;
      }
      try {
        const d = await loadJson<StdDoc>('/demo/drawing_std/standards_summary.json');
        if (alive) {
          setDoc(d);
          setSrc('static');
        }
      } catch (e) {
        if (alive) setErr(e instanceof Error ? e.message : String(e));
      }
    });
    return () => {
      alive = false;
    };
  }, []);
  return { doc, src, err };
}

export const STD_LABEL: Record<StdKey, string> = { gb_t_a4: 'GB/T 4458', jis_b0001_a4: 'JIS B 0001', asme_y14_5_a4: 'ASME Y14.5' };
const HARD_CN: Record<string, string> = {
  text_collisions: '文字碰撞', view_overlaps: '视图压盖', line_overlaps: '线压线', out_of_frame: '出框', text_line_hits: '线穿文字',
  static_text_clashes: '固定文字冲突', must_show_missing: '必显缺失',
};
const CHECK_CN: Record<string, string> = {
  standard_declared: '单一标准声明', projection_symbol: '投影符号', view_arrangement: '视图配置', border_margins: '图框边距', title_block: '标题栏',
  tolerance_standard: '一般公差标准', section_label: '剖视标注', view_names: '视图名称', text_orientation: '文字方向', notation: 'Ø / 数量写法',
  hole_callout: '孔标注', line_widths: '线宽', scale: '比例', text_heights: '字高', line_spacing: '线距', hard_collisions: '硬碰撞',
};
const LANG_CN: Record<string, string> = { zh: '简体中文', ja: '日本語', en: 'English' };

/** ISO 5456-2 projection symbol, drawn from the sheet's own profile (circles side + cone end heights). */
export function ProjectionIcon({ s, size = 56 }: { s: StdSheet['projection_symbol']; size?: number }) {
  const W = 40;
  const H = 16;
  const cy = H / 2;
  const coneX0 = s.circles_side === 'right' ? 3 : 19;
  const coneX1 = coneX0 + 15;
  const hl = s.cone_left_end_h;
  const hr = s.cone_right_end_h;
  const cx = s.circles_side === 'right' ? 29 : 10;
  const rBig = Math.max(hl, hr) / 2;
  const rSmall = Math.min(hl, hr) / 2;
  return (
    <svg className="proj-ico" width={size} height={(size * H) / W} viewBox={`0 0 ${W} ${H}`} aria-label={s.circles_side === 'right' ? '第一角法符号' : '第三角法符号'}>
      <line x1={1} y1={cy} x2={W - 1} y2={cy} className="proj-cl" />
      <polygon points={`${coneX0},${cy - hl / 2} ${coneX1},${cy - hr / 2} ${coneX1},${cy + hr / 2} ${coneX0},${cy + hl / 2}`} className="proj-shape" />
      <circle cx={cx} cy={cy} r={rBig} className="proj-shape" />
      <circle cx={cx} cy={cy} r={rSmall} className="proj-shape" />
    </svg>
  );
}

export function complianceCount(s: StdSheet) {
  const na = s.compliance.checks.filter((c) => c.status === 'NOT_APPLICABLE');
  const applicable = s.compliance.checks.length - na.length;
  return { pass: s.compliance.summary.PASS ?? 0, applicable, na: na.length, naIds: na.map((c) => c.id) };
}

export function StdSheetView({
  doc, part, std, onStd, onPart, src = 'vector', onSrc, creo = null,
}: {
  doc: StdDoc | null; part: StdPart; std: StdKey; onStd: (s: StdKey) => void; onPart: (p: StdPart) => void;
  src?: StdSource; onSrc?: (s: StdSource) => void; creo?: CreoLiveDoc | null;
}) {
  const P = doc?.parts.find((p) => p.part === part);
  const S = P?.sheets.find((s) => s.standard === std);
  // Creo 12.4 was run for the U50 GB/T and JIS sheets only; everywhere else the switch stays on the vector preview
  const C = part === 'u50' ? creoSheetFor(creo, std) : null;
  const showCreo = src === 'creo' && !!C;
  const creoTitle = C ? '' : part !== 'u50' ? 'Creo 实机出图只做了 U50 拉片' : !CREO_STDS.includes(std) ? 'Creo 实机出图只做了 GB/T 与 JIS（ASME 为 Python 矢量预览）' : '读取 creo_live_summary.json…';
  const hardTotal = S ? Object.entries(S.hard).filter(([k]) => k !== 'hard_violations').reduce((a, [, v]) => a + v, 0) : null;
  const cc = S ? complianceCount(S) : null;
  return (
    <div className="milp std">
      <div className="milp-bar std-bar">
        <div className="std-switch" data-testid="std-switch">
          {onSrc ? (
            <Segmented<StdSource>
              ariaLabel="出图来源"
              value={showCreo ? 'creo' : 'vector'}
              onChange={onSrc}
              options={[
                { value: 'vector', label: 'Python 矢量预览', title: 'Phase 2 自研排版器 SVG（任意倍率无损）' },
                { value: 'creo', label: (<><Icon name="check" size={12} />Creo 12.4 实机原生 PDF</>), title: creoTitle || 'PTC Creo 12.4 会话直接导出的承认图 PDF', disabled: !C },
              ]}
            />
          ) : null}
          <Segmented<StdKey>
            ariaLabel="制图标准"
            value={std}
            onChange={onStd}
            options={(doc?.standards ?? (['gb_t_a4', 'jis_b0001_a4', 'asme_y14_5_a4'] as StdKey[])).map((k) => ({ value: k, label: STD_LABEL[k] }))}
          />
          <Segmented<StdPart>
            size="sm"
            ariaLabel="零件"
            value={part}
            onChange={onPart}
            options={[
              { value: 'u50', label: 'U50 拉片' },
              { value: 'mech_part', label: '机加件' },
            ]}
          />
        </div>
        {showCreo && C ? (
          <div className="milp-zero" data-testid="creo-zero">
            <span className={`zero ${C.must_show.hits === C.must_show.total ? 'ok' : ''}`} title={C.must_show.dims.map((d) => d.text).join(' · ')}>
              <b className="mono">
                {C.must_show.hits}/{C.must_show.total}
              </b>{' '}
              必显尺寸 · 含 {KEY_DIMS.filter((k) => C.must_show.dims.some((d) => d.text === k)).join(' / ')}
            </span>
            <span className="zero ok" title={C.geometry_check.method}>
              <b className="mono">{nm(C)}</b> STEP 复核
            </span>
            <span className={`zero ${C.pdf_check.text_overlaps === 0 ? 'ok' : ''}`}>
              <b className="mono">{C.pdf_check.text_overlaps}</b> 文字重叠
            </span>
          </div>
        ) : (
        <div className="milp-zero">
          <span className={`zero ${hardTotal === 0 ? 'ok' : ''}`}>
            <b className="mono">{hardTotal ?? '—'}</b> 硬碰撞
          </span>
          <span className={`zero ${S?.compliance.compliant ? 'ok' : ''}`} title={cc?.na ? `另有 ${cc.na} 项对本零件不适用（${cc.naIds.join(', ')}）` : '全部检查项适用'}>
            <b className="mono">{cc ? `${cc.pass}/${cc.applicable}` : '—'}</b> 合规项{cc?.na ? ` · ${cc.na} 项不适用` : ''}
          </span>
          <span className={`zero ${S && S.dims.must_show.split('/')[0] === S.dims.must_show.split('/')[1] ? 'ok' : ''}`} title={S ? `共放置 ${S.dims.placed}/${S.dims.total} 个尺寸（含可选尺寸）` : ''}>
            <b className="mono">{S ? S.dims.must_show : '—'}</b> 必显尺寸
          </span>
        </div>
        )}
      </div>
      <div className="milp-stage">
        {showCreo && C ? (
          <CreoLiveStage sheet={C} />
        ) : S ? (
          <VectorSheet
            key={S.svg}
            url={S.svg}
            overlay={
              <div className="std-badge">
                <ProjectionIcon s={S.projection_symbol} size={48} />
                <div>
                  <div className="std-badge-t">{S.name}</div>
                  <div className="mono small">
                    {S.projection_cn} · {S.general_tolerance} · {S.scale} · {LANG_CN[S.language] ?? S.language}
                  </div>
                </div>
              </div>
            }
          />
        ) : (
          <div className="viewer-loading">读取制图标准汇总…</div>
        )}
      </div>
    </div>
  );
}

export function StdPanel({
  doc, src, part, std, onStd, sheetSrc = 'vector', creo = null,
}: { doc: StdDoc | null; src: 'api' | 'static' | null; part: StdPart; std: StdKey; onStd: (s: StdKey) => void; sheetSrc?: StdSource; creo?: CreoLiveDoc | null }) {
  const [lb, setLb] = useState<number | null>(null);
  const [openChecks, setOpenChecks] = useState(false);
  const P = doc?.parts.find((p) => p.part === part);
  const C = sheetSrc === 'creo' && part === 'u50' ? creoSheetFor(creo, std) : null;
  if (!doc || !P) return <div className="t-dim small">读取 standards_summary…</div>;
  const sheets = doc.standards.map((k) => P.sheets.find((s) => s.standard === k)!).filter(Boolean);
  const S = P.sheets.find((s) => s.standard === std)!;
  const rows: { k: string; v: (s: StdSheet) => ReactNode }[] = [
    { k: '投影法', v: (s) => (<span className="std-proj"><ProjectionIcon s={s.projection_symbol} size={32} />{s.projection_cn}</span>) },
    { k: '图框边距 L/B/R/T', v: (s) => <span className="mono">{s.margins_lbrt.join('/')}</span> },
    { k: '装订边', v: (s) => (s.binding_margin ? <b className="t-accent">左 {s.margins_lbrt[0]} mm</b> : <span className="t-dim">无</span>) },
    { k: '标题栏', v: (s) => <span className="mono">{s.title_block.layout}</span> },
    { k: '栏内语言', v: (s) => LANG_CN[s.language] ?? s.language },
    { k: '一般公差', v: (s) => <span className="mono">{s.general_tolerance}</span> },
    { k: 'Ø / 数量', v: (s) => <span className="mono">{s.diameter_symbol} · {s.count_format}</span> },
    { k: '比例', v: (s) => <span className="mono">{s.scale}</span> },
    { k: '线宽 粗/细', v: (s) => <span className="mono">{s.line_thick_mm}/{s.line_thin_mm}</span> },
    { k: '字高', v: (s) => <span className="mono">{s.text_height_mm}</span> },
    { k: '硬碰撞', v: (s) => (s.hard.hard_violations === 0 ? <span className="std-ok">✓ 0</span> : <span className="t-bad">{s.hard.hard_violations}</span>) },
    {
      k: '合规',
      v: (s) => {
        const c = complianceCount(s);
        return s.compliance.compliant ? <span className="std-ok" title={c.na ? `${c.na} 项不适用` : ''}>✓ {c.pass}/{c.applicable}</span> : <span className="t-bad">{s.compliance.failed.length} 不合规</span>;
      },
    },
    { k: '排版评分', v: (s) => <span className="mono">{s.score}</span> },
  ];
  const lbItems = doc.parts
    .filter((p) => p.comparison_png)
    .map((p) => ({ src: p.comparison_png!, thumb: p.comparison_web ?? p.comparison_png!, title: `${p.label} · GB / JIS / ASME 三图对照`, caption: `${p.part}_gb_vs_jis_vs_asme.png（只读副本）` }));
  return (
    <>
      {C && creo ? <CreoLivePanel doc={creo} sheet={C} /> : null}
      <section className="panel std-panel">
        <header className="panel-h">
          <h3>三标准对照 · {part === 'u50' ? 'U50 拉片' : '机加件'}</h3>
          <span className="mono t-dim small" title={src === 'api' ? 'GET /api/drawing-std/standards' : '/demo/drawing_std/standards_summary.json'}>{src === 'api' ? 'API' : '静态副本'}</span>
        </header>
        <table className="fit-table std-table">
          <thead>
            <tr>
              <th />
              {sheets.map((s) => (
                <th key={s.standard} className={s.standard === std ? 'on' : ''}>
                  <button type="button" className="std-col" onClick={() => onStd(s.standard)}>
                    {s.short}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.k}>
                <td className="t-dim">{r.k}</td>
                {sheets.map((s) => (
                  <td key={s.standard} className={s.standard === std ? 'on' : ''}>
                    {r.v(s)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel">
        <header className="panel-h">
          <h3>{STD_LABEL[std]} · 合规检查</h3>
          <button type="button" className="chip" onClick={() => setOpenChecks(!openChecks)}>
            {openChecks ? '收起' : `展开 ${S.compliance.checks.length} 项`}
          </button>
        </header>
        <div className="panel-b">
          <div className="kvs">
            <KV k="依据" v={S.basis} mono={false} />
            {Object.entries(S.hard)
              .filter(([k]) => k !== 'hard_violations' && HARD_CN[k])
              .slice(0, 5)
              .map(([k, v]) => (
                <KV key={k} k={HARD_CN[k]} v={v} tone={v === 0 ? 'ok' : 'bad'} />
              ))}
            <KV k="软交叉（线 / 引出线）" v={`${S.soft.line_crossings} / ${S.soft.ext_crossings}`} />
            <KV k="求解器" v={`${S.solver.status} · ${S.solver.solve_time_s} s · ${S.solver.candidates} 候选`} />
          </div>
          {openChecks ? (
            <ul className="std-checks">
              {S.compliance.checks.map((c) => (
                <li key={c.id} title={c.rule}>
                  <Icon name={c.status === 'PASS' ? 'check' : c.status === 'NOT_APPLICABLE' ? 'dot' : 'x'} size={12} />
                  <span>{CHECK_CN[c.id] ?? c.id}</span>
                  <span className="mono t-dim">{c.detail}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="std-notes">
            <div className="small t-dim">技术要求（{LANG_CN[S.language]}）</div>
            {S.general_notes.map((n) => (
              <div key={n} className="small">
                {n}
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="thumbs std-thumbs">
        {lbItems.map((it, i) => (
          <button key={it.src} type="button" className="thumb" onClick={() => setLb(i)}>
            <img src={it.thumb} alt={it.title} />
            <span>{it.title}</span>
          </button>
        ))}
      </div>
      {lb !== null ? <Lightbox items={lbItems} index={lb} onIndex={setLb} onClose={() => setLb(null)} /> : null}
    </>
  );
}
