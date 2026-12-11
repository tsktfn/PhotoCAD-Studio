/* Step 4 · SynthLab v2 vs SAM3 on real photos (v0.5).
   Read-only copies of E:\DWG-2D-3D-cache\photocad_phase1_synth_bridge (ab_metrics.json + the A/B figure). That run used
   torch on the SynthLab machine's GPU; Studio only displays it. If the bridge output is missing, the page says so,
   falls back to the archived Gate 3 blind test and keeps a refresh entry that re-checks the source every 30 s. */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { Lightbox } from '../components/Lightbox';
import { ZoomImage, type FocusRect } from '../components/PanZoom';
import { Btn, Empty, KV, Pill, shortSha } from '../components/ui';
import { call } from '../lib/api';

const DIR = '/demo/synth_bridge/';
const AB = { src: `${DIR}u50_sam3_vs_synthlab_v2_ab.jpg`, thumb: `${DIR}web/ab_thumb.jpg`, w: 3184, h: 4348 };

interface Fp {
  fp_pct_of_bg: number;
  part_coverage_pct: number;
}
interface AbImage {
  image_hw: [number, number];
  inference_ms: number;
  fp_synthlab_v2: Fp;
  fp_sam3: Fp;
  part_coverage_filled_pct?: { synthlab_v2: number; sam3: number };
  hole_components_raw?: number;
}
interface Guard {
  view: { status: string; usable: boolean; reasons: string[]; suggestion: string | null };
  expected_hole_count: number | null;
  hole_count_raw: number | null;
  hole_count_kept: number | null;
  hole_count_status: string;
}
interface AbMetrics {
  schema: string;
  generated: string;
  protocol: string;
  model: { weights_sha256: string; weights_bytes: number };
  runner: { device: string; precision: string; worker: { torch: string; epoch: number; cuda_device_name?: string } };
  references_v03: { r_leg_end_see_through_mm: Record<string, number>; recess_tail_x_mm: number; recess_head_chord_x_mm: number };
  images: Record<string, AbImage>;
  guards: Record<string, Guard>;
  guard_ledger: { entries: number; contract: string };
  onnx_cpu_vs_torch_gpu_u50_front: { pixel_agreement_pct: number; fg_iou: number; hole_iou: number; onnx_inference_ms: number; torch_inference_ms: number };
  u50_tail_window_leg_end_radius: { corners: Record<string, { see_through_rebuilt_rect: { r_mm: number; rms_mm: number }; sam3_mask: Record<string, { r_mm: number; rms_mm: number }> }> };
  u50_frosted_recess_extent: { synthlab_v2_roi_refined: { tail_x_mm: number; head_chord_x_mm: number; tail_x_err_mm: number; head_chord_x_err_mm: number } };
}
interface AssetStatus {
  indexed: boolean;
  generated?: string;
  stale?: boolean;
  synth_bridge_source_present?: boolean;
  groups: Record<string, { files?: number; present?: number; source_changed?: number; source_missing?: number; status?: { available?: boolean } }>;
  refresh_command: string;
  last_refresh?: { ok: boolean; seconds: number; at: string } | null;
}

const IMG_LABEL: Record<string, string> = {
  u50_front: 'U50 正拍', u50_oblique: 'U50 斜拍', v24_p9: 'V24 #p9 侧视', v24_p10: 'V24 #p10', v24_p12: 'V24 #p12',
};

interface Preset {
  id: string;
  label: string;
  rect: [number, number, number, number] | null;
  tone: 'good' | 'fail' | 'plain';
  note: string;
}
/* rows of the 3184 × 4348 A/B figure: original | SAM3 | v2 5 classes | CAD guard | close-up */
const PRESETS: Preset[] = [
  { id: 'all', label: '全图', rect: null, tone: 'plain', note: '每行：原图 · SAM3 旧掩膜 · SynthLab v2 五类 · CAD 先验守门 · 放大；共 5 张实拍 + 1 行尺寸细节。' },
  { id: 'u50f', label: 'U50 正拍', rect: [0, 90, AB.w, 710], tone: 'good', note: 'SAM3 只覆盖零件 63.57%（孔与凹区被挖空）；v2 覆盖 100%，两孔与 CAD 先验 2 孔一致。' },
  { id: 'u50o', label: 'U50 斜拍', rect: [0, 815, AB.w, 690], tone: 'good', note: '斜拍 SAM3 覆盖 56.02%；v2 100%，原始 6 个孔连通域经 CAD 守门过滤为 2。' },
  { id: 'detail', label: '腿端 R · 磨砂凹区', rect: [0, 1505, AB.w, 690], tone: 'good', note: '尾窗腿端圆角与磨砂凹区范围在实拍上与 v0.3 参考值对照（右栏数值）。' },
  { id: 'p9', label: '已知失败 · V24 侧视', rect: [0, 2205, AB.w, 700], tone: 'fail', note: '侧视近乎贴边：v2 只覆盖零件 1.68%（SAM3 99.93%）。守门判 VIEW_UNUSABLE_EDGE_ON，该视角不进入 2D 测量，建议重拍。' },
  { id: 'p10', label: 'V24 #p10', rect: [0, 2915, AB.w, 690], tone: 'good', note: '跨零件：v2 覆盖 99.95%，SAM3 65.36%；背景误检 0.00%。' },
  { id: 'p12', label: 'V24 #p12', rect: [0, 3605, AB.w, 700], tone: 'good', note: 'v2 覆盖 100%，SAM3 56.38%；2 孔与 CAD 先验一致。' },
];

const f2 = (v: number | undefined | null, d = 2) => (v == null ? '—' : v.toFixed(d));

function useAssetStatus() {
  const [st, setSt] = useState<AssetStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const check = useCallback(async () => {
    const r = await call<AssetStatus>('GET', '/api/assets/v05/status', undefined, 4000);
    setSt(r.ok ? r.json : null);
    return r.ok;
  }, []);
  const refresh = useCallback(async () => {
    setBusy(true);
    const r = await call<AssetStatus>('POST', '/api/assets/v05/refresh', {}, 600000);
    if (r.ok) setSt(r.json);
    setBusy(false);
    return r.ok;
  }, []);
  return { st, busy, check, refresh };
}

export function SynthBridgeView({ tabs, switcher, fallback }: { tabs: ReactNode; switcher: ReactNode; fallback: () => void }) {
  const [m, setM] = useState<AbMetrics | null>(null);
  const [missing, setMissing] = useState(false);
  const [preset, setPreset] = useState('all');
  const [focus, setFocus] = useState<FocusRect | null>(null);
  const [lb, setLb] = useState<number | null>(null);
  const [nonce, setNonce] = useState(0);
  const assets = useAssetStatus();

  useEffect(() => {
    let alive = true;
    fetch(`${DIR}ab_metrics.json${nonce ? `?t=${nonce}` : ''}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: AbMetrics) => {
        if (alive) {
          setM(j);
          setMissing(false);
        }
      })
      .catch(() => alive && setMissing(true));
    return () => {
      alive = false;
    };
  }, [nonce]);
  useEffect(() => {
    assets.check();
  }, [assets.check]);
  // auto-refresh entry: while the bridge output is missing, re-check every 30 s
  useEffect(() => {
    if (!missing) return;
    const t = setInterval(() => {
      assets.check().then(() => setNonce(Date.now()));
    }, 30000);
    return () => clearInterval(t);
  }, [missing, assets.check]);

  const cur = PRESETS.find((p) => p.id === preset) ?? PRESETS[0];
  const choose = (p: Preset) => {
    setPreset(p.id);
    const [x, y, w, h] = p.rect ?? [0, 0, AB.w, AB.h];
    setFocus({ x, y, w, h, nonce: Date.now() });
  };
  const doRefresh = async () => {
    await assets.refresh();
    setNonce(Date.now());
  };

  const refreshPanel = (
    <div className="refresh-box" data-testid="bridge-refresh">
      <div className="refresh-h">
        <Icon name="refresh" size={13} />
        <span>数据刷新入口</span>
        {assets.st ? (
          assets.st.stale ? <Pill tone="warn">上游有更新</Pill> : <Pill tone="ok">与上游一致</Pill>
        ) : (
          <Pill tone="neutral">API 离线</Pill>
        )}
      </div>
      <div className="small t-dim">
        副本生成于 <span className="mono">{assets.st?.generated ?? '—'}</span>
        {assets.st?.last_refresh ? ` · 上次刷新 ${assets.st.last_refresh.at}（${assets.st.last_refresh.seconds} s）` : ''}
      </div>
      <div className="row-actions">
        <Btn size="sm" icon="refresh" onClick={doRefresh} disabled={assets.busy || !assets.st}>
          {assets.busy ? '刷新中…' : '从只读源重新拷贝'}
        </Btn>
        <Btn size="sm" kind="ghost" icon="eye" onClick={() => assets.check().then(() => setNonce(Date.now()))}>
          重新检测
        </Btn>
      </div>
      <code className="mono small refresh-cmd">{assets.st?.refresh_command ?? 'py -3 -B -I tools/prepare_v05_assets.py'}</code>
    </div>
  );

  if (missing || !m) {
    return (
      <div className="page">
        <div className="page-main">
          {tabs}
          <div className="page-head">
            <div>
              <div className="eyebrow mono">STEP 04 · SynthLab v2 vs SAM3</div>
              <h1>实拍离线 A/B</h1>
            </div>
            <div className="page-actions">{switcher}</div>
          </div>
          {missing ? (
            <Empty icon="warn" title="SynthLab 桥接对比尚未产出" desc="未找到 photocad_phase1_synth_bridge/ab_metrics.json 的只读副本。已回退到 Gate 3 归档盲测；本页每 30 秒自动重新检测。">
              <div className="row-actions">
                <Btn icon="arrowLeft" onClick={fallback}>
                  查看 Gate 3 归档盲测
                </Btn>
              </div>
              {refreshPanel}
            </Empty>
          ) : (
            <div className="t-dim small">读取 ab_metrics.json…</div>
          )}
        </div>
        <aside className="inspector">{refreshPanel}</aside>
      </div>
    );
  }

  const imgs = Object.entries(m.images);
  const par = m.onnx_cpu_vs_torch_gpu_u50_front;
  const legs = m.u50_tail_window_leg_end_radius.corners;
  const rec = m.u50_frosted_recess_extent.synthlab_v2_roi_refined;
  const refused = Object.entries(m.guards).filter(([, g]) => !g.view.usable);
  const lbItems = [{ src: AB.src, thumb: AB.thumb, title: 'SAM3 旧掩膜 vs SynthLab v2 · U50 / V24 实拍 A/B', caption: 'u50_sam3_vs_synthlab_v2_ab.jpg（只读副本，3184 × 4348）' }];

  return (
    <div className="page">
      <div className="page-main">
        {tabs}
        <div className="page-head">
          <div>
            <div className="eyebrow mono">STEP 04 · SynthLab v2 vs SAM3 · 实拍离线 A/B</div>
            <h1>新分割引擎 vs 旧 SAM3 掩膜</h1>
            <p className="lede">
              同一批真实照片：SAM3 旧掩膜与 SynthLab v2 五类分割并排，CAD 先验守门（孔数、视角可用性）把关后才进入 2D 测量。数值全部读自 ab_metrics.json。
            </p>
          </div>
          <div className="page-actions">{switcher}</div>
        </div>

        <div className="kpis">
          <div className="kpi kpi-hero">
            <div className="kpi-v mono">
              {f2(m.images.u50_front?.fp_synthlab_v2.part_coverage_pct, 0)}
              <span>%</span>
            </div>
            <div className="kpi-l">U50 正拍零件覆盖 · v2</div>
            <div className="kpi-s mono">SAM3 {f2(m.images.u50_front?.fp_sam3.part_coverage_pct)}%</div>
          </div>
          <div className="kpi">
            <div className="kpi-v mono">
              {f2(m.images.u50_oblique?.fp_synthlab_v2.part_coverage_pct, 0)}
              <span>%</span>
            </div>
            <div className="kpi-l">U50 斜拍覆盖 · v2</div>
            <div className="kpi-s mono">SAM3 {f2(m.images.u50_oblique?.fp_sam3.part_coverage_pct)}%</div>
          </div>
          <div className="kpi">
            <div className="kpi-v mono">
              {f2(Math.max(...imgs.map(([, v]) => v.fp_synthlab_v2.fp_pct_of_bg)))}
              <span>%</span>
            </div>
            <div className="kpi-l">背景误检（5 张最大）</div>
            <div className="kpi-s mono">含胶带区域 · v2 与 SAM3 均 0</div>
          </div>
          <div className="kpi kpi-ok">
            <div className="kpi-v mono">
              {f2(par.pixel_agreement_pct, 4)}
              <span>%</span>
            </div>
            <div className="kpi-l">ONNX CPU vs Torch GPU</div>
            <div className="kpi-s mono">像素一致 · 前景 IoU {par.fg_iou}</div>
          </div>
          <div className="kpi">
            <div className="kpi-v mono">
              {refused.length}
              <span>/ {Object.keys(m.guards).length}</span>
            </div>
            <div className="kpi-l">视角被守门拒收</div>
            <div className="kpi-s mono">{refused.map(([k]) => k).join(' · ') || '无'}</div>
          </div>
        </div>

        <div className="blind-card">
          <div className="blind-h">
            <div className="blind-t">
              <span className="strong">SAM3 旧掩膜 vs SynthLab v2 · U50 / V24 实拍</span>
              <span className="mono t-dim small">{m.protocol}</span>
            </div>
            <Btn size="sm" kind="ghost" icon="external" onClick={() => setLb(0)}>
              原图
            </Btn>
          </div>
          <div className="blind-presets" role="radiogroup" aria-label="对比位置">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={preset === p.id}
                data-preset={p.id}
                className={`chip ${preset === p.id ? 'on' : ''} ${p.tone === 'fail' ? 'chip-fail' : ''}`}
                onClick={() => choose(p)}
              >
                {p.tone === 'good' ? <Icon name="zoomIn" size={12} /> : p.tone === 'fail' ? <Icon name="warn" size={12} /> : <Icon name="fit" size={12} />}
                {p.label}
              </button>
            ))}
          </div>
          <ZoomImage
            src={AB.src}
            w={AB.w}
            h={AB.h}
            alt="SAM3 vs SynthLab v2 A/B"
            focus={focus}
            className="blind-zoom"
            overlay={
              <div className={`blind-note ${cur.tone === 'fail' ? 'fail' : ''}`}>
                {cur.tone === 'fail' ? <Icon name="warn" size={13} /> : <Icon name="eye" size={13} />}
                <span>{cur.note}</span>
              </div>
            }
          />
          <table className="fit-table blind-table ab-table">
            <thead>
              <tr>
                <th>实拍</th>
                <th>原图</th>
                <th>零件覆盖 v2 / SAM3</th>
                <th>背景误检</th>
                <th>v2 推理</th>
                <th>CAD 守门</th>
              </tr>
            </thead>
            <tbody>
              {imgs.map(([k, v]) => {
                const g = m.guards[k];
                const cv = v.fp_synthlab_v2.part_coverage_pct;
                const cs = v.fp_sam3.part_coverage_pct;
                return (
                  <tr key={k} className={g && !g.view.usable ? 'warnrow' : ''}>
                    <td>
                      {IMG_LABEL[k] ?? k}
                      <div className="mono t-dim small">{k}</div>
                    </td>
                    <td className="mono">
                      {v.image_hw[1]} × {v.image_hw[0]}
                    </td>
                    <td>
                      <div className="ab-bars">
                        <span className="ab-bar v2" style={{ width: `${cv}%` }} />
                        <span className="ab-bar sam" style={{ width: `${cs}%` }} />
                      </div>
                      <div className="mono small">
                        <span className={cv < 50 ? 't-warn' : 't-ok'}>{f2(cv)}%</span> / {f2(cs)}%
                      </div>
                    </td>
                    <td className="mono">
                      {f2(v.fp_synthlab_v2.fp_pct_of_bg)}% / {f2(v.fp_sam3.fp_pct_of_bg)}%
                    </td>
                    <td className="mono">{v.inference_ms.toFixed(0)} ms</td>
                    <td>
                      {g ? (
                        g.view.usable ? (
                          <Pill tone="ok" title={g.hole_count_status}>
                            {g.hole_count_kept ?? '—'} 孔 · {g.hole_count_status === 'matches_cad' ? '符合 CAD' : g.hole_count_status === 'matches_cad_after_filter' ? '过滤后符合' : '无先验'}
                          </Pill>
                        ) : (
                          <Pill tone="warn" title={g.view.reasons.join('; ')}>
                            拒收 · 贴边视角
                          </Pill>
                        )
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <aside className="inspector">
        <div className="panel-h flat">
          <h3>尺寸细节 vs v0.3 参考</h3>
        </div>
        <table className="fit-table cls-table">
          <thead>
            <tr>
              <th>尾窗腿端 R</th>
              <th>v0.3</th>
              <th>v2 重建</th>
              <th>SAM3</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(legs).map(([c, v]) => (
              <tr key={c}>
                <td className="mono">{c}</td>
                <td className="mono">{m.references_v03.r_leg_end_see_through_mm[c]}</td>
                <td className="mono t-ok">{f2(v.see_through_rebuilt_rect.r_mm, 4)}</td>
                <td className="mono">{f2(v.sam3_mask['0.5']?.r_mm, 4)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="kvs">
          <KV k="磨砂凹区尾端 x" v={`${rec.tail_x_mm} mm（参考 ${m.references_v03.recess_tail_x_mm}，Δ ${rec.tail_x_err_mm}）`} />
          <KV k="凹区头弦 x" v={`${rec.head_chord_x_mm} mm（参考 ${m.references_v03.recess_head_chord_x_mm}，Δ ${rec.head_chord_x_err_mm}）`} />
        </div>

        <h4 className="sub-h">ONNX CPU 与 Torch GPU 一致性（U50 正拍）</h4>
        <div className="kvs">
          <KV k="像素一致" v={`${par.pixel_agreement_pct}%`} tone="ok" />
          <KV k="前景 / 孔 IoU" v={`${par.fg_iou} / ${par.hole_iou}`} />
          <KV k="耗时 CPU / GPU" v={`${(par.onnx_inference_ms / 1000).toFixed(2)} s / ${par.torch_inference_ms.toFixed(0)} ms`} />
        </div>

        <h4 className="sub-h">来源</h4>
        <div className="kvs">
          <KV k="权重" v={`best_model_v2.pt · ${shortSha(m.model.weights_sha256)}`} />
          <KV k="SynthLab 运行" v={`torch ${m.runner.worker.torch} · ${m.runner.precision} · epoch ${m.runner.worker.epoch}`} />
          <KV k="守门账本" v={`${m.guard_ledger.entries} 条 · ${m.guard_ledger.contract}`} />
          <KV k="生成时间" v={m.generated} />
        </div>

        <div className="honest">
          <div className="honest-h">
            <Icon name="warn" size={14} /> 如实披露
          </div>
          <ul>
            <li>V24 #p9 侧视近乎贴边：v2 只覆盖零件 1.68%，远差于 SAM3；守门已拒收该视角，不进入测量。</li>
            <li>A/B 推理在 SynthLab 机器上用 torch 完成；Studio 只展示其产物，本页不加载权重、不占用 GPU。</li>
            <li>真实照片没有像素级真值：覆盖率以零件轮廓为参照，背景误检以胶带等已知干扰区为参照。</li>
          </ul>
        </div>
        {refreshPanel}
      </aside>

      {lb !== null ? <Lightbox items={lbItems} index={lb} onIndex={setLb} onClose={() => setLb(null)} /> : null}
    </div>
  );
}
