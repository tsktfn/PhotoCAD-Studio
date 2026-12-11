/* 工作流 03 · 工程图 DWG/PDF → 3D 零件与总装 — preview of the reserved plugin slots.
   Nothing here is real customer data: the AssumptionLedger entry is an interface sample (same shape as Core's
   AssumptionEntry), the HLR overlay is a schematic. No customer name is built into the page. */
import { useState } from 'react';
import { ConfirmationCard, ConfirmationStatusPill } from '../components/ConfirmationCard';
import { Icon } from '../components/Icon';
import { Pill } from '../components/ui';
import { ASSUMPTION_SIGNOFF_TO_STATUS, assumptionConfirmation, type AssumptionEntry } from '../lib/confirmation';
import { WORKFLOW_BY_ID } from '../lib/workflows';

const SAMPLE: AssumptionEntry = {
  assumption_id: 'A-0001',
  category: 'omitted_feature_default',
  drawing_id: 'DWG-SAMPLE-001',
  target_feature: 'chamfer.C1',
  default_value: 'C0.5',
  unit: null,
  rationale: '图纸未注倒角，按技术要求“未注倒角 C0.5”处理',
  risk_level: 'medium',
  alternatives: ['C0.3', 'C1.0'],
  evidence_refs: ['sheet1:title_block', 'sheet1:notes'],
  customer_question_zh: '图纸未注倒角：孔口与外缘是否按 C0.5 处理？',
  signoff_status: 'pending_customer',
  signoff_note: null,
};

const DELIVERY = [
  { ext: 'SLDPRT', name: '零件 · 每个零件一个文件', note: '特征树按图纸尺寸驱动' },
  { ext: 'SLDASM', name: '总装 · 配合关系与爆炸视图', note: '由装配图明细栏与视图关系生成' },
  { ext: 'JSON', name: 'AssumptionLedger · 假设台账', note: '每条假设附签核状态与证据引用' },
  { ext: 'STP', name: 'STEP AP242 · 中性格式', note: '与 SolidWorks 文件同源导出' },
];

/* schematic part, drawing units = px in a 480 × 280 box */
function HlrSchematic({ t, layers }: { t: number; layers: { blue: boolean; red: boolean; orange: boolean } }) {
  const cut = 20 + t * 440;
  const outline = 'M40 60 H300 L360 120 H440 V220 H40 Z';
  return (
    <svg className="hlr-svg" viewBox="0 0 480 280" role="img" aria-label="HLR 叠图示意">
      <defs>
        <clipPath id="hlr-left">
          <rect x="0" y="0" width={cut} height="280" />
        </clipPath>
        <clipPath id="hlr-right">
          <rect x={cut} y="0" width={480 - cut} height="280" />
        </clipPath>
      </defs>
      <rect x="0" y="0" width="480" height="280" className="hlr-bg" />
      {layers.blue ? (
        <g clipPath="url(#hlr-left)" className="hlr-blue">
          <path d={outline} />
          <circle cx="120" cy="140" r="26" />
          <circle cx="400" cy="170" r="16" />
          <path d="M40 180 H300" className="hlr-hidden" />
        </g>
      ) : null}
      {layers.red ? (
        <g clipPath="url(#hlr-right)" className="hlr-red">
          <path d={outline} />
          <circle cx="120" cy="140" r="26" />
          <circle cx="404" cy="170" r="16" />
          <path d="M40 180 H300" className="hlr-hidden" />
        </g>
      ) : null}
      {layers.orange ? (
        <g className="hlr-orange">
          <rect x="378" y="148" width="48" height="44" rx="4" />
          <text x="402" y="210" textAnchor="middle">
            Δ 孔位（示意）
          </text>
        </g>
      ) : null}
      <line x1={cut} y1="8" x2={cut} y2="272" className="hlr-cut" />
    </svg>
  );
}

export function MechanicalPreview() {
  const wf = WORKFLOW_BY_ID.mechanical;
  const [t, setT] = useState(0.5);
  const [layers, setLayers] = useState({ blue: true, red: true, orange: true });
  const model = assumptionConfirmation(SAMPLE);
  const toggle = (k: keyof typeof layers) => setLayers((l) => ({ ...l, [k]: !l[k] }));

  return (
    <div className="page mech">
      <div className="page-main">
        <div className="preview-banner">
          <Icon name="lock" size={14} />
          <span>
            <b>预览 · 插件槽位已预留</b> — 工程图线（机械零件 / 总装）尚未接入；本页展示统一前端为它预留的组件与接口。示例数据均为接口样例，不对应任何真实图纸或客户。
          </span>
        </div>
        <div className="page-head">
          <div>
            <div className="eyebrow mono">工作流 {wf.index} · 预留</div>
            <h1>{wf.title}</h1>
            <p className="lede">
              读入 {wf.input}，逐条记录读图假设并交人工签核，输出 {wf.output}。与照片线共用同一套确认卡、审计账本与交付面板。
            </p>
          </div>
        </div>

        <div className="mech-grid">
          <section className="mech-card">
            <header className="mech-h">
              <span className="mech-n mono">A</span>
              <h3>AssumptionLedger 审核卡</h3>
              <Pill tone="ok" icon="check">
                接口就绪
              </Pill>
            </header>
            <ConfirmationCard model={model} defaultLabel="默认" disabledReason="接口示例：接入读图后由审核人在此签核">
              <div className="cc-sample mono">
                {SAMPLE.drawing_id} · {SAMPLE.category} · risk={SAMPLE.risk_level} · evidence {SAMPLE.evidence_refs.join(', ')}
              </div>
            </ConfirmationCard>
            <table className="fit-table map-table">
              <thead>
                <tr>
                  <th>Core SIGNOFF_STATUSES</th>
                  <th>ConfirmationStatus</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(ASSUMPTION_SIGNOFF_TO_STATUS).map(([k, v]) => (
                  <tr key={k}>
                    <td className="mono">{k}</td>
                    <td>
                      <ConfirmationStatusPill status={v} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="mech-card">
            <header className="mech-h">
              <span className="mech-n mono">B</span>
              <h3>HLR 三色叠图滑块</h3>
              <Pill tone="neutral" icon="lock">
                预留 · 示意
              </Pill>
            </header>
            <div className="hlr-wrap">
              <HlrSchematic t={t} layers={layers} />
              <span className="hlr-lab l">图纸线</span>
              <span className="hlr-lab r">模型 HLR 投影</span>
            </div>
            <div className="hlr-ctl">
              <input className="range hlr-range" type="range" min={0} max={1} step={0.01} value={t} onChange={(e) => setT(Number(e.target.value))} aria-label="叠图分割位置" />
              <div className="chips">
                <button type="button" className={`chip hlr-chip blue ${layers.blue ? 'on' : ''}`} onClick={() => toggle('blue')} aria-pressed={layers.blue}>
                  <i /> 蓝 · 图纸线
                </button>
                <button type="button" className={`chip hlr-chip red ${layers.red ? 'on' : ''}`} onClick={() => toggle('red')} aria-pressed={layers.red}>
                  <i /> 红 · 模型投影
                </button>
                <button type="button" className={`chip hlr-chip orange ${layers.orange ? 'on' : ''}`} onClick={() => toggle('orange')} aria-pressed={layers.orange}>
                  <i /> 橙 · 偏差
                </button>
              </div>
            </div>
            <p className="pt-honest">示意图形，非真实零件；接入后蓝线来自 DWG / PDF 矢量，红线来自 3D 模型的隐藏线消除（HLR）投影。</p>
          </section>

          <section className="mech-card mech-wide">
            <header className="mech-h">
              <span className="mech-n mono">C</span>
              <h3>SolidWorks 交付槽</h3>
              <Pill tone="neutral" icon="lock">
                预留
              </Pill>
            </header>
            <ul className="slots">
              {DELIVERY.map((d) => (
                <li key={d.ext} className="slot">
                  <span className={`ftag ftag-${d.ext.toLowerCase()}`}>{d.ext}</span>
                  <span className="file-m">
                    <span className="file-n">{d.name}</span>
                    <span className="file-s">{d.note}</span>
                  </span>
                  <span className="slot-st mono">待接入</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      <aside className="inspector">
        <section className="panel">
          <header className="panel-h">
            <h3>插件槽位</h3>
            <span className="mono small t-dim">{wf.slots.length} 个</span>
          </header>
          <ul className="slot-reg">
            {wf.slots.map((s) => (
              <li key={s.id}>
                <div className="slot-reg-h">
                  <span className={`slot-dot ${s.state}`} />
                  <span className="strong">{s.title}</span>
                  <span className={`mono small ${s.state === 'ready' ? 't-ok' : 't-dim'}`}>{s.state === 'ready' ? 'ready' : 'reserved'}</span>
                </div>
                <div className="mono small t-dim">{s.contract}</div>
                <div className="small">{s.note}</div>
              </li>
            ))}
          </ul>
        </section>
        <section className="panel">
          <header className="panel-h">
            <h3>与照片线共用</h3>
          </header>
          <div className="panel-b">
            <div className="kvs">
              <div className="kv">
                <span className="kv-k">确认组件</span>
                <span className="kv-v mono small">ConfirmationCard</span>
              </div>
              <div className="kv">
                <span className="kv-k">状态机</span>
                <span className="kv-v mono small">pending_user / confirmed / overridden / rejected</span>
              </div>
              <div className="kv">
                <span className="kv-k">信封契约</span>
                <span className="kv-v mono small">photocad_studio.confirmation/1</span>
              </div>
              <div className="kv">
                <span className="kv-k">审计</span>
                <span className="kv-v mono small">evidence_gate.audit_ledger.v1</span>
              </div>
            </div>
            <p className="small t-dim" style={{ marginTop: 8 }}>
              客户、图号、零件名均由读图入口在运行时填入；前端不内置任何客户名称。
            </p>
          </div>
        </section>
      </aside>
    </div>
  );
}
