/* Workflow 04 · 金属表面 AOI 缺陷质检 (v0.5).
   Live: POST /api/aoi/inspect runs SynthLab metal_aoi_defect (ONNX) on the CPU of this machine (never a GPU).
   Offline: results the same model produced earlier (tools/precompute_aoi.py), labelled 预计算. Nothing is synthesised. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppCtx } from '../App';
import { CompareSlider } from '../components/CompareSlider';
import { Icon } from '../components/Icon';
import { Lightbox } from '../components/Lightbox';
import { Btn, KV, Pill, Segmented, shortSha, fmtBytes } from '../components/ui';
import { loadJson } from '../lib/data';
import {
  DEFECTS, DEFECT_META, inspectSample, inspectUpload, loadBatch, loadMasks, loadModels, loadSamples, readAsDataUrl, renderOverlay,
  type AoiBatch, type AoiModels, type AoiResult, type AoiSample, type AoiSummary, type AoiVersion, type Defect, type MaskCache,
} from '../lib/aoi';

const MAX_UPLOAD = 16 * 1024 * 1024;
/** the v0.5.0 batch (v1.0, same presets, same CPU engine) kept for the v1.0 → v1.1 comparison; byte copy of the old index */
const BATCH_V10 = '/demo/aoi/precomputed_v1.0/index.json';
const HARD_CN: Record<string, string> = {
  'fingers (skin+glove)': '手指 / 手套',
  'zipper chain (tape+teeth)': '拉链布带 + 链牙',
  'fabric sheet': '布料',
  'adhesive tape': '胶带',
  'all distractors': '全部背景干扰物',
  'engraving + laser mark': '刻字 + 激光标记',
  frosted: '磨砂 / 喷砂区',
  'all good-surface features': '全部良品表面特征',
};
const FIRST_SAMPLE = 'syn_multi_10';
const ARCHIVE = [
  { src: '/demo/aoi/archive_v11/aoi_v1_1_gate3_real_compare.jpg', thumb: '/demo/aoi/archive_v11/web/gate3_real_compare_thumb.jpg', title: 'v1.0 → v1.1 · 真实照去误报对比', caption: 'aoi_v1_1_gate3_real_compare.jpg（只读副本）· 5 张无缺陷实拍：≥ 25 px 误报连通域 64 → 17' },
  { src: '/demo/aoi/archive_v11/aoi_v1_1_hardneg_compare.jpg', thumb: '/demo/aoi/archive_v11/web/hardneg_compare_thumb.jpg', title: 'v1.1 难负样本对比（手指 / 布带 / 拉链牙 / 刻字）', caption: 'aoi_v1_1_hardneg_compare.jpg（只读副本）· 合成验证集' },
  { src: '/demo/aoi/archive_v11/aoi_v1_1_training_curves.png', thumb: '/demo/aoi/archive_v11/web/curves_thumb.jpg', title: 'v1.1 微调训练曲线', caption: 'aoi_v1_1_training_curves.png（只读副本）· 12 epoch，best 10' },
  { src: '/demo/aoi/archive/aoi_defect_showcase.jpg', thumb: '/demo/aoi/archive/web/showcase_thumb.jpg', title: 'SynthLab · 4 类缺陷合成验证集展示', caption: 'aoi_defect_showcase.jpg（只读副本）· 合成图 + 真值 + 预测' },
  { src: '/demo/aoi/archive/aoi_gate3_real_blind.jpg', thumb: '/demo/aoi/archive/web/gate3_thumb.jpg', title: 'SynthLab Gate 3 · 真实照片定性盲测', caption: 'aoi_gate3_real_blind.jpg（只读副本）· 无像素级真值' },
  { src: '/demo/aoi/archive/aoi_training_curves.png', thumb: '/demo/aoi/archive/web/curves_thumb.jpg', title: '训练曲线', caption: 'aoi_training_curves.png（只读副本）' },
];

interface Run {
  key: string;
  label: string;
  verdict: 'pass' | 'review';
  defect: number | null;
  ms: number;
  mode: AoiResult['mode'];
  gt: 'pass' | 'review' | null;
}

const pct = (v: number | null | undefined, d = 2) => (v == null ? '—' : `${(v * 100).toFixed(d)}%`);
const num = (v: number | null | undefined, d = 4) => (v == null ? '—' : v.toFixed(d));

function shaState(v: AoiVersion): { tone: 'ok' | 'warn' | 'bad' | 'neutral'; text: string; sha: string | null } {
  const w = v.weights.find((x) => x.format === 'onnx');
  if (!w) return { tone: 'neutral', text: v.state === 'incomplete' ? '训练中 · 尚无权重' : '无 ONNX', sha: null };
  switch (w.state) {
    case 'verified':
      return { tone: 'ok', text: 'SHA-256 已校验', sha: w.sha256 };
    case 'pending':
      return { tone: 'warn', text: 'SHA-256 校验中…', sha: w.sha256_expected ?? null };
    case 'sha256_mismatch':
      return { tone: 'bad', text: 'SHA-256 不符 · 拒绝加载', sha: w.sha256 };
    case 'size_mismatch':
      return { tone: 'bad', text: '字节数不符 · 拒绝加载', sha: null };
    case 'missing':
      return { tone: 'bad', text: '权重文件缺失', sha: w.sha256_expected ?? null };
    default:
      return { tone: 'neutral', text: '未在本机校验（API 离线）', sha: w.sha256_expected ?? null };
  }
}

function ModelCard({ v, active, supersededBy }: { v: AoiVersion; active: boolean; supersededBy?: string | null }) {
  const s = v.summary;
  const st = shaState(v);
  const g3 = s?.gate3_real?.components_ge25px;
  return (
    <div className={`aoi-model ${active ? 'on' : ''}`} data-version={v.version}>
      <div className="aoi-model-h">
        <span className="aoi-model-v mono">{v.version}</span>
        <Pill tone={v.status === 'accepted' ? 'ok' : 'neutral'}>{v.status ?? v.state}</Pill>
        {active ? <Pill tone="accent" icon="check">当前推理</Pill> : null}
      </div>
      {s ? (
        <div className="aoi-model-m">
          <div>
            <span className="mono">{num(s.mIoU_defect4)}</span>
            <small>mIoU · 4 类缺陷</small>
          </div>
          <div>
            <span className="mono">{pct(s.good_part_fpr['@25px'], 1)}</span>
            <small>良品误报 @25 px</small>
          </div>
          <div>
            <span className="mono">{pct(s.defect_image_recall, 1)}</span>
            <small>缺陷图召回</small>
          </div>
        </div>
      ) : (
        <div className="small t-dim">{v.reason ?? '—'}</div>
      )}
      {g3 ? (
        <div className="aoi-model-g3" data-testid="aoi-v11-gate3" title="SynthLab Gate 3：5 张无缺陷真实拉片照片，≥ 25 px 的缺陷连通域即误报（只量误报，不量召回）">
          <span>实拍误报连通域</span>
          <span className="mono">
            {g3['v1.0']} → <b>{g3['v1.1']}</b>
          </span>
          {g3.reduction_pct != null ? <Pill tone="ok">−{g3.reduction_pct.toFixed(0)}%</Pill> : null}
        </div>
      ) : supersededBy ? (
        <div className="aoi-model-g3 dim">
          <span>已由 {supersededBy} 取代 · 仍保留注册，可回滚</span>
        </div>
      ) : null}
      <div className={`aoi-model-sha t-${st.tone}`}>
        <Icon name={st.tone === 'ok' ? 'shield' : st.tone === 'bad' ? 'x' : 'lock'} size={12} />
        <span>{st.text}</span>
        {st.sha ? <span className="mono t-dim">{shortSha(st.sha)}</span> : null}
      </div>
    </div>
  );
}

export function AoiInspectPage({ ctx }: { ctx: AppCtx }) {
  const [models, setModels] = useState<AoiModels | null>(null);
  const [samples, setSamples] = useState<AoiSample[]>([]);
  const [batch, setBatch] = useState<AoiBatch | null>(null);
  const [batchV10, setBatchV10] = useState<AoiBatch | null>(null);
  const [sel, setSel] = useState<string>(FIRST_SAMPLE);
  const [upload, setUpload] = useState<{ url: string; name: string; bytes: number } | null>(null);
  const [mode, setMode] = useState<'live' | 'precomputed'>('live');
  const [res, setRes] = useState<AoiResult | null>(null);
  const [busy, setBusy] = useState<{ t0: number; what: string } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [on, setOn] = useState<Record<Defect, boolean>>({ scratch: true, dent_pit: true, burr_chip: true, stain_blister: true });
  const [view, setView] = useState<'mask' | 'heat'>('mask');
  const [pos, setPos] = useState(0.5);
  const [overlay, setOverlay] = useState<string | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [lb, setLb] = useState<number | null>(null);
  const masks = useRef<MaskCache | null>(null);
  const req = useRef(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const apiOnline = ctx.apiOnline === true;

  useEffect(() => {
    loadSamples().then(setSamples).catch(() => setSamples([]));
    loadBatch().then(setBatch).catch(() => setBatch(null));
    loadJson<AoiBatch>(BATCH_V10).then(setBatchV10).catch(() => setBatchV10(null));
  }, []);
  useEffect(() => {
    if (ctx.apiOnline == null) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = () =>
      loadModels().then((m) => {
        if (!alive) return;
        setModels(m);
        if (m.hash_pending.length) timer = setTimeout(poll, 3000); // SHA-256 of the 363 MB ONNX is computed in the background
      });
    poll();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [ctx.apiOnline]);
  useEffect(() => {
    if (ctx.apiOnline === false) setMode('precomputed');
  }, [ctx.apiOnline]);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setElapsed(performance.now() - busy.t0), 100);
    return () => clearInterval(t);
  }, [busy]);

  const sample = samples.find((s) => s.id === sel) ?? null;
  const baseSrc = upload ? upload.url : sample?.image ?? null;

  const finish = useCallback((id: number, out: { result: AoiResult | null; error?: string }, label: string) => {
    if (id !== req.current) return; // a newer request superseded this one
    setBusy(null);
    if (!out.result) {
      setErr(out.error ?? '推理失败');
      return;
    }
    const r = out.result;
    setRes(r);
    setErr(null);
    setRuns((rs) =>
      [
        {
          key: `${r.created}-${id}`,
          label,
          verdict: r.verdict.state,
          defect: r.defect_pct_of_part,
          ms: r.mode === 'live_cpu' ? r.timing_ms.total : r.timing_ms.inference,
          mode: r.mode,
          gt: r.ground_truth?.gt_verdict ?? null,
        },
        ...rs,
      ].slice(0, 12),
    );
  }, []);

  const runSample = useCallback(
    async (id: string, m: 'live' | 'precomputed') => {
      const rid = ++req.current;
      setUpload(null);
      setSel(id);
      setRes(null);
      setOverlay(null);
      setErr(null);
      setBusy({ t0: performance.now(), what: m === 'live' && apiOnline ? 'CPU ONNX 推理' : '读取预计算结果' });
      const s = samples.find((x) => x.id === id);
      const out = await inspectSample(id, m, apiOnline);
      finish(rid, out, s?.label ?? id);
    },
    [apiOnline, samples, finish],
  );

  // first run once samples and the API state are known
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !samples.length || ctx.apiOnline == null) return;
    started.current = true;
    runSample(FIRST_SAMPLE, ctx.apiOnline ? 'live' : 'precomputed');
  }, [samples, ctx.apiOnline, runSample]);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > MAX_UPLOAD) {
      setErr(`文件 ${fmtBytes(f.size)} 超过 16 MB 上限`);
      return;
    }
    const url = await readAsDataUrl(f);
    const rid = ++req.current;
    setUpload({ url, name: f.name, bytes: f.size });
    setRes(null);
    setOverlay(null);
    setErr(null);
    setBusy({ t0: performance.now(), what: 'CPU ONNX 推理（上传图）' });
    const out = await inspectUpload(url, f.name);
    finish(rid, out, `上传 · ${f.name}`);
  };

  // overlay: decode masks once per result, re-composite on toggle
  useEffect(() => {
    if (!res || !baseSrc) return;
    let alive = true;
    (async () => {
      const key = `${res.created}|${res.source.sample_id ?? res.source.name}`;
      if (!masks.current || masks.current.key !== key) masks.current = await loadMasks(baseSrc, res);
      if (alive && masks.current) setOverlay(renderOverlay(masks.current, res, on, view));
    })().catch((e) => alive && setErr(`叠加图生成失败：${e instanceof Error ? e.message : e}`));
    return () => {
      alive = false;
    };
  }, [res, baseSrc, on, view]);

  const active = models?.versions.find((v) => v.version === models.active_version) ?? models?.versions[models.versions.length - 1];
  const summary = useMemo(() => {
    const syn = batch?.samples.filter((s) => s.gt_verdict) ?? [];
    return {
      n: batch?.samples.length ?? 0,
      pass: batch?.samples.filter((s) => s.verdict === 'pass').length ?? 0,
      review: batch?.samples.filter((s) => s.verdict === 'review').length ?? 0,
      agree: syn.filter((s) => s.gt_verdict === s.verdict).length,
      syn: syn.length,
    };
  }, [batch]);
  const hasV11 = models?.versions.some((v) => v.version === 'v1.1');
  const aspect = res ? res.image.processed_width / res.image.processed_height : 1;
  const sec = (elapsed / 1000).toFixed(1);

  return (
    <div className="page">
      <div className="page-main aoi-main">
        <div className="page-head">
          <div>
            <div className="eyebrow mono">工作流 04 · 金属表面 AOI 缺陷质检</div>
            <h1>4 类表面缺陷 · 本机 CPU 推理</h1>
            <p className="lede">
              SynthLab metal_aoi_defect 语义分割模型：划痕、凹坑 / 针孔、毛刺 / 崩边、污渍 / 起泡。推理在本机 CPU 上用 ONNX Runtime 完成，不占用 GPU；API 离线时只展示同一模型事先跑出的结果，并明确标注。
            </p>
          </div>
          <div className="page-actions">
            <Segmented<'live' | 'precomputed'>
              ariaLabel="推理方式"
              value={mode}
              onChange={(m) => {
                setMode(m);
                if (!upload) runSample(sel, m);
              }}
              options={[
                { value: 'live', label: apiOnline ? '实时 CPU 推理' : '实时推理（需 API）', title: apiOnline ? 'POST /api/aoi/inspect · CPUExecutionProvider' : '本地 API 离线' },
                { value: 'precomputed', label: '预计算结果' },
              ]}
            />
            <Btn kind="primary" icon="play" onClick={() => (upload ? onFile(undefined) : runSample(sel, mode))} disabled={!!busy || !!upload}>
              重新检测
            </Btn>
          </div>
        </div>

        <div className="aoi-models" aria-label="模型注册表">
          {models ? (
            models.versions.map((v) => (
              <ModelCard
                key={v.version}
                v={v}
                active={v.version === models.active_version}
                supersededBy={models.versions.find((o) => o.version !== v.version && (o.summary?.supersedes ?? '').startsWith(v.version))?.version ?? null}
              />
            ))
          ) : (
            <div className="aoi-model t-dim small">读取模型注册表…</div>
          )}
          {models && !hasV11 ? (
            <div className="aoi-model ghost">
              <div className="aoi-model-h">
                <span className="aoi-model-v mono">v1.1</span>
                <Pill tone="neutral">未注册</Pill>
              </div>
              <div className="small t-dim">注册表中尚无 v1.1。出现后自动纳入：latest_accepted 优先，否则取 SHA-256 校验通过的最新版本；不完整或校验不符的版本不会被加载。</div>
            </div>
          ) : null}
          <div className="aoi-model engine">
            <div className="aoi-model-h">
              <Icon name="server" size={14} />
              <span className="strong">推理引擎</span>
              {models?.engine.available ? <Pill tone="ok">CPU 就绪</Pill> : <Pill tone="warn">{apiOnline ? '不可用' : 'API 离线'}</Pill>}
            </div>
            <div className="kvs compact">
              <KV k="运行时" v={models?.engine.onnxruntime ? `onnxruntime ${models.engine.onnxruntime}` : '—'} />
              <KV k="Provider" v={(models?.engine.providers ?? ['CPUExecutionProvider']).join(', ')} />
              <KV k="线程" v={models?.engine.threads || '—'} />
            </div>
          </div>
        </div>

        <div className="aoi-samples" role="radiogroup" aria-label="检测样本">
          {samples.map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={!upload && sel === s.id}
              className={`aoi-sample ${!upload && sel === s.id ? 'on' : ''}`}
              onClick={() => runSample(s.id, mode)}
              disabled={!!busy && sel === s.id && !upload}
              data-sample={s.id}
              title={s.source}
            >
              <img src={s.image} alt="" loading="lazy" />
              <span className="aoi-sample-l">{s.label}</span>
              <span className={`aoi-sample-k ${s.kind === 'real_photo' ? 'real' : ''}`}>{s.kind === 'real_photo' ? '实拍 · 无真值' : s.is_good ? '合成 · 良品' : '合成 · 有真值'}</span>
            </button>
          ))}
          <button type="button" className={`aoi-sample upload ${upload ? 'on' : ''}`} onClick={() => fileRef.current?.click()} disabled={!apiOnline} title={apiOnline ? 'PNG / JPEG / WebP / BMP ≤ 16 MB' : '上传检测需要本地 API'}>
            <Icon name="upload" size={20} />
            <span className="aoi-sample-l">{upload ? upload.name : '上传图片检测'}</span>
            <span className="aoi-sample-k">{apiOnline ? '≤ 16 MB · 仅本机' : '需本地 API'}</span>
          </button>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/bmp" hidden onChange={(e) => onFile(e.target.files?.[0] ?? undefined)} />
        </div>

        <div className="cmp-card aoi-stage">
          <div className="aoi-tools">
            <div className="aoi-toggles" role="group" aria-label="缺陷图层">
              {DEFECTS.map((d) => (
                <button
                  key={d}
                  type="button"
                  className={`aoi-tog ${on[d] ? 'on' : ''}`}
                  aria-pressed={on[d]}
                  data-class={d}
                  onClick={() => setOn((o) => ({ ...o, [d]: !o[d] }))}
                  style={{ ['--c' as string]: DEFECT_META[d].color }}
                >
                  <i />
                  {DEFECT_META[d].cn}
                  <span className="mono">{res ? `${res.components_by_class[d] ?? 0} 处 · ${num(res.defect_pct_by_class_of_part[d], 3)}%` : '—'}</span>
                </button>
              ))}
            </div>
            <Segmented<'mask' | 'heat'>
              size="sm"
              ariaLabel="显示方式"
              value={view}
              onChange={setView}
              options={[
                { value: 'mask', label: '缺陷掩膜' },
                { value: 'heat', label: '概率热力' },
              ]}
            />
          </div>
          <div className="aoi-view">
            {res && overlay && baseSrc ? (
              <CompareSlider before={{ src: baseSrc, label: '原图' }} after={{ src: overlay, label: view === 'mask' ? '缺陷掩膜叠加' : '概率热力叠加' }} pos={pos} onPos={setPos} loupe aspect={aspect} />
            ) : (
              <div className="aoi-wait">
                {baseSrc ? <img src={baseSrc} alt="" /> : null}
                <div className="aoi-wait-c">
                  {busy ? (
                    <>
                      <span className="spin" />
                      <span>
                        {busy.what} · <span className="mono">{sec} s</span>
                      </span>
                      <span className="small t-dim">CPU 单帧 1024² 约 6–9 s</span>
                    </>
                  ) : err ? (
                    <>
                      <Icon name="warn" size={18} />
                      <span>{err}</span>
                    </>
                  ) : (
                    <span>生成叠加图…</span>
                  )}
                </div>
              </div>
            )}
          </div>
          <div className="cmp-note">
            <span>
              {res ? (
                <>
                  {res.mode === 'live_cpu' ? <Pill tone="ok" icon="server">实时 CPU 推理</Pill> : <Pill tone="warn" icon="lock">预计算（离线）· {res.created}</Pill>}{' '}
                  <span className="mono">
                    {res.image.width} × {res.image.height} → {res.image.processed_width} × {res.image.processed_height} · {res.model.version} · {shortSha(res.model.onnx_sha256)}
                  </span>
                </>
              ) : (
                '—'
              )}
            </span>
            <span className="t-dim">拖动分割线左右对比 · 悬停放大 ×4</span>
          </div>
          {err && res ? <div className="aoi-err small">{err}</div> : null}
        </div>

        {res && res.components.length ? (
          <table className="fit-table aoi-comps">
            <thead>
              <tr>
                <th>#</th>
                <th>类别</th>
                <th>面积</th>
                <th>位置（bbox, px）</th>
                <th>平均置信</th>
              </tr>
            </thead>
            <tbody>
              {res.components.slice(0, 12).map((c, i) => (
                <tr key={i}>
                  <td className="mono">{i + 1}</td>
                  <td>
                    <span className="cls-sw" style={{ background: DEFECT_META[c.class].color }} />
                    {DEFECT_META[c.class].cn}
                  </td>
                  <td className="mono">{c.area_px} px</td>
                  <td className="mono">[{c.bbox.join(', ')}]</td>
                  <td className="mono">{c.mean_prob.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </div>

      <aside className="inspector">
        <div className={`aoi-verdict ${res ? res.verdict.state : 'none'}`} data-testid="aoi-verdict">
          <div className="aoi-verdict-h">
            <span className="aoi-verdict-s">{res ? (res.verdict.state === 'pass' ? 'PASS · 放行' : 'REVIEW · 复检') : busy ? '检测中…' : '—'}</span>
            {res?.ground_truth ? (
              <Pill tone={res.ground_truth.gt_verdict === res.verdict.state ? 'ok' : 'bad'}>{res.ground_truth.gt_verdict === res.verdict.state ? '与真值一致' : '与真值不一致'}</Pill>
            ) : res ? (
              <Pill tone="neutral">无真值</Pill>
            ) : null}
          </div>
          <div className="aoi-verdict-m">
            <div>
              <span className="mono">{res?.defect_pct_of_part != null ? res.defect_pct_of_part.toFixed(3) : '—'}</span>
              <small>缺陷面积 % · 占零件</small>
            </div>
            <div>
              <span className="mono">{res ? res.components_total : '—'}</span>
              <small>缺陷连通域 ≥ {res?.verdict.min_component_px ?? 25} px</small>
            </div>
            <div>
              <span className="mono">{res ? (res.timing_ms.total / 1000).toFixed(2) : '—'}</span>
              <small>{res?.mode === 'precomputed' ? '原推理总耗时 s' : '总耗时 s'}</small>
            </div>
          </div>
          <div className="small t-dim">{res ? `判定规则：任一缺陷连通域 ≥ ${res.verdict.min_component_px} px → 复检，否则放行（与模型卡良品误报率的统计口径一致）。` : ''}</div>
        </div>

        <div className="panel-h flat">
          <h3>产线判定汇总</h3>
          {batch ? <span className="mono t-dim small">{batch.model.version} · {batch.created.slice(0, 16).replace('T', ' ')}</span> : null}
        </div>
        <div className="aoi-line">
          <div className="aoi-line-k">
            <div>
              <span className="mono">{summary.n}</span>
              <small>批次件数</small>
            </div>
            <div className="ok">
              <span className="mono">{summary.pass}</span>
              <small>放行</small>
            </div>
            <div className="warn">
              <span className="mono">{summary.review}</span>
              <small>复检</small>
            </div>
            <div>
              <span className="mono">
                {summary.agree}/{summary.syn}
              </span>
              <small title="合成样本的判定与真值判定一致">真值一致</small>
            </div>
          </div>
          <table className="fit-table aoi-batch">
            <tbody>
              {(batch?.samples ?? []).map((b) => {
                const s = samples.find((x) => x.id === b.id);
                return (
                  <tr key={b.id} className={!upload && sel === b.id ? 'sel' : ''} onClick={() => runSample(b.id, mode)}>
                    <td>
                      <span className={`dot ${b.verdict}`} />
                      {s?.label ?? b.id}
                    </td>
                    <td className="mono">{b.defect_pct_of_part != null ? `${b.defect_pct_of_part.toFixed(2)}%` : '—'}</td>
                    <td className={`mono aoi-gt ${b.gt_verdict ? (b.gt_verdict === b.verdict ? 't-ok' : 't-bad') : 't-dim'}`} title={b.gt_verdict ? `真值判定 ${b.gt_verdict}` : '实拍照片没有像素级真值'}>
                      {b.gt_verdict ? (b.gt_verdict === b.verdict ? '✓ GT' : '✗ GT') : '实拍'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="small t-dim">批次结果由 tools/precompute_aoi.py 用同一 ONNX 模型在本机 CPU 跑出（{batch ? `${batch.seconds} s` : '—'}）；本会话实时检测 {runs.length} 次。</div>
          {runs.length ? (
            <ul className="aoi-runs">
              {runs.slice(0, 5).map((r) => (
                <li key={r.key}>
                  <span className={`dot ${r.verdict}`} />
                  <span className="aoi-runs-l">{r.label}</span>
                  <span className="mono">{r.defect != null ? `${r.defect.toFixed(2)}%` : '—'}</span>
                  <span className="mono t-dim">{r.mode === 'live_cpu' ? `${(r.ms / 1000).toFixed(1)} s` : '预计算'}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        {res ? (
          <>
            <h4 className="sub-h">耗时拆分{res.mode === 'precomputed' ? '（原推理）' : ''}</h4>
            <div className="aoi-timing">
              {(['decode', 'preprocess', 'inference', 'postprocess'] as const).map((k) => (
                <div key={k} className="aoi-timing-r">
                  <span>{{ decode: '解码', preprocess: '预处理', inference: 'ONNX 前向', postprocess: '后处理 / 连通域' }[k]}</span>
                  <span className="aoi-timing-b">
                    <i style={{ width: `${(res.timing_ms[k] / res.timing_ms.total) * 100}%` }} />
                  </span>
                  <span className="mono">{res.timing_ms[k].toFixed(0)} ms</span>
                </div>
              ))}
              <div className="small t-dim mono">
                {res.engine.runtime} · {res.engine.providers.join(', ')} · {res.engine.threads} 线程
              </div>
            </div>
          </>
        ) : null}

        {res?.ground_truth ? (
          <>
            <h4 className="sub-h">与合成真值对比</h4>
            <table className="fit-table cls-table">
              <thead>
                <tr>
                  <th>类别</th>
                  <th>IoU</th>
                  <th>真值 / 预测 px</th>
                </tr>
              </thead>
              <tbody>
                {DEFECTS.filter((d) => res.ground_truth!.per_class[d]).map((d) => {
                  const g = res.ground_truth!.per_class[d];
                  return (
                    <tr key={d}>
                      <td>
                        <span className="cls-sw" style={{ background: DEFECT_META[d].color }} />
                        {DEFECT_META[d].cn}
                      </td>
                      <td className="mono">{g.iou != null ? g.iou.toFixed(3) : '—'}</td>
                      <td className="mono">
                        {g.gt_px} / {g.pred_px}
                      </td>
                    </tr>
                  );
                })}
                <tr className="sep">
                  <td>任一缺陷</td>
                  <td className="mono">{res.ground_truth.defect_any.iou != null ? res.ground_truth.defect_any.iou.toFixed(3) : 'n/a'}</td>
                  <td className="mono">
                    {res.ground_truth.defect_any.gt_px} / {res.ground_truth.defect_any.pred_px}
                  </td>
                </tr>
              </tbody>
            </table>
            {res.ground_truth.defect_any.note ? <div className="small t-dim">两者都没有缺陷像素：IoU 无定义，判定一致。</div> : null}
          </>
        ) : null}

        {active?.summary ? <ModelCardDetail version={active.version} s={active.summary} /> : null}
        {active?.summary?.gate3_real ? <V11Compare s={active.summary} batch={batch} batchV10={batchV10} samples={samples} onOpen={() => setLb(0)} /> : null}

        <h4 className="sub-h">SynthLab 归档图</h4>
        <div className="thumbs aoi-thumbs">
          {ARCHIVE.map((a, i) => (
            <button key={a.src} type="button" className="thumb" onClick={() => setLb(i)}>
              <img src={a.thumb} alt={a.title} />
              <span>{a.title}</span>
            </button>
          ))}
        </div>

        <div className="honest">
          <div className="honest-h">
            <Icon name="warn" size={14} /> 如实披露
          </div>
          <ul>
            <li>
              模型只用合成图训练（真实图 0、人工标注 0），状态 {active?.status ?? 'candidate'}
              {models && !models.latest_accepted ? '：注册表没有 latest_accepted，按“SHA-256 校验通过的最新版本”自动选用' : ''}；指标来自合成验证集。
            </li>
            {active?.summary?.layout === 'v1.1' ? (
              <>
                <li>Gate 3 实拍是无缺陷拉片：64 → 17 只说明误报减少，不代表召回。v1.1 的实例召回与 v1.0 持平（v1.1 验证集 {num(active.summary.v11?.v11_val['instance_recall_mean@20'], 3)}）——它减少误报，不会找到更多缺陷；Studio 复跑中 syn_multi_10 的缺陷 IoU 反而下降，已在上表列出。</li>
                <li>仍未解决：失焦的拉链头 / 链牙近景仍会触发毛刺 / 污渍（V24 实拍仍判复检），磨砂 / 喷砂区仍是最弱的良品特征，只能定性参考。</li>
              </>
            ) : (
              <li>实拍照片没有像素级真值：手指、布带、拉链牙等训练中没有的物体会被大面积判为缺陷（V24 实拍复检即属此类），只能定性参考。</li>
            )}
            <li>本机 CPU 单帧 1024² 约 4.5–9 s；模型卡中的 {active?.summary?.latency_gpu_ms.bf16_1024 ?? 42.31} ms 是 SynthLab 在 GPU 上测得，Studio 不使用 GPU。</li>
            <li>输入统一缩放到长边 1024 后推理；模型卡建议像素尺度 {typeof active?.summary?.pixel_scale === 'string' ? active.summary.pixel_scale.split(' ')[0] + ' mm/px' : '≤ 0.07 mm/px'}，更粗的分辨率会漏掉小缺陷。</li>
          </ul>
        </div>
      </aside>

      {lb !== null ? <Lightbox items={ARCHIVE} index={lb} onIndex={setLb} onClose={() => setLb(null)} /> : null}
    </div>
  );
}

function ModelCardDetail({ version, s }: { version: string; s: AoiSummary }) {
  const old = s.compare_v10;
  return (
    <>
      <h4 className="sub-h">
        模型卡 · {version}（合成验证集{old ? ' · 与 v1.0 同口径' : ''}）
      </h4>
      {old ? (
        <table className="fit-table cls-table" data-testid="aoi-v11-iou">
          <thead>
            <tr>
              <th>类别</th>
              <th>{version} IoU</th>
              <th>v1.0 IoU（同集）</th>
              <th>Δ</th>
            </tr>
          </thead>
          <tbody>
            {DEFECTS.map((d) => {
              const a = s.per_class_iou[d];
              const b = old.v1_val.per_class_iou[d];
              const dd = a != null && b != null ? a - b : null;
              return (
                <tr key={d}>
                  <td>
                    <span className="cls-sw" style={{ background: DEFECT_META[d].color }} />
                    {DEFECT_META[d].cn}
                  </td>
                  <td className="mono">{num(a)}</td>
                  <td className="mono t-dim">{num(b)}</td>
                  <td className={`mono ${dd == null ? '' : dd >= 0 ? 't-ok' : 't-warn'}`}>{dd == null ? '—' : `${dd >= 0 ? '+' : ''}${dd.toFixed(3)}`}</td>
                </tr>
              );
            })}
            <tr className="sep">
              <td>mIoU · 4 类</td>
              <td className="mono">{num(s.mIoU_defect4)}</td>
              <td className="mono t-dim">{num(old.v1_val.mIoU_defect4)}</td>
              <td className="mono">{s.mIoU_defect4 != null && old.v1_val.mIoU_defect4 != null ? (s.mIoU_defect4 - old.v1_val.mIoU_defect4).toFixed(4) : '—'}</td>
            </tr>
          </tbody>
        </table>
      ) : (
        <table className="fit-table cls-table">
          <thead>
            <tr>
              <th>类别</th>
              <th>IoU</th>
              <th>实例召回 @20</th>
            </tr>
          </thead>
          <tbody>
            {DEFECTS.map((d) => (
              <tr key={d}>
                <td>
                  <span className="cls-sw" style={{ background: DEFECT_META[d].color }} />
                  {DEFECT_META[d].cn}
                </td>
                <td className="mono">{num(s.per_class_iou[d])}</td>
                <td className="mono">{num(s['instance_recall_per_class@20']?.[d], 3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="kvs">
        <KV k="训练 / 验证 / 良品验证" v={`${s.training.train} / ${s.training.val} / ${s.training.val_good_eval_only}`} />
        {s.training.init ? <KV k="初始化" v={`v1.0 权重微调 · ${s.training.epochs} epoch（best ${s.training.best_epoch}）`} mono={false} /> : null}
        <KV k="真实图 · 人工标注" v={`${s.training.real_images_used} · ${s.training.manual_annotations}`} />
        <KV
          k={old ? '原良品集误报 @8 / 25 / 64 px' : '良品误报 @8 / 25 / 64 px'}
          v={
            old
              ? `${pct(s.good_part_fpr['@8px'], 0)} / ${pct(s.good_part_fpr['@25px'], 0)} / ${pct(s.good_part_fpr['@64px'], 0)}（v1.0 ${pct(old.v1_val_good_fpr['@8px'], 0)} / ${pct(old.v1_val_good_fpr['@25px'], 0)} / ${pct(old.v1_val_good_fpr['@64px'], 0)}）`
              : `${pct(s.good_part_fpr['@8px'], 0)} / ${pct(s.good_part_fpr['@25px'], 0)} / ${pct(s.good_part_fpr['@64px'], 0)}`
          }
        />
        <KV k="缺陷图召回" v={old ? `${pct(s.defect_image_recall, 1)}（v1.0 ${pct(old.v1_val.defect_image_recall, 1)}）` : pct(s.defect_image_recall, 1)} />
        <KV k="GPU 延迟（SynthLab 实测）" v={`bf16 ${s.latency_gpu_ms.bf16_1024 ?? '—'} ms`} />
      </div>
    </>
  );
}

/** v1.0 → v1.1: what the hard-negative fine-tune changed, from the v1.1 card plus Studio's own CPU re-run of the presets. */
function V11Compare({ s, batch, batchV10, samples, onOpen }: { s: AoiSummary; batch: AoiBatch | null; batchV10: AoiBatch | null; samples: AoiSample[]; onOpen: () => void }) {
  const g3 = s.gate3_real!;
  const hn = s.v11?.hard_negatives ?? {};
  const fprNew = s.v11?.v11_val_good_fpr['@25px'];
  const fprOld = s.compare_v10?.v11_val_good_fpr['@25px'];
  const rerun = useMemo(() => {
    if (!batch || !batchV10 || batchV10.model.version === batch.model.version) return null;
    const old = new Map(batchV10.samples.map((x) => [x.id, x]));
    const rows = batch.samples.map((n) => ({ n, o: old.get(n.id) ?? null }));
    const real = rows.filter((r) => !r.n.gt_verdict);
    return {
      rows,
      realOld: real.reduce((a, r) => a + (r.o?.components ?? 0), 0),
      realNew: real.reduce((a, r) => a + r.n.components, 0),
      agreeOld: rows.filter((r) => r.o?.gt_verdict && r.o.gt_verdict === r.o.verdict).length,
      agreeNew: rows.filter((r) => r.n.gt_verdict && r.n.gt_verdict === r.n.verdict).length,
      syn: rows.filter((r) => r.n.gt_verdict).length,
    };
  }, [batch, batchV10]);
  const label = (id: string) => samples.find((x) => x.id === id)?.label ?? id;
  return (
    <section className="aoi-v11" data-testid="aoi-v11-compare">
      <h4 className="sub-h">
        v1.0 → {batch?.model.version ?? 'v1.1'} · 去误报
        <button type="button" className="chip" onClick={onOpen}>
          <Icon name="zoomIn" size={12} /> 对比大图
        </button>
      </h4>
      <div className="aoi-v11-k">
        <div className="ok">
          <span className="mono">
            {g3.components_ge25px['v1.0']}→{g3.components_ge25px['v1.1']}
          </span>
          <small>实拍误报连通域 · −{g3.components_ge25px.reduction_pct?.toFixed(0)}%</small>
        </div>
        <div className="ok">
          <span className="mono">
            {pct(fprOld, 0)}→{pct(fprNew, 0)}
          </span>
          <small>新难负样本良品误报 @25 px</small>
        </div>
        <div>
          <span className="mono">
            {pct(s.compare_v10?.v1_val_good_fpr['@25px'], 0)}→{pct(s.good_part_fpr['@25px'], 0)}
          </span>
          <small>原良品集误报 @25 px</small>
        </div>
      </div>
      <table className="fit-table cls-table aoi-v11-t">
        <thead>
          <tr>
            <th>Gate 3 实拍（无缺陷）</th>
            <th>连通域</th>
            <th>缺陷像素 %</th>
          </tr>
        </thead>
        <tbody>
          {g3.per_photo.map((p) => (
            <tr key={p.label}>
              <td>{p.label}</td>
              <td className="mono">
                {p['v1.0'].defect_components_ge25px} → <b>{p['v1.1'].defect_components_ge25px}</b>
              </td>
              <td className="mono">
                {p['v1.0'].defect_px_pct_of_image.toFixed(2)} → {p['v1.1'].defect_px_pct_of_image.toFixed(2)}
              </td>
            </tr>
          ))}
          <tr className="sep">
            <td>合计 / 平均</td>
            <td className="mono">
              {g3.totals['v1.0'].defect_components_ge25px_total} → <b>{g3.totals['v1.1'].defect_components_ge25px_total}</b>
            </td>
            <td className="mono">
              {g3.totals['v1.0'].mean_defect_px_pct_of_image.toFixed(2)} → {g3.totals['v1.1'].mean_defect_px_pct_of_image.toFixed(2)}
            </td>
          </tr>
        </tbody>
      </table>
      <table className="fit-table cls-table aoi-v11-t">
        <thead>
          <tr>
            <th>难负样本（良品图误报 · ≥ 25 px）</th>
            <th>v1.0</th>
            <th>v1.1</th>
          </tr>
        </thead>
        <tbody>
          {Object.keys(HARD_CN)
            .filter((k) => hn[k]?.val_good['v1.1'])
            .map((k) => {
              const o = hn[k].val_good['v1.0'];
              const n = hn[k].val_good['v1.1'];
              return (
                <tr key={k}>
                  <td>
                    {HARD_CN[k]} <span className="t-dim mono small">· {n?.images} 张</span>
                  </td>
                  <td className="mono t-dim">{pct(o?.image_false_alarm_rate, 0)}</td>
                  <td className={`mono ${(n?.image_false_alarm_rate ?? 1) === 0 ? 't-ok' : ''}`}>{pct(n?.image_false_alarm_rate, 0)}</td>
                </tr>
              );
            })}
        </tbody>
      </table>
      {rerun ? (
        <>
          <h4 className="sub-h">Studio 本机复跑 · 同 10 个预设（CPU ONNX）</h4>
          <table className="fit-table cls-table aoi-v11-t" data-testid="aoi-v11-rerun">
            <thead>
              <tr>
                <th>样本</th>
                <th>连通域</th>
                <th>缺陷 IoU / 判定</th>
              </tr>
            </thead>
            <tbody>
              {rerun.rows.map(({ n, o }) => (
                <tr key={n.id}>
                  <td className="aoi-v11-l" title={label(n.id)}>
                    <span className={`dot ${n.verdict}`} />
                    {label(n.id)}
                  </td>
                  <td className="mono">
                    {o?.components ?? '—'} → <b>{n.components}</b>
                  </td>
                  <td className={`mono ${n.gt_verdict && o?.defect_iou != null && n.defect_iou != null && n.defect_iou < o.defect_iou - 0.05 ? 't-warn' : ''}`}>
                    {n.gt_verdict ? (n.defect_iou != null ? `${o?.defect_iou?.toFixed(3) ?? '—'} → ${n.defect_iou.toFixed(3)}` : n.verdict === n.gt_verdict ? '放行 ✓ GT' : '✗ GT') : '实拍 · 无真值'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="small t-dim">
            3 张实拍预设误报连通域 {rerun.realOld} → {rerun.realNew}；合成样本判定与真值一致 v1.0 {rerun.agreeOld}/{rerun.syn} · v1.1 {rerun.agreeNew}/{rerun.syn}。v1.0 数字取自 v0.5.0 的批次（同一引擎、同一样本），实拍预设是网页缩放副本，与 SynthLab Gate 3 原图口径不同。
          </div>
        </>
      ) : null}
    </section>
  );
}
