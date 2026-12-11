import { useEffect, useMemo, useRef, useState } from 'react';
import type { AppCtx } from '../App';
import { Icon } from '../components/Icon';
import { Btn, Empty, Panel, Pill } from '../components/ui';
import { ConfirmationStatusPill } from '../components/ConfirmationCard';
import { tactileConfirmation } from '../lib/confirmation';
import { M2_GATES, STAGES, stageLogs, TOPOLOGY_CN, type LogLine } from '../lib/pipeline';

const fmtT = (ms: number) => {
  const s = ms / 1000;
  const m = Math.floor(s / 60);
  return `+${String(m).padStart(2, '0')}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
};

const STAGE_RESULT: Record<string, string> = {
  intake: '3 / 4 通过 · 1 张拦截 · 7 视图分割',
  measure: '24 条审计 · M2 触觉锁定',
  features: '11 类特征 · 不变量全部成立',
  cad: '43 特征 · 单实体水密 · A4 出图',
  audit: 'T0 PASS · T1 PASS · T2 WARN · 剖面 PASS',
};

export function Step2Pipeline({
  ctx, jobMode, onStart, hasPhotos, onReopenCard, modalDeferred,
}: {
  ctx: AppCtx;
  jobMode: 'api' | 'local';
  onStart: () => void;
  hasPhotos: boolean;
  onReopenCard: () => void;
  modalDeferred: boolean;
}) {
  const { job, progress } = ctx;
  const logs = useMemo(() => stageLogs(job), [job]);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const consoleRef = useRef<HTMLDivElement>(null);

  const visible = (key: string, frac: number): LogLine[] =>
    (logs[key] ?? []).filter((l) => l.at <= frac + 1e-9 && (!l.afterConfirm || !!job?.polarity));

  const allLines = useMemo(() => {
    if (!progress) return [] as { t: number; stage: number; line: LogLine }[];
    const out: { t: number; stage: number; line: LogLine }[] = [];
    let acc = 0;
    STAGES.forEach((s, i) => {
      for (const l of visible(s.key, progress.stageFrac[i])) out.push({ t: acc + l.at * s.duration_ms, stage: i + 1, line: l });
      acc += s.duration_ms;
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress, logs, job?.polarity]);

  useEffect(() => {
    const el = consoleRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [allLines.length]);

  if (!job || !progress) {
    return (
      <div className="page page-single">
        <div className="page-main">
          <div className="page-head">
            <div>
              <div className="eyebrow mono">STEP 02</div>
              <h1>全链路透明流水线</h1>
              <p className="lede">五个阶段逐条展示读数、夹紧与覆写，每条都写入 AuditLedger。</p>
            </div>
          </div>
          <Empty icon="flow" title="尚未提交建模任务" desc={hasPhotos ? '照片已就绪，可直接提交。' : '先在 Step 01 载入 U50 演示包或上传照片。'}>
            <Btn kind="primary" icon={hasPhotos ? 'play' : 'arrowLeft'} onClick={onStart}>
              {hasPhotos ? '提交建模任务' : '前往照片导入'}
            </Btn>
          </Empty>
        </div>
      </div>
    );
  }

  const waiting = progress.atGate && !job.polarity;
  const status = progress.done ? 'done' : waiting ? 'gate' : 'run';
  let accStart = 0;

  return (
    <div className="page">
      <div className="page-main">
        <div className="page-head">
          <div>
            <div className="eyebrow mono">STEP 02 · {job.job_id}</div>
            <h1>全链路透明流水线</h1>
            <p className="lede">
              按 v0.3 归档回执回放（时长压缩）。M2 三门控遇到黄灯时只暂停这一读数，人工 3 秒触觉确认后立即锁定续跑。
            </p>
          </div>
          <div className="page-actions">
            <Btn icon="refresh" onClick={onStart}>
              重新运行
            </Btn>
            <Btn kind="primary" iconRight="arrowRight" onClick={() => ctx.goto(3)} disabled={!progress.done}>
              进入 3D 数模审阅
            </Btn>
          </div>
        </div>

        <div className={`overall st-${status}`}>
          <div className="overall-row">
            <span className="overall-pct mono">{Math.round(progress.overall * 100)}%</span>
            <span className="overall-msg">
              {progress.done ? '交付状态 DELIVERED_VERIFIED' : waiting ? '等待触觉确认：字符 U50 凹凸极性' : `${STAGES[progress.stageIndex].name}…`}
            </span>
            <span className="overall-t mono">{fmtT(progress.virtual)}</span>
          </div>
          <div className="segbar">
            {STAGES.map((s, i) => (
              <span key={s.key} className={`segbar-s ${progress.stageFrac[i] >= 1 ? 'done' : i === progress.stageIndex ? (waiting ? 'gate' : 'run') : ''}`}>
                <span style={{ width: `${progress.stageFrac[i] * 100}%` }} />
              </span>
            ))}
          </div>
        </div>

        <ol className="stages">
          {STAGES.map((s, i) => {
            const f = progress.stageFrac[i];
            const st = f >= 1 ? 'done' : i === progress.stageIndex ? (waiting && s.key === 'measure' ? 'gate' : 'run') : 'pending';
            const lines = visible(s.key, f);
            const expanded = open[s.key] ?? (st === 'run' || st === 'gate');
            const start = accStart;
            accStart += s.duration_ms;
            return (
              <li key={s.key} className={`stage st-${st} ${expanded ? 'open' : ''}`}>
                <button type="button" className="stage-h" onClick={() => setOpen((o) => ({ ...o, [s.key]: !expanded }))} aria-expanded={expanded}>
                  <span className="stage-idx mono">
                    {st === 'done' ? <Icon name="check" size={14} /> : st === 'gate' ? <Icon name="hand" size={14} /> : st === 'run' ? <span className="spinner" /> : `0${s.index}`}
                  </span>
                  <span className="stage-title">
                    <span className="stage-name">
                      {s.index}. {s.name}
                    </span>
                    <span className="stage-cap">{st === 'done' ? STAGE_RESULT[s.key] : s.caption}</span>
                  </span>
                  <span className="stage-meta">
                    {st === 'done' ? (
                      <Pill tone={s.key === 'audit' ? 'ok' : 'ok'}>完成</Pill>
                    ) : st === 'gate' ? (
                      <Pill tone="warn">黄灯 · 待确认</Pill>
                    ) : st === 'run' ? (
                      <Pill tone="accent">{Math.round(f * 100)}%</Pill>
                    ) : (
                      <Pill>排队</Pill>
                    )}
                    <span className="mono stage-dur">{(s.duration_ms / 1000).toFixed(1)} s</span>
                    <Icon name="chevronDown" size={14} className="chev" />
                  </span>
                </button>
                {st === 'run' || st === 'gate' ? (
                  <div className="stage-bar">
                    <span style={{ width: `${f * 100}%` }} />
                  </div>
                ) : null}
                {expanded ? (
                  <div className="stage-b">
                    {lines.length === 0 ? <div className="t-dim stage-wait">等待上游阶段…</div> : null}
                    <ul className="loglist">
                      {lines.map((l) => (
                        <li key={l.text} className={`t-${l.tone ?? 'info'}`}>
                          <span className="mono log-t">{fmtT(start + l.at * s.duration_ms)}</span>
                          <span className="log-dot" />
                          <span className="log-x">{l.text}</span>
                        </li>
                      ))}
                    </ul>
                    {s.key === 'measure' && f >= 0.59 ? (
                      <div className={`gatebox ${job.polarity ? 'resolved' : 'open'}`}>
                        <div className="gatebox-h">
                          <span>M2 三门控 · 字符区 U50</span>
                          {(() => {
                            const env = tactileConfirmation(job, true);
                            return env ? <ConfirmationStatusPill status={env.status} /> : null;
                          })()}
                          {job.polarity ? (
                            <Pill tone={job.polarity.matches_step_readback ? 'ok' : 'warn'} icon="lock">
                              {`触觉锁定 ${TOPOLOGY_CN[job.polarity.topology]} ${job.polarity.topology}`}
                            </Pill>
                          ) : (
                            <Pill tone="warn" icon="hand">
                              NEED_3S_TACTILE_CONFIRM
                            </Pill>
                          )}
                        </div>
                        <div className="gatebox-g">
                          {M2_GATES.map((g) => (
                            <div key={g.id} className={`gchip ${g.passed ? 'ok' : job.polarity ? 'cleared' : 'warn'}`}>
                              <span className="mono">{g.id}</span>
                              <span>{g.name}</span>
                              <Icon name={g.passed ? 'check' : job.polarity ? 'hand' : 'warn'} size={12} />
                            </div>
                          ))}
                        </div>
                        {!job.polarity && modalDeferred ? (
                          <Btn kind="primary" size="sm" icon="hand" onClick={onReopenCard}>
                            打开触觉确认卡
                          </Btn>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>

      <aside className="inspector">
        <Panel
          title="实时日志"
          extra={<span className="mono t-dim">{allLines.length} 行</span>}
          flush
          className="panel-console"
        >
          <div className="console" ref={consoleRef}>
            {allLines.map(({ t, stage, line }) => (
              <div key={`${stage}-${line.text}`} className={`cl t-${line.tone ?? 'info'}`}>
                <span className="cl-t">{fmtT(t)}</span>
                <span className="cl-s">S{stage}</span>
                <span className="cl-x">{line.text}</span>
              </div>
            ))}
            {!progress.done ? <div className="cl cl-cursor">{waiting ? '… 等待操作员触觉确认' : '…'}</div> : null}
          </div>
        </Panel>
        <Panel title="本会话审计记录" extra={<span className="mono t-dim">evidence_gate.audit_ledger.v1</span>}>
          {job.audit_records.length === 0 ? (
            <div className="t-dim small">门控触发后在此追加记录。</div>
          ) : (
            <ul className="mini-ledger">
              {job.audit_records.map((r) => (
                <li key={r.timestamp + r.action}>
                  <span className={`act act-${r.action}`}>{r.action}</span>
                  <span className="mono">{r.feature_id}</span>
                  <span className="t-dim">{r.sensor_name}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="任务">
          <div className="kv">
            <span className="kv-k">任务 ID</span>
            <span className="kv-v mono">{job.job_id}</span>
          </div>
          <div className="kv">
            <span className="kv-k">创建</span>
            <span className="kv-v mono">{job.created_at.replace('T', ' ').replace('Z', ' UTC')}</span>
          </div>
          <div className="kv">
            <span className="kv-k">同步</span>
            <span className="kv-v">{jobMode === 'api' ? 'GET /api/jobs/:id · 1 s' : '浏览器本地回放'}</span>
          </div>
          <div className="kv">
            <span className="kv-k">T1 盲审</span>
            <span className="kv-v">读取归档回执（不调用云端）</span>
          </div>
        </Panel>
      </aside>
    </div>
  );
}
