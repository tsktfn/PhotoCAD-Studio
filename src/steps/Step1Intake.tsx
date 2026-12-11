import { useCallback, useRef, useState, type DragEvent } from 'react';
import type { AppCtx } from '../App';
import { Icon } from '../components/Icon';
import { Btn, Panel, Pill, Segmented, Switch } from '../components/ui';
import { DATA, DEMO_PHOTOS, loadJson, type Manifest } from '../lib/data';
import { checkFromArchive, checkFromBrowser, guessRole, makeThumb, measureBlob, type OrientationReceipt } from '../lib/quality';
import type { AntiSlip, JobConfig, PhotoItem, TargetCad, ViewRole } from '../lib/types';

const ROLE_CN: Record<ViewRole, string> = { front: '正视', side: '侧视', oblique: '斜视', back: '背视', unknown: '未标注' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function verdictPill(p: PhotoItem) {
  if (p.status === 'checking' || p.status === 'queued') return <Pill tone="accent">{p.status === 'queued' ? '排队' : '预检中'}</Pill>;
  if (p.status === 'error') return <Pill tone="bad">读取失败</Pill>;
  const v = p.check?.verdict;
  if (v === 'ACCEPT') return <Pill tone="ok" icon="check">通过</Pill>;
  if (v === 'ACCEPT_WITH_WARN') return <Pill tone="warn" icon="warn">通过 · 告警</Pill>;
  return <Pill tone="bad" icon="x">拦截</Pill>;
}

function PhotoCard({ p, onRemove }: { p: PhotoItem; onRemove?: () => void }) {
  const c = p.check;
  const rejected = c?.verdict === 'REJECT';
  return (
    <article className={`pcard ${rejected ? 'is-reject' : ''} ${c?.verdict === 'ACCEPT_WITH_WARN' ? 'is-warn' : ''} ${p.status === 'checking' ? 'is-checking' : ''}`}>
      <div className="pcard-img">
        <img src={p.thumb} alt={p.name} loading="lazy" />
        {p.status === 'checking' ? <div className="scanline" aria-hidden /> : null}
        <div className="pcard-tags">
          <span className="tag">{ROLE_CN[p.role]}</span>
          {c ? <span className="tag mono">{c.widthPx} × {c.heightPx}</span> : null}
        </div>
        {rejected ? (
          <div className="pcard-stamp">
            <Icon name="x" size={14} /> 已踢出下游
          </div>
        ) : null}
        {onRemove ? (
          <button type="button" className="pcard-remove" onClick={onRemove} aria-label="移除">
            <Icon name="close" size={12} />
          </button>
        ) : null}
      </div>
      <div className="pcard-b">
        <div className="pcard-h">
          <span className="pcard-name" title={p.name}>
            {p.name}
          </span>
          {verdictPill(p)}
        </div>
        {c ? (
          <>
            <dl className="metrics">
              {c.metrics.map((m) => (
                <div key={m.key} className={`metric t-${m.tone ?? 'neutral'}`} title={m.hint}>
                  <dt>{m.label}</dt>
                  <dd>
                    <span className="metric-v mono">{m.value}</span>
                    {m.bar != null ? (
                      <span className="mbar">
                        <span className="mbar-fill" style={{ width: `${Math.round(m.bar * 100)}%` }} />
                        {m.tick != null ? <span className="mbar-tick" style={{ left: `${m.tick * 100}%` }} /> : null}
                      </span>
                    ) : null}
                  </dd>
                </div>
              ))}
            </dl>
            {c.rejectReasons.length || c.warnReasons.length || c.notes.length ? (
              <ul className="reasons">
                {c.rejectReasons.map((r) => (
                  <li key={r} className="t-bad">
                    <Icon name="x" size={12} />
                    {r}
                  </li>
                ))}
                {c.warnReasons.map((r) => (
                  <li key={r} className="t-warn">
                    <Icon name="warn" size={12} />
                    {r}
                  </li>
                ))}
                {c.notes.map((r) => (
                  <li key={r} className="t-dim">
                    <Icon name="dot" size={12} />
                    {r}
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="pcard-foot mono">
              <span>{c.source === 'archive' ? '来源 intake_gate_report.json' : '来源 浏览器快检'}</span>
              {p.browserLap != null && c.source === 'archive' ? <span title="浏览器端对原图复算的 Laplacian 方差（1024 px）">浏览器复算 lap {p.browserLap.toFixed(1)}</span> : null}
            </div>
          </>
        ) : (
          <div className="pcard-wait">{p.status === 'error' ? p.error : '读取 EXIF · 计算清晰度与曝光…'}</div>
        )}
      </div>
    </article>
  );
}

function AntiSlipSwatch({ kind }: { kind: AntiSlip }) {
  return <span className={`swatch sw-${kind}`} aria-hidden />;
}

export function Step1Intake({
  ctx, photos, setPhotos, config, setConfig, onStart,
}: {
  ctx: AppCtx;
  photos: PhotoItem[];
  setPhotos: React.Dispatch<React.SetStateAction<PhotoItem[]>>;
  config: JobConfig;
  setConfig: React.Dispatch<React.SetStateAction<JobConfig>>;
  onStart: () => void;
}) {
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const update = useCallback((id: string, patch: Partial<PhotoItem>) => setPhotos((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p))), [setPhotos]);

  const loadDemo = useCallback(async () => {
    setLoading(true);
    try {
      const [intake, manifest] = await Promise.all([loadJson<any>(DATA.intake), loadJson<Manifest>(DATA.manifest)]);
      const byFile = new Map<string, any>(intake.metrics.photos.map((p: any) => [p.file, p]));
      const orient = new Map<string, OrientationReceipt>();
      for (const e of manifest.clamps_and_overrides.events) {
        if (e.stage !== 'input_orientation') continue;
        const vid = e.feature_id.replace('photo_orientation:', '');
        const b = e.before as any, a = e.after as any;
        orient.set(vid, { exif: b.exif_orientation, before: b.board_x_angle_deg, after: a.post_check.board_x_angle_deg, turns: a.quarter_turns_ccw, consistent: !!a.post_check.consistent });
      }
      const items: PhotoItem[] = DEMO_PHOTOS.map((d) => ({
        id: d.id,
        name: d.name,
        src: `/demo/photos_web/${d.id}.jpg`,
        thumb: `/demo/photos_web/${d.id}_thumb.jpg`,
        original: `/demo/photos/${d.id}.jpg`,
        role: d.role,
        origin: 'demo',
        status: 'queued',
        check: null,
      }));
      setPhotos((ps) => [...ps.filter((p) => p.origin !== 'demo'), ...items]);
      // browser re-check of the originals runs in the background
      for (const it of items) {
        fetch(it.original!)
          .then((r) => r.blob())
          .then(measureBlob)
          .then((m) => update(it.id, { browserLap: m.lap }))
          .catch(() => undefined);
      }
      for (const it of items) {
        update(it.id, { status: 'checking' });
        await sleep(520);
        const rec = byFile.get(it.name);
        if (!rec) {
          update(it.id, { status: 'error', error: '归档预检报告中没有此文件' });
          continue;
        }
        update(it.id, { status: 'done', check: checkFromArchive(rec, orient.get(it.id)) });
      }
    } finally {
      setLoading(false);
    }
  }, [setPhotos, update]);

  const addFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files).filter((f) => /^image\/(jpeg|png|webp)$/.test(f.type) || /\.(jpe?g|png|webp)$/i.test(f.name));
      const items: PhotoItem[] = list.map((f, i) => ({
        id: `up-${Date.now().toString(36)}-${i}`,
        name: f.name,
        src: URL.createObjectURL(f),
        thumb: '',
        role: guessRole(f.name),
        origin: 'upload',
        status: 'queued',
        check: null,
      }));
      setPhotos((ps) => [...ps, ...items]);
      for (let i = 0; i < list.length; i++) {
        const f = list[i];
        const it = items[i];
        update(it.id, { status: 'checking' });
        try {
          const [thumb, m] = await Promise.all([makeThumb(f), measureBlob(f)]);
          update(it.id, { thumb, status: 'done', check: checkFromBrowser(m), browserLap: m.lap });
        } catch (e) {
          update(it.id, { status: 'error', thumb: it.src, error: `无法解码：${e instanceof Error ? e.message : String(e)}` });
        }
      }
    },
    [setPhotos, update],
  );

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
  };

  const done = photos.filter((p) => p.status === 'done' && p.check);
  const nAccept = done.filter((p) => p.check!.verdict === 'ACCEPT').length;
  const nWarn = done.filter((p) => p.check!.verdict === 'ACCEPT_WITH_WARN').length;
  const nReject = done.filter((p) => p.check!.verdict === 'REJECT').length;
  const busy = photos.some((p) => p.status === 'checking' || p.status === 'queued');
  const usable = done.filter((p) => p.check!.verdict !== 'REJECT');
  const hasFront = usable.some((p) => p.role === 'front');
  const canStart = !busy && usable.length >= 2 && hasFront;
  const hasBack = usable.some((p) => p.role === 'back');
  const onlyUploads = photos.length > 0 && photos.every((p) => p.origin === 'upload');

  return (
    <div className="page">
      <div className="page-main" onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }} onDrop={onDrop}>
        <div className="page-head">
          <div>
            <div className="eyebrow mono">STEP 01</div>
            <h1>多视角照片导入与拍摄预检</h1>
            <p className="lede">正视、侧视、斜视各一张，零件平放在 ChArUco 标定板上。不合格的照片在进入测量前被拦截，并记录原因与复拍要求。</p>
          </div>
          <div className="page-actions">
            <Btn kind={photos.length ? 'default' : 'primary'} icon="layers" onClick={loadDemo} disabled={loading}>
              {loading ? '载入中…' : '载入真实样件 U50 演示包'}
            </Btn>
            <Btn icon="upload" onClick={() => fileRef.current?.click()}>
              添加照片
            </Btn>
            {photos.length ? <Btn kind="ghost" icon="trash" onClick={() => setPhotos([])} disabled={busy} title="清空" /> : null}
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        {photos.length === 0 ? (
          <button type="button" className={`dropzone ${dragging ? 'over' : ''}`} onClick={() => fileRef.current?.click()}>
            <span className="dz-icon">
              <Icon name="upload" size={22} />
            </span>
            <span className="dz-t">拖拽照片到此处，或点击选择文件</span>
            <span className="dz-d">JPG / PNG · 建议长边 ≥ 3000 px · 浏览器端即时读取 EXIF、计算清晰度与高光过曝</span>
            <span className="dz-grid" aria-hidden>
              {['正视', '侧视', '斜视 20–45°', '背视（可选）'].map((t) => (
                <span key={t}>{t}</span>
              ))}
            </span>
          </button>
        ) : (
          <>
            <div className="summary-bar">
              <div className="sb-item">
                <span className="sb-v mono">{photos.length}</span>
                <span className="sb-l">输入</span>
              </div>
              <div className="sb-item t-ok">
                <span className="sb-v mono">{nAccept}</span>
                <span className="sb-l">通过</span>
              </div>
              <div className="sb-item t-warn">
                <span className="sb-v mono">{nWarn}</span>
                <span className="sb-l">通过 · 告警</span>
              </div>
              <div className="sb-item t-bad">
                <span className="sb-v mono">{nReject}</span>
                <span className="sb-l">拦截</span>
              </div>
              <div className="sb-msg">
                {busy ? (
                  <span>预检进行中…</span>
                ) : nReject ? (
                  <span>
                    <Icon name="shield" size={14} /> 被拦截的照片不进入下游：T0 / Stage 1 泄漏 0 张
                  </span>
                ) : (
                  <span>
                    <Icon name="check" size={14} /> 全部照片可进入测量
                  </span>
                )}
                {!busy && done.length && !hasBack ? <span className="t-dim">· 无背视照片：背面浮雕为下游盲区（INFO）</span> : null}
              </div>
            </div>
            <div className={`pgrid ${dragging ? 'over' : ''}`}>
              {photos.map((p) => (
                <PhotoCard key={p.id} p={p} onRemove={p.origin === 'upload' ? () => setPhotos((ps) => ps.filter((x) => x.id !== p.id)) : undefined} />
              ))}
            </div>
          </>
        )}
      </div>

      <aside className="inspector">
        <Panel title="工程配置">
          <div className="cfg">
            <Switch id="sw-lr" label="左右对称" desc="以 X = 0 中面镜像约束特征图（实测面积差 0.11%）" checked={config.mirrorLR} onChange={(v) => setConfig((c) => ({ ...c, mirrorLR: v }))} />
            <Switch id="sw-fb" label="正反对称" desc="以分型中面 z = 1.125 mm 镜像正反面特征" checked={config.mirrorFB} onChange={(v) => setConfig((c) => ({ ...c, mirrorFB: v }))} />
            <div className="cfg-field">
              <div className="cfg-label">防滑工艺</div>
              <Segmented<AntiSlip>
                ariaLabel="防滑工艺"
                value={config.antiSlip}
                onChange={(v) => setConfig((c) => ({ ...c, antiSlip: v }))}
                options={[
                  { value: 'edm', label: <><AntiSlipSwatch kind="edm" />EDM 蚀纹</> },
                  { value: 'knurl', label: <><AntiSlipSwatch kind="knurl" />网格滚花</> },
                  { value: 'dots', label: <><AntiSlipSwatch kind="dots" />点阵</> },
                ]}
              />
              <div className="cfg-hint">防滑凹区 8.39 – 12.46 mm · 深 0.291 mm · 侧壁拔模 35°</div>
            </div>
            <div className="cfg-field">
              <div className="cfg-label">目标 CAD</div>
              <Segmented<TargetCad>
                ariaLabel="目标 CAD"
                value={config.targetCad}
                onChange={(v) => setConfig((c) => ({ ...c, targetCad: v }))}
                options={[
                  { value: 'creo_12_4', label: 'Creo 12.4' },
                  { value: 'solidworks', label: 'SolidWorks' },
                ]}
              />
              <div className="cfg-hint">
                {config.targetCad === 'creo_12_4' ? '输出 .prt / .drw / .stp / A4 承认图 PDF' : 'cad_solidworks 积木：输出 .sldprt / .slddrw / .stp（本演示回放 Creo 归档）'}
              </div>
            </div>
          </div>
        </Panel>

        <Panel title="拍摄规范">
          <ul className="sop">
            <li><span className="mono">01</span>零件平放在 ChArUco 板中央，相机倾斜而非垫高零件（板倾角 ≥ 5°）</li>
            <li><span className="mono">02</span>微距 f/8 – f/11，标定板清晰度 lap ≥ 80</li>
            <li><span className="mono">03</span>漫射光，零件区高光过曝 ≤ 10%</li>
            <li><span className="mono">04</span>建议补一张背面照片，闭合背面浮雕盲区</li>
          </ul>
        </Panel>

        <div className="inspector-cta">
          {onlyUploads ? <div className="cta-note">流水线回放使用 U50 v0.3 归档证据；上传照片仅演示预检。</div> : null}
          {!canStart && done.length && !busy ? (
            <div className="cta-note t-warn">{!hasFront ? '需要至少 1 张通过的正视照片' : '至少需要 2 张通过预检的照片'}</div>
          ) : null}
          <Btn kind="primary" size="lg" iconRight="arrowRight" onClick={onStart} disabled={!canStart}>
            提交建模任务
          </Btn>
          <div className="cta-sub">
            {ctx.apiOnline ? 'POST /api/jobs → 本地 API 记录任务与审计账本' : '本地 API 未连接：任务在浏览器内按同一调度回放'}
          </div>
        </div>
      </aside>
    </div>
  );
}
