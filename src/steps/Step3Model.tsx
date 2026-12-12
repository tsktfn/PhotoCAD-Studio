import { useEffect, useMemo, useState } from 'react';
import type { AppCtx } from '../App';
import { Icon } from '../components/Icon';
import { DRAFT_LEGEND, ModelViewer, type ProbeInfo, type RenderMode, type SectionAxis, type ViewName } from '../components/ModelViewer';
import { PATTERN_LABEL, PatternFeaturePane, PatternLibraryPanel, PatternProcessPane, usePatternData, type CadOps } from '../components/PatternLibrary';
import { KV, Pill, Segmented, Stat } from '../components/ui';
import { V24FamilyCard, V24QualityPane, V24SelectionPane, useV24 } from '../components/V24Family';
import { ColdStartPane } from '../components/ColdStartE2E';
import { DATA, loadJson } from '../lib/data';
import { PATTERN_DATA, U50_MODEL, V24_MODEL, patternModel, sectionRange, type ModelSpec, type PatternKey, type SampleKey } from '../lib/models';
import type { AuditRecord } from '../lib/types';

export function compact(v: unknown, max = 96): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'number') return String(Number(v.toFixed(5)));
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'string') return v;
  const s = JSON.stringify(v, (_k, x) => (typeof x === 'number' ? Number(x.toFixed(4)) : x));
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

const ACTION_CN: Record<string, string> = {
  preserve: '保留', override: '覆写', clamp: '夹紧', veto_blocked: '否决拦截', conflict_review: '冲突复核', disable: '停用',
};

export function LedgerRow({ r, session }: { r: AuditRecord; session?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <li className={`lrow ${open ? 'open' : ''}`}>
      <button type="button" className="lrow-h" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className={`act act-${r.action}`}>{ACTION_CN[r.action] ?? r.action}</span>
        <span className="lrow-f mono">{r.feature_id}</span>
        {session ? <span className="tag tag-accent">本会话</span> : null}
        {r.blind_zone_triggered ? <span className="tag tag-warn">盲区</span> : null}
        <Icon name="chevronDown" size={12} className="chev" />
      </button>
      <div className="lrow-sub">
        <span className="t-dim">{r.stage}</span>
        {r.param_name ? <span className="mono">{r.param_name}</span> : null}
        {r.sensor_name ? <span className="t-dim mono">{r.sensor_name}</span> : null}
      </div>
      <div className="lrow-ba mono">
        <span className="ba-b">{compact(r.before, open ? 4000 : 64)}</span>
        <Icon name="arrowRight" size={12} />
        <span className="ba-a">{compact(r.after, open ? 4000 : 64)}</span>
      </div>
      {open ? (
        <div className="lrow-r">
          <p>{r.reason}</p>
          <div className="mono t-dim">
            {r.timestamp} · approved_non_blind={String(r.approved_non_blind)}
          </div>
        </div>
      ) : null}
    </li>
  );
}

const OP_CN: Record<string, string> = { 'extrude:add': '拉伸', 'extrude:cut': '切除', edge_treat: '倒圆', emboss: '压字' };

export function Step3Model({ ctx }: { ctx: AppCtx }) {
  const [mode, setMode] = useState<RenderMode>('metal');
  const [view, setView] = useState<{ name: ViewName; nonce: number }>({ name: 'iso', nonce: 0 });
  const [edges, setEdges] = useState(true);
  const [tangent, setTangent] = useState(false);
  const [grid, setGrid] = useState(true);
  const [secOn, setSecOn] = useState(false);
  const [secAxis, setSecAxis] = useState<SectionAxis>('length');
  const [secPos, setSecPos] = useState(17.72);
  const [probe, setProbe] = useState<ProbeInfo | null>(null);
  const [tab, setTab] = useState<'ledger' | 'audit' | 'tree' | 'process' | 'ops' | 'family' | 'gate' | 'coldstart'>('ledger');
  const [sample, setSample] = useState<SampleKey>('u50');
  const { summary, meshes } = usePatternData();
  const [ops, setOps] = useState<Partial<Record<PatternKey, CadOps>>>({});
  const [filter, setFilter] = useState<string>('all');
  const [ready, setReady] = useState<{ triangles: number; ms: number; key: string } | null>(null);
  const [t0, setT0] = useState<any>(null);
  const [verify, setVerify] = useState<any>(null);
  const [wall, setWall] = useState<any>(null);
  const [meta, setMeta] = useState<any>(null);
  const [plan, setPlan] = useState<any>(null);

  useEffect(() => {
    loadJson(DATA.track0).then(setT0);
    loadJson(DATA.verify).then(setVerify);
    loadJson(DATA.tailWall).then(setWall);
    loadJson(DATA.modelMeta).then(setMeta);
    loadJson(DATA.buildPlan).then(setPlan);
  }, []);

  const events = ctx.manifest?.clamps_and_overrides.events ?? [];
  const session = ctx.job?.audit_records ?? [];
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const e of events) c[e.action] = (c[e.action] ?? 0) + 1;
    return c;
  }, [events]);

  const v24 = useV24();
  const isU50 = sample === 'u50';
  const isV24 = sample === 'v24';
  const pk = isU50 || isV24 ? null : (sample as PatternKey);
  const pMesh = pk ? meshes?.find((m) => m.key === pk) : undefined;
  const pSum = pk ? summary?.find((m) => m.key === pk) : undefined;
  const model: ModelSpec = useMemo(() => (isV24 ? V24_MODEL : pMesh ? patternModel(pMesh) : U50_MODEL), [pMesh, isV24]);
  useEffect(() => {
    if (pk && !ops[pk]) loadJson<CadOps>(PATTERN_DATA.ops(pk)).then((d) => setOps((o) => ({ ...o, [pk]: d })));
  }, [pk, ops]);

  const defaultPos = (m: ModelSpec, a: SectionAxis) => {
    const [l, h] = sectionRange(m, a);
    if (m.key === 'u50') return a === 'length' ? 17.72 : a === 'width' ? 0 : Number(((l + h) / 2).toFixed(3));
    if (m.key === 'v24') return a === 'width' ? 0 : Number(((l + h) / 2).toFixed(3));
    // texture samples: the floor of the recess is z = 2.0, the texture rises from it
    return a === 'thickness' ? 2.15 : Number(((l + h) / 2).toFixed(3));
  };
  const [lo, hi, axisName] = sectionRange(model, secAxis);
  const setAxis = (a: SectionAxis) => {
    setSecAxis(a);
    setSecPos(defaultPos(model, a));
  };
  const pickSample = (k: SampleKey) => {
    if (k === sample) return;
    setSample(k);
    setReady(null);
    setProbe(null);
    setTab(k === 'u50' ? 'ledger' : k === 'v24' ? 'family' : 'process');
  };
  // keep the cut inside the new part when the model changes
  useEffect(() => {
    setSecPos(defaultPos(model, secAxis));
    setView((v) => ({ name: model.key === 'u50' ? v.name : 'iso', nonce: Date.now() }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model.key]);
  const readyHere = ready && ready.key === model.key ? ready : null;

  const spec = verify?.tracks?.T0?.metrics?.spec_checks;
  const brep = t0?.brep;
  const stations = wall?.stations ?? [];
  const maxStep = stations.reduce((m: number, s: any) => Math.max(m, s.max_step_mm ?? 0), 0);
  const singleWall = stations.filter((s: any) => s.single_wall).length;

  const opCounts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const o of plan?.ops ?? []) {
      const k = o.op + (o.mode ? `:${o.mode}` : '');
      c[k] = (c[k] ?? 0) + 1;
    }
    return c;
  }, [plan]);

  return (
    <div className="page page-viewer">
      <div className="viewer-wrap">
        <ModelViewer
          mode={mode}
          showEdges={edges}
          showTangent={tangent}
          showGrid={grid}
          section={{ enabled: secOn, axis: secAxis, pos: Math.min(hi, Math.max(lo, secPos)) }}
          view={view}
          theme={ctx.theme}
          model={model}
          onProbe={setProbe}
          onReady={setReady}
        />

        <PatternLibraryPanel value={sample} onChange={pickSample} summary={summary} />
        {isV24 ? <V24FamilyCard r={v24.report} onColdStart={() => setTab('coldstart')} /> : null}

        <div className="vt vt-top">
          <div className="vt-group">
            <span className="vt-label">材质</span>
            <Segmented<RenderMode>
              size="sm"
              ariaLabel="材质"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'metal', label: isU50 ? '电镀锌合金' : '金属' },
                { value: 'wire', label: '线框' },
                { value: 'draft', label: '拔模热力图' },
              ]}
            />
          </div>
          <div className="vt-group">
            <span className="vt-label">视图</span>
            <Segmented<ViewName>
              size="sm"
              ariaLabel="标准视图"
              value={view.name}
              onChange={(v) => setView({ name: v, nonce: Date.now() })}
              options={[
                { value: 'front', label: '正面' },
                { value: 'back', label: '背面' },
                { value: 'side', label: '侧面' },
                { value: 'end', label: '端面' },
                { value: 'iso', label: '轴测' },
              ]}
            />
            <button type="button" className="icon-btn sm" title="复位视图" onClick={() => setView((v) => ({ name: v.name, nonce: Date.now() }))}>
              <Icon name="fit" size={14} />
            </button>
          </div>
          <div className="vt-group">
            <button type="button" className={`chip ${edges ? 'on' : ''}`} onClick={() => setEdges(!edges)} aria-pressed={edges}>
              边线
            </button>
            <button type="button" className={`chip ${tangent ? 'on' : ''}`} onClick={() => setTangent(!tangent)} aria-pressed={tangent}>
              相切边
            </button>
            <button type="button" className={`chip ${grid ? 'on' : ''}`} onClick={() => setGrid(!grid)} aria-pressed={grid}>
              1 mm 网格
            </button>
          </div>
        </div>

        <div className={`vt vt-section ${secOn ? 'on' : ''}`}>
          <button type="button" className={`chip ${secOn ? 'on' : ''}`} onClick={() => setSecOn(!secOn)} aria-pressed={secOn}>
            <Icon name="scissors" size={13} /> 剖切
          </button>
          {secOn ? (
            <>
              <Segmented<SectionAxis>
                size="sm"
                ariaLabel="剖切方向"
                value={secAxis}
                onChange={setAxis}
                options={(['length', 'width', 'thickness'] as const).map((a) => ({
                  value: a,
                  label: `${a === 'length' ? '长度' : a === 'width' ? '宽度' : '厚度'} ${sectionRange(model, a)[2]}`,
                }))}
              />
              <input
                className="range"
                type="range"
                min={lo}
                max={hi}
                step={0.01}
                value={secPos}
                onChange={(e) => setSecPos(Number(e.target.value))}
                aria-label="剖切位置"
              />
              <span className="mono vt-val">
                {axisName} = {secPos.toFixed(2)} mm
              </span>
              {isU50 && secAxis === 'length' ? (
                <>
                  <button type="button" className="chip" onClick={() => setSecPos(3.408)} title="T0 through_holes[0] u_center">
                    孔 1 中心
                  </button>
                  <button type="button" className="chip" onClick={() => setSecPos(17.72)} title="T0 through_holes[1] u_center">
                    孔 2 中心
                  </button>
                </>
              ) : null}
              {!isU50 && secAxis === 'thickness' ? (
                <button type="button" className="chip" onClick={() => setSecPos(2.15)} title="凹区底面 z = 2.0 之上 0.15 mm">
                  纹理根部
                </button>
              ) : null}
            </>
          ) : null}
        </div>

        {mode === 'draft' ? (
          <div className="legend">
            <div className="legend-t">面相对拔模方向倾角（0° = 竖直壁）</div>
            {/* square-root scale: spreads 0–10°, where draft decisions are made, and keeps 0° / 3° apart */}
            <div className="legend-bar" style={{ background: `linear-gradient(90deg, ${DRAFT_LEGEND.map((s) => `${s.color} ${Math.sqrt(s.deg / 60) * 100}%`).join(', ')})` }} />
            <div className="legend-ticks mono">
              {[0, 3, 10, 20, 35, 60].map((d) => (
                <span key={d} style={{ left: `${Math.sqrt(d / 60) * 100}%` }}>
                  {d}°
                </span>
              ))}
            </div>
            <div className="legend-level">
              <span className="legend-sw" /> 水平面（&gt; 80°）
            </div>
          </div>
        ) : null}

        <div className="vt vt-info mono">
          {readyHere ? (
            <>
              <span className="vt-info-name">{pk ? `${PATTERN_LABEL[pk].name} · ${model.file}` : isV24 ? 'V24 · v24_straight_tab.glb' : 'U50 · u50_v03.glb'}</span>
              <span>{readyHere.triangles.toLocaleString()} 三角面</span>
              <span>弦差 {(isU50 ? meta?.linear_deflection_mm : isV24 ? v24.meta?.linear_deflection_mm : pMesh?.linear_deflection_mm) ?? '—'} mm</span>
              <span>{(isU50 ? meta?.brep_faces : isV24 ? v24.meta?.brep_faces : pMesh?.brep_faces) ?? '—'} B-rep 面</span>
              <span>加载 {(readyHere.ms / 1000).toFixed(2)} s</span>
            </>
          ) : (
            <span>加载中…</span>
          )}
        </div>

        {probe ? (
          <div className="probe mono" style={{ left: probe.sx + 16, top: probe.sy + 16 }}>
            <div>
              X {probe.x.toFixed(3)} · Y {probe.y.toFixed(3)} · Z {probe.z.toFixed(3)} mm
            </div>
            <div className="probe-lean">
              <span className="probe-sw" style={{ background: probe.leanDeg >= 80 ? '#c9ccd1' : undefined }} data-deg={probe.leanDeg} />
              面倾角 {probe.leanDeg.toFixed(1)}°{probe.leanDeg >= 80 ? '（水平面）' : probe.leanDeg < 0.5 ? '（竖直壁）' : ''}
            </div>
          </div>
        ) : null}
      </div>

      <aside className="inspector">
        <div className="tabs" role="tablist">
          {(isU50
            ? ([
                ['ledger', '测量台账'],
                ['audit', `审计账本 ${events.length + session.length}`],
                ['tree', `特征树 ${plan?.ops?.length ?? ''}`],
              ] as const)
            : isV24
              ? ([
                  ['family', '外形族选型 · BIC'],
                  ['gate', '质量门 · 盲区'],
                  ['coldstart', '遮挡确认 · E2E'],
                ] as const)
              : ([
                  ['process', '工艺参数卡'],
                  ['ops', `CAD 特征 ${pSum?.cad_features ?? ''}`],
                ] as const)
          ).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {l}
            </button>
          ))}
        </div>

        {isV24 && tab === 'family' ? <V24SelectionPane r={v24.report} reg={v24.reg} /> : null}
        {isV24 && tab === 'gate' ? <V24QualityPane r={v24.report} meta={v24.meta} /> : null}
        {isV24 && tab === 'coldstart' ? <ColdStartPane /> : null}
        {pk && tab === 'process' ? <PatternProcessPane key={pk} k={pk} s={pSum} mesh={pMesh} ops={ops[pk] ?? null} /> : null}
        {pk && tab === 'ops' ? <PatternFeaturePane key={pk} ops={ops[pk] ?? null} /> : null}

        {isU50 && tab === 'ledger' ? (
          <div className="tabpane">
            <div className="dims">
              <div className="dims-v mono">
                21.60 <i>×</i> 8.00 <i>×</i> 2.25
              </div>
              <div className="dims-l">外形 L × W × T · mm（STEP 回读）</div>
            </div>
            <div className="stat-grid">
              <Stat label="体积" value={brep ? brep.volume_mm3.toFixed(3) : '—'} unit="mm³" />
              <Stat label="表面积" value={brep ? brep.surface_area_mm2.toFixed(2) : '—'} unit="mm²" />
              <Stat label="实体" value={t0 ? `${t0.solid_count} · 水密` : '—'} tone="ok" />
              <Stat label="B-rep 面 / 边" value={brep ? `${brep.face_count} / ${brep.edge_count}` : '—'} />
              <Stat label="自由边 · 非流形" value={brep ? `${brep.free_edges} · ${brep.non_manifold_edges}` : '—'} tone="ok" />
              <Stat label="左右面积差" value={brep ? brep.symmetry.global.area_diff_pct.toFixed(2) : '—'} unit="%" />
            </div>

            <h4 className="sub-h">尾墙剖面 · 3° 单拔模</h4>
            <div className="wallbox">
              <div className="wall-v mono">
                {maxStep.toFixed(3)} <span>mm 最大台阶</span>
              </div>
              <div className="wall-meta">
                <Pill tone={wall?.status === 'PASS' ? 'ok' : 'warn'}>{wall?.status ?? '…'}</Pill>
                <span className="mono">
                  {singleWall} / {stations.length} 站单壁 · z {wall?.z_lo_mm} – {wall?.z_hi_mm} mm
                </span>
              </div>
              <div className="wall-strip" aria-hidden>
                {stations.map((s: any, i: number) => (
                  <span key={i} className={s.single_wall && s.max_step_mm === 0 ? 'ok' : 'bad'} title={`站点 ${i + 1}: ${s.drafts_deg.join(', ')}° · 台阶 ${s.max_step_mm} mm`} />
                ))}
              </div>
            </div>

            <h4 className="sub-h">规格核对（T0）</h4>
            {spec ? (
              <div className="kvs">
                <KV k="长度偏差" v={`${spec.length_diff_mm.toFixed(3)} mm`} />
                <KV k="宽度偏差" v={`${spec.width_diff_mm.toFixed(4)} mm`} />
                <KV k="尾凸台厚" v={`${spec.tail_boss_measured_T_mm} mm（期望 ${spec.tail_boss_expected_T_mm}，Δ ${spec.tail_boss_diff_mm}）`} />
                <KV k="头尖偏差" v={`${spec.head_tip_diff_mm} mm`} />
                <KV k="贯穿通孔" v={`${spec.through_holes_measured} / ${spec.through_holes_expected}`} tone="ok" />
                <KV k="字符极性" v={`实测 ${spec.logo_polarity_measured} · 期望 ${spec.logo_polarity_expected}`} tone="ok" />
              </div>
            ) : null}

            <h4 className="sub-h">拔模组与关键读数</h4>
            <div className="kvs">
              <KV k="拔模_外形" v="10.5°（相切链）" />
              <KV k="拔模_孔壁窄框" v="3.0°（H01 / H02）" />
              <KV k="基准_分型中面" v="z = 1.125 mm" />
              <KV k="腿端圆角 H02" v="0.2489 mm · σ 0.0027" />
              <KV k="防滑凹区" v="8.3916 – 12.4587 mm" />
              <KV k="框条内盆深" v="0.2105 mm · 35°" />
              <KV k="字符压字" v="recessed · 0.16 mm · 1.0°" />
            </div>
          </div>
        ) : null}

        {isU50 && tab === 'audit' ? (
          <div className="tabpane">
            <div className="ledger-head">
              <div className="mono t-dim small">evidence_gate.audit_ledger.v1 · DELIVERY_MANIFEST.clamps_and_overrides</div>
              <div className="chips">
                <button type="button" className={`chip ${filter === 'all' ? 'on' : ''}`} onClick={() => setFilter('all')}>
                  全部 {events.length}
                </button>
                {Object.entries(counts).map(([a, n]) => (
                  <button key={a} type="button" className={`chip ${filter === a ? 'on' : ''}`} onClick={() => setFilter(a)}>
                    {ACTION_CN[a] ?? a} {n}
                  </button>
                ))}
                {session.length ? (
                  <button type="button" className={`chip ${filter === 'session' ? 'on' : ''}`} onClick={() => setFilter('session')}>
                    本会话 {session.length}
                  </button>
                ) : null}
              </div>
            </div>
            <ul className="ledger">
              {(filter === 'session' ? [] : events.filter((e) => filter === 'all' || e.action === filter)).map((r, i) => (
                <LedgerRow key={`m${i}`} r={r} />
              ))}
              {(filter === 'all' || filter === 'session' ? session : session.filter((e) => e.action === filter)).map((r, i) => (
                <LedgerRow key={`s${i}`} r={r} session />
              ))}
            </ul>
          </div>
        ) : null}

        {isU50 && tab === 'tree' ? (
          <div className="tabpane">
            <div className="tree-head">
              <span className="mono t-dim small">{plan?.schema} · {plan?.part?.material}</span>
              <div className="chips">
                {Object.entries(opCounts).map(([k, n]) => (
                  <span key={k} className="chip static">
                    {OP_CN[k] ?? k} {n}
                  </span>
                ))}
              </div>
            </div>
            <ol className="tree">
              {(plan?.provenance ?? []).map((pv: any, i: number) => {
                const op = plan.ops[i];
                const k = op ? op.op + (op.mode ? `:${op.mode}` : '') : '';
                return (
                  <li key={i}>
                    <span className="tree-i mono">{String(i + 1).padStart(2, '0')}</span>
                    <span className={`tree-op op-${(op?.op ?? '').replace(':', '-')}`}>{OP_CN[k] ?? k}</span>
                    <span className="tree-n">
                      <span className="mono tree-h">{(pv.handles ?? []).join(', ').replace(/stage2:/g, '')}</span>
                      <span className="tree-note">{pv.note}</span>
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        ) : null}
      </aside>
    </div>
  );
}
