/* Loaders, labels and the /api/dwg client for the DWG → SolidWorks mode. Static JSON under /demo/dwg_pack1 is the
   source of truth for read-only data (works without the API); confirmations go through /api/dwg/confirmations when
   the local API is up and fall back to the browser (same state machine, see confirm.ts) when it is not. */
import { call } from '../lib/api';
import type { AuditEntry, ConfirmItem, DefectClass, DwgData, HcStatus, Risk, Severity, StatusCounts } from './types';

export const DWG_BASE = '/demo/dwg_pack1';

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return (await r.json()) as T;
}

export async function loadDwgData(): Promise<DwgData> {
  const [dashboard, packsDoc, live, cl, models, manifest] = await Promise.all([
    getJson<DwgData['dashboard']>(`${DWG_BASE}/data/audit_dashboard.json`),
    getJson<{ packs: DwgData['packs'] }>(`${DWG_BASE}/data/audit_packs.json`),
    getJson<DwgData['live']>(`${DWG_BASE}/data/live_run.json`),
    getJson<{ parts: DwgData['closedLoop'] }>(`${DWG_BASE}/data/closed_loop.json`),
    getJson<DwgData['models']>(`${DWG_BASE}/models/meta.json`),
    getJson<DwgData['manifest']>(`${DWG_BASE}/data/manifest.json`),
  ]);
  return { dashboard, packs: packsDoc.packs, live, closedLoop: cl.parts, models, manifest };
}

export interface ConfirmList {
  schema: string;
  record_schema: string;
  count: number;
  counts: StatusCounts;
  counts_all: StatusCounts;
  items: ConfirmItem[];
}
export interface DecideResult {
  item: ConfirmItem;
  audit_record: AuditEntry | null;
  idempotent: boolean;
  counts_all: StatusCounts;
}

export const dwgApi = {
  list: () => call<ConfirmList>('GET', '/api/dwg/confirmations', undefined, 5000),
  decide: (body: unknown) => call<DecideResult>('POST', '/api/dwg/confirmations', body, 8000),
  get: (cid: string) => call<ConfirmItem>('GET', `/api/dwg/confirmations/${encodeURIComponent(cid)}`),
  reset: () => call<{ counts_all: StatusCounts }>('POST', '/api/dwg/confirmations/reset', {}),
  ledger: () => call<{ entry_count: number; entries: AuditEntry[] }>('GET', '/api/dwg/audit-ledger'),
};

/** Endpoints the DWG pages rely on (shown, and pinged, in the Step 2 inspector). */
export const DWG_ENDPOINTS: { method: 'GET' | 'POST'; path: string; note: string }[] = [
  { method: 'GET', path: '/api/dwg/summary', note: '图包 / 零件 / 确认计数' },
  { method: 'GET', path: '/api/dwg/audit', note: '3 包预审体检总览' },
  { method: 'GET', path: '/api/dwg/audit/findings', note: '141 项缺陷，可按包 / 大类 / 严重度筛选' },
  { method: 'GET', path: '/api/dwg/confirmations', note: 'photocad.human_confirmation/1 记录 + 确认卡信封' },
  { method: 'POST', path: '/api/dwg/confirmations', note: '确认 / 改选 / 驳回（绑定账本哈希）' },
  { method: 'GET', path: '/api/dwg/audit-ledger', note: '本会话决定的 evidence_gate.audit_ledger.v1' },
  { method: 'GET', path: '/api/dwg/parts', note: '9 件实机零件 + 闭环判定 + GLB' },
  { method: 'GET', path: '/api/dwg/closed-loop', note: 'Track A / Track B 双轨分数 + 橙框坐标' },
];

/* ---- labels ---- */
export const CLASS_CN: Record<DefectClass, string> = {
  DIM_GEOM_MISMATCH: '尺寸与几何不符',
  OVERCONSTRAINED_OR_CONFLICTING_CHAIN: '过约束 / 冲突尺寸链',
  OMITTED_SIMPLIFIED_FEATURE: '省略 / 简化特征',
  BOM_VIEW_OR_BALLOON_MISMATCH: '明细表 / 视图 / 序号不符',
  UNSCALED_OR_BROKEN_ENTITY: '比例异常 / 断裂图元',
};
export const CLASS_ORDER = Object.keys(CLASS_CN) as DefectClass[];
export const SEVERITY_CN: Record<Severity, string> = { blocker: '阻断', error: '错误', warning: '警告', info: '提示' };
export const SEVERITY_ORDER: Severity[] = ['blocker', 'error', 'warning', 'info'];
export const RISK_CN: Record<Risk, string> = { blocker: '阻断', high: '高风险', medium: '中风险', low: '低风险' };
export const RISK_ORDER: Risk[] = ['high', 'medium', 'low'];
export const CATEGORY_CN: Record<string, string> = {
  dim_override_ruling: '人工改字裁定',
  conflict_resolution: '冲突公差 / 尺寸裁定',
  material_or_bom_ruling: '材料 / 明细表裁定',
  omitted_feature_default: '省略特征默认值',
  scale_interpretation: '比例解释',
  simplified_geometry_policy: '简化画法策略',
  standard_default: '标准默认值',
  standard_part_substitution: '标准件替代',
};
export const catCn = (c: string) => CATEGORY_CN[c] ?? c;
export const STATUS_CN: Record<HcStatus, string> = { pending_user: '待确认', confirmed: '已确认', overridden: '已改选', rejected: '已驳回' };
export const VIEW_CN: Record<string, string> = { front: '前视', top: '俯视', left: '左视', right: '右视', back: '后视', bottom: '仰视' };

/** Featured high-signal cases (pinned at the top of Step 2). */
export const FEATURED: { cid: string; title: string; why: string }[] = [
  { cid: 'hc.tlj300-01-01.ASM-0005', title: '6-Ø13 人工改字 vs 图面 Ø14', why: '04 号件 6 个孔：标注 13、图面 14，闭环叠图 6 处橙框' },
  { cid: 'hc.tlj300-01-01.ASM-0017', title: 'Ø14 三套冲突公差', why: '+0.027/0 · +0.03/0 · +0.043/0 三处并存' },
  { cid: 'hc.tlj300-01-03.ASM-0010', title: '压实轮 40 片碟簧组合', why: '装配图简化画法：串联 / 对合 / 预压间距待定' },
  { cid: 'hc.tlj300-01-03.ASM-0040', title: '标题栏材料冲突 35 vs 45', why: '同一 DWG 两个布局标题栏材料不一致' },
  { cid: 'hc.tlj300-01-03.ASM-0063', title: '零件图 35 vs 明细表 Q235-A', why: '零件标题栏与总装明细表材料冲突' },
];

export const PART_LABEL = (pid: string) => (pid.startsWith('TLJ300-01-01-') ? pid.slice('TLJ300-01-01-'.length) : pid);

export function shortHash(h: string, n = 10): string {
  return h.length > n ? `${h.slice(0, n)}…` : h;
}

export function pct(v: number, d = 1): string {
  return `${(v * 100).toFixed(d)}%`;
}
