import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './components/Icon';
import { Pill } from './components/ui';
import { TactileConfirm } from './components/TactileConfirm';
import { api, type Health } from './lib/api';
import { loadJson, DATA, type Manifest } from './lib/data';
import { localConfirm, makeLocalJob, progressOf, STAGES, type Progress } from './lib/pipeline';
import type { JobConfig, JobDoc, PhotoItem, StepId, Theme, Topology, WorkflowId } from './lib/types';
import { WORKFLOWS, WORKFLOW_BY_ID } from './lib/workflows';
import { CONFIRMATION_STATUSES, tactileConfirmation } from './lib/confirmation';
import { ConfirmationStatusPill } from './components/ConfirmationCard';
import { Sketch2DPage } from './workflows/Sketch2DPage';
import { AoiInspectPage } from './workflows/AoiInspectPage';
import { DwgModePage } from './dwgMode/DwgModePage';
import { DwgRail, DwgRailFoot } from './dwgMode/DwgRail';
import { Step1Intake } from './steps/Step1Intake';
import { Step2Pipeline } from './steps/Step2Pipeline';
import { Step3Model } from './steps/Step3Model';
import { Step4Compare } from './steps/Step4Compare';
import { Step5Delivery } from './steps/Step5Delivery';

const STEP_META: { id: StepId; name: string; caption: string; icon: string }[] = [
  { id: 1, name: '照片导入与预检', caption: '多视角 · 质量门控 · 工程配置', icon: 'image' },
  { id: 2, name: '透明流水线', caption: '五阶段 · 触觉确认 · 零中断', icon: 'flow' },
  { id: 3, name: '3D 数模审阅', caption: 'PBR · 拔模 · 防滑纹理特征库', icon: 'cube' },
  { id: 4, name: '叠图与质检', caption: '重投影 · 盲审 · AI 视觉分割', icon: 'compare' },
  { id: 5, name: '工程图与交付', caption: 'Creo PDF · MILP 矢量 A4 · API', icon: 'doc' },
];

const LS = { theme: 'pcs.theme', scale: 'pcs.scale', workflow: 'pcs.workflow' };
// API is same-origin: the Vite dev server proxies /api to 8787, a production build is served by the API itself
const API_PORT = import.meta.env.DEV ? '8787' : window.location.port || '80';
const isWorkflow = (v: string | null): v is WorkflowId => v === 'photo' || v === 'sketch2d' || v === 'mechanical' || v === 'aoi';

export interface AppCtx {
  theme: Theme;
  job: JobDoc | null;
  progress: Progress | null;
  apiOnline: boolean | null;
  manifest: Manifest | null;
  goto: (s: StepId) => void;
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem(LS.theme) as Theme) || 'dark');
  const [scale, setScale] = useState<number>(() => Number(localStorage.getItem(LS.scale)) || 1);
  const [step, setStep] = useState<StepId>(1);
  const [workflow, setWorkflow] = useState<WorkflowId>(() => {
    const h = new URLSearchParams(window.location.hash.slice(1)).get('wf');
    if (isWorkflow(h)) return h;
    if (h === 'dwg') return 'mechanical'; // #wf=dwg: DWG / PDF -> SolidWorks mode
    const v = localStorage.getItem(LS.workflow);
    return isWorkflow(v) ? v : 'photo';
  });
  const [visited, setVisited] = useState<Set<StepId>>(() => new Set([1]));
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [config, setConfig] = useState<JobConfig>({ mirrorLR: true, mirrorFB: true, antiSlip: 'edm', targetCad: 'creo_12_4' });
  const [job, setJob] = useState<JobDoc | null>(null);
  const [jobMode, setJobMode] = useState<'api' | 'local'>('local');
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [modalOpen, setModalOpen] = useState(false);
  const [modalDeferred, setModalDeferred] = useState(false);
  const clockOffset = useRef(0);
  const gateShownAt = useRef<number | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(LS.theme, theme);
  }, [theme]);
  useEffect(() => {
    localStorage.setItem(LS.workflow, workflow);
  }, [workflow]);
  useEffect(() => {
    document.documentElement.style.setProperty('--ui-scale', String(scale));
    localStorage.setItem(LS.scale, String(scale));
  }, [scale]);

  useEffect(() => {
    loadJson<Manifest>(DATA.manifest).then(setManifest).catch(() => setManifest(null));
  }, []);

  // backend health (poll every 10 s)
  useEffect(() => {
    let alive = true;
    const ping = async () => {
      const r = await api.health();
      if (!alive) return;
      setApiOnline(r.ok);
      setHealth(r.ok ? (r.json as Health) : null);
    };
    ping();
    const t = window.setInterval(ping, 10000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, []);

  const goto = useCallback((s: StepId) => {
    setStep(s);
    setVisited((v) => new Set(v).add(s));
  }, []);

  // clock while a job is running
  const progress = useMemo(() => (job ? progressOf(job, now) : null), [job, now]);
  const running = !!job && !(progress?.done ?? false);
  useEffect(() => {
    if (!running) return;
    // setInterval, not requestAnimationFrame: rAF stops in a background tab, and the gate must still open on time
    const t = window.setInterval(() => setNow(Date.now() + clockOffset.current), 80);
    return () => window.clearInterval(t);
  }, [running]);

  // API mode: keep the job document in sync (status, audit records appended server-side)
  useEffect(() => {
    if (!job || jobMode !== 'api' || job.status === 'completed') return;
    const id = job.job_id;
    const t = window.setInterval(async () => {
      const r = await api.getJob(id);
      if (r.ok && r.json) {
        const doc = r.json;
        if (doc.server_now_ms) clockOffset.current = doc.server_now_ms - Date.now();
        setJob((cur) => (cur && cur.job_id === id ? { ...doc } : cur));
      }
    }, 1000);
    return () => window.clearInterval(t);
  }, [job?.job_id, job?.status, jobMode]);

  // gate → open the tactile card
  useEffect(() => {
    if (progress?.atGate && !job?.polarity && !modalOpen && !modalDeferred) {
      if (gateShownAt.current == null) gateShownAt.current = performance.now();
      setModalOpen(true);
    }
  }, [progress?.atGate, job?.polarity, modalOpen, modalDeferred]);

  const startJob = useCallback(async () => {
    const accepted = photos.filter((p) => p.check && p.check.verdict !== 'REJECT');
    const payload = {
      part_id: 'ykk_u50_v2',
      config: {
        mirror_left_right: config.mirrorLR,
        mirror_front_back: config.mirrorFB,
        anti_slip: config.antiSlip,
        target_cad: config.targetCad,
      },
      photos: photos.map((p) => ({ view_id: p.id, filename: p.name, decision: p.check?.verdict ?? 'PENDING' })),
      accepted_count: accepted.length,
    };
    gateShownAt.current = null;
    setModalDeferred(false);
    setModalOpen(false);
    let doc: JobDoc | null = null;
    if (apiOnline) {
      const r = await api.createJob(payload);
      if (r.ok && r.json) {
        doc = r.json;
        clockOffset.current = (doc.server_now_ms ?? Date.now()) - Date.now();
        setJobMode('api');
      }
    }
    if (!doc) {
      doc = makeLocalJob(payload);
      clockOffset.current = 0;
      setJobMode('local');
    }
    setNow(Date.now() + clockOffset.current);
    setJob(doc);
    goto(2);
  }, [photos, config, apiOnline, goto]);

  const confirmPolarity = useCallback(
    async (topology: Topology) => {
      if (!job) return;
      const elapsed = gateShownAt.current != null ? performance.now() - gateShownAt.current : 0;
      let next: JobDoc | null = null;
      if (jobMode === 'api') {
        const r = await api.confirmPolarity(job.job_id, topology, elapsed);
        if (r.ok && r.json) {
          next = r.json.job;
          if (next.server_now_ms) clockOffset.current = next.server_now_ms - Date.now();
        }
      }
      if (!next) next = localConfirm(job, topology, elapsed);
      setJob(next);
      setNow(Date.now() + clockOffset.current);
    },
    [job, jobMode],
  );

  const ctx: AppCtx = { theme, job, progress, apiOnline, manifest, goto };

  const railStatus = (id: StepId): 'done' | 'active' | 'warn' | 'idle' => {
    if (id === step) return 'active';
    if (id === 1) return photos.some((p) => p.check) ? 'done' : 'idle';
    if (id === 2) {
      if (!job) return 'idle';
      if (progress?.atGate && !job.polarity) return 'warn';
      return progress?.done ? 'done' : 'idle';
    }
    return visited.has(id) ? 'done' : 'idle';
  };

  const accepted = photos.filter((p) => p.check && p.check.verdict !== 'REJECT').length;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden>
            <span />
          </span>
          <span className="brand-name">PhotoCAD Studio</span>
        </div>
        <nav className="wf-switch" aria-label="产品工作流">
          {WORKFLOWS.map((w) => (
            <button
              key={w.id}
              type="button"
              data-wf={w.id}
              className={`wf ${workflow === w.id ? 'on' : ''} ${w.status === 'preview' ? 'preview' : ''}`}
              aria-current={workflow === w.id ? 'page' : undefined}
              onClick={() => setWorkflow(w.id)}
              title={`${w.input} → ${w.output}`}
            >
              <span className="wf-i mono">{w.index}</span>
              <Icon name={w.icon} size={14} />
              <span className="wf-t">{w.title}</span>
              {w.status === 'preview' ? <span className="wf-tag">预留</span> : null}
            </button>
          ))}
        </nav>
        <div className="topbar-mid">
          {job ? (
            <span className="jobchip mono" title="当前建模任务">
              <Icon name="terminal" size={12} />
              {job.job_id}
            </span>
          ) : null}
          {job && progress ? (
            progress.done ? (
              <Pill tone="ok">已完成</Pill>
            ) : progress.atGate && !job.polarity ? (
              <Pill tone="warn">待触觉确认</Pill>
            ) : (
              <Pill tone="accent">{`运行中 · ${Math.round(progress.overall * 100)}%`}</Pill>
            )
          ) : null}
        </div>
        <div className="topbar-right">
          <span
            className={`api-state ${apiOnline ? 'on' : apiOnline === false ? 'off' : ''}`}
            title={apiOnline ? `API ${health?.version ?? ''} · ${health?.status ?? ''}` : '本地 API 未连接：前端以同一调度表本地回放'}
          >
            <span className="api-dot" />
            {apiOnline == null ? 'API 检测中' : apiOnline ? `API 在线 · :${API_PORT}` : 'API 离线 · 本地回放'}
          </span>
          <label className="scale-sel" title="演示缩放（大屏投影）">
            <span>缩放</span>
            <select value={scale} onChange={(e) => setScale(Number(e.target.value))}>
              <option value={1}>100%</option>
              <option value={1.1}>110%</option>
              <option value={1.25}>125%</option>
            </select>
          </label>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            title={theme === 'dark' ? '切换浅色' : '切换深色'}
            aria-label="切换主题"
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
          </button>
        </div>
      </header>

      <aside className="rail" aria-label="工作流步骤">
        {workflow === 'photo' ? (
        <div className="rail-top">
        <div className="rail-proj">
          <span>U50 拉片</span>
          <Icon name="chevronRight" size={11} />
          <span className="mono">ykk_u50_v2</span>
          <Icon name="chevronRight" size={11} />
          <span>v0.3 · 客户签收</span>
        </div>
        <ol className="steps">
          {STEP_META.map((s) => {
            const st = railStatus(s.id);
            return (
              <li key={s.id}>
                <button type="button" className={`step st-${st}`} onClick={() => goto(s.id)} aria-current={s.id === step ? 'step' : undefined}>
                  <span className="step-num mono">
                    {st === 'done' ? <Icon name="check" size={13} /> : st === 'warn' ? <Icon name="warn" size={13} /> : `0${s.id}`}
                  </span>
                  <span className="step-text">
                    <span className="step-name">{s.name}</span>
                    <span className="step-cap">{s.caption}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        </div>
        ) : (
          workflow === 'mechanical' ? <DwgRail /> : <WorkflowRail id={workflow} />
        )}

        {workflow === 'photo' ? (
        <div className="rail-foot">
          <div className="rail-card">
            <div className="rail-card-h">任务</div>
            <div className="kv">
              <span className="kv-k">照片</span>
              <span className="kv-v mono">{photos.length ? `${accepted} / ${photos.length} 通过` : '—'}</span>
            </div>
            <div className="kv">
              <span className="kv-k">目标</span>
              <span className="kv-v">{config.targetCad === 'creo_12_4' ? 'Creo 12.4' : 'SolidWorks'}</span>
            </div>
            <div className="kv">
              <span className="kv-k">阶段</span>
              <span className="kv-v mono">
                {job && progress ? (progress.done ? '5 / 5' : `${Math.min(progress.stageIndex + 1, 5)} / 5`) : '—'}
              </span>
            </div>
            <div className="kv">
              <span className="kv-k">同步</span>
              <span className="kv-v">{job ? (jobMode === 'api' ? '本地 API' : '浏览器回放') : '—'}</span>
            </div>
          </div>
          <div className="rail-src">
            <div>数据源 RELEASE_v0.3_u50_client_ready</div>
            <div className="mono">STEP {manifest ? manifest.candidate_step.sha256.slice(0, 12) : '…'}</div>
          </div>
        </div>
        ) : (
          workflow === 'mechanical' ? <DwgRailFoot /> : <ConfirmLegend />
        )}
      </aside>

      <main className="main">
        {workflow === 'sketch2d' ? <Sketch2DPage ctx={ctx} /> : null}
        {workflow === 'mechanical' ? <DwgModePage ctx={ctx} /> : null}
        {workflow === 'aoi' ? <AoiInspectPage ctx={ctx} /> : null}
        {workflow === 'photo' && step === 1 && <Step1Intake ctx={ctx} photos={photos} setPhotos={setPhotos} config={config} setConfig={setConfig} onStart={startJob} />}
        {workflow === 'photo' && step === 2 && (
          <Step2Pipeline
            ctx={ctx}
            jobMode={jobMode}
            onStart={() => (photos.length ? startJob() : goto(1))}
            hasPhotos={photos.length > 0}
            onReopenCard={() => {
              setModalDeferred(false);
              setModalOpen(true);
            }}
            modalDeferred={modalDeferred}
          />
        )}
        {workflow === 'photo' && step === 3 && <Step3Model ctx={ctx} />}
        {workflow === 'photo' && step === 4 && <Step4Compare ctx={ctx} />}
        {workflow === 'photo' && step === 5 && <Step5Delivery ctx={ctx} />}
      </main>

      {modalOpen && job && workflow === 'photo' ? (
        <TactileConfirm
          locked={job.polarity?.topology ?? null}
          status={tactileConfirmation(job, true)?.status}
          lockedMatches={job.polarity?.matches_step_readback ?? null}
          onPick={confirmPolarity}
          onClose={() => setModalOpen(false)}
          onDefer={() => {
            setModalDeferred(true);
            setModalOpen(false);
          }}
        />
      ) : null}
      <span className="sr-only" aria-live="polite">
        {job && progress ? `${STAGES[Math.min(progress.stageIndex, 4)].name}` : ''}
      </span>
    </div>
  );
}

function WorkflowRail({ id }: { id: WorkflowId }) {
  const w = WORKFLOW_BY_ID[id];
  return (
    <div className="rail-top">
      <div className="rail-wf">
        <div className="rail-wf-i mono">工作流 {w.index}</div>
        <div className="rail-wf-t">{w.title}</div>
        <div className="kv">
          <span className="kv-k">输入</span>
          <span className="kv-v">{w.input}</span>
        </div>
        <div className="kv">
          <span className="kv-k">输出</span>
          <span className="kv-v">{w.output}</span>
        </div>
        <div className="kv">
          <span className="kv-k">状态</span>
          <span className="kv-v">{w.status === 'active' ? <Pill tone="ok">已接入</Pill> : <Pill tone="neutral" icon="lock">预留</Pill>}</span>
        </div>
      </div>
      <div className="rail-card-h" style={{ margin: '14px 4px 6px' }}>
        契约
      </div>
      <ul className="rail-contracts mono">
        {w.contracts.map((c) => (
          <li key={c} title={c}>
            {/* break only after '.' or '_' so a contract id never splits mid-word */}
            {c.split(/(?<=[._])/).map((part, i) => (
              <span key={i}>
                {part}
                <wbr />
              </span>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ConfirmLegend() {
  return (
    <div className="rail-card">
      <div className="rail-card-h">统一确认状态</div>
      <div className="rail-legend">
        {CONFIRMATION_STATUSES.map((s) => (
          <ConfirmationStatusPill key={s} status={s} />
        ))}
      </div>
      <div className="small t-dim" style={{ marginTop: 8 }}>
        照片线触觉卡、2D 冲突卡、工程图假设卡共用同一状态机。
      </div>
    </div>
  );
}
