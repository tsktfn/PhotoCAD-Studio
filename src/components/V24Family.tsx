/* V24 straight_rounded_tab: the second real shape family in the Step 3 viewer (v0.5).
   Every number is read from public/demo/v24/v24_straight_tab_report.json (read-only copy of
   E:\DWG-2D-3D-cache\photocad_phase1_v24_family) and v24_meta.json (offline OCP tessellation). */
import { useEffect, useState } from 'react';
import { loadJson } from '../lib/data';
import { V24_DATA } from '../lib/models';
import { Icon } from './Icon';
import { Btn, KV, Pill, Stat } from './ui';

interface FitRow {
  family: string;
  variant: string;
  k: number;
  rms_mm: number | null;
  max_outside_mm: number | null;
  hidden_frac: number | null;
  hidden_runs: number | null;
  bic: number | null;
  admissible: boolean;
  inadmissible_reasons: string[] | null;
  error?: string | null;
}
interface Check {
  brep_valid: boolean;
  solids: number;
  faces: number;
  edges: number;
  free_edges: number;
  edges_not_two_faces: number;
  volume_mm3: number;
  mesh_triangles: number;
  watertight: boolean;
}
export interface V24Report {
  selection: {
    family: string;
    variant: string;
    rms_mm: number;
    status: string;
    criterion: string;
    thresholds: Record<string, number>;
    family_best: Record<string, { variant: string | null; rms_mm: number | null; bic: number | null; error?: string; hidden_frac?: number; k?: number }>;
    table: FitRow[];
    seconds: number;
  };
  outer_planform_3d: {
    length_mm: number;
    side_half_width_tail_mm: number;
    side_half_width_head_mm: number;
    side_knee_radius_mm: number;
    tail_end_corner_radius_mm: number;
    head_end_corner_radius_mm: number;
    head_completion: { visible_length_mm: number; length_mm: number; basis: string };
  };
  window: { x_visible_end_mm: number; length_3d_mm: number };
  offline: { ok: boolean; refusal_count: number };
  n_ops: number;
  rounds: { op: number; radius_mm: number; edges: number; expected_edges: number; label: string }[];
  check_replayed: Check;
  check_step_reloaded: Check;
  assumptions: string[];
}
interface Regression {
  n_ops: number;
  offline_ok: boolean;
  refusals: number;
  ops_diff_count: number;
  ledger_entries: number;
}
export interface V24Meta {
  linear_deflection_mm: number;
  brep_faces: number;
  triangles: number;
  size_mm: { x: number; y: number; z: number };
  volume_mm3: number;
  surface_area_mm2: number;
  files: { glb: { bytes: number; sha256: string } };
}

export function useV24() {
  const [report, setReport] = useState<V24Report | null>(null);
  const [meta, setMeta] = useState<V24Meta | null>(null);
  const [reg, setReg] = useState<Regression | null>(null);
  useEffect(() => {
    loadJson<V24Report>(V24_DATA.report).then(setReport);
    loadJson<V24Meta>(V24_DATA.meta).then(setMeta);
    loadJson<Regression>(V24_DATA.regression).then(setReg);
  }, []);
  return { report, meta, reg };
}

const FAMILY_CN: Record<string, string> = { waisted_ear_tab: '收腰带耳族', straight_rounded_tab: '直条圆头族' };
const fx = (v: number | null | undefined, d = 3) => (v == null ? '—' : v.toFixed(d));

/** Floating card in the viewer: why V24 is not a U50-type part, and where the camera could not see it. */
export function V24FamilyCard({ r, onColdStart }: { r: V24Report | null; onColdStart?: () => void }) {
  if (!r) return <div className="famcard t-dim small">读取 V24 选型报告…</div>;
  const s = r.selection;
  const wrong = s.table.find((t) => t.family === 'waisted_ear_tab');
  const hc = r.outer_planform_3d.head_completion;
  const visPct = (hc.visible_length_mm / hc.length_mm) * 100;
  const chk = r.check_step_reloaded;
  return (
    <div className="famcard" data-testid="v24-family-card">
      <div className="famcard-h">
        <Icon name="flow" size={14} />
        <span>BIC 外形族自动选择</span>
        <Pill tone="ok" icon="check">{s.status === 'accepted' ? '已接受' : s.status}</Pill>
      </div>
      <div className="famcard-cmp">
        <div className="famcard-c bad">
          <div className="famcard-f">{FAMILY_CN.waisted_ear_tab} · U50 型</div>
          <div className="famcard-v mono">RMS {fx(wrong?.rms_mm)} mm</div>
          <div className="famcard-n">{wrong?.inadmissible_reasons?.[0] === 'hides the rim in 4 separate runs (> 2)' ? '轮廓被拆成 4 段遮挡（> 2），不可接受' : wrong?.inadmissible_reasons?.[0] ?? '—'}</div>
        </div>
        <Icon name="arrowRight" size={16} />
        <div className="famcard-c ok">
          <div className="famcard-f">{FAMILY_CN.straight_rounded_tab}</div>
          <div className="famcard-v mono">RMS {fx(s.rms_mm)} mm</div>
          <div className="famcard-n mono">{s.variant} · BIC {fx(s.family_best.straight_rounded_tab?.bic, 1)}</div>
        </div>
      </div>
      <div className="famcard-gate">
        <span className="mono">{chk.faces} 面 / {chk.edges} 边</span>
        <span className="mono">自由边 {chk.free_edges}</span>
        <span>{chk.watertight ? '水密单实体' : '非水密'}</span>
        <span className="mono">{fx(chk.volume_mm3, 2)} mm³</span>
      </div>
      <div className="famcard-blind">
        <div className="famcard-bt">
          <span>头端遮挡盲区</span>
          <span className="mono t-dim">
            可见 {fx(hc.visible_length_mm, 2)} → 补全 {fx(hc.length_mm, 2)} mm
          </span>
        </div>
        <div className="blindbar" aria-label="可见段与补全段">
          <span className="blindbar-v" style={{ width: `${visPct}%` }}>
            相机可见
          </span>
          <span className="blindbar-h" style={{ width: `${100 - visPct}%` }} title={hc.basis}>
            +{fx(hc.length_mm - hc.visible_length_mm, 2)}
          </span>
        </div>
        <div className="famcard-n">头端被拉头遮住：沿头侧线延伸补全，依据「{hc.basis}」，作为假设入账，不当作实测。</div>
      </div>
      {onColdStart ? (
        <button type="button" className="famcard-e2e" onClick={onColdStart} data-testid="famcard-coldstart">
          <span className="mono">T1 冷启动</span>
          <span>真实挂衣照拒绝猜长（pending_user）→ 输入总长 → 水密</span>
          <Icon name="chevronRight" size={13} />
        </button>
      ) : null}
    </div>
  );
}

/** Inspector tab: the whole BIC table, the rule and the thresholds. */
export function V24SelectionPane({ r, reg }: { r: V24Report | null; reg: Regression | null }) {
  if (!r) return <div className="tabpane t-dim small">读取 v24_straight_tab_report.json…</div>;
  const s = r.selection;
  const rows = [...s.table].sort((a, b) => (a.bic ?? 1e9) - (b.bic ?? 1e9));
  const best = s.family_best.straight_rounded_tab;
  return (
    <div className="tabpane">
      <div className="stat-grid">
        <Stat label="错误族 RMS（U50 型）" value={fx(s.table.find((t) => t.family === 'waisted_ear_tab')?.rms_mm)} unit="mm" tone="bad" sub="收腰带耳 · two_line_knee" />
        <Stat label="选中族 RMS" value={fx(s.rms_mm)} unit="mm" tone="ok" sub={`直条圆头 · k = ${best?.k ?? '—'}`} />
        <Stat label="候选 / 可接受" value={`${s.table.length} / ${s.table.filter((t) => t.admissible).length}`} sub="2 族 × 轮廓 × 端头组合" />
        <Stat label="选型耗时" value={s.seconds.toFixed(1)} unit="s" sub="离线 CPU" />
      </div>
      <h4 className="sub-h">判据</h4>
      <p className="small t-dim fam-crit">{s.criterion}</p>
      <div className="chips">
        <span className="chip static mono">接受 RMS ≤ {s.thresholds.accept_rms_mm}</span>
        <span className="chip static mono">拒绝 RMS &gt; {s.thresholds.reject_rms_mm}</span>
        <span className="chip static mono">遮挡段 ≤ {s.thresholds.max_hidden_runs}</span>
        <span className="chip static mono">遮挡比 ≤ {s.thresholds.max_hidden_frac}</span>
      </div>
      <h4 className="sub-h">候选拟合表（按 BIC 升序）</h4>
      <table className="fit-table fam-table">
        <thead>
          <tr>
            <th>外形族 · 变体</th>
            <th>k</th>
            <th>RMS</th>
            <th>BIC</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => {
            const sel = t.family === s.family && t.variant === s.variant;
            return (
              <tr key={t.family + t.variant} className={sel ? 'sel' : t.admissible ? '' : 'dim'} title={t.error ?? t.inadmissible_reasons?.join('; ') ?? ''}>
                <td>
                  <span className="fam-f">
                    {FAMILY_CN[t.family] ?? t.family}
                    {sel ? <b className="fam-st t-ok">✓ 选中</b> : t.admissible ? <span className="fam-st t-dim">可接受</span> : <span className={`fam-st ${t.family === 'waisted_ear_tab' ? 't-bad' : 't-dim'}`}>{t.error ? '边界钉死' : '不可接受'}</span>}
                  </span>
                  <span className="mono fam-v">{t.variant}</span>
                </td>
                <td className="mono">{t.k}</td>
                <td className="mono">{fx(t.rms_mm)}</td>
                <td className="mono">{fx(t.bic, 1)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {reg ? (
        <>
          <h4 className="sub-h">U50 回归（同一引擎 · 换族不伤旧件）</h4>
          <div className="kvs">
            <KV k="U50 操作数" v={`${reg.n_ops} ops · 与 v0.3 差异 ${reg.ops_diff_count}`} tone={reg.ops_diff_count === 0 ? 'ok' : 'bad'} />
            <KV k="离线 / 拒绝" v={`${reg.offline_ok ? 'ok' : 'fail'} · ${reg.refusals}`} tone="ok" />
            <KV k="审计账本条目" v={reg.ledger_entries} />
          </div>
        </>
      ) : null}
    </div>
  );
}

/** Inspector tab: quality gate after the STEP round trip, rounds, assumptions, files. */
export function V24QualityPane({ r, meta }: { r: V24Report | null; meta: V24Meta | null }) {
  if (!r) return <div className="tabpane t-dim small">读取 v24_straight_tab_report.json…</div>;
  const c = r.check_step_reloaded;
  const p = r.outer_planform_3d;
  const hc = p.head_completion;
  return (
    <div className="tabpane">
      <div className="dims">
        <div className="dims-v mono">
          {meta ? meta.size_mm.y.toFixed(2) : fx(hc.length_mm, 2)} <i>×</i> {meta ? meta.size_mm.x.toFixed(2) : '—'} <i>×</i> {meta ? meta.size_mm.z.toFixed(2) : '—'}
        </div>
        <div className="dims-l">外形 L × W × T · mm（STEP 回读包围盒）</div>
      </div>
      <div className="stat-grid">
        <Stat label="B-rep 面 / 边" value={`${c.faces} / ${c.edges}`} />
        <Stat label="自由边 · 非双面边" value={`${c.free_edges} · ${c.edges_not_two_faces}`} tone="ok" />
        <Stat label="实体" value={`${c.solids} · ${c.watertight ? '水密' : '非水密'}`} tone={c.watertight ? 'ok' : 'bad'} />
        <Stat label="体积" value={c.volume_mm3.toFixed(3)} unit="mm³" sub={`重放 ${r.check_replayed.volume_mm3.toFixed(3)}`} />
        <Stat label="操作数" value={r.n_ops} sub={`离线 ${r.offline.ok ? 'ok' : 'fail'} · 拒绝 ${r.offline.refusal_count}`} />
        <Stat label="网格三角面" value={c.mesh_triangles.toLocaleString()} sub={meta ? `GLB ${meta.triangles.toLocaleString()} · 弦差 ${meta.linear_deflection_mm} mm` : undefined} />
      </div>
      <h4 className="sub-h">头端遮挡盲区</h4>
      <div className="blindbar lg">
        <span className="blindbar-v" style={{ width: `${(hc.visible_length_mm / hc.length_mm) * 100}%` }}>
          可见 {hc.visible_length_mm.toFixed(3)} mm
        </span>
        <span className="blindbar-h" style={{ width: `${(1 - hc.visible_length_mm / hc.length_mm) * 100}%` }}>
          +{(hc.length_mm - hc.visible_length_mm).toFixed(3)}
        </span>
      </div>
      <div className="kvs">
        <KV k="补全依据" v={hc.basis} mono={false} />
        <KV k="窗口可见末端" v={`x = ${r.window.x_visible_end_mm.toFixed(2)} mm`} />
        <KV k="头 / 尾半宽" v={`${p.side_half_width_head_mm.toFixed(3)} / ${p.side_half_width_tail_mm.toFixed(3)} mm`} />
        <KV k="侧边凸膝半径" v={`${p.side_knee_radius_mm.toFixed(2)} mm`} />
        <KV k="尾 / 头端角 R" v={`${p.tail_end_corner_radius_mm} / ${p.head_end_corner_radius_mm} mm`} />
      </div>
      <h4 className="sub-h">棱边倒圆 {r.rounds.length} 组</h4>
      <ul className="round-list">
        {r.rounds.map((x) => (
          <li key={x.op}>
            <span className="mono">#{x.op}</span>
            <span>{x.label.replace(/_/g, ' ')}</span>
            <span className="mono">R{x.radius_mm} · {x.edges}/{x.expected_edges} 边</span>
          </li>
        ))}
      </ul>
      <h4 className="sub-h">假设（入账，待客户确认）</h4>
      <ul className="assume-list">
        {r.assumptions.map((a) => (
          <li key={a}>
            <Icon name="warn" size={13} />
            <span>{a.startsWith('head end') ? '头端被拉头遮挡：外形沿头侧线延伸；窗口槽在最后可见列外延 0.4 个侧梁宽，端梁 1.0 个侧梁宽。' : a.startsWith('pressed block') ? '压块、横向沟槽与浮雕标识不在本次验收构建范围内。' : a}</span>
          </li>
        ))}
      </ul>
      <div className="row-actions">
        <Btn size="sm" icon="download" href={V24_DATA.step} download="v24_straight_tab.stp">
          STEP
        </Btn>
        <Btn size="sm" icon="cube" href={V24_DATA.glb} download="v24_straight_tab.glb">
          GLB
        </Btn>
        <Btn size="sm" kind="ghost" icon="doc" href={V24_DATA.report} download="v24_straight_tab_report.json">
          选型报告 JSON
        </Btn>
      </div>
    </div>
  );
}
