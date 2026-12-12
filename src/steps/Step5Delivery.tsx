import { useEffect, useMemo, useState } from 'react';
import type { AppCtx } from '../App';
import { Icon } from '../components/Icon';
import { PdfViewer } from '../components/PdfViewer';
import type { FocusRect, SheetLocate } from '../components/PanZoom';
import { Btn, Pill, Segmented, fmtBytes, shortSha } from '../components/ui';
import { api, call, contractEndpoints, type CallResult } from '../lib/api';
import { DATA, DELIVER_DIR, loadJson } from '../lib/data';
import { MilpPanel, MilpSheet, STRESS, StressGrid, StressPanel, stressRect, useMilp } from './DrawingViews';
import { StdPanel, StdSheetView, useStandards, type StdKey, type StdPart } from './DrawingStandards';
import { useCreoLive, type StdSource } from './CreoLive';
import { ReleaseBundleCard } from './ReleaseBundle';

type Sheet = 'creo' | 'milp' | 'stress' | 'std';
const SHEET_HEAD: Record<Sheet, { eyebrow: string; title: string; lede: string }> = {
  creo: {
    eyebrow: 'STEP 05 · Creo 12.4 实机出图',
    title: 'A4 承认图 & 交付包',
    lede: 'Creo 12.4 出图的客户承认图（client_approval），由 pdf.js 在页面内渲染。交付文件均可逐一 SHA-256 校验后下载。',
  },
  milp: {
    eyebrow: 'STEP 05 · Phase 2 自研出图',
    title: 'MILP 4-CBL 零碰撞矢量 A4',
    lede: '同一 v0.3 STEP 由自研 0-1 规划自动排版：文字、视图、尺寸线逐项作为硬约束求解。页面内联 SVG，缩放时按 viewBox 重绘，任意倍率无损。',
  },
  stress: {
    eyebrow: 'STEP 05 · Phase 2 自研出图',
    title: '11 款复杂零件出图压测',
    lede: '同一排版器对 11 款几何差异很大的零件逐一出 A4：全部零碰撞、零视图压盖、零出框，必显尺寸全部放置。',
  },
  std: {
    eyebrow: 'STEP 05 · 多标准出图',
    title: 'GB/T 4458 × JIS B 0001 × ASME Y14.5',
    lede: '同一零件、同一排版器，一键切换三套制图标准：投影法符号、图框与装订边、标题栏语言、一般公差标准随标准切换，每张都做零碰撞与逐项合规检查。U50 的 GB/T 与 JIS 另可切到 Creo 12.4 实机原生 PDF 对照。',
  },
};

const ROLE_CN: Record<string, string> = {
  approval_drawing_pdf: 'A4 承认图',
  creo_prt: 'Creo 零件',
  creo_drw: 'Creo 工程图',
  candidate_step: 'STEP 中性格式',
  reading_spec: '读图规格',
  creo_build_plan: '建模计划',
  studio_mesh_stl: 'STL 网格（Studio 派生）',
  delivery_manifest: '交付清单',
};
const ORDER = ['approval_drawing_pdf', 'creo_prt', 'creo_drw', 'candidate_step', 'creo_build_plan', 'reading_spec', 'studio_mesh_stl', 'delivery_manifest'];
const EXT_TAG: Record<string, string> = { pdf: 'PDF', prt: 'PRT', drw: 'DRW', stp: 'STP', json: 'JSON', stl: 'STL' };
const DEMO_JOB = 'u50-v0.3-release';

interface FileRow {
  role: string;
  filename: string;
  bytes: number;
  sha256: string | null;
  href: string;
}

async function sha256Hex(url: string): Promise<string> {
  const buf = await (await fetch(url, { cache: 'no-store' })).arrayBuffer();
  const h = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function Step5Delivery({ ctx }: { ctx: AppCtx }) {
  const [meta, setMeta] = useState<any>(null);
  const [checks, setChecks] = useState<Record<string, 'run' | 'ok' | 'bad'>>({});
  const [results, setResults] = useState<Record<string, CallResult & { at: number }>>({});
  const [running, setRunning] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const [testJob, setTestJob] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet>('creo');
  const milp = useMilp();
  const [hl, setHl] = useState(true);
  const [locate, setLocate] = useState<SheetLocate | null>(null);
  const [stressPick, setStressPick] = useState<number | null>(null);
  const [stressFocus, setStressFocus] = useState<FocusRect | null>(null);
  const stds = useStandards();
  const [std, setStd] = useState<StdKey>('gb_t_a4');
  const [stdPart, setStdPart] = useState<StdPart>('u50');
  const [stdSrc, setStdSrc] = useState<StdSource>('vector');
  const creo = useCreoLive();
  const pickStress = (i: number | null) => {
    setStressPick(i);
    setStressFocus(i === null ? { x: 0, y: 0, w: 3262, h: 3285, nonce: Date.now() } : stressRect(i));
  };
  const head = SHEET_HEAD[sheet];

  useEffect(() => {
    loadJson(DATA.modelMeta).then(setMeta);
  }, []);

  const online = !!ctx.apiOnline;
  // a job created while the API was offline lives only in this tab; the server knows API jobs (they carry server_now_ms)
  const jobId = ctx.job && online && ctx.job.server_now_ms != null ? ctx.job.job_id : DEMO_JOB;

  const rows: FileRow[] = useMemo(() => {
    const m = ctx.manifest;
    if (!m) return [];
    const href = (f: string) => (online ? `/api/jobs/${encodeURIComponent(jobId)}/artifacts/${encodeURIComponent(f)}` : `${DELIVER_DIR}${f}`);
    const list: FileRow[] = m.files.map((f) => ({ role: f.role, filename: f.filename, bytes: f.bytes, sha256: f.sha256, href: href(f.filename) }));
    if (meta?.files?.stl) list.push({ role: 'studio_mesh_stl', filename: 'ykk_u50_v2-creo12_4.stl', bytes: meta.files.stl.bytes, sha256: meta.files.stl.sha256, href: meta.files.stl.path });
    list.push({ role: 'delivery_manifest', filename: 'DELIVERY_MANIFEST.json', bytes: 22976, sha256: '0525646987528f840761babf55383eb39bcd7b7afecf0cac2236dbdac71ad8f9', href: href('DELIVERY_MANIFEST.json') });
    return list.sort((a, b) => ORDER.indexOf(a.role) - ORDER.indexOf(b.role));
  }, [ctx.manifest, meta, online, jobId]);

  const verify = async (r: FileRow) => {
    if (!r.sha256) return;
    setChecks((c) => ({ ...c, [r.filename]: 'run' }));
    try {
      const h = await sha256Hex(r.href);
      setChecks((c) => ({ ...c, [r.filename]: h === r.sha256 ? 'ok' : 'bad' }));
    } catch {
      setChecks((c) => ({ ...c, [r.filename]: 'bad' }));
    }
  };
  const verifyAll = async () => {
    for (const r of rows) await verify(r);
  };
  const nOk = Object.values(checks).filter((v) => v === 'ok').length;

  const endpoints = contractEndpoints(testJob ?? jobId);

  const runAll = async () => {
    setRunning(true);
    setResults({});
    const put = (k: string, r: CallResult) => setResults((x) => ({ ...x, [k]: { ...r, at: Date.now() } }));
    // a fresh job so that confirm-polarity is exercised on an unconfirmed job
    const created = await api.createJob({ part_id: 'ykk_u50_v2', config: { target_cad: 'creo_12_4', purpose: 'contract_self_test' }, photos: [] });
    put('POST /api/jobs', created);
    const id = created.json?.job_id ?? DEMO_JOB;
    setTestJob(id);
    for (const e of contractEndpoints(id)) {
      const r = await call(e.method, e.path, e.body);
      put(`${e.method} ${e.path}`, r);
    }
    const extra = [`/api/jobs/${id}/artifacts/ykk_u50_v2-creo12_4.pdf`, `/api/jobs/${id}/bundle.zip`];
    for (const p of extra) {
      const t0 = performance.now();
      try {
        const r = await fetch(p);
        await r.arrayBuffer();
        put(`GET ${p}`, { ok: r.ok, status: r.status, ms: performance.now() - t0, json: { content_type: r.headers.get('content-type'), bytes: Number(r.headers.get('content-length')) } });
      } catch (err) {
        put(`GET ${p}`, { ok: false, status: 0, ms: performance.now() - t0, json: null, error: String(err) });
      }
    }
    setRunning(false);
  };

  const resultList = Object.entries(results);
  const allOk = resultList.length > 0 && resultList.every(([, r]) => r.status === 200);

  return (
    <div className="page">
      <div className="page-main page-pdf">
        <div className="page-head">
          <div>
            <div className="eyebrow mono">{head.eyebrow}</div>
            <h1>{head.title}</h1>
            <p className="lede">{head.lede}</p>
          </div>
          <div className="page-actions">
            <Segmented<Sheet>
              ariaLabel="图纸来源"
              value={sheet}
              onChange={setSheet}
              options={[
                { value: 'creo', label: 'Creo 12.4 承认图 PDF' },
                { value: 'milp', label: 'MILP 矢量 A4' },
                { value: 'stress', label: `${STRESS.length} 款压测` },
                { value: 'std', label: 'GB / JIS / ASME' },
              ]}
            />
            <Btn
              kind="primary"
              icon="download"
              href={online ? `/api/jobs/${encodeURIComponent(jobId)}/bundle.zip` : undefined}
              disabled={!online}
              title={online ? '由本地 API 打包 deliver/ 全部文件' : '需启动本地 API 服务（start_studio.bat）'}
              download
            >
              一键下载交付包 .zip
            </Btn>
          </div>
        </div>
        <div className="pdf-card">
          {sheet === 'creo' ? <PdfViewer url={`${DELIVER_DIR}ykk_u50_v2-creo12_4.pdf`} /> : null}
          {sheet === 'milp' ? <MilpSheet m={milp} highlight={hl} locate={locate} /> : null}
          {sheet === 'stress' ? <StressGrid focus={stressFocus} /> : null}
          {sheet === 'std' ? (
            <StdSheetView doc={stds.doc} part={stdPart} std={std} onStd={setStd} onPart={setStdPart} src={stdSrc} onSrc={setStdSrc} creo={creo.doc} />
          ) : null}
        </div>
      </div>

      <aside className="inspector">
        {sheet === 'milp' ? <MilpPanel m={milp} highlight={hl} onHighlight={setHl} onLocate={(text) => setLocate({ text, nonce: Date.now() })} /> : null}
        {sheet === 'stress' ? <StressPanel active={stressPick} onPick={pickStress} /> : null}
        {sheet === 'std' ? <StdPanel doc={stds.doc} src={stds.src} part={stdPart} std={std} onStd={setStd} sheetSrc={stdSrc} creo={creo.doc} /> : null}
        <section className="panel">
          <header className="panel-h">
            <h3>交付文件</h3>
            <div className="panel-x">
              {Object.keys(checks).length ? (
                <span className={`mono small ${nOk === rows.length ? 't-ok' : 't-dim'}`}>
                  {nOk} / {rows.length} 一致
                </span>
              ) : null}
              <Btn size="sm" icon="shield" onClick={verifyAll}>
                全部校验
              </Btn>
            </div>
          </header>
          <ul className="files">
            {rows.map((r) => {
              const ext = r.filename.split('.').pop() ?? '';
              const st = checks[r.filename];
              return (
                <li key={r.filename} className="file">
                  <span className={`ftag ftag-${ext}`}>{EXT_TAG[ext] ?? ext.toUpperCase()}</span>
                  <span className="file-m">
                    <span className="file-n mono" title={r.filename}>
                      {r.filename}
                    </span>
                    <span className="file-s">
                      {ROLE_CN[r.role] ?? r.role} · {fmtBytes(r.bytes)} ·{' '}
                      <span className="mono" title={r.sha256 ?? ''}>
                        {r.sha256 ? shortSha(r.sha256) : '—'}
                      </span>
                    </span>
                  </span>
                  <button
                    type="button"
                    className={`icon-btn sm chk ${st ?? ''}`}
                    onClick={() => verify(r)}
                    title={st === 'ok' ? 'SHA-256 与交付清单一致' : st === 'bad' ? 'SHA-256 不一致' : '浏览器内计算 SHA-256 并与交付清单比对'}
                    aria-label="校验"
                  >
                    {st === 'run' ? <span className="spinner" /> : <Icon name={st === 'ok' ? 'check' : st === 'bad' ? 'x' : 'shield'} size={14} />}
                  </button>
                  <a className="icon-btn sm" href={r.href} download={r.filename} title={`下载 ${r.filename}`} aria-label="下载">
                    <Icon name="download" size={14} />
                  </a>
                </li>
              );
            })}
          </ul>
        </section>

        <ReleaseBundleCard />

        <section className="panel">
          <header className="panel-h">
            <h3>后端 API 契约</h3>
            <div className="panel-x">
              {allOk ? <Pill tone="ok">全部 200</Pill> : null}
              <Btn size="sm" icon="play" onClick={runAll} disabled={!online || running}>
                {running ? '测试中…' : '全部测试'}
              </Btn>
            </div>
          </header>
          {!online ? (
            <div className="api-off">
              <Icon name="server" size={16} />
              <div>
                本地 API 未连接。运行 <span className="mono">start_studio.bat</span> 后刷新，端口 <span className="mono">127.0.0.1:8787</span>。
              </div>
            </div>
          ) : null}
          <ul className="eps">
            {[{ method: 'POST', path: '/api/jobs', contract: 'photocad_studio.job/1' }, ...endpoints].map((e) => {
              const k = `${e.method} ${e.path}`;
              const r = results[k];
              return (
                <li key={k} className="ep">
                  <button type="button" className="ep-h" onClick={() => setShown(shown === k ? null : k)} disabled={!r}>
                    <span className={`meth meth-${e.method.toLowerCase()} mono`}>{e.method}</span>
                    <span className="ep-p mono">{e.path.replace(testJob ?? jobId, ':id')}</span>
                    {r ? (
                      <span className={`ep-s mono ${r.status === 200 ? 't-ok' : 't-bad'}`}>
                        {r.status || 'ERR'} · {r.ms.toFixed(0)} ms
                      </span>
                    ) : (
                      <span className="ep-s t-dim mono">—</span>
                    )}
                  </button>
                  <div className="ep-c mono t-dim">{e.contract}</div>
                  {shown === k && r ? <pre className="ep-json">{JSON.stringify(r.json, null, 2)?.slice(0, 2400)}</pre> : null}
                </li>
              );
            })}
            {Object.keys(results)
              .filter((k) => k.includes('/artifacts/') || k.endsWith('bundle.zip'))
              .map((k) => (
                <li key={k} className="ep">
                  <div className="ep-h">
                    <span className="meth meth-get mono">GET</span>
                    <span className="ep-p mono">{k.replace(/^GET /, '').replace(testJob ?? '', ':id')}</span>
                    <span className={`ep-s mono ${results[k].status === 200 ? 't-ok' : 't-bad'}`}>
                      {results[k].status} · {results[k].ms.toFixed(0)} ms
                    </span>
                  </div>
                </li>
              ))}
          </ul>
        </section>
      </aside>
    </div>
  );
}
