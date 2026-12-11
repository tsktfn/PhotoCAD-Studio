/* Step 4 · AI 视觉分割引擎（零标注合成数据）.
   Shows archived SynthLab Gate 2 / Gate 3 outputs (read-only copies in public/demo/synthlab). Studio never loads the
   weights and never touches a GPU: every number below is read from gate2_val_metrics.json / gate3_blind_stats.json. */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { Lightbox } from '../components/Lightbox';
import { ZoomImage, type FocusRect } from '../components/PanZoom';
import { Pill, Segmented } from '../components/ui';
import { loadJson } from '../lib/data';
import { SynthBridgeView } from './SynthBridgeView';

const DIR = '/demo/synthlab/';

interface ClassMetrics {
  mIoU_all5: number;
  mIoU_fg4: number;
  per_class_iou: Record<string, number>;
  boundary_f1_mean_fg4: number;
  per_class_boundary_f1: Record<string, number>;
  pixel_acc: number;
}
interface Gate2 {
  model: string;
  license: string;
  params_millions: number;
  train_samples: number;
  val_samples: number;
  val_hard_samples: number;
  hard_subset_rule: string;
  best_epoch: number;
  total_epochs: number;
  train_duration_min: number;
  gpu0_peak_vram_mib: number;
  inference_latency_1024: { bf16_1024_ms: number; fp32_1024_ms: number };
  val_all_metrics: ClassMetrics;
  val_hard_metrics: ClassMetrics;
  final_val_loss: number;
}
interface BlindShot {
  label: string;
  filename: string;
  orig_shape: string;
  infer_ms: number;
  class_pct: Record<string, number>;
}
interface Gate3 {
  checkpoint_epoch: number;
  u50: BlindShot[];
  v24: BlindShot[];
}

export const SEG_CLASSES = [
  { key: 'background', id: 0, cn: '背景', color: '#8a8f96' },
  { key: 'metal_body', id: 1, cn: '金属本体（含孔壁）', color: '#3d86f5' },
  { key: 'see_through_hole', id: 2, cn: '透光孔（红线轮廓）', color: '#2fd66a' },
  { key: 'rail_bevel_slope', id: 3, cn: '侧棱过渡斜坡', color: '#f59a23' },
  { key: 'frosted_recess', id: 4, cn: '磨砂 / EDM 凹区', color: '#e040e0' },
] as const;

type Part = 'u50' | 'v24';
type View = Part | 'ab';
interface Preset {
  id: string;
  label: string;
  rect: [number, number, number, number] | null;
  tone: 'good' | 'fail' | 'plain';
  note: string;
}
/* rectangles are in pixels of the archived Gate 3 panels (U50 1952 × 1670, V24 1952 × 2440) */
const BLIND: Record<Part, { src: string; thumb: string; w: number; h: number; title: string; sub: string; presets: Preset[] }> = {
  u50: {
    src: `${DIR}gate3_u50_blind_test.jpg`,
    thumb: `${DIR}web/u50_thumb.jpg`,
    w: 1952,
    h: 1670,
    title: 'U50 真实实拍 · 零样本盲测',
    sub: '正拍 2336 × 3504 · 斜拍 4096 × 3072 · 左原图 / 中 5 类叠加 / 右 4× 特写',
    presets: [
      { id: 'all', label: '全图', rect: null, tone: 'plain', note: '两行：正拍、斜拍；每行左为原图、中为 5 类预测叠加（红线 = 透光孔轮廓）、右为 4× 特写。' },
      { id: 'f-hole', label: '正拍 · 剥离孔壁暗影', rect: [930, 490, 250, 245], tone: 'good', note: '孔内的孔壁暗影被判为金属本体（蓝），只有真正透光的区域落入透光孔（绿 + 红线）。' },
      { id: 'f-logo', label: '正拍 · 逐字抠出 U50', rect: [985, 352, 150, 112], tone: 'good', note: '压字凹区按字形逐笔划分为磨砂 / EDM 凹区（品红），字符笔画保持本体。' },
      { id: 'o-hole', label: '斜拍 · 剥离孔壁暗影', rect: [1100, 1158, 232, 226], tone: 'good', note: '30° 左右斜拍下，可见孔壁不再被误吞进透光孔。' },
      { id: 'o-logo', label: '斜拍 · 逐字抠出 U50', rect: [975, 1185, 160, 140], tone: 'good', note: '斜拍透视下字形仍逐字分开。' },
      { id: 'tape', label: '已知误判 · 透明胶带边', rect: [840, 1095, 500, 90], tone: 'fail', note: '固定用透明胶带的边缘被判为侧棱斜坡（橙）/ 本体（蓝）：合成数据里没有胶带。' },
    ],
  },
  v24: {
    src: `${DIR}gate3_v24_blind_test.jpg`,
    thumb: `${DIR}web/v24_thumb.jpg`,
    w: 1952,
    h: 2440,
    title: 'V24（YKK 裤链拉片）跨零件 · 零样本盲测',
    sub: '训练只见过 U50 合成图 · 3 张跨件实拍 1500 × 2000 / 2000 × 1500 · 零微调',
    presets: [
      { id: 'all', label: '全图', rect: null, tone: 'plain', note: '三行跨件实拍；权重冻结，未见过 V24 的任何图像。' },
      { id: 'p10-logo', label: '#1 逐字抠出 YKK', rect: [968, 404, 148, 144], tone: 'good', note: '换零件、换背景后，YKK 压字仍逐字落入磨砂凹区。' },
      { id: 'p12-logo', label: '#2 逐字抠出 YKK', rect: [1084, 1108, 172, 178], tone: 'good', note: '平拍角度下字形与孔分离清楚。' },
      { id: 'p10-bg', label: '已知误判 · 布料背景泄漏', rect: [1050, 560, 430, 270], tone: 'fail', note: '白色布料与木纹背景有成片的本体类泄漏（蓝）。' },
      { id: 'p9-hole', label: '已知漏检 · #3 尾端小孔', rect: [760, 1800, 300, 300], tone: 'fail', note: '侧视极端角度下尾端小孔整片漏检（透光孔 0.00%）。' },
    ],
  },
};

const pct = (v: number) => `${(v * 100).toFixed(2)}`;

export function SynthLabView({ tabs }: { tabs: ReactNode }) {
  const [g2, setG2] = useState<Gate2 | null>(null);
  const [g3, setG3] = useState<Gate3 | null>(null);
  const [part, setPart] = useState<View>('u50');
  const [preset, setPreset] = useState('all');
  const [focus, setFocus] = useState<FocusRect | null>(null);
  const [lb, setLb] = useState<number | null>(null);
  const [subset, setSubset] = useState<'all' | 'hard'>('all');

  useEffect(() => {
    loadJson<Gate2>(`${DIR}gate2_val_metrics.json`).then(setG2);
    loadJson<Gate3>(`${DIR}gate3_blind_stats.json`).then(setG3);
  }, []);

  const B = BLIND[part === 'ab' ? 'u50' : part];
  const cur = B.presets.find((p) => p.id === preset) ?? B.presets[0];
  const choose = (p: Preset) => {
    setPreset(p.id);
    const [x, y, w, h] = p.rect ?? [0, 0, B.w, B.h];
    setFocus({ x, y, w, h, nonce: Date.now() });
  };
  const switchPart = (p: View) => {
    setPart(p);
    setPreset('all');
    setFocus(null);
  };

  const m = subset === 'all' ? g2?.val_all_metrics : g2?.val_hard_metrics;
  const shots = g3 ? (part === 'v24' ? g3.v24 : g3.u50) : [];
  const tileMs = useMemo(() => {
    const all = g3 ? [...g3.u50, ...g3.v24].map((s) => s.infer_ms) : [];
    const warm = all.filter((x) => x < 1000);
    return { lo: Math.min(...warm), hi: Math.max(...warm), first: Math.max(...all) };
  }, [g3]);
  const lbItems = [
    { src: `${DIR}training_curves.png`, thumb: `${DIR}web/training_curves_thumb.jpg`, title: 'Gate 2 训练曲线', caption: `best epoch ${g2?.best_epoch ?? '—'} / ${g2?.total_epochs ?? '—'} · 合成验证集` },
    { src: BLIND.u50.src, thumb: BLIND.u50.thumb, title: BLIND.u50.title, caption: 'gate3_u50_blind_test.jpg（只读副本）' },
    { src: BLIND.v24.src, thumb: BLIND.v24.thumb, title: BLIND.v24.title, caption: 'gate3_v24_blind_test.jpg（只读副本）' },
  ];

  const switcher = (
    <Segmented<View>
      ariaLabel="盲测零件"
      value={part}
      onChange={switchPart}
      options={[
        { value: 'u50', label: 'U50 正 / 斜拍' },
        { value: 'v24', label: 'V24 跨零件' },
        { value: 'ab', label: 'v2 vs SAM3 实测' },
      ]}
    />
  );
  if (part === 'ab') return <SynthBridgeView tabs={tabs} switcher={switcher} fallback={() => switchPart('u50')} />;

  return (
    <div className="page">
      <div className="page-main">
        {tabs}
        <div className="page-head">
          <div>
            <div className="eyebrow mono">STEP 04 · AI 视觉分割引擎</div>
            <h1>零标注合成数据 · 5 类细节分割</h1>
            <p className="lede">
              用物理光追合成图训练，0 张真实照片参与训练、0 个人工标注；下方为冻结权重在真实照片上的零样本盲测。真实照片没有像素级真值，盲测为定性展示。
            </p>
          </div>
          <div className="page-actions">{switcher}</div>
        </div>

        <div className="kpis">
          <div className="kpi kpi-hero">
            <div className="kpi-v mono">0</div>
            <div className="kpi-l">张真图训练</div>
            <div className="kpi-s">零人工标注 · 零微调</div>
          </div>
          <div className="kpi">
            <div className="kpi-v mono">{g2 ? (g2.train_samples + g2.val_samples).toLocaleString() : '—'}</div>
            <div className="kpi-l">张物理光追合成图</div>
            <div className="kpi-s mono">{g2 ? `训练 ${g2.train_samples} · 验证 ${g2.val_samples}` : '…'}</div>
          </div>
          <div className="kpi">
            <div className="kpi-v mono kpi-v-sm">DINOv2-ViT-B/14</div>
            <div className="kpi-l">骨干 + 高分辨率细节 FPN</div>
            <div className="kpi-s mono">{g2 ? `${g2.params_millions} M 参数 · Apache-2.0` : '…'}</div>
          </div>
          <div className="kpi">
            <div className="kpi-v mono">
              {g2 ? g2.inference_latency_1024.bf16_1024_ms.toFixed(1) : '—'}
              <span>ms</span>
            </div>
            <div className="kpi-l">单帧推理</div>
            <div className="kpi-s mono">1024² · bf16 · SynthLab 实测</div>
          </div>
          <div className="kpi kpi-ok">
            <div className="kpi-v mono">{g2 ? g2.val_all_metrics.mIoU_all5.toFixed(4) : '—'}</div>
            <div className="kpi-l">mIoU（5 类）</div>
            <div className="kpi-s mono">合成验证集 · 困难子集 {g2 ? g2.val_hard_metrics.mIoU_all5.toFixed(3) : '—'}</div>
          </div>
        </div>

        <div className="blind-card">
          <div className="blind-h">
            <div className="blind-t">
              <span className="strong">{B.title}</span>
              <span className="mono t-dim small">{B.sub}</span>
            </div>
            <div className="seg-legend">
              {SEG_CLASSES.map((c) => (
                <span key={c.key}>
                  <i style={{ background: c.color }} />
                  {c.id} {c.cn}
                </span>
              ))}
            </div>
          </div>
          <div className="blind-presets" role="radiogroup" aria-label="检查位置">
            {B.presets.map((p) => (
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
            key={B.src}
            src={B.src}
            w={B.w}
            h={B.h}
            alt={B.title}
            focus={focus}
            className="blind-zoom"
            overlay={
              <div className={`blind-note ${cur.tone === 'fail' ? 'fail' : ''}`}>
                {cur.tone === 'fail' ? <Icon name="warn" size={13} /> : <Icon name="eye" size={13} />}
                <span>{cur.note}</span>
              </div>
            }
          />
          <table className="fit-table blind-table">
            <thead>
              <tr>
                <th>实拍</th>
                <th>原图</th>
                <th>整图推理</th>
                <th>预测像素占比（本体 / 透光孔 / 斜坡 / 磨砂）</th>
              </tr>
            </thead>
            <tbody>
              {shots.map((s) => (
                <tr key={s.filename}>
                  <td>
                    {s.label}
                    <div className="mono t-dim small">{s.filename}</div>
                  </td>
                  <td className="mono">{s.orig_shape.replace('x', ' × ')}</td>
                  <td className="mono">{s.infer_ms.toFixed(0)} ms</td>
                  <td>
                    <div className="cls-bar" aria-hidden>
                      {SEG_CLASSES.slice(1).map((c) => (
                        <span key={c.key} style={{ flexGrow: s.class_pct[String(c.id)] ?? 0, background: c.color }} />
                      ))}
                    </div>
                    <div className="cls-nums mono">
                      {SEG_CLASSES.slice(1).map((c) => (
                        <span key={c.key} className={(s.class_pct[String(c.id)] ?? 0) === 0 ? 't-warn' : ''}>
                          {(s.class_pct[String(c.id)] ?? 0).toFixed(2)}%
                        </span>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <aside className="inspector">
        <div className="panel-h flat">
          <h3>合成验证集指标</h3>
          <Segmented<'all' | 'hard'>
            size="sm"
            ariaLabel="验证子集"
            value={subset}
            onChange={setSubset}
            options={[
              { value: 'all', label: `全部 ${g2?.val_samples ?? ''}` },
              { value: 'hard', label: `困难 ${g2?.val_hard_samples ?? ''}` },
            ]}
          />
        </div>
        {m ? (
          <>
            <div className="stat-grid">
              <div className="stat t-ok">
                <div className="stat-l">mIoU · 5 类</div>
                <div className="stat-v mono">{m.mIoU_all5.toFixed(4)}</div>
              </div>
              <div className="stat">
                <div className="stat-l">mIoU · 前景 4 类</div>
                <div className="stat-v mono">{m.mIoU_fg4.toFixed(4)}</div>
              </div>
              <div className="stat">
                <div className="stat-l">边界 F1 · 前景均值</div>
                <div className="stat-v mono">{m.boundary_f1_mean_fg4.toFixed(4)}</div>
              </div>
              <div className="stat">
                <div className="stat-l">像素准确率</div>
                <div className="stat-v mono">{pct(m.pixel_acc)}<span className="stat-u">%</span></div>
              </div>
            </div>
            <table className="fit-table cls-table">
              <thead>
                <tr>
                  <th>类别</th>
                  <th>IoU</th>
                  <th>边界 F1</th>
                </tr>
              </thead>
              <tbody>
                {SEG_CLASSES.map((c) => {
                  const iou = m.per_class_iou[c.key];
                  const bf = m.per_class_boundary_f1[c.key];
                  return (
                    <tr key={c.key}>
                      <td>
                        <span className="cls-sw" style={{ background: c.color }} />
                        {c.cn}
                      </td>
                      <td className="mono">
                        <span className="iou-bar">
                          <span style={{ width: `${Math.max(0, (iou - 0.9) / 0.1) * 100}%` }} />
                        </span>
                        {iou.toFixed(4)}
                      </td>
                      <td className="mono">{bf != null ? bf.toFixed(4) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="mono t-dim small">IoU 条形刻度 0.90 – 1.00 · 困难子集规则：{g2?.hard_subset_rule}</div>
          </>
        ) : (
          <div className="t-dim small">读取 gate2_val_metrics.json…</div>
        )}

        <button type="button" className="thumb curves" onClick={() => setLb(0)}>
          <img src={`${DIR}web/training_curves_thumb.jpg`} alt="训练曲线" />
          <span>
            训练曲线 · best epoch {g2?.best_epoch ?? '—'} / {g2?.total_epochs ?? '—'} · val loss {g2?.final_val_loss ?? '—'}
          </span>
        </button>

        <h4 className="sub-h">训练与推理（SynthLab 归档）</h4>
        <div className="kvs">
          <div className="kv">
            <span className="kv-k">模型</span>
            <span className="kv-v mono small">{g2?.model ?? '…'}</span>
          </div>
          <div className="kv">
            <span className="kv-k">许可</span>
            <span className="kv-v small">{g2?.license ?? '…'}</span>
          </div>
          <div className="kv">
            <span className="kv-k">合成渲染</span>
            <span className="kv-v small">Mitsuba 3 物理光追 · 1024² · 128 spp</span>
          </div>
          <div className="kv">
            <span className="kv-k">训练时长</span>
            <span className="kv-v mono">{g2 ? `${g2.train_duration_min} min · ${g2.total_epochs} epoch` : '…'}</span>
          </div>
          <div className="kv">
            <span className="kv-k">单帧推理 1024²</span>
            <span className="kv-v mono">{g2 ? `bf16 ${g2.inference_latency_1024.bf16_1024_ms} ms · fp32 ${g2.inference_latency_1024.fp32_1024_ms} ms` : '…'}</span>
          </div>
          <div className="kv">
            <span className="kv-k">整图分块推理</span>
            <span className="kv-v mono">{g3 ? `${tileMs.lo.toFixed(0)}–${tileMs.hi.toFixed(0)} ms · 首帧 ${(tileMs.first / 1000).toFixed(2)} s` : '…'}</span>
          </div>
          <div className="kv">
            <span className="kv-k">训练显存峰值</span>
            <span className="kv-v mono">{g2 ? `${(g2.gpu0_peak_vram_mib / 1024).toFixed(1)} GiB（SynthLab 训练机）` : '…'}</span>
          </div>
        </div>

        <div className="honest">
          <div className="honest-h">
            <Icon name="warn" size={14} /> 如实披露
          </div>
          <ul>
            <li>mIoU {g2 ? g2.val_all_metrics.mIoU_all5.toFixed(4) : '—'} 是在 {g2?.val_samples ?? 200} 张合成验证图上测得；真实照片没有像素级真值，盲测仅作定性展示。</li>
            <li>U50：固定用透明胶带的边缘被误判为斜坡 / 本体（合成数据中没有胶带）。</li>
            <li>V24：布料、木纹背景存在本体类泄漏；#3 侧视时尾端小孔整片漏检（透光孔 0.00%）。</li>
            <li>{g2?.inference_latency_1024.bf16_1024_ms ?? '22.7'} ms 为单帧 1024² 纯前向；整图分块推理约 {g3 ? `${tileMs.lo.toFixed(0)}–${tileMs.hi.toFixed(0)}` : '280–320'} ms，首帧含预热。</li>
            <li>本页只展示 SynthLab 归档产物；Studio 不加载权重、不占用任何 GPU。</li>
          </ul>
          <Pill tone="neutral" icon="lock">
            checkpoint epoch {g3?.checkpoint_epoch ?? '—'} · 冻结
          </Pill>
        </div>
      </aside>

      {lb !== null ? <Lightbox items={lbItems} index={lb} onIndex={setLb} onClose={() => setLb(null)} /> : null}
    </div>
  );
}
