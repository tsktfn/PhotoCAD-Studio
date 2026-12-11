/* Step 2 · 图纸缺陷 & 工程假设确认卡 — one card per AssumptionLedger entry, decided through
   photocad.human_confirmation/1 (pending_user → confirmed | overridden | rejected; a decided card never re-opens). */
import { useEffect, useMemo, useRef, useState } from 'react';
import { call } from '../lib/api';
import { Icon } from '../components/Icon';
import { ConfirmationStatusPill } from '../components/ConfirmationCard';
import { Pill } from '../components/ui';
import { fmtValue, HC_STATUSES, unitSuffix } from './confirm';
import { catCn, DWG_ENDPOINTS, FEATURED, RISK_CN, SEVERITY_CN, shortHash, STATUS_CN } from './data';
import { countsFor, decide, focusCard, gotoStep, resetConfirmations, selectCard, selectPart, useDwg } from './store';
import type { ConfirmItem, DecisionInput, Finding, HcStatus, ResolutionOption } from './types';

type RiskSel = 'all' | 'high' | 'medium' | 'low';
const PAGE = 24;

export function Step2Confirm() {
  const s = useDwg();
  const d = s.data!;
  const [pack, setPack] = useState<string>('all');
  const [risk, setRisk] = useState<RiskSel>('high');
  const [cat, setCat] = useState<string>('all');
  const [status, setStatus] = useState<HcStatus | 'all'>('all');
  const [limit, setLimit] = useState(PAGE);
  const grid = useRef<HTMLDivElement>(null);

  const all = s.order.map((c) => s.items[c]).filter(Boolean);
  const counts = countsFor(s.order);
  const cats = useMemo(() => [...new Set(all.map((i) => i.assumption.category))], [all.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const featuredIds = new Set(FEATURED.map((f) => f.cid));
  const shown = all.filter(
    (it) =>
      (pack === 'all' || it.pack_id === pack) &&
      (risk === 'all' || it.assumption.risk_level === risk) &&
      (cat === 'all' || it.assumption.category === cat) &&
      (status === 'all' || it.record.status === status),
  );
  // featured cards first, then ledger order
  shown.sort((a, b) => Number(featuredIds.has(b.confirmation_id)) - Number(featuredIds.has(a.confirmation_id)));
  const high = all.filter((i) => i.assumption.risk_level === 'high');
  const highDone = high.filter((i) => i.record.status !== 'pending_user').length;

  // focus from Step 1 / Step 4: make sure the card is in the filtered list, then scroll to it
  useEffect(() => {
    const f = s.focus;
    if (!f) return;
    const it = s.items[f.cid];
    if (!it) return;
    const visible = shown.findIndex((x) => x.confirmation_id === f.cid);
    if (visible < 0) {
      setPack('all');
      setRisk('all');
      setCat('all');
      setStatus('all');
    }
    const t = window.setTimeout(() => {
      const idx = s.order.indexOf(f.cid);
      if (idx >= limit) setLimit(Math.max(limit, idx + 4));
      const el = grid.current?.querySelector(`[data-cid="${CSS.escape(f.cid)}"]`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.classList.add('dwg-flash');
      window.setTimeout(() => el?.classList.remove('dwg-flash'), 1600);
    }, 60);
    return () => window.clearTimeout(t);
  }, [s.focus?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const sel = s.selectedCid ? s.items[s.selectedCid] : null;

  return (
    <div className="page">
      <div className="page-main">
        <div className="page-head">
          <div>
            <div className="eyebrow mono">工作流 03 · STEP 02 · photocad.human_confirmation/1</div>
            <h1>图纸缺陷 & 工程假设确认卡</h1>
            <p className="lede">
              每条工程假设都是一张确认卡：系统给出安全默认值，人只做三种决定 — 确认、改选（图面值 / 备选 / 自定义）、驳回返工。
              决定绑定 DimensionLedger 与审计账本哈希，写入 <span className="mono">/api/dwg/confirmations</span>，一经决定不再改写。
            </p>
          </div>
          <div className="page-actions">
            <button type="button" className="btn" onClick={() => gotoStep(1)}>
              <Icon name="arrowLeft" size={14} /> 预审看板
            </button>
            <button type="button" className="btn btn-primary" onClick={() => gotoStep(3)}>
              三维复核台 <Icon name="arrowRight" size={14} />
            </button>
          </div>
        </div>

        <div className="dwg-counter" role="group" aria-label="确认状态计数">
          {HC_STATUSES.map((k) => (
            <button key={k} type="button" className={`dwg-count c-${k} ${status === k ? 'on' : ''}`} onClick={() => setStatus(status === k ? 'all' : k)} aria-pressed={status === k}>
              <span className="dwg-count-n mono">{counts[k]}</span>
              <span className="dwg-count-l">
                {STATUS_CN[k]} <span className="mono">{k}</span>
              </span>
            </button>
          ))}
          <div className="dwg-count dwg-count-prog">
            <span className="dwg-count-n mono">
              {highDone}/{high.length}
            </span>
            <span className="dwg-count-l">高风险已签核</span>
            <span className="dwg-rail-prog">
              <i style={{ width: `${high.length ? (highDone / high.length) * 100 : 0}%` }} />
            </span>
          </div>
        </div>

        <div className="dwg-featured">
          <span className="small t-dim">重点案例</span>
          {FEATURED.map((f) => {
            const it = s.items[f.cid];
            if (!it) return null;
            return (
              <button key={f.cid} type="button" className={`dwg-feat s-${it.record.status} ${s.selectedCid === f.cid ? 'on' : ''}`} onClick={() => focusCard(f.cid)} title={f.why}>
                <span className="mono">{it.assumption.assumption_id}</span>
                <span>{f.title}</span>
                <span className={`dwg-dot s-${it.record.status}`} />
              </button>
            );
          })}
        </div>

        <div className="dwg-filters dwg-filters-bar">
          <select className="dwg-select" value={pack} onChange={(e) => setPack(e.target.value)} aria-label="按图包筛选">
            <option value="all">全部图包（{all.length}）</option>
            {d.packs.map((p) => (
              <option key={p.pack_id} value={p.pack_id}>
                Pack {p.pack_no} · {p.drawing_no}（{p.assumptions.length}）
              </option>
            ))}
          </select>
          {(['high', 'medium', 'low', 'all'] as RiskSel[]).map((r) => (
            <button key={r} type="button" className={`chip ${risk === r ? 'on' : ''}`} onClick={() => setRisk(r)} aria-pressed={risk === r}>
              {r === 'all' ? '全部风险' : RISK_CN[r]}{' '}
              <span className="mono">{r === 'all' ? all.length : all.filter((i) => i.assumption.risk_level === r).length}</span>
            </button>
          ))}
          <select className="dwg-select" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="按假设类别筛选">
            <option value="all">全部类别</option>
            {cats.map((c) => (
              <option key={c} value={c}>
                {catCn(c)}
              </option>
            ))}
          </select>
          <span className="small t-dim dwg-push">
            显示 <span className="mono">{Math.min(limit, shown.length)}</span> / <span className="mono">{shown.length}</span>
          </span>
        </div>

        <div className="dwg-cards" ref={grid}>
          {shown.slice(0, limit).map((it) => (
            <DwgConfirmCard key={it.confirmation_id} item={it} featured={featuredIds.has(it.confirmation_id)} selected={s.selectedCid === it.confirmation_id} busy={!!s.busy[it.confirmation_id]} error={s.errors[it.confirmation_id] || null} />
          ))}
        </div>
        {shown.length > limit ? (
          <div className="dwg-more">
            <button type="button" className="btn" onClick={() => setLimit(limit + PAGE)}>
              再显示 {Math.min(PAGE, shown.length - limit)} 张
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setLimit(shown.length)}>
              全部显示
            </button>
          </div>
        ) : null}
        {!shown.length ? <div className="dwg-none">当前筛选下没有确认卡</div> : null}
      </div>

      <aside className="inspector">{sel ? <CardInspector item={sel} /> : null}<ApiPanel /></aside>
    </div>
  );
}

/* ---------------- card ---------------- */
function DwgConfirmCard({ item, featured, selected, busy, error }: { item: ConfirmItem; featured: boolean; selected: boolean; busy: boolean; error: string | null }) {
  const a = item.assumption;
  const st = item.record.status;
  const open = st === 'pending_user';
  const [custom, setCustom] = useState('');
  const [showCustom, setShowCustom] = useState(false);
  const def = item.options.find((o) => o.option_id === 'default')!;
  const alts = item.options.filter((o) => o.option_id !== 'default');
  const drawn = alts.find((o) => o.kind === 'drawn_geometry');
  const go = (input: DecisionInput) => {
    selectCard(item.confirmation_id);
    void decide(item.confirmation_id, input);
  };
  const chosenId = item.resolution?.option_id ?? null;
  const numeric = typeof a.default_value === 'number';

  return (
    <section
      className={`cc cc-${st} dwg-cc ${selected ? 'dwg-cc-sel' : ''}`}
      data-cid={item.confirmation_id}
      aria-label={`确认卡 ${a.assumption_id}`}
      onClick={() => selectCard(item.confirmation_id)}
    >
      <header className="cc-h">
        <div className="cc-meta">
          <span className="cc-line">P{item.pack_no}</span>
          <span className="mono strong">{a.assumption_id}</span>
          <span className={`dwg-risk r-${a.risk_level}`}>{RISK_CN[a.risk_level]}</span>
          <span className="t-dim">{catCn(a.category)}</span>
          {featured ? (
            <span className="dwg-star" title="重点案例">
              ★ 重点
            </span>
          ) : null}
        </div>
        <ConfirmationStatusPill status={st} />
      </header>
      <h3 className="cc-q dwg-q">{a.customer_question_zh}</h3>
      <div className="cc-sub mono t-dim">
        {a.drawing_id} · {a.target_feature}
      </div>

      {drawn ? (
        <div className="dwg-vs" aria-label="标注值与图面值">
          <div className="dwg-vs-c l">
            <span className="dwg-vs-k">标注（人工改字）</span>
            <span className="dwg-vs-v mono">
              {fmtValue(def.value)}
              <small>{unitSuffix(a.unit)}</small>
            </span>
          </div>
          <span className="dwg-vs-x mono">≠</span>
          <div className="dwg-vs-c r">
            <span className="dwg-vs-k">图面实测几何</span>
            <span className="dwg-vs-v mono">
              {fmtValue(drawn.value)}
              <small>{unitSuffix(a.unit)}</small>
            </span>
          </div>
          <span className="dwg-vs-d mono">Δ {fmtValue(Math.abs(Number(drawn.value) - Number(def.value)))}{unitSuffix(a.unit)}</span>
        </div>
      ) : (
        <div className="dwg-def">
          <span className="dwg-vs-k">系统安全默认</span>
          <span className="mono">
            {fmtValue(a.default_value)}
            {unitSuffix(a.unit)}
          </span>
        </div>
      )}

      {alts.length ? (
        <ul className="dwg-alts">
          {alts.map((o) => (
            <li key={o.option_id} className={chosenId === o.option_id ? 'chosen' : ''}>
              <span className="mono cc-opt-id">{o.option_id}</span>
              <span>{o.kind === 'drawn_geometry' ? o.detail_zh : o.label_zh}</span>
              {chosenId === o.option_id ? (
                <span className="cc-chosen">
                  <Icon name="check" size={11} />
                  已选
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {item.rework_note ? (
        <div className="dwg-rework small">
          <Icon name="x" size={12} /> 驳回即：{item.rework_note}
        </div>
      ) : null}

      <footer className="cc-act" onClick={(e) => e.stopPropagation()}>
        {open ? (
          <>
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => go({ decision: 'confirm' })}>
              <Icon name="check" size={14} />
              {def.label_zh}
            </button>
            {alts.map((o) => (
              <OverrideBtn key={o.option_id} o={o} disabled={busy} onClick={() => go({ decision: 'override', option_id: o.option_id })} />
            ))}
            <button type="button" className={`btn btn-sm ${showCustom ? 'on' : ''}`} disabled={busy} onClick={() => setShowCustom(!showCustom)} aria-expanded={showCustom}>
              <Icon name="ruler" size={14} /> 自定义数值
            </button>
            <button type="button" className="btn btn-ghost btn-sm cc-reject" disabled={busy} onClick={() => go({ decision: 'reject' })}>
              <Icon name="x" size={14} /> 驳回返工
            </button>
            {busy ? <span className="spinner" /> : null}
            {showCustom ? (
              <form
                className="dwg-custom"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (custom.trim()) go({ decision: 'override', custom: custom.trim() });
                }}
              >
                <input
                  className="dwg-input mono"
                  value={custom}
                  onChange={(e) => setCustom(e.target.value)}
                  placeholder={numeric ? `例如 ${fmtValue(a.default_value)}` : '输入客户给定值'}
                  inputMode={numeric ? 'decimal' : 'text'}
                  aria-label="自定义数值"
                  maxLength={120}
                  autoFocus
                />
                <span className="small t-dim">{unitSuffix(a.unit).trim()}</span>
                <button type="submit" className="btn btn-sm" disabled={busy || !custom.trim()}>
                  写入
                </button>
              </form>
            ) : null}
          </>
        ) : (
          <span className={`cc-done t-${st === 'confirmed' ? 'ok' : st === 'rejected' ? 'bad' : 'info'}`}>
            <Icon name={st === 'confirmed' ? 'check' : st === 'rejected' ? 'x' : 'refresh'} size={14} />
            {item.resolution?.kind === 'as_labeled' ? `按默认 ${fmtValue(item.resolution.value)}${unitSuffix(a.unit)} 建模` : item.resolution?.note ?? STATUS_CN[st]}
            <span className="mono t-dim">
              · {item.record.decided_by} · {item.record.timestamp}
            </span>
          </span>
        )}
      </footer>
      {error ? (
        <div className="dwg-err small" role="alert">
          <Icon name="warn" size={13} /> {error}
        </div>
      ) : null}
      <div className="cc-foot mono">
        <span>{item.confirmation_id}</span>
        <span>signoff={a.signoff_status}</span>
        <span>evidence={a.evidence_refs.slice(0, 3).join(',')}</span>
      </div>
    </section>
  );
}

function OverrideBtn({ o, disabled, onClick }: { o: ResolutionOption; disabled: boolean; onClick: () => void }) {
  const label = o.kind === 'drawn_geometry' ? o.label_zh : `采用备选 ${o.option_id.replace('alt_', '#')}`;
  return (
    <button type="button" className="btn btn-sm" disabled={disabled} onClick={onClick} title={o.kind === 'drawn_geometry' ? o.detail_zh : o.label_zh}>
      <Icon name="refresh" size={14} />
      {label}
    </button>
  );
}

/* ---------------- inspector ---------------- */
function CardInspector({ item }: { item: ConfirmItem }) {
  const s = useDwg();
  const d = s.data!;
  const pack = d.packs.find((p) => p.pack_id === item.pack_id)!;
  const a = item.assumption;
  const linked: Finding[] = pack.findings.filter((f) => a.evidence_refs.includes(f.finding_id));
  const audit = (s.mode === 'local' ? s.auditLocal : []).filter((e) => (e.after as { confirmation_id?: string } | null)?.confirmation_id === item.confirmation_id);
  const [ledger, setLedger] = useState<{ entries: { after: unknown; action: string; timestamp: string; reason: string }[] } | null>(null);
  useEffect(() => {
    if (s.mode !== 'api') return;
    let live = true;
    void call<{ entries: { after: unknown; action: string; timestamp: string; reason: string }[] }>('GET', '/api/dwg/audit-ledger').then((r) => {
      if (live && r.ok && r.json) setLedger(r.json);
    });
    return () => {
      live = false;
    };
  }, [s.mode, item.record.status, item.confirmation_id]);
  const apiAudit = (ledger?.entries ?? []).filter((e) => (e.after as { confirmation_id?: string } | null)?.confirmation_id === item.confirmation_id);
  const rows = s.mode === 'api' ? apiAudit : audit;
  const isPart = d.live.parts.some((p) => p.part_id === a.drawing_id);

  return (
    <>
      <section className="panel">
        <header className="panel-h">
          <h3>
            <span className="mono">{a.assumption_id}</span> · 证据
          </h3>
          <ConfirmationStatusPill status={item.record.status} />
        </header>
        <div className="panel-b">
          <div className="kv">
            <span className="kv-k">图纸</span>
            <span className="kv-v mono">{a.drawing_id}</span>
          </div>
          <div className="kv">
            <span className="kv-k">目标特征</span>
            <span className="kv-v mono">{a.target_feature}</span>
          </div>
          <div className="kv">
            <span className="kv-k">依据</span>
            <span className="kv-v small dwg-wrap">{a.rationale}</span>
          </div>
          {linked.map((f) => (
            <div key={f.finding_id} className="dwg-finding">
              <div className="dwg-finding-h">
                <span className="mono">{f.finding_id}</span>
                <span className="small">{SEVERITY_CN[f.severity]}</span>
                <span className="mono tiny t-dim">{f.subtype}</span>
              </div>
              <div className="small">{f.message_zh}</div>
            </div>
          ))}
          {isPart ? (
            <button
              type="button"
              className="btn btn-sm dwg-full"
              onClick={() => {
                selectPart(a.drawing_id);
                gotoStep(a.assumption_id === 'ASM-0005' ? 4 : 3);
              }}
            >
              <Icon name="cube" size={14} /> {a.assumption_id === 'ASM-0005' ? '看 04 号件闭环叠图 6 处橙框' : `看 ${a.drawing_id} 实机三维`}
            </button>
          ) : null}
        </div>
      </section>

      <section className="panel">
        <header className="panel-h">
          <h3>photocad.human_confirmation/1</h3>
          <span className="mono tiny t-dim">record</span>
        </header>
        <div className="panel-b">
          <pre className="dwg-json mono">{JSON.stringify(item.record, null, 2)}</pre>
          <div className="kv">
            <span className="kv-k">绑定 DimensionLedger</span>
            <span className="kv-v mono" title={item.expected_binding.dimension_ledger_head_hash}>
              {shortHash(item.expected_binding.dimension_ledger_head_hash)}
            </span>
          </div>
          <div className="kv">
            <span className="kv-k">绑定 audit_hash</span>
            <span className="kv-v mono" title={item.expected_binding.audit_hash}>
              {shortHash(item.expected_binding.audit_hash)}
            </span>
          </div>
          {item.resolution ? (
            <div className="kv">
              <span className="kv-k">resolution</span>
              <span className="kv-v mono">
                {item.resolution.kind}
                {item.resolution.option_id ? ` · ${item.resolution.option_id}` : ''}
              </span>
            </div>
          ) : null}
        </div>
      </section>

      <section className="panel">
        <header className="panel-h">
          <h3>审计账本</h3>
          <span className="mono tiny t-dim">evidence_gate.audit_ledger.v1</span>
        </header>
        <div className="panel-b">
          {rows.length ? (
            rows.map((e, i) => (
              <div key={i} className="dwg-audit">
                <div className="dwg-audit-h">
                  <span className="mono">{e.action}</span>
                  <span className="mono tiny t-dim">{e.timestamp}</span>
                </div>
                <div className="tiny t-dim mono dwg-wrap">{e.reason}</div>
              </div>
            ))
          ) : (
            <div className="small t-dim">尚未决定 — 决定后此处出现一条 input_dwg.human_confirmation 审计记录。</div>
          )}
        </div>
      </section>
    </>
  );
}

function ApiPanel() {
  const s = useDwg();
  const [ping, setPing] = useState<Record<string, number | null>>({});
  const [confirmReset, setConfirmReset] = useState(false);
  const run = async () => {
    const out: Record<string, number | null> = {};
    for (const e of DWG_ENDPOINTS.filter((x) => x.method === 'GET')) {
      const r = await call('GET', e.path, undefined, 4000);
      out[e.path] = r.status;
    }
    setPing(out);
  };
  return (
    <section className="panel">
      <header className="panel-h">
        <h3>本地接口</h3>
        {s.mode === 'api' ? (
          <Pill tone="ok" icon="server">
            API 在线 · 写入后端
          </Pill>
        ) : (
          <Pill tone="warn" icon="server">
            离线 · 浏览器内同规则
          </Pill>
        )}
      </header>
      <div className="panel-b">
        <ul className="dwg-eps">
          {DWG_ENDPOINTS.map((e) => (
            <li key={`${e.method} ${e.path}`}>
              <span className={`dwg-m m-${e.method}`}>{e.method}</span>
              <span className="mono small">{e.path}</span>
              {e.method === 'GET' && ping[e.path] !== undefined ? <span className={`mono tiny ${ping[e.path] === 200 ? 't-ok' : 't-bad'}`}>{ping[e.path] || 'offline'}</span> : null}
              <span className="tiny t-dim dwg-eps-n">{e.note}</span>
            </li>
          ))}
        </ul>
        <div className="dwg-row">
          <button type="button" className="btn btn-sm" onClick={() => void run()}>
            <Icon name="refresh" size={14} /> 逐个探测 GET
          </button>
          {confirmReset ? (
            <>
              <button
                type="button"
                className="btn btn-sm cc-reject"
                onClick={() => {
                  setConfirmReset(false);
                  void resetConfirmations();
                }}
              >
                确认清空全部决定
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmReset(false)}>
                取消
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmReset(true)} title="演示用：把本会话的确认全部恢复为 pending_user">
              重置演示
            </button>
          )}
        </div>
        <p className="tiny t-dim dwg-p">
          {s.mode === 'api'
            ? '决定 POST 到本地后端，带上账本绑定；后端按 contracts/human_confirmation.py 同规则校验，已决定记录返回 409。'
            : '后端未启动：决定保存在本浏览器（localStorage），规则与后端一致；启动 backend/server.py 后自动切回 API。'}
        </p>
      </div>
    </section>
  );
}
