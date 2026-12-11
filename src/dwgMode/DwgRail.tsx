/* Left rail for the DWG → SolidWorks mode: four steps + confirmation progress. Rendered by App in the shared rail. */
import { useEffect } from 'react';
import { Icon } from '../components/Icon';
import { countsOf } from './confirm';
import { STATUS_CN } from './data';
import { ensureLoaded, gotoStep, useDwg, type DwgStep } from './store';
import type { HcStatus } from './types';

export const DWG_STEPS: { id: DwgStep; name: string; caption: string }[] = [
  { id: 1, name: '老图批量预审体检', caption: '3 包 · 35 图 · 141 缺陷 · CRC 拦截' },
  { id: 2, name: '缺陷与工程假设确认', caption: '57 条高风险 · 四态确认 · 写回 API' },
  { id: 3, name: '3D 零件审阅台', caption: '9 件实机 SolidWorks · Three.js' },
  { id: 4, name: '3D→2D 三色闭环质检', caption: '蓝 / 红 / 橙 · Track A + B' },
];

export function DwgRail() {
  const s = useDwg();
  useEffect(() => {
    void ensureLoaded();
  }, []);
  const items = s.order.map((c) => s.items[c]);
  const highPending = items.filter((it) => it.assumption.risk_level === 'high' && it.record.status === 'pending_user').length;
  const status = (id: DwgStep): 'done' | 'active' | 'warn' | 'idle' => {
    if (id === s.step) return 'active';
    if (id === 2 && s.data && highPending > 0 && s.visited.includes(1)) return 'warn';
    return s.visited.includes(id) ? 'done' : 'idle';
  };
  return (
    <div className="rail-top">
      <div className="rail-proj">
        <span>通用工业总成 Demo</span>
        <Icon name="chevronRight" size={11} />
        <span className="mono">Pack 1 · TLJ300-01-01</span>
        <Icon name="chevronRight" size={11} />
        <span>SW 2024 实机交付</span>
      </div>
      <ol className="steps">
        {DWG_STEPS.map((st) => {
          const k = status(st.id);
          return (
            <li key={st.id}>
              <button type="button" className={`step st-${k}`} data-dwg-step={st.id} onClick={() => gotoStep(st.id)} aria-current={st.id === s.step ? 'step' : undefined}>
                <span className="step-num mono">{k === 'done' ? <Icon name="check" size={13} /> : k === 'warn' ? <Icon name="warn" size={13} /> : `0${st.id}`}</span>
                <span className="step-text">
                  <span className="step-name">{st.name}</span>
                  <span className="step-cap">{st.caption}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const TONE: Record<HcStatus, string> = { pending_user: 'warn', confirmed: 'ok', overridden: 'ac', rejected: 'bad' };

export function DwgRailFoot() {
  const s = useDwg();
  const items = s.order.map((c) => s.items[c]);
  const all = countsOf(items);
  const high = items.filter((it) => it.assumption.risk_level === 'high');
  const hc = countsOf(high);
  const decidedHigh = high.length - hc.pending_user;
  const sum = s.data?.live.summary;
  return (
    <div className="rail-foot">
      <div className="rail-card">
        <div className="rail-card-h">确认进度 · photocad.human_confirmation/1</div>
        <div className="dwg-rail-prog" title={`高风险 ${decidedHigh} / ${high.length} 已决定`}>
          {(['confirmed', 'overridden', 'rejected'] as HcStatus[]).map((k) => (
            <i key={k} className={`t-${TONE[k]}`} style={{ width: `${high.length ? (hc[k] / high.length) * 100 : 0}%` }} />
          ))}
        </div>
        <div className="kv">
          <span className="kv-k">高风险</span>
          <span className="kv-v mono">{high.length ? `${decidedHigh} / ${high.length} 已决定` : '—'}</span>
        </div>
        {(Object.keys(all) as HcStatus[]).map((k) => (
          <div className="kv" key={k}>
            <span className="kv-k">
              <span className={`dwg-dot t-${TONE[k]}`} /> {STATUS_CN[k]} <span className="mono t-dim">{k}</span>
            </span>
            <span className="kv-v mono">{items.length ? all[k] : '—'}</span>
          </div>
        ))}
        <div className="kv">
          <span className="kv-k">同步</span>
          <span className="kv-v">{s.mode === 'api' ? '本地 API · /api/dwg' : s.mode === 'local' ? '浏览器本地（API 离线）' : '…'}</span>
        </div>
      </div>
      <div className="rail-src">
        <div>数据源 SolidWorks 2024 实机首包{sum ? ` · ${sum.parts_ok}/${sum.parts_total} 零件 · 闭环 ${sum.closed_loop_passed}/${sum.parts_total}` : ''}</div>
        <div className="mono">{s.data ? `pack ${s.data.live.pack_id} · ${s.data.live.finished_at.replace('T', ' ')}` : '…'}</div>
      </div>
    </div>
  );
}
