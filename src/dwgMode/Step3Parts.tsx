/* Step 3 · SolidWorks 实机首包三维复核台 — the 9 parts SolidWorks really built (version code 17000 = SW 2024),
   reopened 20/20 with 0 errors / 0 warnings, each shown from its archived STEP with the part's own origin kept. */
import { useState } from 'react';
import { Icon } from '../components/Icon';
import { Pill, Segmented, fmtBytes } from '../components/ui';
import type { Theme } from '../lib/types';
import { PartViewer, VIEW_KEYS, type ShadeMode, type ViewKey } from './PartViewer';
import { DWG_BASE, PART_LABEL, pct, shortHash } from './data';
import { gotoStep, selectPart, useDwg } from './store';
import type { ClosedLoopPart, LivePart, ModelMeta } from './types';

const SW_YEAR: Record<number, string> = { 17000: 'SW 2024' };
export const lightOf = (cl: ClosedLoopPart | undefined) => (cl?.verdict === 'pass_with_explained_deviations' ? 'asm' : cl?.verdict === 'pass' ? 'pass' : 'fail');

export function Step3Parts({ theme }: { theme: Theme }) {
  const s = useDwg();
  const d = s.data!;
  const parts = d.live.parts;
  const pid = parts.some((p) => p.part_id === s.part) ? s.part : parts[0].part_id;
  const live = parts.find((p) => p.part_id === pid)!;
  const meta = d.models.parts.find((m) => m.part_id === pid)!;
  const cl = d.closedLoop.find((c) => c.part_id === pid);
  const [mode, setMode] = useState<ShadeMode>('metal');
  const [view, setView] = useState<{ key: ViewKey; nonce: number }>({ key: 'iso', nonce: 0 });
  const [showBox, setShowBox] = useState(true);
  const [showOrigin, setShowOrigin] = useState(true);
  const reopenOk = d.live.reopen.filter((r) => r.ok && r.errors === 0 && r.warnings === 0).length;

  return (
    <div className="page">
      <div className="page-main dwg-p3-main">
        <div className="page-head">
          <div>
            <div className="eyebrow mono">工作流 03 · STEP 03 · SolidWorks 实机首包</div>
            <h1>三维复核台 · 9 件实机零件</h1>
            <p className="lede">
              SolidWorks 实机建模、存为 2024 格式（版本码 17000），再由 SW 重新打开核验：{reopenOk}/{d.live.reopen.length} 个文件 0 错 0 警。
              三维模型由交付 STEP 细分而来，保留零件自身原点与坐标（Y 向上，单位 mm）。
            </p>
          </div>
          <div className="page-actions">
            <button type="button" className="btn" onClick={() => gotoStep(2)}>
              <Icon name="arrowLeft" size={14} /> 确认卡
            </button>
            <button type="button" className="btn btn-primary" onClick={() => gotoStep(4)}>
              闭环比对 <Icon name="arrowRight" size={14} />
            </button>
          </div>
        </div>

        <div className="dwg-p3">
          <ul className="dwg-plist" aria-label="零件列表">
            {parts.map((p) => {
              const c = d.closedLoop.find((x) => x.part_id === p.part_id);
              const m = d.models.parts.find((x) => x.part_id === p.part_id);
              const ro = d.live.reopen.find((r) => r.file === p.delivery.file);
              const light = lightOf(c);
              return (
                <li key={p.part_id}>
                  <button type="button" className={`dwg-pitem ${p.part_id === pid ? 'on' : ''}`} onClick={() => selectPart(p.part_id)} aria-pressed={p.part_id === pid}>
                    <span className={`dwg-light l-${light}`} title={c?.verdict}>
                      {light === 'asm' ? 'pass+ASM' : light}
                    </span>
                    <span className="dwg-pitem-b">
                      <span className="dwg-pitem-t mono">{p.part_id}</span>
                      <span className="dwg-pitem-badges">
                        <span className="dwg-badge b-sw" title={`delivery.version_code=${p.delivery.version_code}`}>
                          {SW_YEAR[p.delivery.version_code] ?? 'SW'} · {p.delivery.version_code}
                        </span>
                        {ro ? (
                          <span className={`dwg-badge ${ro.ok && !ro.errors && !ro.warnings ? 'b-ok' : 'b-bad'}`} title="SolidWorks 重新打开核验">
                            重开 {ro.errors} 错 {ro.warnings} 警
                          </span>
                        ) : null}
                      </span>
                      {m ? <span className="mono tiny t-dim">{m.size_mm.map((v) => +v.toFixed(2)).join(' × ')} mm</span> : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="dwg-stage">
            <div className="dwg-stage-bar">
              <Segmented<ShadeMode>
                size="sm"
                ariaLabel="显示模式"
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'metal', label: '金属' },
                  { value: 'wire', label: '线框' },
                ]}
              />
              <div className="dwg-views" role="group" aria-label="标准视图">
                {VIEW_KEYS.map((v) => (
                  <button key={v.key} type="button" className={`chip ${view.key === v.key ? 'on' : ''}`} title={v.hint} onClick={() => setView({ key: v.key, nonce: view.nonce + 1 })}>
                    {v.cn}
                  </button>
                ))}
              </div>
              <label className="dwg-check">
                <input type="checkbox" checked={showBox} onChange={(e) => setShowBox(e.target.checked)} /> 包围盒
              </label>
              <label className="dwg-check">
                <input type="checkbox" checked={showOrigin} onChange={(e) => setShowOrigin(e.target.checked)} /> 原点
              </label>
            </div>
            <PartViewer url={meta.glb.path} bbox={meta.bbox_mm} theme={theme} mode={mode} view={view} showBox={showBox} showOrigin={showOrigin} label={pid} />
            <div className="dwg-readout mono">
              <div>
                <span className="t-dim">零件</span> {pid}
              </div>
              <div>
                <span className="t-dim">尺寸</span> X {meta.size_mm[0].toFixed(2)} · Y {meta.size_mm[1].toFixed(2)} · Z {meta.size_mm[2].toFixed(2)} mm
              </div>
              <div>
                <span className="t-dim">包围盒</span> [{meta.bbox_mm[0].map((v) => +v.toFixed(2)).join(', ')}] → [{meta.bbox_mm[1].map((v) => +v.toFixed(2)).join(', ')}]
              </div>
              <div>
                <span className="t-dim">原点</span> 零件局部原点 (0, 0, 0) · 基准草图面 {live.base_sketch_plane}
              </div>
            </div>
          </div>
        </div>
      </div>

      <aside className="inspector">
        <PartInspector live={live} meta={meta} cl={cl} />
      </aside>
    </div>
  );
}

function PartInspector({ live, meta, cl }: { live: LivePart; meta: ModelMeta; cl: ClosedLoopPart | undefined }) {
  const s = useDwg();
  const d = s.data!;
  const ro = d.live.reopen.filter((r) => r.file.startsWith(`${live.part_id}.`));
  const drw = d.live.drawings.find((x) => x.drawing_id === live.part_id);
  const sk = Object.entries(live.sketch_statuses);
  const codes = [...new Set(sk.map(([, v]) => v))];
  const a = d.live.assembly;
  const light = lightOf(cl);
  return (
    <>
      <section className="panel">
        <header className="panel-h">
          <h3 className="mono">{PART_LABEL(live.part_id)}</h3>
          {light === 'asm' ? (
            <Pill tone="warn" icon="hand">
              pass+ASM
            </Pill>
          ) : (
            <Pill tone="ok" icon="check">
              pass
            </Pill>
          )}
        </header>
        <div className="panel-b">
          <div className="kv">
            <span className="kv-k">交付文件</span>
            <span className="kv-v mono">{live.delivery.file}</span>
          </div>
          <div className="kv">
            <span className="kv-k">版本码 / 文件头</span>
            <span className="kv-v mono">
              {live.delivery.version_code} / {live.delivery.file_format_head} · {SW_YEAR[live.delivery.version_code] ?? '—'}
            </span>
          </div>
          <div className="kv">
            <span className="kv-k">交付核验</span>
            <span className={`kv-v mono ${live.delivery.errors || live.delivery.warnings ? 't-bad' : 't-ok'}`}>
              {live.delivery.errors} 错 · {live.delivery.warnings} 警
            </span>
          </div>
          {ro.map((r) => (
            <div className="kv" key={r.file}>
              <span className="kv-k">SW 重新打开</span>
              <span className={`kv-v mono ${r.ok && !r.errors && !r.warnings ? 't-ok' : 't-bad'}`}>
                {r.file.split('.').pop()} · {r.errors} 错 {r.warnings} 警
              </span>
            </div>
          ))}
          <div className="kv">
            <span className="kv-k">建模耗时</span>
            <span className="kv-v mono">{live.seconds.toFixed(1)} s</span>
          </div>
          {drw ? (
            <div className="kv">
              <span className="kv-k">工程图 SLDDRW</span>
              <span className="kv-v mono">
                {drw.views} 视图 · {drw.dimensions} 尺寸 · {drw.compliance_passed ? '合规' : '待查'}
              </span>
            </div>
          ) : null}
          {cl ? (
            <button
              type="button"
              className="btn btn-sm dwg-full"
              onClick={() => {
                selectPart(live.part_id);
                gotoStep(4);
              }}
            >
              <Icon name="compare" size={14} /> 闭环比对 · 解释后 {pct(cl.explained_draw_score)}
            </button>
          ) : null}
        </div>
      </section>

      <section className="panel">
        <header className="panel-h">
          <h3>草图与告警</h3>
          <span className="mono tiny t-dim">{sk.length} 张草图</span>
        </header>
        <div className="panel-b">
          <div className="dwg-sk">
            {sk.map(([k, v]) => (
              <span key={k} className="dwg-sk-i mono" title={`${k} status=${v}`}>
                {k.replace(/^Sketch/, '')}
                <b>{v}</b>
              </span>
            ))}
          </div>
          <p className="tiny t-dim dwg-p">草图状态码原样来自 SolidWorks 实机报告（本件出现的值：{codes.join(', ')}）。</p>
          {live.warnings.length ? (
            <ul className="dwg-warns">
              {live.warnings.map((w, i) => (
                <li key={i} className="tiny">
                  <Icon name="warn" size={12} className="t-warn" /> {w}
                </li>
              ))}
            </ul>
          ) : (
            <div className="small t-ok">无建模告警</div>
          )}
        </div>
      </section>

      <section className="panel">
        <header className="panel-h">
          <h3>三维网格</h3>
          {meta.bbox_matches_live_build ? (
            <Pill tone="ok" icon="check">
              包围盒与实机一致
            </Pill>
          ) : null}
        </header>
        <div className="panel-b">
          <div className="kv">
            <span className="kv-k">实体 / B-rep 面</span>
            <span className="kv-v mono">
              {meta.solids} / {meta.brep_faces}
            </span>
          </div>
          <div className="kv">
            <span className="kv-k">三角面</span>
            <span className="kv-v mono">{meta.triangles.toLocaleString()}</span>
          </div>
          <div className="kv">
            <span className="kv-k">体积</span>
            <span className="kv-v mono">{(meta.volume_mm3 / 1000).toFixed(2)} cm³</span>
          </div>
          <div className="kv">
            <span className="kv-k">表面积</span>
            <span className="kv-v mono">{(meta.surface_area_mm2 / 100).toFixed(2)} cm²</span>
          </div>
          <div className="kv">
            <span className="kv-k">GLB</span>
            <span className="kv-v mono" title={meta.glb.sha256}>
              {fmtBytes(meta.glb.bytes)} · {shortHash(meta.glb.sha256)}
            </span>
          </div>
          <div className="kv">
            <span className="kv-k">源 STEP</span>
            <span className="kv-v mono" title={meta.source_step.sha256}>
              {fmtBytes(meta.source_step.bytes)} · {shortHash(meta.source_step.sha256)}
            </span>
          </div>
          <a className="btn btn-ghost btn-sm" href={meta.glb.path} download>
            <Icon name="download" size={14} /> 下载 GLB
          </a>
        </div>
      </section>

      <section className="panel">
        <header className="panel-h">
          <h3>总装 {a.assembly_id}</h3>
          <Pill tone={a.ok ? 'ok' : 'bad'} icon={a.ok ? 'check' : 'x'}>
            {a.delivery.version_code}
          </Pill>
        </header>
        <div className="panel-b">
          <div className="dwg-asm-stats">
            <span>
              <b className="mono">{a.component_count}</b> 零件
            </span>
            <span>
              <b className="mono">{a.mate_count}</b> 配合
            </span>
            <span>
              <b className="mono">{a.interference_count}</b> 干涉
            </span>
            <span>
              <b className="mono">{a.explode_step_count}</b> 爆炸步
            </span>
          </div>
          <div className="dwg-honest small">
            <Icon name="warn" size={13} /> {a.pose_note_zh}
          </div>
          <div className="kv">
            <span className="kv-k">交付核验</span>
            <span className="kv-v mono t-ok">
              {a.delivery.errors} 错 · {a.delivery.warnings} 警 · 重定向引用 {a.delivery.redirected_reference_count}
            </span>
          </div>
          <div className="kv">
            <span className="kv-k">实机耗时</span>
            <span className="kv-v mono">
              {Math.round(d.live.duration_s)} s · CAD {d.live.cad_revision}
            </span>
          </div>
          <p className="tiny t-dim dwg-p">网格来源：{DWG_BASE.replace('/demo/', 'public/demo/')}/models（OCP 细分，线性 {d.models.linear_deflection_mm} mm / 角度 {d.models.angular_deflection_rad} rad）。</p>
        </div>
      </section>
    </>
  );
}
