/* 工作流 02 · 2D 非 1:1 示意图 → 1:1 约束求解 (input_sketch_2d).
   Archived PhotoCAD-Core demo (read-only copy: public/demo/sketch2d). Studio does not run the solver: the four solved
   cases and the conflict report are shown as archived; the reviewer's decision goes through the local API
   (POST /api/sketch2d/conflicts/X01/resolve) or, offline, through the same rule in the browser. */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AppCtx } from '../App';
import { ConfirmationCard, ConfirmationStatusPill } from '../components/ConfirmationCard';
import { Icon } from '../components/Icon';
import { Lightbox } from '../components/Lightbox';
import { Pill, SubTabs } from '../components/ui';
import { api, type SketchExport } from '../lib/api';
import { sketchConflictConfirmation, type Confirmation, type Decision, type SketchAlternative, type SketchConflict } from '../lib/confirmation';
import { loadJson } from '../lib/data';
import { Sketch2DLive } from './Sketch2DLive';

const DIR = '/demo/sketch2d/';
const CASE_ID = 'plate_conflict';

interface SketchCase {
  part: string;
  format: 'dxf' | 'pdf';
  status: string;
  view_status: string;
  max_error_mm: number;
  max_residual: number;
  dof_final: number;
  bundle: string;
  pending: unknown[];
}
interface DemoSummary {
  distortion: { sx: number; sy: number; shear: number; rot_deg: number; jitter: number; seed: number };
  cases: SketchCase[];
  conflict_case: { status: string; reports: SketchConflict[]; export: string; audit_actions: string[]; after_confirmed_resolution: string };
}

const PART_CN: Record<string, string> = {
  plate_fillets_holes: '圆角孔板 60 × 40 · 4-R5 · 2-Ø8',
  l_bracket: 'L 形支架',
  slot_link: '长圆孔连杆',
  trapezoid_60deg: '60° 梯形块',
};
const SIZE: Record<string, [number, number]> = {
  plate_fillets_holes: [715, 452], l_bracket: [715, 444], slot_link: [715, 288], trapezoid_60deg: [715, 436],
};
const ACTION_CN: Record<string, string> = { override: '覆写', preserve: '保留', conflict_review: '冲突复核', veto_blocked: '否决拦截' };

const sci = (v: number) => {
  if (v === 0) return '0';
  const e = Math.floor(Math.log10(Math.abs(v)));
  return `${(v / 10 ** e).toFixed(2)}e${e}`;
};

interface Resolution {
  confirmation: Confirmation;
  export: SketchExport;
  alternative: SketchAlternative | null;
  audit_action: string;
  via: 'api' | 'local';
}
interface SessionEntry {
  at: string;
  action: string;
  option: string | null;
  via: 'api' | 'local';
}

function localResolve(r: SketchConflict, d: Decision, afterConfirmed: string): Resolution {
  const env = sketchConflictConfirmation(r, CASE_ID, d);
  const alt = r.alternatives.find((a) => a.alt_id === env.chosen_option) ?? null;
  const exp: SketchExport =
    env.status === 'rejected'
      ? { state: 'blocked', message: 'rejected by the reviewer: the drawing goes back for corrected labels; nothing is exported' }
      : alt?.alt_id === r.recommended
        ? { state: afterConfirmed, message: 're-solved with the confirmed correction (archived result)', archived: true }
        : { state: 'resolve_pending', archived: false, message: 're-solve with this alternative in PhotoCAD-Core; only the recommended alternative has an archived result' };
  const action = { confirmed: 'preserve', overridden: 'override', rejected: 'veto_blocked', pending_user: 'conflict_review' }[env.status];
  return { confirmation: env, export: exp, alternative: alt, audit_action: action, via: 'local' };
}

const EXPORT_CN: Record<string, { tone: 'bad' | 'warn' | 'ok' | 'info'; text: string }> = {
  blocked: { tone: 'bad', text: '导出阻断' },
  provisional: { tone: 'ok', text: '暂定可导出（归档重解）' },
  resolve_pending: { tone: 'warn', text: '待 Core 重新求解' },
};

export function Sketch2DPage({ ctx }: { ctx: AppCtx }) {
  const [tab, setTab] = useState<'live' | 'archive'>('live');
  const tabs = (
    <SubTabs<'live' | 'archive'>
      ariaLabel="工作流 02 视图"
      value={tab}
      onChange={setTab}
      options={[
        { value: 'live', label: '在线参数重解', badge: 'v0.5' },
        { value: 'archive', label: '归档样例 · 冲突复核卡' },
      ]}
    />
  );
  return tab === 'live' ? <Sketch2DLive ctx={ctx} tabs={tabs} /> : <Sketch2DArchive ctx={ctx} tabs={tabs} />;
}

function Sketch2DArchive({ ctx, tabs }: { ctx: AppCtx; tabs: ReactNode }) {
  const [sum, setSum] = useState<DemoSummary | null>(null);
  const [apiReports, setApiReports] = useState<SketchConflict[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [res, setRes] = useState<Resolution | null>(null);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<SessionEntry[]>([]);
  const [lb, setLb] = useState<number | null>(null);

  useEffect(() => {
    loadJson<DemoSummary>(`${DIR}demo_summary.json`).then(setSum);
  }, []);
  useEffect(() => {
    if (!ctx.apiOnline) return;
    api.sketchConflicts().then((r) => r.ok && r.json && setApiReports(r.json.reports));
  }, [ctx.apiOnline]);

  const report = apiReports?.[0] ?? sum?.conflict_case.reports[0] ?? null;
  const model = useMemo(() => (res ? res.confirmation : report ? sketchConflictConfirmation(report, CASE_ID, null) : null), [res, report]);
  const cases = sum?.cases ?? [];
  const c = cases[idx];
  const exp: SketchExport = res?.export ?? { state: 'blocked', message: sum?.conflict_case.export ?? '' };
  const expCn = EXPORT_CN[exp.state] ?? { tone: 'info' as const, text: exp.state };

  const labels = useMemo(() => {
    if (!report) return null;
    const vals = report.alternatives.map((a) => a.target_value).sort((a, b) => b - a);
    const [total, ...parts] = vals;
    return { total, parts, sum: parts.reduce((s, v) => s + v, 0) };
  }, [report]);

  const decide = async (d: Decision) => {
    if (!report || !sum) return;
    setBusy(true);
    let out: Resolution | null = null;
    if (ctx.apiOnline) {
      const r = await api.resolveSketchConflict(report.conflict_id, d);
      if (r.ok && r.json) out = { ...r.json, via: 'api' };
    }
    if (!out) out = localResolve(report, d, sum.conflict_case.after_confirmed_resolution);
    setRes(out);
    setLog((l) => [{ at: new Date().toLocaleTimeString('zh-CN', { hour12: false }), action: out!.audit_action, option: out!.confirmation.chosen_option, via: out!.via }, ...l]);
    setBusy(false);
  };

  const archived = sum?.conflict_case.audit_actions ?? [];
  const archivedCounts = archived.reduce<Record<string, number>>((m, a) => ((m[a] = (m[a] ?? 0) + 1), m), {});
  const shots = cases.flatMap((k) => [
    { src: `${DIR}web/${k.part}_before.png`, thumb: `${DIR}web/${k.part}_before.png`, title: `${PART_CN[k.part] ?? k.part} · 按图绘制（失真）`, caption: `${k.format.toUpperCase()} · preview_before_after.png 裁切` },
    { src: `${DIR}web/${k.part}_after.png`, thumb: `${DIR}web/${k.part}_after.png`, title: `${PART_CN[k.part] ?? k.part} · 1:1 求解`, caption: `max |error| ${sci(k.max_error_mm)} mm · dof ${k.dof_final}` },
  ]);
  const showAfter = exp.state === 'provisional' && exp.archived !== false;
  const alt = res?.alternative ?? null;

  return (
    <div className="page">
      <div className="page-main">
        {tabs}
        <div className="page-head">
          <div>
            <div className="eyebrow mono">工作流 02 · input_sketch_2d</div>
            <h1>2D 非 1:1 示意图 → 1:1 约束求解</h1>
            <p className="lede">
              不按比例绘制的 DXF / PDF 示意图：以标注尺寸为准建立参数化约束，求解出 1:1 几何。标注之间互相矛盾时弹出冲突复核卡，由人工决定，绝不静默改值。
            </p>
          </div>
          <div className="page-actions">
            <a className="btn" href="#sk-conflict">
              <Icon name="hand" size={14} /> 冲突复核卡
            </a>
          </div>
        </div>

        <div className="distort">
          <span className="distort-l">
            <Icon name="ruler" size={14} /> 输入失真（4 例同一组）
          </span>
          {sum ? (
            <>
              <span className="chip static mono">横向 ×{sum.distortion.sx.toFixed(2)}（+{Math.round((sum.distortion.sx - 1) * 100)}%）</span>
              <span className="chip static mono">剪切 {sum.distortion.shear}</span>
              <span className="chip static mono">旋转 {sum.distortion.rot_deg}°</span>
              <span className="chip static mono">抖动 {sum.distortion.jitter}</span>
              <span className="chip static mono">seed {sum.distortion.seed}</span>
            </>
          ) : null}
        </div>

        <div className="case-tabs" role="tablist" aria-label="示意图样例">
          {cases.map((k, i) => (
            <button key={k.part} type="button" role="tab" aria-selected={i === idx} className={`case-tab ${i === idx ? 'on' : ''}`} onClick={() => setIdx(i)} data-case={k.part}>
              <span className="case-top">
                <span className={`ftag ftag-${k.format === 'pdf' ? 'pdf' : 'stp'}`}>{k.format.toUpperCase()}</span>
                <span className="case-name">{PART_CN[k.part] ?? k.part}</span>
              </span>
              <span className="case-err mono">
                |误差| ≤ {sci(k.max_error_mm)} mm
              </span>
            </button>
          ))}
        </div>

        {c ? (
          <div className="ba">
            <figure className="paper">
              <figcaption>
                <span className="ba-tag before">BEFORE</span> 按图绘制 · {c.format.toUpperCase()} · 不按比例
              </figcaption>
              <button type="button" className="paper-img" onClick={() => setLb(idx * 2)} aria-label="放大查看">
                <img src={`${DIR}web/${c.part}_before.png`} alt={`${c.part} before`} width={SIZE[c.part]?.[0]} height={SIZE[c.part]?.[1]} />
              </button>
            </figure>
            <figure className="paper">
              <figcaption>
                <span className="ba-tag after">AFTER</span> 按标注 1:1 求解 · 绿 = 求解几何 · 橙底 = 真值
              </figcaption>
              <button type="button" className="paper-img" onClick={() => setLb(idx * 2 + 1)} aria-label="放大查看">
                <img src={`${DIR}web/${c.part}_after.png`} alt={`${c.part} after`} width={SIZE[c.part]?.[0]} height={SIZE[c.part]?.[1]} />
              </button>
            </figure>
          </div>
        ) : null}

        {c ? (
          <div className="summary-bar case-metrics">
            <div className="sb-item t-ok">
              <span className="sb-v mono">{sci(c.max_error_mm)}</span>
              <span className="sb-l">最大误差 mm（对真值）</span>
            </div>
            <div className="sb-item">
              <span className="sb-v mono">{sci(c.max_residual)}</span>
              <span className="sb-l">最大约束残差</span>
            </div>
            <div className="sb-item t-ok">
              <span className="sb-v mono">{c.dof_final}</span>
              <span className="sb-l">剩余自由度</span>
            </div>
            <div className="sb-msg">
              <Pill tone="ok" icon="check">
                {c.status}
              </Pill>
              <Pill tone="ok" icon="download">
                bundle {c.bundle}
              </Pill>
              <span className="mono t-dim">待确认 {c.pending.length}</span>
            </div>
          </div>
        ) : null}

        <section id="sk-conflict" className="sk-conflict">
          <div className="sk-conflict-h">
            <div>
              <div className="eyebrow mono">冲突样例 · {CASE_ID}</div>
              <h2>
                {labels ? (
                  <>
                    标注互相矛盾：<span className="mono">{labels.total}</span> ≠ <span className="mono">{labels.parts.join(' + ')}</span> ={' '}
                    <span className="mono">{labels.sum}</span>
                  </>
                ) : (
                  '冲突复核'
                )}
              </h2>
            </div>
            <div className="sk-export">
              <Pill tone={expCn.tone} icon={exp.state === 'blocked' ? 'lock' : exp.state === 'provisional' ? 'check' : 'refresh'}>
                {expCn.text}
              </Pill>
              <span className="mono t-dim small">export.state = {exp.state}</span>
            </div>
          </div>
          <div className="sk-grid">
            <div className="sk-figs">
              <figure className="paper">
                <figcaption>
                  <span className="ba-tag before">BEFORE</span> 按图绘制 · 4 条 X 向标注无法同时成立
                </figcaption>
                <img src={`${DIR}web/conflict_before.png`} alt="冲突样例 before" width={715} height={423} />
              </figure>
              {showAfter ? (
                <figure className="paper">
                  <figcaption>
                    <span className="ba-tag after">AFTER</span> 按确认修正重新求解 · 残差 {alt ? sci(alt.residual_after) : '—'} · dof 0（归档结果）
                  </figcaption>
                  <img src={`${DIR}web/conflict_after.png`} alt="冲突样例 after" width={715} height={423} />
                </figure>
              ) : (
                <div className={`paper-hold ${exp.state}`}>
                  {model?.status === 'pending_user' ? (
                    <>
                      <Icon name="hand" size={20} />
                      <div className="strong">等待人工裁决</div>
                      <div className="small">系统不会自行挑选哪个标注是错的：未决前导出保持阻断。</div>
                    </>
                  ) : exp.state === 'resolve_pending' && alt ? (
                    <>
                      <Icon name="refresh" size={20} />
                      <div className="strong">
                        已改选 {alt.alt_id}：标注 {alt.label} → {alt.implied_value.toFixed(4)} {alt.unit}
                      </div>
                      <div className="small">冲突报告给出的残差 {sci(alt.residual_after)}；该候选没有归档的重新求解结果，需在 PhotoCAD-Core 重新求解后才能导出。</div>
                    </>
                  ) : (
                    <>
                      <Icon name="x" size={20} />
                      <div className="strong">已驳回：退回补正标注</div>
                      <div className="small">四个候选均不采纳，图纸退回客户补正，导出保持阻断。</div>
                    </>
                  )}
                </div>
              )}
            </div>
            {model && report ? (
              <ConfirmationCard
                model={model}
                busy={busy}
                onDecide={decide}
                onReset={() => setRes(null)}
                footnote={<span>via {res?.via ?? (ctx.apiOnline ? 'api' : 'local')}</span>}
                renderOption={(o) => {
                  const a = report.alternatives.find((x) => x.alt_id === o.option_id);
                  if (!a) return null;
                  return (
                    <span className="alt-bar" aria-hidden>
                      <span style={{ width: `${Math.min(100, a.relative_change * 300)}%` }} />
                    </span>
                  );
                }}
              >
                <p className="cc-explain">
                  约束 <span className="mono">{report.constraint_ids.join(' · ')}</span> 的最小二乘残差达 <span className="mono">{report.max_residual.toFixed(2)} mm</span>。
                  推荐项按“改动最小、与草图形状最一致”排序；下方条形为相对改动量。
                </p>
              </ConfirmationCard>
            ) : (
              <div className="t-dim small">读取冲突报告…</div>
            )}
          </div>
        </section>
      </div>

      <aside className="inspector">
        <section className="panel">
          <header className="panel-h">
            <h3>求解器 · 分级同伦 + LM</h3>
            <Pill tone="neutral" icon="lock">
              归档结果
            </Pill>
          </header>
          <ol className="solver-steps">
            <li>
              <b>H1 结构同伦</b>
              <span>先只满足水平 / 竖直 / 相切 / 对称等结构关系，把失真草图拉回正确拓扑</span>
            </li>
            <li>
              <b>H2 尺寸同伦</b>
              <span>尺寸目标从“草图实测值”连续过渡到“标注值”，每一步由 Levenberg–Marquardt 跟踪</span>
            </li>
            <li>
              <b>Polish</b>
              <span>收敛到机器精度（残差 ~1e-13 mm），自由度清零</span>
            </li>
            <li>
              <b>拓扑守卫</b>
              <span>全程检查翻转、自交与退化；标注矛盾时停止并出具冲突报告</span>
            </li>
          </ol>
        </section>

        <section className="panel">
          <header className="panel-h">
            <h3>4 例汇总</h3>
            <span className="mono small t-ok">{cases.filter((k) => k.status === 'solved').length} / {cases.length} solved</span>
          </header>
          <table className="fit-table cases-table">
            <thead>
              <tr>
                <th>样例</th>
                <th>格式</th>
                <th>|误差| mm</th>
                <th>DOF</th>
              </tr>
            </thead>
            <tbody>
              {cases.map((k, i) => (
                <tr key={k.part} className={i === idx ? 'on' : ''} onClick={() => setIdx(i)}>
                  <td className="mono">{k.part}</td>
                  <td className="mono">{k.format.toUpperCase()}</td>
                  <td className="mono">{sci(k.max_error_mm)}</td>
                  <td className="mono t-ok">{k.dof_final}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="panel">
          <header className="panel-h">
            <h3>冲突卡 · 统一确认契约</h3>
            {model ? <ConfirmationStatusPill status={model.status} /> : null}
          </header>
          <div className="panel-b">
            <div className="kvs">
              <div className="kv">
                <span className="kv-k">源契约</span>
                <span className="kv-v mono small">input_sketch_2d.conflict_report/1</span>
              </div>
              <div className="kv">
                <span className="kv-k">信封</span>
                <span className="kv-v mono small">photocad_studio.confirmation/1</span>
              </div>
              <div className="kv">
                <span className="kv-k">阻断导出</span>
                <span className={`kv-v mono ${model?.blocking ? 't-warn' : 't-ok'}`}>{String(model?.blocking ?? '—')}</span>
              </div>
              <div className="kv">
                <span className="kv-k">接口</span>
                <span className="kv-v mono small">POST /api/sketch2d/conflicts/X01/resolve</span>
              </div>
            </div>
            <p className="small t-dim" style={{ marginTop: 8 }}>{exp.message}</p>
          </div>
        </section>

        <section className="panel">
          <header className="panel-h">
            <h3>审计动作</h3>
            <span className="mono small t-dim">evidence_gate.audit_ledger.v1</span>
          </header>
          <div className="panel-b">
            <div className="sub-h" style={{ marginTop: 6 }}>
              归档回放 · {archived.length} 条
            </div>
            <div className="chips">
              {Object.entries(archivedCounts).map(([a, n]) => (
                <span key={a} className={`act act-${a}`}>
                  {ACTION_CN[a] ?? a} ×{n}
                </span>
              ))}
            </div>
            <div className="sub-h">本会话 · {log.length} 条</div>
            {log.length ? (
              <ul className="mini-ledger">
                {log.map((e, i) => (
                  <li key={i}>
                    <span className="mono t-dim">{e.at}</span>
                    <span className={`act act-${e.action}`}>{ACTION_CN[e.action] ?? e.action}</span>
                    <span className="mono">{e.option ?? '—'}</span>
                    <span className="mono t-dim">via {e.via}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="small t-dim">尚无裁决；在冲突卡上确认、改选或驳回后写入。</div>
            )}
          </div>
        </section>
      </aside>

      {lb !== null && shots.length ? <Lightbox items={shots} index={lb} onIndex={setLb} onClose={() => setLb(null)} /> : null}
    </div>
  );
}
