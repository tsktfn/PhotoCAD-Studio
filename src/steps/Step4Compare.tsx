import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AppCtx } from '../App';
import { CompareSlider } from '../components/CompareSlider';
import { Icon } from '../components/Icon';
import { Lightbox, type LightItem } from '../components/Lightbox';
import { ModelViewer } from '../components/ModelViewer';
import { Pill, Segmented, SubTabs } from '../components/ui';
import { DATA, loadJson } from '../lib/data';
import { ColdStartView } from './ColdStartView';
import { SynthLabView } from './SynthLabView';

type Mode = 'contour' | 'pbr' | 'live';

const PAIRS: Record<Exclude<Mode, 'live'>, { before: { src: string; label: string }; after: { src: string; label: string }; note: string }> = {
  contour: {
    before: { src: '/demo/views/slider/l_real_front.png', label: '真实照片 · 对齐正视' },
    after: { src: '/demo/views/slider/l_cad_contour.png', label: 'CAD 透视重投影 · 外轮廓 / 孔' },
    note: '同一位姿：v0.3 STEP 按标定相机重投影到对齐后的正视照片，绿线为外轮廓、青线为通孔。',
  },
  pbr: {
    before: { src: '/demo/views/slider/l_real_front.png', label: '真实照片 · 对齐正视' },
    after: { src: '/demo/views/slider/l_cad_pbr.png', label: '同位姿同光照 CAD PBR 重渲染' },
    note: '同一位姿与估计主光方向下的 PBR 重渲染，用于比对表面起伏与字符凹凸。',
  },
};

function g(sub: string, stem: string, ext: string, title: string, caption?: string): LightItem {
  return { src: `/demo/views/${sub}/${stem}.${ext}`, thumb: `/demo/views_thumb/${sub}/${stem}.jpg`, title, caption };
}

const GALLERY: { group: string; items: LightItem[] }[] = [
  {
    group: '透视重投影叠图',
    items: [
      g('reprojection', 'front_v2_front_bare_whole', 'jpg', '正视 · 整件重投影', 'v2_front_bare · rigid placement'),
      g('reprojection', 'front_v2_front_bare_head', 'jpg', '正视 · 头端局部'),
      g('reprojection', 'front_v2_front_bare_tail', 'jpg', '正视 · 尾端局部'),
      g('reprojection', 'oblique_v2_oblique_phone_sharp_whole', 'jpg', '斜视 30.4° · 整件重投影', 'front_frame_registered_in_board_plane'),
      g('reprojection', 'oblique_v2_oblique_phone_sharp_head', 'jpg', '斜视 · 头端局部'),
      g('reprojection', 'oblique_v2_oblique_phone_sharp_tail', 'jpg', '斜视 · 尾端局部'),
    ],
  },
  {
    group: '拔模热力图',
    items: [
      g('draft_heatmap', 'draft_front', 'png', '拔模热力图 · 正面', '面相对拔模方向倾角 0–60°'),
      g('draft_heatmap', 'draft_back', 'png', '拔模热力图 · 背面'),
      g('draft_heatmap', 'draft_closeup_H01_head_end', 'png', 'H01 头端特写'),
      g('draft_heatmap', 'draft_closeup_H01_tail_end', 'png', 'H01 尾端特写'),
      g('draft_heatmap', 'draft_closeup_H02_head_end', 'png', 'H02 头端特写'),
      g('draft_heatmap', 'draft_closeup_H02_tail_end', 'png', 'H02 尾端特写'),
    ],
  },
  {
    group: 'T1 盲审证据图',
    items: [
      g('track1', '01_ortho_6views', 'jpg', '六视图'),
      g('track1', '02_oblique_4views', 'jpg', '四斜视'),
      g('track1', '03a_macro_end_a', 'jpg', '端部 A 宏观'),
      g('track1', '03b_macro_end_b', 'jpg', '端部 B 宏观'),
      g('track1', '03c_macro_center_fb', 'jpg', '中段正反'),
      g('track1', '04_zmap_and_section', 'jpg', 'Z 图与剖面'),
      g('track1', '05_same_pose_front_overlay', 'jpg', '同位姿正视叠图'),
      g('track1', '06_same_pose_side_thickness', 'jpg', '同位姿侧面厚度'),
      g('track1', '07_prev_vs_curr_regression_ab', 'jpg', 'v0.2 ↔ v0.3 回归 A/B'),
    ],
  },
  {
    group: 'T2 同域法向卡',
    items: [
      g('track2', 'Z1_tail_hole_same_model_3row', 'jpg', 'Z1 尾孔'),
      g('track2', 'Z2_head_hole_same_model_3row', 'jpg', 'Z2 头孔'),
      g('track2', 'Z3_center_relief_same_model_3row', 'jpg', 'Z3 中央浮雕'),
      g('track2', 'Z4_side_rail_upper_same_model_3row', 'jpg', 'Z4 上框条'),
      g('track2', 'Z6_side_rail_lower_same_model_3row', 'jpg', 'Z6 下框条'),
    ],
  },
];

const SEV_TONE: Record<string, 'bad' | 'warn' | 'info' | 'neutral'> = { P0: 'bad', P1: 'warn', P2: 'info', INFO: 'neutral' };

type Sub = 'overlay' | 'synth' | 'coldstart';

export function Step4Compare({ ctx }: { ctx: AppCtx }) {
  const [sub, setSub] = useState<Sub>('overlay');
  const tabs = (
    <SubTabs<Sub>
      ariaLabel="叠图与质检"
      value={sub}
      onChange={setSub}
      options={[
        { value: 'overlay', label: '叠图对比与四轨盲审' },
        { value: 'synth', label: 'AI 视觉分割引擎（零标注合成数据）', badge: 'v0.4' },
        { value: 'coldstart', label: 'T1 冷启动跨件 E2E', badge: 'v0.5.1' },
      ]}
    />
  );
  if (sub === 'coldstart') return <ColdStartView tabs={tabs} />;
  return sub === 'overlay' ? <OverlayView ctx={ctx} tabs={tabs} /> : <SynthLabView tabs={tabs} />;
}

function OverlayView({ ctx, tabs }: { ctx: AppCtx; tabs: ReactNode }) {
  const [mode, setMode] = useState<Mode>('contour');
  const [pos, setPos] = useState(0.5);
  const [loupe, setLoupe] = useState(true);
  const [rep, setRep] = useState<any>(null);
  const [verify, setVerify] = useState<any>(null);
  const [wall, setWall] = useState<any>(null);
  const [lb, setLb] = useState<{ items: LightItem[]; i: number } | null>(null);
  const [sev, setSev] = useState<string>('all');
  const [openDef, setOpenDef] = useState<string | null>(null);

  useEffect(() => {
    loadJson(DATA.reprojection).then(setRep);
    loadJson(DATA.verify).then(setVerify);
    loadJson(DATA.tailWall).then(setWall);
  }, []);

  const front = rep?.views?.find((v: any) => v.view_id === 'v2_front_bare');
  const obl = rep?.views?.find((v: any) => v.view_id === 'v2_oblique_phone_sharp');
  const fitRows = useMemo(() => {
    if (!front) return [];
    const pc = front.direct.per_class;
    return [
      { k: '外轮廓 outline', m: pc.outline },
      { k: '分型线 parting', m: pc.parting },
      { k: '通孔 hole', m: pc.hole },
      { k: '模型 → 照片（全部）', m: front.direct.outline_model_to_photo },
      { k: '照片 → 模型（全部）', m: front.direct.outline_photo_to_model },
    ];
  }, [front]);

  const tracks = verify?.tracks;
  const summary = verify?.summary;
  const defects: any[] = verify?.defects ?? [];
  const sevCounts = defects.reduce((m: Record<string, number>, d) => ((m[d.severity] = (m[d.severity] ?? 0) + 1), m), {});
  const t2rois: any[] = tracks?.T2?.metrics?.rois ?? [];
  const maxStep = (wall?.stations ?? []).reduce((m: number, s: any) => Math.max(m, s.max_step_mm ?? 0), 0);
  const receipts = ctx.manifest?.receipts_verified;

  return (
    <div className="page">
      <div className="page-main">
        {tabs}
        <div className="page-head">
          <div>
            <div className="eyebrow mono">STEP 04</div>
            <h1>真透视叠图对比 & 四轨盲审</h1>
            <p className="lede">左右拖动分割线比对真实照片与 CAD 重投影；开启放大镜逐像素检查边缘贴合。下方为全部原始证据图。</p>
          </div>
          <div className="page-actions">
            <Segmented<Mode>
              ariaLabel="对比模式"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'contour', label: '照片 ↔ 轮廓重投影' },
                { value: 'pbr', label: '照片 ↔ PBR 重渲染' },
                { value: 'live', label: '实时 3D：电镀 ↔ 拔模' },
              ]}
            />
            {mode !== 'live' ? (
              <button type="button" className={`chip ${loupe ? 'on' : ''}`} onClick={() => setLoupe(!loupe)} aria-pressed={loupe}>
                <Icon name="zoomIn" size={13} /> 放大镜 ×4
              </button>
            ) : null}
          </div>
        </div>

        <div className="cmp-card">
          {mode === 'live' ? (
            <CompareSlider pos={pos} onPos={setPos} loupe={false}>
              <div className="cmp-viewer">
                <ModelViewer
                  mode="metal"
                  showEdges
                  showTangent={false}
                  showGrid={false}
                  section={{ enabled: false, axis: 'length', pos: 0 }}
                  view={{ name: 'front', nonce: 1 }}
                  split={{ pos, left: 'metal', right: 'draft' }}
                  theme={ctx.theme}
                />
              </div>
              <span className="cmp-lab cmp-lab-l">电镀锌合金 PBR</span>
              <span className="cmp-lab cmp-lab-r">拔模热力图（同一网格、同一相机）</span>
            </CompareSlider>
          ) : (
            <CompareSlider before={PAIRS[mode].before} after={PAIRS[mode].after} pos={pos} onPos={setPos} loupe={loupe} aspect={2} />
          )}
          <div className="cmp-note">
            <span>{mode === 'live' ? '同一 GLB 网格、同一相机分两次剪裁渲染，可轨道旋转 / 缩放；分割线左右两侧逐像素对齐。' : PAIRS[mode].note}</span>
            <span className="mono t-dim">{mode === 'live' ? 'u50_v03.glb · 101,184 tris' : '1120 × 560 px · 两层像素对齐（同一裁切框）'}</span>
          </div>
        </div>

        <div className="fit-grid">
          <div className="fit-hero">
            <div className="fit-hero-v mono">
              {front ? front.direct.per_class.outline.median_px.toFixed(2) : '—'}
              <span>px</span>
            </div>
            <div className="fit-hero-l">正视外轮廓中位偏差</div>
            <div className="fit-hero-s mono">
              = {front ? (front.direct.per_class.outline.median_mm * 1000).toFixed(1) : '—'} µm · {front ? front.direct.px_per_mm_median.toFixed(1) : '—'} px/mm
            </div>
          </div>
          <table className="fit-table">
            <thead>
              <tr>
                <th>正视 v2_front_bare（rigid）</th>
                <th>样本</th>
                <th>中位 px</th>
                <th>P90 px</th>
                <th>中位 mm</th>
              </tr>
            </thead>
            <tbody>
              {fitRows.map((r) => (
                <tr key={r.k}>
                  <td>{r.k}</td>
                  <td className="mono">{r.m.n.toLocaleString()}</td>
                  <td className="mono strong">{r.m.median_px.toFixed(2)}</td>
                  <td className="mono">{r.m.p90_px.toFixed(2)}</td>
                  <td className="mono">{r.m.median_mm.toFixed(4)}</td>
                </tr>
              ))}
              {obl ? (
                <tr className="sep">
                  <td>斜视 30.4°（板平面配准后）</td>
                  <td className="mono">{obl.registered.outline_model_to_photo.n.toLocaleString()}</td>
                  <td className="mono strong">{obl.registered.outline_model_to_photo.median_px.toFixed(2)}</td>
                  <td className="mono">{obl.registered.outline_model_to_photo.p90_px.toFixed(2)}</td>
                  <td className="mono">{obl.registered.outline_model_to_photo.median_mm.toFixed(4)}</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="gallery">
          {GALLERY.map((grp) => (
            <section key={grp.group}>
              <h4 className="sub-h">
                {grp.group} <span className="mono t-dim">{grp.items.length}</span>
              </h4>
              <div className="thumbs">
                {grp.items.map((it, i) => (
                  <button key={it.src} type="button" className="thumb" onClick={() => setLb({ items: grp.items, i })}>
                    <img src={it.thumb} alt={it.title} loading="lazy" />
                    <span>{it.title}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>

      <aside className="inspector">
        <div className={`verdict ${summary?.overall_status === 'PASS' ? 'ok' : 'warn'}`}>
          <div className="verdict-l">核验总结论</div>
          <div className="verdict-v">
            <Icon name="shield" size={20} />
            {summary?.overall_status ?? '…'} <span className="mono">P0 = {summary?.open_p0 ?? '—'}</span>
          </div>
          <div className="verdict-s mono">
            {ctx.manifest?.status ?? ''} · SHA-256 {receipts?.blind_audit_sha256?.sha256_match ? '三方一致' : '…'}
          </div>
        </div>

        <div className="tracks">
          <div className="track">
            <div className="track-h">
              <span className="track-id mono">T0</span>
              <span className="track-n">几何 · 水密单实体</span>
              <Pill tone="ok">{tracks?.T0?.status ?? '…'}</Pill>
            </div>
            <div className="track-b mono">
              <span>实体 {tracks?.T0?.metrics?.solid_count} · watertight</span>
              <span>边 {tracks?.T0?.metrics?.brep?.edge_count} 全量二面角</span>
              <span>自由边 {tracks?.T0?.metrics?.brep?.free_edges} · 非流形 {tracks?.T0?.metrics?.brep?.non_manifold_edges}</span>
              <span>{tracks?.T0?.elapsed_s?.toFixed(1)} s</span>
            </div>
          </div>
          <div className="track">
            <div className="track-h">
              <span className="track-id mono">T1</span>
              <span className="track-n">qwen4-max 零上下文盲审</span>
              <Pill tone="ok">P0 0</Pill>
            </div>
            <div className="track-b mono">
              <span>P1 {summary?.open_p1} · P2 {summary?.open_p2} · INFO {summary?.open_info}</span>
              <span>误报推翻 {summary?.false_positive_overridden}（V04 字符凹凸）</span>
              <span>1 次调用 · 13,860 tokens · {tracks?.T1?.elapsed_s?.toFixed(1)} s</span>
              <span className="t-dim">归档回执 · 本演示不调用云端 API</span>
            </div>
          </div>
          <div className="track">
            <div className="track-h">
              <span className="track-id mono">T2</span>
              <span className="track-n">同域法向 · 5 ROI</span>
              <Pill tone="warn">{tracks?.T2?.status ?? '…'}</Pill>
            </div>
            <div className="roi-row">
              {t2rois.map((r) => (
                <span key={r.roi.roi_id} className={`roi ${r.defects.length ? 'warn' : 'ok'}`} title={r.roi.description}>
                  <span className="mono">{r.roi.roi_id.split('_')[0]}</span>
                  {r.defects.length ? r.defects.join(',') : '✓'}
                </span>
              ))}
            </div>
            <div className="track-b mono">
              <span>可评估 {t2rois.length} / {tracks?.T2?.metrics?.n_rois} · 显存峰值 0 MB</span>
            </div>
          </div>
          <div className="track">
            <div className="track-h">
              <span className="track-id mono">剖面</span>
              <span className="track-n">全高尾墙 · 3° 单拔模</span>
              <Pill tone={wall?.status === 'PASS' ? 'ok' : 'warn'}>{wall?.status ?? '…'}</Pill>
            </div>
            <div className="track-b mono">
              <span>台阶 {maxStep.toFixed(1)} mm · {wall?.stations?.length ?? '—'} 站</span>
              <span>z {wall?.z_lo_mm} – {wall?.z_hi_mm} mm</span>
            </div>
          </div>
        </div>

        <div className="defects">
          <div className="defects-h">
            <h3>缺陷清单 {defects.length}</h3>
            <div className="chips">
              {['all', 'P1', 'P2', 'INFO'].map((s) => (
                <button key={s} type="button" className={`chip ${sev === s ? 'on' : ''}`} onClick={() => setSev(s)}>
                  {s === 'all' ? '全部' : s} {s === 'all' ? defects.length : sevCounts[s] ?? 0}
                </button>
              ))}
            </div>
          </div>
          <ul>
            {defects
              .filter((d) => sev === 'all' || d.severity === sev)
              .map((d) => (
                <li key={d.defect_id} className={`defect ${openDef === d.defect_id ? 'open' : ''}`}>
                  <button type="button" onClick={() => setOpenDef(openDef === d.defect_id ? null : d.defect_id)} aria-expanded={openDef === d.defect_id}>
                    <span className={`sev sev-${SEV_TONE[d.severity] ?? 'neutral'} mono`}>{d.severity}</span>
                    <span className="mono defect-id">{d.defect_id}</span>
                    <span className="defect-z">{d.zone_or_feature}</span>
                    {d.status === 'FALSE_POSITIVE_OVERRIDDEN' ? <span className="tag">误报推翻</span> : null}
                  </button>
                  {openDef === d.defect_id ? (
                    <div className="defect-b">
                      <p>{d.measured_vs_expected}</p>
                      {d.adjudication_note ? <p className="t-ok">{d.adjudication_note}</p> : null}
                      <p className="t-dim">
                        复核：{d.falsifiable_recheck} · 路由 <span className="mono">{d.route_target}</span>
                      </p>
                    </div>
                  ) : null}
                </li>
              ))}
          </ul>
        </div>
      </aside>

      {lb ? <Lightbox items={lb.items} index={lb.i} onIndex={(i) => setLb({ ...lb, i })} onClose={() => setLb(null)} /> : null}
    </div>
  );
}
