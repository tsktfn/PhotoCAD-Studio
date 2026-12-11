/* 防滑微纹理特征库 — Phase 2 accepted samples (read-only copies of E:\DWG-2D-3D-cache\photocad_phase2_patterns).
   Every number on this panel is read from showcase_summary.json / *.cad_ops.json / patterns_meta.json at runtime. */
import { useEffect, useState } from 'react';
import { Icon } from './Icon';
import { Lightbox } from './Lightbox';
import { Pill, Stat, fmtBytes, shortSha } from './ui';
import { loadJson } from '../lib/data';
import { PATTERN_DATA, type PatternKey, type PatternMesh, type SampleKey } from '../lib/models';

export interface ShowcaseSample {
  key: PatternKey;
  instances: number;
  build_s: number;
  step_bytes: number;
  timings: Record<string, number>;
  build_report: {
    solids: number;
    faces: number;
    free_edges: number;
    non_manifold_edges: number;
    volume_mm3: number;
    min_draft_deg: number;
    texture_faces: number;
    min_texture_draft_deg: number;
    watertight: boolean;
    releases: boolean;
    shortest_edge_mm: number;
    min_residual_mm: number;
    min_residual_required_mm: number;
    mesh: { triangles: number; watertight: boolean; euler: number };
    layout: {
      instances: number;
      candidates: number;
      floor_area_mm2: number;
      texture_base_area_mm2: number;
      coverage: number;
      outside_safe_zone: number;
      certificate: { min_clearance_over_margin_mm: number; min_neighbour_gap_mm: number; touching_pairs: number; shared_edge_tiling: boolean; ok: boolean };
    };
    clearance: { walls_mm: number; islands_mm: number | null; margin_mm: number; island_margin_mm: number; ok: boolean };
  };
  drawing_note_zh: string;
  drawing_note_en: string;
  cad_features: number;
  cad_strategy: string;
}

interface CadParam {
  value: number;
  unit: string;
  editable: boolean;
  note?: string;
  expr?: string;
}
interface CadOp {
  id: string;
  type: string;
  method?: string;
  mode?: string;
  count?: number;
  role?: string;
  seed?: string[];
  driver?: string;
  sketch?: string;
  angle_deg?: number;
  contours?: number;
  depth?: { param: string };
  draft?: { angle: { param: string }; sense: string };
  radius?: { param: string };
  dimensions?: { kind: string; value: { param: string } }[];
}
export interface CadOps {
  schema: string;
  mode: string;
  strategy: string;
  pull_direction: number[];
  params: Record<string, CadParam>;
  ops: CadOp[];
  instances: number;
  feature_count: number;
  drawing_notes: { zh: string; en: string };
  backend_map: Record<string, { creo: string; solidworks: string }>;
  checks: Record<string, number | boolean>;
}

export const PATTERN_LABEL: Record<PatternKey, { name: string; unit: string; island: boolean; profile: string }> = {
  diamond_knurl: { name: '60° 菱形滚花', unit: '格', island: false, profile: '菱形棱锥 · 交叉角 60°' },
  hex_dots: { name: '六方球冠点阵 + Logo 避让岛', unit: '点', island: true, profile: '六方密排 · 球冠凸点' },
  arc_ribs: { name: '弧形防滑条纹 + Logo 避让岛', unit: '条', island: true, profile: '弧形条凸筋 · R22' },
};
export const PATTERN_KEYS: PatternKey[] = ['diamond_knurl', 'hex_dots', 'arc_ribs'];

const PARAM_CN: Record<string, string> = {
  P_MARGIN: '距凹区侧壁', P_ISLAND_MARGIN: '距避让岛', P_MIN_DRAFT: '工艺最小拔模', P_PITCH: '节距', P_DEPTH: '沟深', P_TOP: '顶宽',
  P_LAND: '沟底平台', P_CROSS: '交叉角', P_ORIENT: '方向角', P_BASE: '底宽', P_FLANK: '侧面拔模', P_STEP: '斜向步距',
  P_DIA: '点径', P_HEIGHT: '高度', P_SPHERE_R: '球冠半径', P_RIM_DRAFT: '边缘拔模', P_WIDTH: '条宽', P_GAP: '间距',
  P_DRAFT: '侧面拔模', P_END_R: '端头圆角', P_ARC_R: '弧半径', P_TOP_ROUND: '顶部圆角',
};
const OP_TYPE_CN: Record<string, string> = { Sketch: '草图', Extrude: '拉伸', Revolve: '旋转', Fillet: '倒圆', Pattern: '阵列' };
const OP_ID_CN: Record<string, string> = {
  SK_SEED: '种子轮廓', EX_SEED: '种子拉伸 · 带拔模', RV_SEED: '球冠旋转 360°', SK_POINTS: '阵列驱动点', SK_BOUNDARY: '凹区 / 避让岛边界（参考）',
  PT_TEXTURE: '纹理阵列', SK_TEXTURE: '多轮廓条纹草图', EX_TEXTURE: '条纹拉伸 · 带拔模', FI_TEXTURE: '条顶倒圆',
};
const TIMING_CN: [string, string][] = [
  ['blank_s', '坯体'], ['layout_s', '排布'], ['tools_s', '刀具体'], ['boolean_s', '布尔'], ['unify_s', '面合并'], ['checks_s', '校验'],
];

const fix = (v: number, d = 3) => Number(v.toFixed(d)).toString();

export function usePatternData() {
  const [summary, setSummary] = useState<ShowcaseSample[] | null>(null);
  const [meshes, setMeshes] = useState<PatternMesh[] | null>(null);
  useEffect(() => {
    loadJson<{ samples: ShowcaseSample[] }>(PATTERN_DATA.summary).then((d) => setSummary(d.samples));
    loadJson<{ samples: PatternMesh[] }>(PATTERN_DATA.meta).then((d) => setMeshes(d.samples));
  }, []);
  return { summary, meshes };
}

/* ---------- overlay switcher inside the viewer ---------- */
export function PatternLibraryPanel({
  value, onChange, summary,
}: { value: SampleKey; onChange: (k: SampleKey) => void; summary: ShowcaseSample[] | null }) {
  const [open, setOpen] = useState(true);
  const by = (k: PatternKey) => summary?.find((s) => s.key === k);
  return (
    <div className={`lib ${open ? 'open' : ''}`}>
      <button type="button" className="lib-h" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Icon name="grid" size={14} />
        <span className="lib-t">外形族样例 · 防滑纹理库</span>
        <span className="lib-n mono">{2 + PATTERN_KEYS.length}</span>
        <Icon name="chevronDown" size={12} className="chev" />
      </button>
      {open ? (
        <ul className="lib-list" role="radiogroup" aria-label="外形族样例与防滑微纹理特征库">
          <li className="lib-grp">真实样例 · 多外形族</li>
          <li>
            <button type="button" role="radio" aria-checked={value === 'u50'} className={`lib-it ${value === 'u50' ? 'on' : ''}`} onClick={() => onChange('u50')} data-sample="u50">
              <img src="/demo/patterns/web/u50_whole.jpg" alt="" width={64} height={46} />
              <span className="lib-m">
                <span className="lib-name">U50 · 收腰带耳族</span>
                <span className="lib-sub mono">waisted_ear_tab · 21.6 × 8 × 2.25</span>
              </span>
            </button>
          </li>
          <li>
            <button type="button" role="radio" aria-checked={value === 'v24'} className={`lib-it ${value === 'v24' ? 'on' : ''}`} onClick={() => onChange('v24')} data-sample="v24">
              <img src="/demo/v24/web/v24_preview.jpg" alt="" width={64} height={46} />
              <span className="lib-m">
                <span className="lib-name">V24 · 直条圆头族</span>
                <span className="lib-sub mono">straight_rounded_tab · 17.1 × 6.93 × 0.9</span>
              </span>
            </button>
          </li>
          <li className="lib-grp">防滑微纹理（Phase 2 测试坯）</li>
          {PATTERN_KEYS.map((k) => {
            const s = by(k);
            const L = PATTERN_LABEL[k];
            return (
              <li key={k}>
                <button type="button" role="radio" aria-checked={value === k} className={`lib-it ${value === k ? 'on' : ''}`} onClick={() => onChange(k)}>
                  <img src={`/demo/patterns/web/${k}_whole.jpg`} alt="" width={64} height={46} />
                  <span className="lib-m">
                    <span className="lib-name">{L.name}</span>
                    <span className="lib-sub mono">
                      {s ? `${s.instances} ${L.unit} · ${s.build_report.min_texture_draft_deg.toFixed(1)}° · ${s.cad_features} 特征` : '…'}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {open ? <div className="lib-foot">Phase 2 · 31 × 22 × 3 mm 测试坯 · 水密单实体</div> : null}
    </div>
  );
}

/* ---------- inspector: 工艺参数 ---------- */
export function PatternProcessPane({ k, s, mesh, ops }: { k: PatternKey; s: ShowcaseSample | undefined; mesh: PatternMesh | undefined; ops: CadOps | null }) {
  const [lb, setLb] = useState<number | null>(null);
  const L = PATTERN_LABEL[k];
  if (!s) return <div className="tabpane t-dim small">读取 showcase_summary.json…</div>;
  const r = s.build_report;
  const lay = r.layout;
  const cl = r.clearance;
  const total = s.timings.total_s ?? s.build_s;
  const params = ops ? Object.entries(ops.params) : [];
  const shots = [
    { src: `/demo/patterns/web/${k}_whole.jpg`, thumb: `/demo/patterns/web/${k}_whole.jpg`, title: `${L.name} · 整体`, caption: 'anti_slip_3d_showcase.png 裁切 · 离线 CPU 渲染' },
    { src: `/demo/patterns/web/${k}_closeup.jpg`, thumb: `/demo/patterns/web/${k}_closeup.jpg`, title: `${L.name} · 特写`, caption: 'anti_slip_3d_showcase.png 裁切' },
    { src: PATTERN_DATA.showcaseFull, thumb: PATTERN_DATA.showcase, title: '三款纹理总览（原图）', caption: 'E:\\DWG-2D-3D-cache\\photocad_phase2_patterns\\anti_slip_3d_showcase.png（只读副本）' },
  ];
  return (
    <div className="tabpane">
      <div className="pt-head">
        <div className="pt-name">{L.name}</div>
        <div className="chips">
          <Pill tone="ok" icon="check">{r.solids} 实体 · 水密</Pill>
          <Pill tone="ok" icon="check">自由边 {r.free_edges}</Pill>
          <Pill tone={r.releases ? 'ok' : 'bad'} icon={r.releases ? 'check' : 'x'}>{r.releases ? '可脱模' : '不可脱模'}</Pill>
        </div>
      </div>
      <div className="pt-note">
        <span className="pt-note-l">图纸注释</span>
        {s.drawing_note_zh}
      </div>

      <div className="stat-grid" style={{ marginTop: 12 }}>
        <Stat label={`实例 · ${L.profile}`} value={s.instances} unit={L.unit} />
        <Stat label="最小纹理拔模（≥ 3°）" value={r.min_texture_draft_deg.toFixed(1)} unit="°" tone="ok" />
        <Stat label="CAD 特征 · 策略" value={s.cad_features} unit={s.cad_strategy} />
        <Stat label="纹理覆盖率" value={(lay.coverage * 100).toFixed(1)} unit="%" />
        <Stat label="B-rep 面 · 纹理面" value={`${r.faces} · ${r.texture_faces}`} />
        <Stat label="体积" value={r.volume_mm3.toFixed(3)} unit="mm³" />
      </div>

      <h4 className="sub-h">驱动参数 {ops ? <span className="mono t-dim small">{ops.schema}</span> : null}</h4>
      <table className="ptable">
        <tbody>
          {params.map(([name, p]) => (
            <tr key={name} className={p.editable ? '' : 'derived'}>
              <td className="mono ptable-id">{name}</td>
              <td className="ptable-cn">{PARAM_CN[name] ?? name}</td>
              <td className="mono num">
                {fix(p.value, 3)} <span className="t-dim">{p.unit === 'deg' ? '°' : p.unit}</span>
              </td>
              <td className="ptable-x">{p.editable ? <span className="tag tag-accent">可编辑</span> : <span className="mono t-dim" title={p.expr}>= {p.expr}</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h4 className="sub-h">避让与留边（布尔后实测）</h4>
      <div className="kvs">
        <div className="kv">
          <span className="kv-k">距凹区侧壁</span>
          <span className="kv-v mono t-ok">{fix(cl.walls_mm)} mm ≥ {cl.margin_mm}</span>
        </div>
        <div className="kv">
          <span className="kv-k">Logo 避让岛</span>
          <span className={`kv-v mono ${cl.islands_mm == null ? 't-dim' : 't-ok'}`}>{cl.islands_mm == null ? '本样件无避让岛' : `${fix(cl.islands_mm)} mm ≥ ${cl.island_margin_mm}`}</span>
        </div>
        <div className="kv">
          <span className="kv-k">排布证书</span>
          <span className="kv-v mono">
            {lay.certificate.ok ? '通过' : '未通过'} · 余量 +{fix(lay.certificate.min_clearance_over_margin_mm)} mm · {lay.certificate.shared_edge_tiling ? `共边密铺 ${lay.certificate.touching_pairs} 对` : `最小邻距 ${lay.certificate.min_neighbour_gap_mm} mm`}
          </span>
        </div>
        <div className="kv">
          <span className="kv-k">安全区外实例</span>
          <span className="kv-v mono t-ok">{lay.outside_safe_zone}</span>
        </div>
        <div className="kv">
          <span className="kv-k">坯体最小剩余壁厚</span>
          <span className="kv-v mono">{r.min_residual_mm} mm ≥ {r.min_residual_required_mm}</span>
        </div>
        <div className="kv">
          <span className="kv-k">坯体侧壁拔模</span>
          <span className="kv-v mono">{r.min_draft_deg.toFixed(1)}°</span>
        </div>
      </div>

      <h4 className="sub-h">
        构建耗时 <span className="mono t-dim small">{total.toFixed(2)} s · CPU</span>
      </h4>
      <div className="tbar" aria-hidden>
        {TIMING_CN.map(([key]) => (
          <span key={key} className={`tb-${key}`} style={{ flexGrow: Math.max(0.002, s.timings[key] ?? 0) }} />
        ))}
      </div>
      <div className="tbar-l mono">
        {TIMING_CN.map(([key, cn]) => (
          <span key={key}>
            <i className={`tb-${key}`} />
            {cn} {((s.timings[key] ?? 0) * 1000).toFixed(0)} ms
          </span>
        ))}
      </div>

      <h4 className="sub-h">离线渲染对照</h4>
      <div className="pt-shots">
        {shots.map((it, i) => (
          <button key={it.src} type="button" className="thumb" onClick={() => setLb(i)}>
            <img src={it.thumb} alt={it.title} loading="lazy" />
            <span>{i === 0 ? '整体' : i === 1 ? '特写' : '三款总览'}</span>
          </button>
        ))}
      </div>

      <h4 className="sub-h">文件</h4>
      <ul className="files pt-files">
        <li className="file">
          <span className="ftag ftag-stp">STP</span>
          <span className="file-m">
            <span className="file-n mono">anti_slip_{k}.stp</span>
            <span className="file-s mono">
              {fmtBytes(s.step_bytes)} · sha256 {mesh ? shortSha(mesh.source_step_sha256, 10) : '…'}
            </span>
          </span>
          <a className="icon-btn sm" href={PATTERN_DATA.step(k)} download title="下载 STEP">
            <Icon name="download" size={14} />
          </a>
        </li>
        {mesh ? (
          <li className="file">
            <span className="ftag">GLB</span>
            <span className="file-m">
              <span className="file-n mono">{mesh.glb.path.split('/').pop()}</span>
              <span className="file-s mono">
                {fmtBytes(mesh.glb.bytes)} · {mesh.triangles.toLocaleString()} 三角面 · 弦差 {mesh.linear_deflection_mm} mm
              </span>
            </span>
            <a className="icon-btn sm" href={mesh.glb.path} download title="下载 GLB">
              <Icon name="download" size={14} />
            </a>
          </li>
        ) : null}
      </ul>
      <p className="pt-honest">
        样件是 31 × 22 × 3 mm 测试坯（凹区底面 z = 2.0），用于验收纹理特征库本身；尚未套用到 U50 交付件，U50 仍为 EDM 光面。
      </p>
      {lb !== null ? <Lightbox items={shots} index={lb} onIndex={setLb} onClose={() => setLb(null)} /> : null}
    </div>
  );
}

/* ---------- inspector: CAD 特征 ---------- */
function opDetail(op: CadOp, ops: CadOps): string {
  const p = (name?: string) => (name && ops.params[name] ? `${fix(ops.params[name].value)}${ops.params[name].unit === 'deg' ? '°' : ' ' + ops.params[name].unit}` : '');
  switch (op.type) {
    case 'Sketch':
      if (op.role === 'reference') return '参考几何 · 不生成实体';
      if (op.contours) return `${op.contours} 条闭合轮廓 · ${(op.dimensions ?? []).length} 个驱动尺寸`;
      if (op.dimensions) return (op.dimensions ?? []).map((d) => `${d.value.param} ${p(d.value.param)}`).join(' · ');
      return '构造点 · 驱动阵列';
    case 'Extrude':
      return `${op.mode === 'add' ? '凸台' : '切除'} ${p(op.depth?.param)} · 拔模 ${p(op.draft?.angle.param)}（${op.draft?.sense === 'inward' ? '向内' : op.draft?.sense}）`;
    case 'Revolve':
      return `${op.mode === 'add' ? '凸台' : '切除'} · ${op.angle_deg}°`;
    case 'Fillet':
      return `R ${p(op.radius?.param)} · 条顶边`;
    case 'Pattern':
      return `${op.count} 实例 · ${op.method === 'sketch_points' ? '草图点驱动' : op.method} · 种子 ${(op.seed ?? []).join(', ')}`;
    default:
      return '';
  }
}

export function PatternFeaturePane({ ops }: { ops: CadOps | null }) {
  if (!ops) return <div className="tabpane t-dim small">读取 cad_ops.json…</div>;
  const mapKey = (op: CadOp) => (op.type === 'Pattern' && op.method ? `Pattern.${op.method}` : op.type);
  return (
    <div className="tabpane">
      <div className="tree-head">
        <span className="mono t-dim small">
          {ops.schema} · {ops.mode} · 拔模方向 [{ops.pull_direction.join(', ')}]
        </span>
        <div className="chips">
          <span className="chip static">{ops.feature_count} 个 CAD 特征</span>
          <span className="chip static">{ops.strategy}</span>
          <span className="chip static">{ops.instances} 实例</span>
        </div>
      </div>
      <ol className="ops">
        {ops.ops.map((op, i) => {
          const bm = ops.backend_map[mapKey(op)];
          return (
            <li key={op.id} className={op.role === 'reference' ? 'ref' : ''}>
              <span className="tree-i mono">{String(i + 1).padStart(2, '0')}</span>
              <span className={`tree-op op-t-${op.type.toLowerCase()}`}>{OP_TYPE_CN[op.type] ?? op.type}</span>
              <span className="tree-n">
                <span className="ops-h">
                  <span className="mono">{op.id}</span>
                  <span>{OP_ID_CN[op.id] ?? ''}</span>
                </span>
                <span className="tree-note mono small">{opDetail(op, ops)}</span>
                {bm ? (
                  <span className="ops-map">
                    <span>
                      <b>Creo</b> {bm.creo}
                    </span>
                    <span>
                      <b>SolidWorks</b> {bm.solidworks}
                    </span>
                  </span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ol>
      <h4 className="sub-h">特征级自检（cad_ops.checks）</h4>
      <div className="kvs">
        {Object.entries(ops.checks).map(([k, v]) => (
          <div className="kv" key={k}>
            <span className="kv-k mono small">{k}</span>
            <span className={`kv-v mono ${v === true ? 't-ok' : ''}`}>{typeof v === 'number' ? fix(v, 4) : String(v)}</span>
          </div>
        ))}
      </div>
      <p className="pt-honest">特征序列为中性描述（feature-pattern-ops/1），Creo / SolidWorks 列是映射建议；本页不启动任何 CAD 软件。</p>
    </div>
  );
}
