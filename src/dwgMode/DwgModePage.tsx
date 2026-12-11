/* 工作流 03 · 工程图 DWG/PDF → SolidWorks — real data from the archived SolidWorks live run (Pack 1, 9 parts) and the
   3-pack drawing audit. Everything in this folder is the DWG mode; the shell only routes to it. */
import { useEffect } from 'react';
import type { AppCtx } from '../App';
import { Icon } from '../components/Icon';
import { Step1Audit } from './Step1Audit';
import { Step2Confirm } from './Step2Confirm';
import { Step3Parts } from './Step3Parts';
import { Step4ClosedLoop } from './Step4ClosedLoop';
import { ensureLoaded, syncConfirmations, useDwg } from './store';
import './dwg.css';

export function DwgModePage({ ctx }: { ctx: AppCtx }) {
  const s = useDwg();
  useEffect(() => {
    void ensureLoaded();
  }, []);
  // API came back (or went away): re-sync confirmations so the page shows the server's records
  useEffect(() => {
    if (s.data && ctx.apiOnline != null && (ctx.apiOnline ? s.mode !== 'api' : false)) void syncConfirmations();
  }, [ctx.apiOnline, s.data, s.mode]);

  if (s.loadError) {
    return (
      <div className="page page-single">
        <div className="page-main">
          <div className="empty">
            <Icon name="warn" size={20} />
            <div className="empty-t">工程图演示数据未就绪</div>
            <div className="empty-d mono">{s.loadError}</div>
            <div className="empty-d">请先运行 tools/prepare_dwg_pack1.py 生成 public/demo/dwg_pack1。</div>
          </div>
        </div>
      </div>
    );
  }
  if (!s.data || !s.mode) {
    return (
      <div className="page page-single">
        <div className="page-main dwg-loading">
          <span className="spinner" /> 载入 3 包预审数据与 9 件实机零件…
        </div>
      </div>
    );
  }
  return (
    <div className="dwg" data-dwg-step={s.step}>
      {s.step === 1 ? <Step1Audit /> : null}
      {s.step === 2 ? <Step2Confirm /> : null}
      {s.step === 3 ? <Step3Parts theme={ctx.theme} /> : null}
      {s.step === 4 ? <Step4ClosedLoop /> : null}
    </div>
  );
}
