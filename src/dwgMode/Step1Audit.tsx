/* Step 1 · 老图批量预审体检看板 — 3 real drawing packs, 35 drawings, 141 findings, 115 assumptions, 2 bad-CRC archives. */
import { useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { Pill } from '../components/ui';
import { catCn, CLASS_CN, CLASS_ORDER, RISK_CN, RISK_ORDER, SEVERITY_CN, SEVERITY_ORDER, shortHash } from './data';
import { cidOf } from './confirm';
import { focusCard, gotoStep, useDwg } from './store';
import type { DefectClass, DwgAssumption, Finding, Risk, Severity } from './types';

type RiskFilter = Risk | 'none';
const SEV_TONE: Record<Severity, string> = { blocker: 'bad', error: 'bad', warning: 'warn', info: 'info' };

interface Row extends Finding {
  pack_id: string;
  pack_no: number;
  linked: DwgAssumption[];
  risk: RiskFilter;
}

export function Step1Audit() {
  const s = useDwg();
  const d = s.data!;
  const t = d.dashboard.totals;
  const [pack, setPack] = useState<string>('all');
  const [cls, setCls] = useState<Set<DefectClass>>(new Set());
  const [sev, setSev] = useState<Set<Severity>>(new Set());
  const [risk, setRisk] = useState<Set<RiskFilter>>(new Set());
  const [q, setQ] = useState('');

  const rows: Row[] = useMemo(() => {
    const out: Row[] = [];
    const rank: Record<string, number> = { blocker: 0, high: 1, medium: 2, low: 3 };
    for (const p of d.packs) {
      const byF = new Map<string, DwgAssumption[]>();
      for (const a of p.assumptions) for (const ref of a.evidence_refs) if (/^F-\d+$/.test(ref)) byF.set(ref, [...(byF.get(ref) ?? []), a]);
      for (const f of p.findings) {
        const linked = byF.get(f.finding_id) ?? [];
        const top = linked.map((a) => a.risk_level).sort((x, y) => rank[x] - rank[y])[0];
        out.push({ ...f, pack_id: p.pack_id, pack_no: p.pack_no, linked, risk: (top as RiskFilter) ?? 'none' });
      }
    }
    return out;
  }, [d.packs]);

  const base = rows.filter((r) => pack === 'all' || r.pack_id === pack);
  const shown = base.filter(
    (r) =>
      (!cls.size || cls.has(r.defect_class)) &&
      (!sev.size || sev.has(r.severity)) &&
      (!risk.size || risk.has(r.risk)) &&
      (!q || `${r.drawing_id} ${r.finding_id} ${r.message_zh} ${r.subtype} ${r.linked.map((a) => a.assumption_id).join(' ')}`.toLowerCase().includes(q.toLowerCase())),
  );
  const toggle = <T,>(set: Set<T>, v: T, fn: (s: Set<T>) => void) => {
    const n = new Set(set);
    if (n.has(v)) n.delete(v);
    else n.add(v);
    fn(n);
  };
  const clsCount = (c: DefectClass) => base.filter((r) => r.defect_class === c).length;
  const maxCls = Math.max(1, ...CLASS_ORDER.map(clsCount));
  const riskCount = (k: RiskFilter) => base.filter((r) => r.risk === k).length;

  return (
    <div className="page">
      <div className="page-main">
        <div className="page-head">
          <div>
            <div className="eyebrow mono">工作流 03 · STEP 01 · photocad.drawing_audit/1</div>
            <h1>老图批量预审体检</h1>
            <p className="lede">
              建模之前先给老图做体检：逐张读 DWG 实体与标注，核对尺寸与几何、尺寸链、明细表与序号、比例与断裂图元，并校验 DWG 容器 CRC。
              每一项缺陷都挂到 AssumptionLedger，交甲方确认后才进入建模。
            </p>
          </div>
          <div className="page-actions">
            <button type="button" className="btn btn-primary" onClick={() => gotoStep(2)}>
              进入确认卡 <Icon name="arrowRight" size={14} />
            </button>
          </div>
        </div>

        <div className="dwg-kpis">
          <Kpi label="工业图包" value={t.packs} sub="通用工业总成 Demo · Pack 1/2/3" />
          <Kpi label="图纸" value={t.drawings} sub={`CRC 现行 ${t.crc.active_passed}/${t.crc.active_total} 通过`} />
          <Kpi label="缺陷" value={t.findings} sub={`错误 ${t.counts_by_severity.error} · 警告 ${t.counts_by_severity.warning} · 提示 ${t.counts_by_severity.info}`} tone="warn" />
          <Kpi label="工程假设" value={t.assumptions} sub={`全部 pending_customer`} />
          <Kpi label="高风险假设" value={t.high_risk_assumptions} sub="需甲方逐条签核" tone="bad" />
          <Kpi label="坏 CRC 旧档" value={t.crc_anomalies} sub="已拦截 · 不进入建模" tone="ok" icon="shield" />
        </div>

        <div className="dwg-packs">
          {d.dashboard.packs.map((p) => {
            const r = p.assumption_counts_by_risk;
            const n = p.assumption_count || 1;
            return (
              <button type="button" key={p.pack_id} className={`dwg-pack ${pack === p.pack_id ? 'on' : ''}`} onClick={() => setPack(pack === p.pack_id ? 'all' : p.pack_id)} aria-pressed={pack === p.pack_id}>
                <div className="dwg-pack-h">
                  <span className="dwg-pack-no mono">P{p.pack_no}</span>
                  <span className="dwg-pack-t">
                    <span className="strong">{p.label_zh}</span>
                    <span className="mono small t-dim">图号 {p.drawing_no}</span>
                  </span>
                  {p.live_delivered ? (
                    <Pill tone="ok" icon="check">
                      SW 实机首包
                    </Pill>
                  ) : (
                    <Pill tone="neutral">待建模</Pill>
                  )}
                </div>
                <div className="dwg-pack-stats">
                  <span>
                    <b className="mono">{p.drawing_count}</b> 图纸
                  </span>
                  <span>
                    <b className="mono">{p.finding_count}</b> 缺陷
                  </span>
                  <span>
                    <b className="mono">{p.assumption_count}</b> 假设
                  </span>
                  <span className="t-bad">
                    <b className="mono">{p.high_risk_assumption_count}</b> 高风险
                  </span>
                </div>
                <div className="dwg-riskbar" aria-label="假设风险分布">
                  <i className="r-high" style={{ width: `${((r.high ?? 0) / n) * 100}%` }} />
                  <i className="r-medium" style={{ width: `${((r.medium ?? 0) / n) * 100}%` }} />
                  <i className="r-low" style={{ width: `${((r.low ?? 0) / n) * 100}%` }} />
                </div>
                <div className="dwg-pack-f mono small">
                  <span>CRC {p.crc.active.passed}/{p.crc.active.total}</span>
                  {p.crc.superseded ? <span className="t-warn">旧档 {p.crc.superseded.failed}/{p.crc.superseded.total} 坏 CRC 已拦截</span> : <span className="t-dim">无旧档</span>}
                  <span className="t-dim">strict {p.passed_strict ? 'pass' : '需确认'}</span>
                </div>
              </button>
            );
          })}
        </div>

        <section className="dwg-sec">
          <header className="dwg-sec-h">
            <h3>缺陷大类</h3>
            <span className="small t-dim">点击条目筛选 · {pack === 'all' ? '全部 3 包' : d.dashboard.packs.find((p) => p.pack_id === pack)?.label_zh}</span>
          </header>
          <div className="dwg-classbars">
            {CLASS_ORDER.map((c) => {
              const n = clsCount(c);
              return (
                <button type="button" key={c} className={`dwg-classbar ${cls.has(c) ? 'on' : ''}`} onClick={() => toggle(cls, c, setCls)} aria-pressed={cls.has(c)}>
                  <span className="dwg-classbar-l">
                    <span>{CLASS_CN[c]}</span>
                    <span className="mono t-dim small">{c}</span>
                  </span>
                  <span className="dwg-classbar-b">
                    <i style={{ width: `${(n / maxCls) * 100}%` }} />
                  </span>
                  <span className="mono dwg-classbar-n">{n}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="dwg-sec">
          <header className="dwg-sec-h">
            <h3>
              缺陷清单 <span className="mono t-dim small">{shown.length} / {base.length}</span>
            </h3>
            <div className="dwg-filters">
              <span className="small t-dim">严重度</span>
              {SEVERITY_ORDER.filter((k) => base.some((r) => r.severity === k)).map((k) => (
                <button key={k} type="button" className={`chip ${sev.has(k) ? 'on' : ''}`} onClick={() => toggle(sev, k, setSev)} aria-pressed={sev.has(k)}>
                  <span className={`dwg-dot t-${SEV_TONE[k]}`} /> {SEVERITY_CN[k]} <span className="mono">{base.filter((r) => r.severity === k).length}</span>
                </button>
              ))}
              <span className="small t-dim dwg-gap">风险等级</span>
              {([...RISK_ORDER, 'none'] as RiskFilter[]).map((k) => (
                <button key={k} type="button" className={`chip ${risk.has(k) ? 'on' : ''}`} onClick={() => toggle(risk, k, setRisk)} aria-pressed={risk.has(k)} title="缺陷所挂工程假设的最高风险等级">
                  {k === 'none' ? '未挂假设' : RISK_CN[k]} <span className="mono">{riskCount(k)}</span>
                </button>
              ))}
              <input className="dwg-search" placeholder="搜索图号 / 编号 / 描述" value={q} onChange={(e) => setQ(e.target.value)} aria-label="搜索缺陷" />
              {cls.size || sev.size || risk.size || q || pack !== 'all' ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setCls(new Set()); setSev(new Set()); setRisk(new Set()); setQ(''); setPack('all'); }}>
                  清除筛选
                </button>
              ) : null}
            </div>
          </header>
          <div className="dwg-table-wrap">
            <table className="fit-table dwg-table">
              <thead>
                <tr>
                  <th>包</th>
                  <th>图号</th>
                  <th>编号</th>
                  <th>缺陷大类 · 子类</th>
                  <th>严重度</th>
                  <th>描述</th>
                  <th>关联假设</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={`${r.pack_id}.${r.finding_id}`}>
                    <td className="mono">P{r.pack_no}</td>
                    <td className="mono nowrap">{r.drawing_id}</td>
                    <td className="mono">{r.finding_id}</td>
                    <td>
                      <div className="small">{CLASS_CN[r.defect_class]}</div>
                      <div className="mono t-dim tiny">{r.subtype}</div>
                    </td>
                    <td>
                      <span className={`dwg-sev t-${SEV_TONE[r.severity]}`}>{SEVERITY_CN[r.severity]}</span>
                    </td>
                    <td className="dwg-msg">{r.message_zh}</td>
                    <td>
                      <div className="dwg-asm-links">
                        {r.linked.length ? (
                          r.linked.map((a) => (
                            <button key={a.assumption_id} type="button" className={`dwg-asm-link r-${a.risk_level}`} onClick={() => focusCard(cidOf(r.pack_id, a.assumption_id))} title={a.customer_question_zh}>
                              {a.assumption_id}
                              <span>{RISK_CN[a.risk_level]}</span>
                            </button>
                          ))
                        ) : (
                          <span className="t-dim small">—</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!shown.length ? <div className="dwg-none">当前筛选下没有缺陷</div> : null}
          </div>
        </section>
      </div>

      <aside className="inspector">
        <section className="panel">
          <header className="panel-h">
            <h3>坏 CRC 旧档拦截</h3>
            <Pill tone="ok" icon="shield">
              {d.dashboard.crc_anomalies.length} 份已拦截
            </Pill>
          </header>
          <div className="panel-b">
            <p className="small t-dim dwg-p">DWG 容器逐段校验 CRC16 / 哨兵。现行图纸 {t.crc.active_passed}/{t.crc.active_total} 通过；被替代的旧档中 {t.crc.superseded_failed} 份损坏，标记后不进入读图与建模。</p>
            {d.dashboard.crc_anomalies.map((a) => (
              <div className="dwg-crc" key={a.file}>
                <div className="dwg-crc-h">
                  <Icon name="x" size={13} className="t-bad" />
                  <span className="mono small">{a.file}</span>
                </div>
                <div className="mono tiny t-dim">
                  Pack {a.pack_no} · {a.scope} · {a.version}
                </div>
                <ul className="dwg-crc-w mono tiny">
                  {a.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
        <section className="panel">
          <header className="panel-h">
            <h3>高风险假设按类别</h3>
            <span className="mono small t-dim">{t.high_risk_assumptions} 条</span>
          </header>
          <div className="panel-b">
            {Object.entries(d.dashboard.high_risk_assumptions_by_category)
              .sort((a, b) => b[1] - a[1])
              .map(([k, v]) => (
                <div className="kv" key={k}>
                  <span className="kv-k">{catCn(k)}</span>
                  <span className="kv-v mono">{v}</span>
                </div>
              ))}
            <button type="button" className="btn btn-sm dwg-full" onClick={() => gotoStep(2)}>
              <Icon name="hand" size={14} /> 逐条签核高风险假设
            </button>
          </div>
        </section>
        <section className="panel">
          <header className="panel-h">
            <h3>账本与绑定</h3>
          </header>
          <div className="panel-b">
            {d.packs.map((p) => (
              <div key={p.pack_id} className="dwg-ledger">
                <div className="small strong">
                  P{p.pack_no} · {p.drawing_no}
                </div>
                <div className="kv">
                  <span className="kv-k">DimensionLedger head</span>
                  <span className="kv-v mono" title={p.binding.dimension_ledger_head_hash}>
                    {shortHash(p.binding.dimension_ledger_head_hash)}
                  </span>
                </div>
                <div className="kv">
                  <span className="kv-k">audit_hash</span>
                  <span className="kv-v mono" title={p.binding.audit_hash}>
                    {shortHash(p.binding.audit_hash)}
                  </span>
                </div>
              </div>
            ))}
            <p className="tiny t-dim dwg-p">每条确认都绑定这两个哈希（contracts/human_confirmation.py ConfirmationBinding），账本一变，旧决定即被拒绝回放。</p>
          </div>
        </section>
        <section className="panel">
          <header className="panel-h">
            <h3>代理实体</h3>
          </header>
          <div className="panel-b">
            {Object.entries(t.proxy_class_counts).map(([k, v]) => (
              <div className="kv" key={k}>
                <span className="kv-k mono">{k}</span>
                <span className="kv-v mono">{v}</span>
              </div>
            ))}
            <p className="tiny t-dim dwg-p">中望机械代理对象（序号 / 粗糙度 / 基准 / 零件引用）按缺陷记录，不静默丢弃。</p>
          </div>
        </section>
      </aside>
    </div>
  );
}

function Kpi({ label, value, sub, tone, icon }: { label: string; value: number; sub: string; tone?: 'ok' | 'warn' | 'bad'; icon?: string }) {
  return (
    <div className={`dwg-kpi ${tone ? `k-${tone}` : ''}`}>
      <div className="dwg-kpi-l">
        {icon ? <Icon name={icon} size={12} /> : null}
        {label}
      </div>
      <div className="dwg-kpi-v mono">{value}</div>
      <div className="dwg-kpi-s">{sub}</div>
    </div>
  );
}
