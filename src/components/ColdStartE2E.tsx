/* T1 cold-start end-to-end (v0.5.1): the photo line run on parts it has never seen.
   - V24 (real hanging photos): the head end is hidden, so the system refuses to guess the overall length
     (receipt pending_user, no spec) and builds the watertight solid only after a length is typed in;
   - three unseen outlines from controlled metric masks: two positive controls fitted to µm level, one negative control
     refused (OUTLINE_FAMILY_MISMATCH, no solid);
   - U50 through two segmentation routes (SAM3 vs SynthLab v2) against the v0.3 reference.
   All numbers are read from public/demo/coldstart_e2e/acceptance.json, a byte copy of
   E:\DWG-2D-3D-cache\photocad_phase1_coldstart_e2e\acceptance.json (tools/prepare_v051_assets.py). */
import { useEffect, useState } from 'react';
import { loadJson } from '../lib/data';
import { ConfirmationStatusPill } from './ConfirmationCard';
import { Icon } from './Icon';
import { Lightbox, type LightItem } from './Lightbox';
import { KV, Pill } from './ui';

type Dims = Record<string, number>;
interface Watertight {
  brep_valid: boolean;
  solids: number;
  shells: number;
  shells_closed: boolean;
  faces: number;
  edges: number;
  free_edges: number;
  volume_mm3: number;
  step_roundtrip: { volume_rel_diff: number; faces: number; edges: number; changed: unknown[] };
  checks: Record<string, boolean>;
  failed: string[];
  watertight: boolean;
}
interface Receipt {
  schema: string;
  schema_version: number;
  confirmation_id: string;
  subject_id: string;
  status: 'pending_user' | 'confirmed' | 'overridden' | 'rejected';
  decided_by: string | null;
  timestamp: string | null;
  binding: { dimension_ledger_head_hash: string; audit_hash: string };
}
interface V24Stage {
  part_id: string;
  visible_length_mm: number;
  occluded_ends: string[];
  source_sha256: Record<string, string>;
  family: string;
  prompt: string;
  receipt: Receipt;
  length_mm: number | null;
}
interface Unseen {
  truth_mm: Dims;
  measured_mm: Dims;
  errors_mm: Dims;
  rms_mm: number;
  family: string;
  variant: string;
  watertight: boolean;
  volume_mm3: number;
}
interface U50Route {
  dims_mm: Dims;
  delta_mm: Dims;
  rms_mm: number;
  variant: string;
  decisions: string[];
  ops: number;
  rounds_applied: number;
  rounds_total: number;
  skipped: { op: number; kind: string; label: string; why?: string }[];
  preview_exclusions: { op: number; reason: string }[];
  watertight: Watertight;
}
export interface Acceptance {
  rectangle: Unseen;
  taper: Unseen;
  star: { error_code: string; best_rms_mm: number };
  v24: {
    pending: V24Stage;
    fixture_only: V24Stage;
    p9: { status: string; usable: boolean; reasons: string[]; suggestion: string };
    rms_mm: number;
    watertight: Watertight;
  };
  u50: { 'v0.3': Dims; input_sha256: Record<string, string>; u50_sam3: U50Route; u50_v2_final: U50Route };
}

const DIR = '/demo/coldstart_e2e/';
/** reject gate of the outline-family fit (v24_straight_tab_report.json selection.thresholds.reject_rms_mm) */
export const FAMILY_REJECT_RMS_MM = 0.25;
export const COLD_FIGS: (LightItem & { key: 'v24' | 'unseen' | 'u50'; w: number; h: number })[] = [
  { key: 'v24', src: `${DIR}v24_coldstart_e2e_confirmed.png`, thumb: `${DIR}web/v24_coldstart_e2e_confirmed_thumb.jpg`, title: 'V24 头端遮挡 · 拒绝猜长 → 输入总长后建模', caption: 'v24_coldstart_e2e_confirmed.png（只读副本）', w: 1689, h: 832 },
  { key: 'unseen', src: `${DIR}unseen_3parts_e2e_proof.png`, thumb: `${DIR}web/unseen_3parts_e2e_proof_thumb.jpg`, title: '3 款未见过的新拉片 · 盲测', caption: 'unseen_3parts_e2e_proof.png（只读副本）· 0.025 mm/px 受控掩膜，真值不给求解器', w: 2534, h: 832 },
  { key: 'u50', src: `${DIR}u50_coldstart_sam3_vs_v2.png`, thumb: `${DIR}web/u50_coldstart_sam3_vs_v2_thumb.jpg`, title: 'U50 · SAM3 与 SynthLab v2 两条分割路线', caption: 'u50_coldstart_sam3_vs_v2.png（只读副本）· 同 8 张照片', w: 1689, h: 832 },
];

export function useColdStart() {
  const [doc, setDoc] = useState<Acceptance | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    loadJson<Acceptance>(`${DIR}acceptance.json`).then(setDoc, (e) => setErr(e instanceof Error ? e.message : String(e)));
  }, []);
  return { doc, err };
}

const f = (v: number | null | undefined, d = 4) => (v == null ? '—' : v.toFixed(d));
const sh = (s: string) => `${s.slice(0, 8)}…`;
const maxErr = (u: Unseen) => Math.max(...Object.values(u.errors_mm).map(Math.abs));
const VIEW_CN: Record<string, string> = { VIEW_UNUSABLE_EDGE_ON: '侧棱视角，不进入 2D 测量' };

/** The two-stage loop: refuse to guess (pending_user) → length typed in → watertight solid. */
export function V24ConfirmLoop({ a, compact = false }: { a: Acceptance; compact?: boolean }) {
  const p = a.v24.pending;
  const fx = a.v24.fixture_only;
  const w = a.v24.watertight;
  const nChecks = Object.values(w.checks).filter(Boolean).length;
  const photos = Object.keys(p.source_sha256).sort((x, y) => x.localeCompare(y, 'en', { numeric: true }));
  return (
    <div className={`cs-loop ${compact ? 'compact' : ''}`} data-testid="coldstart-v24-loop">
      <div className="cs-stage pending">
        <div className="cs-stage-h">
          <span className="cs-no mono">01</span>
          <span className="strong">真实挂衣照 · 拒绝猜长</span>
          <ConfirmationStatusPill status={p.receipt.status} />
        </div>
        <div className="cs-prompt">{p.prompt}</div>
        <div className="kvs compact">
          <KV k="可见轮廓拟合" v={`${f(p.visible_length_mm)} mm（不是总长）`} />
          <KV k="轮廓 RMS" v={`${f(a.v24.rms_mm, 5)} mm`} />
          <KV k="遮挡端 · 外形族" v={`${p.occluded_ends.map((e) => (e === 'head' ? '头端' : e)).join('、')} · ${p.family}`} />
          <KV k="输入照片" v={`${photos.length} 张实拍（${photos.map((x) => x.replace('v24_', '')).join(' / ')}）`} />
          <KV k="p9 视角" v={`${a.v24.p9.status} · ${VIEW_CN[a.v24.p9.status] ?? ''}`} tone="warn" />
          <KV k="总长 length_mm" v={p.length_mm == null ? 'null · 不出全长规格、不建模' : p.length_mm} tone="warn" />
        </div>
        {!compact ? (
          <div className="cs-hash mono small t-dim">
            {p.receipt.schema}/{p.receipt.schema_version} · {p.receipt.confirmation_id} · 账本头 {sh(p.receipt.binding.dimension_ledger_head_hash)} · 审计 {sh(p.receipt.binding.audit_hash)}
          </div>
        ) : null}
      </div>
      <div className="cs-arrow">
        <Icon name="chevronDown" size={14} />
        <span>人工输入实测总长 → 同一回执（同一账本 / 审计哈希绑定）由 pending_user 变为已决</span>
      </div>
      <div className="cs-stage done">
        <div className="cs-stage-h">
          <span className="cs-no mono">02</span>
          <span className="strong">输入总长 {f(fx.length_mm, 1)} mm → 水密建模</span>
          <ConfirmationStatusPill status={fx.receipt.status} />
        </div>
        <div className="cs-solid">
          <div>
            <span className="mono">{w.faces} / {w.edges}</span>
            <small>B-rep 面 / 边</small>
          </div>
          <div className="ok">
            <span className="mono">{w.free_edges}</span>
            <small>自由边</small>
          </div>
          <div className="ok">
            <span className="mono">{w.watertight ? '水密' : '非水密'}</span>
            <small>{w.solids} 实体 · {w.shells} 壳闭合</small>
          </div>
          <div>
            <span className="mono">{f(w.volume_mm3, 3)}</span>
            <small>体积 mm³</small>
          </div>
        </div>
        <div className="kvs compact">
          <KV k="STEP 回读" v={`体积相对差 ${w.step_roundtrip.volume_rel_diff.toExponential(1)} · 拓扑变化 ${w.step_roundtrip.changed.length}`} tone="ok" />
          <KV k="质量门" v={`${nChecks}/${Object.keys(w.checks).length} 项通过 · 失败 ${w.failed.length}`} tone="ok" />
          <KV k="回执" v={`${fx.receipt.decided_by ?? '—'} · ${fx.receipt.timestamp?.slice(0, 19).replace('T', ' ') ?? '—'} UTC`} />
        </div>
        <div className="cs-note small">
          <Icon name="warn" size={12} />
          <span>验收用的是测试覆盖值 {f(fx.length_mm, 1)} mm（decided_by = {fx.receipt.decided_by}，NOT measured），用来证明“有总长即可闭环”；真实交付仍需实测总长或补拍两端无遮挡的正面照。</span>
        </div>
      </div>
    </div>
  );
}

/** Three outlines the solver has never seen: two positive controls, one negative control. */
export function UnseenCards({ a }: { a: Acceptance }) {
  const rows: { key: string; title: string; u: Unseen | null; refuse?: { code: string; rms: number } }[] = [
    { key: 'rectangle', title: '圆角矩形', u: a.rectangle },
    { key: 'taper', title: '锥形 · 全圆头', u: a.taper },
    { key: 'star', title: '六瓣星形（负对照）', u: null, refuse: { code: a.star.error_code, rms: a.star.best_rms_mm } },
  ];
  return (
    <div className="cs-unseen" data-testid="coldstart-unseen">
      {rows.map((r, i) => (
        <div key={r.key} className={`cs-blind ${r.u ? 'ok' : 'veto'}`} data-part={r.key}>
          <div className="cs-blind-h">
            <span className="cs-no mono">{String(i + 1).padStart(2, '0')}</span>
            <span className="strong">{r.title}</span>
            {r.u ? <Pill tone="ok" icon="check">通过</Pill> : <Pill tone="bad" icon="x">拒绝建模</Pill>}
          </div>
          {r.u ? (
            <>
              <div className="cs-blind-m mono">
                <span>真值 {f(r.u.truth_mm.length_mm, 3)} × {f(r.u.truth_mm.width_max_mm, 3)}</span>
                <span>拟合 {f(r.u.measured_mm.length_mm, 3)} × {f(r.u.measured_mm.width_max_mm, 3)}</span>
              </div>
              <div className="cs-blind-k">
                <span>
                  RMS <b className="mono">{f(r.u.rms_mm, 5)}</b> mm
                </span>
                <span>
                  最大误差 <b className="mono">{f(maxErr(r.u), 4)}</b> mm
                </span>
              </div>
              <div className="small t-dim mono">
                {r.u.variant} · {r.u.watertight ? '水密' : '非水密'} · {f(r.u.volume_mm3, 2)} mm³
              </div>
            </>
          ) : (
            <>
              <div className="cs-blind-m mono">
                <span>{r.refuse!.code}</span>
              </div>
              <div className="cs-blind-k">
                <span>
                  最佳 RMS <b className="mono">{f(r.refuse!.rms, 5)}</b> mm
                </span>
                <span>
                  门限 <b className="mono">{FAMILY_REJECT_RMS_MM.toFixed(2)}</b> mm
                </span>
              </div>
              <div className="small t-dim">没有外形族能解释该轮廓 → veto_blocked，不出实体（不硬套）。</div>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

const U50_DIM_CN: Record<string, string> = { length_mm: '总长', width_max_mm: '最大宽', h_tail_mm: '尾端厚', h_tip_mm: '尖端厚', rail_width_mm: '边框宽' };

/** U50 through two segmentation routes against the v0.3 reference. */
export function U50Routes({ a }: { a: Acceptance }) {
  const A = a.u50.u50_sam3;
  const B = a.u50.u50_v2_final;
  const ref = a.u50['v0.3'];
  return (
    <div className="cs-u50" data-testid="coldstart-u50">
      <table className="fit-table cls-table">
        <thead>
          <tr>
            <th>尺寸 mm</th>
            <th>v0.3 参考</th>
            <th>A · SAM3</th>
            <th>B · SynthLab v2</th>
          </tr>
        </thead>
        <tbody>
          {Object.keys(U50_DIM_CN).map((k) => (
            <tr key={k}>
              <td>{U50_DIM_CN[k]}</td>
              <td className="mono t-dim">{f(ref[k])}</td>
              <td className="mono">
                {f(A.dims_mm[k])} <span className="t-dim">({A.delta_mm[k] >= 0 ? '+' : ''}{f(A.delta_mm[k])})</span>
              </td>
              <td className={`mono ${Math.abs(B.delta_mm[k]) > 0.1 ? 't-warn' : ''}`}>
                {f(B.dims_mm[k])} <span className="t-dim">({B.delta_mm[k] >= 0 ? '+' : ''}{f(B.delta_mm[k])})</span>
              </td>
            </tr>
          ))}
          <tr className="sep">
            <td>BIC RMS · 决策</td>
            <td />
            <td className="mono">{f(A.rms_mm, 5)} · {A.decisions.join('/')}</td>
            <td className="mono">{f(B.rms_mm, 5)} · {B.decisions.join('/')}</td>
          </tr>
          <tr>
            <td>水密 · 面</td>
            <td />
            <td className="mono">{A.watertight.watertight ? '✓' : '✗'} · {A.watertight.faces}</td>
            <td className="mono">{B.watertight.watertight ? '✓' : '✗'} · {B.watertight.faces}</td>
          </tr>
        </tbody>
      </table>
      <div className="small t-dim cs-u50-n">
        两条路线都 {A.ops} ops、倒圆 {A.rounds_applied}/{A.rounds_total}、水密；{A.skipped.length} 个操作未在 OCCT 预览中重放（压字、部分棱边倒圆，凹区顶沿倒圆因 OCCT 原生崩溃被隔离），详见源目录 replay.json。B 路线边框宽比 v0.3 宽 {f(B.delta_mm.rail_width_mm, 3)} mm，如实列出。
      </div>
    </div>
  );
}

/** Step 3 · V24 inspector tab. */
export function ColdStartPane() {
  const { doc, err } = useColdStart();
  const [lb, setLb] = useState<number | null>(null);
  if (err) return <div className="tabpane t-bad small">冷启动验收数据缺失：{err}</div>;
  if (!doc) return <div className="tabpane t-dim small">读取 acceptance.json…</div>;
  return (
    <div className="tabpane" data-testid="coldstart-pane">
      <p className="small t-dim cs-intro">
        T1 冷启动端到端：同一条照片线直接处理没见过的零件。看不全就停下来问，不猜；外形族解释不了就拒绝，不硬套。
      </p>
      <V24ConfirmLoop a={doc} />
      <h4 className="sub-h">3 款未见过的新拉片 · 盲测</h4>
      <UnseenCards a={doc} />
      <div className="thumbs cs-thumbs">
        {COLD_FIGS.map((it, i) => (
          <button key={it.src} type="button" className="thumb" onClick={() => setLb(i)}>
            <img src={it.thumb} alt={it.title} />
            <span>{it.title}</span>
          </button>
        ))}
      </div>
      {lb !== null ? <Lightbox items={COLD_FIGS} index={lb} onIndex={setLb} onClose={() => setLb(null)} /> : null}
    </div>
  );
}
