/* Step 4 · T1 冷启动跨件 E2E (v0.5.1).
   Large-figure view of the three archived acceptance sheets (read-only copies in public/demo/coldstart_e2e) with the
   numbers from acceptance.json beside them. Studio re-runs nothing here: the photo line, the solver and the OCCT
   watertight checks ran in E:\DWG-2D-3D-cache\photocad_phase1_coldstart_e2e; this page only reads their output. */
import { useState, type ReactNode } from 'react';
import { COLD_FIGS, FAMILY_REJECT_RMS_MM, U50Routes, UnseenCards, V24ConfirmLoop, useColdStart } from '../components/ColdStartE2E';
import { Icon } from '../components/Icon';
import { Lightbox } from '../components/Lightbox';
import { ZoomImage } from '../components/PanZoom';
import { Segmented } from '../components/ui';

type Fig = (typeof COLD_FIGS)[number]['key'];

const NOTE: Record<Fig, string> = {
  v24: '左：V24 真实挂衣照（头端被拉头遮住）→ 只拟合可见轮廓、拒绝猜总长，回执 pending_user；右：人工输入总长后同一回执变为已决，生成水密实体。',
  unseen: '三款求解器从未见过的拉片外形（0.025 mm/px 受控掩膜，真值不给求解器）：两款正对照拟合到 µm 级，六瓣星形负对照被拒绝建模。',
  u50: '同 8 张 U50 照片，分别走 SAM3 与 SynthLab v2 两条分割路线，与 v0.3 参考逐尺寸对照，两条路线都得到水密实体。',
};

export function ColdStartView({ tabs }: { tabs: ReactNode }) {
  const { doc, err } = useColdStart();
  const [fig, setFig] = useState<Fig>('v24');
  const [lb, setLb] = useState<number | null>(null);
  const F = COLD_FIGS.find((x) => x.key === fig)!;
  const f = (v: number, d: number) => v.toFixed(d);

  return (
    <div className="page" data-testid="coldstart-view">
      <div className="page-main">
        {tabs}
        <div className="page-head">
          <div>
            <div className="eyebrow mono">STEP 04 · T1 冷启动端到端</div>
            <h1>没见过的零件 · 照片直出水密 CAD</h1>
            <p className="lede">
              同一条照片线直接处理训练与调参都没碰过的零件：看不全就停下来问人（pending_user），外形族解释不了就拒绝建模，能解释的拟合到 µm 级并通过水密与 STEP 回读检查。
            </p>
          </div>
          <div className="page-actions">
            <Segmented<Fig>
              ariaLabel="验收图"
              value={fig}
              onChange={setFig}
              options={[
                { value: 'v24', label: 'V24 遮挡确认' },
                { value: 'unseen', label: '3 款新拉片盲测' },
                { value: 'u50', label: 'U50 两路分割' },
              ]}
            />
          </div>
        </div>

        {err ? <div className="cs-err small t-bad">冷启动验收数据缺失：{err}</div> : null}
        {doc ? (
          <div className="kpis">
            <div className="kpi kpi-hero">
              <div className="kpi-v mono kpi-v-sm">pending_user</div>
              <div className="kpi-l">V24 头端遮挡 · 拒绝猜长</div>
              <div className="kpi-s mono">length_mm = null · 不建模</div>
            </div>
            <div className="kpi kpi-ok">
              <div className="kpi-v mono">{doc.v24.watertight.free_edges}</div>
              <div className="kpi-l">V24 自由边 · 水密</div>
              <div className="kpi-s mono">
                {doc.v24.watertight.faces} 面 · STEP 体积差 {doc.v24.watertight.step_roundtrip.volume_rel_diff.toExponential(1)}
              </div>
            </div>
            <div className="kpi kpi-ok">
              <div className="kpi-v mono">
                2<span>/ 2</span>
              </div>
              <div className="kpi-l">新外形正对照 · µm 级</div>
              <div className="kpi-s mono">
                RMS {f(doc.rectangle.rms_mm * 1000, 1)} / {f(doc.taper.rms_mm * 1000, 1)} µm
              </div>
            </div>
            <div className="kpi">
              <div className="kpi-v mono">
                1<span>/ 1</span>
              </div>
              <div className="kpi-l">负对照拒绝建模</div>
              <div className="kpi-s mono">
                RMS {f(doc.star.best_rms_mm, 2)} &gt; {FAMILY_REJECT_RMS_MM.toFixed(2)} mm
              </div>
            </div>
            <div className="kpi">
              <div className="kpi-v mono">
                2<span>/ 2</span>
              </div>
              <div className="kpi-l">U50 两路分割 · 水密</div>
              <div className="kpi-s mono">
                RMS {f(doc.u50.u50_sam3.rms_mm, 3)} / {f(doc.u50.u50_v2_final.rms_mm, 3)} mm
              </div>
            </div>
          </div>
        ) : null}

        <div className="blind-card">
          <div className="blind-h">
            <div className="blind-t">
              <span className="strong">{F.title}</span>
              <span className="mono t-dim small">
                {F.caption} · {F.w} × {F.h}
              </span>
            </div>
            <button type="button" className="chip" onClick={() => setLb(COLD_FIGS.indexOf(F))}>
              <Icon name="fit" size={12} /> 原图
            </button>
          </div>
          <ZoomImage
            key={F.src}
            src={F.src}
            w={F.w}
            h={F.h}
            alt={F.title}
            className="blind-zoom cs-zoom"
            overlay={
              <div className="blind-note">
                <Icon name="eye" size={13} />
                <span>{NOTE[fig]}</span>
              </div>
            }
          />
        </div>

        {doc ? (
          <div className="cs-detail" data-fig={fig}>
            {fig === 'v24' ? <V24ConfirmLoop a={doc} /> : null}
            {fig === 'unseen' ? <UnseenCards a={doc} /> : null}
            {fig === 'u50' ? <U50Routes a={doc} /> : null}
          </div>
        ) : null}
      </div>

      <aside className="inspector">
        <div className="panel-h flat">
          <h3>验收要点</h3>
        </div>
        <ul className="cs-points small">
          <li>
            <b>不猜：</b>V24 挂衣照头端被拉头遮住，系统只报可见轮廓长度、不报总长，确认回执停在 pending_user；p9 为侧棱视角，自动剔除。
          </li>
          <li>
            <b>可闭环：</b>输入总长后同一回执（账本头 / 审计哈希绑定不变）变为已决，生成单实体、0 自由边、STEP 回读体积一致的水密模型。
          </li>
          <li>
            <b>不硬套：</b>六瓣星形没有外形族能解释（最佳 RMS 远超 {FAMILY_REJECT_RMS_MM.toFixed(2)} mm 门限），直接拒绝出实体。
          </li>
          <li>
            <b>如实：</b>V24 验收用的总长是测试覆盖值（acceptance_fixture，NOT measured）；新外形来自受控掩膜，不是实拍；U50 B 路线边框宽偏差照列。
          </li>
        </ul>
        <div className="panel-h flat">
          <h3>验收原图</h3>
        </div>
        <div className="thumbs cs-thumbs">
          {COLD_FIGS.map((it, i) => (
            <button key={it.src} type="button" className={`thumb ${it.key === fig ? 'on' : ''}`} onClick={() => setLb(i)}>
              <img src={it.thumb} alt={it.title} />
              <span>{it.title}</span>
            </button>
          ))}
        </div>
        <div className="small t-dim mono cs-src">
          来源：E:\DWG-2D-3D-cache\photocad_phase1_coldstart_e2e\（只读）→ public/demo/coldstart_e2e/ · SHA-256 复核见 asset_index_v051.json
        </div>
      </aside>
      {lb !== null ? <Lightbox items={COLD_FIGS} index={lb} onIndex={setLb} onClose={() => setLb(null)} /> : null}
    </div>
  );
}
