/* Product-matrix workflow registry. One front end, several input lines; each line plugs its own page in, and every
   human decision goes through the same ConfirmationCard (photocad_studio.confirmation/1).
   The mechanical drawing / assembly line is registered as a preview: its slots are declared here so the page, the
   rail and the delivery panel can be filled in without touching the shell. No customer name is hard-coded. */
import type { WorkflowId } from './types';

export type SlotState = 'ready' | 'reserved';

export interface PluginSlot {
  id: string;
  title: string;
  contract: string;
  state: SlotState;
  note: string;
}

export interface WorkflowDef {
  id: WorkflowId;
  index: string;
  title: string;
  input: string;
  output: string;
  icon: string;
  status: 'active' | 'preview';
  contracts: string[];
  slots: PluginSlot[];
}

export const WORKFLOWS: WorkflowDef[] = [
  {
    id: 'photo',
    index: '01',
    title: '实物照片 → Creo',
    input: '多视角实拍照片',
    output: 'STEP · Creo 12.4 PRT / DRW · A4 承认图',
    icon: 'image',
    status: 'active',
    contracts: ['photocad.tactile_confirmation_card/1', 'evidence_gate.audit_ledger.v1', 'photocad_delivery_manifest/1'],
    slots: [],
  },
  {
    id: 'sketch2d',
    index: '02',
    title: '2D 非 1:1 示意图 → 1:1 约束求解',
    input: '非等比例 DXF / PDF 示意图',
    output: '1:1 参数化约束草图 · 冲突复核卡',
    icon: 'ruler',
    status: 'active',
    contracts: ['input_sketch_2d.conflict_report/1', 'photocad_studio.confirmation/1'],
    slots: [],
  },
  {
    id: 'mechanical',
    index: '03',
    title: '工程图 DWG/PDF → SolidWorks',
    input: 'DWG / PDF 工程图包（零件图 + 装配图）',
    output: 'SolidWorks 2024 .SLDPRT / .SLDASM / .SLDDRW',
    icon: 'layers',
    status: 'active',
    contracts: ['photocad.drawing_audit/1', 'photocad.assumption_ledger/1', 'photocad.human_confirmation/1', 'photocad.live_first_pack/1', 'evidence_gate.audit_ledger.v1'],
    slots: [
      { id: 'drawing_intake', title: '老图批量预审体检', contract: 'photocad.drawing_audit/1', state: 'ready', note: '3 个图包 · 35 张图纸 · 141 项缺陷 · CRC 坏档拦截' },
      { id: 'assumption_ledger_card', title: '图纸缺陷与工程假设确认卡', contract: 'photocad.assumption_ledger/1 → photocad.human_confirmation/1', state: 'ready', note: 'pending_user / confirmed / overridden / rejected，写入 /api/dwg/confirmations' },
      { id: 'solidworks_delivery', title: 'SolidWorks 零件审阅台', contract: 'photocad.live_first_pack/1', state: 'ready', note: '9 件实机零件 · SW 2024 (17000) 重开 0 错 0 警 · Three.js GLB' },
      { id: 'hlr_overlay', title: '3D→2D 三色闭环质检', contract: 'closed_loop Track A / Track B', state: 'ready', note: '蓝 = 图纸线 · 红 = 模型 HLR 投影 · 橙 = 已解释偏差（引用 ASM）' },
    ],
  },
  {
    id: 'aoi',
    index: '04',
    title: '金属表面 AOI 缺陷质检',
    input: '金属件表面照片（预设 / 上传）',
    output: '4 类缺陷热力掩膜 · 缺陷面积 % · 放行 / 复检判定',
    icon: 'shield',
    status: 'active',
    contracts: ['photocad_studio.aoi_inspection/1', 'photocad_studio.aoi_models/1', 'SynthLab model_registry · metal_aoi_defect'],
    slots: [],
  },
];

export const WORKFLOW_BY_ID: Record<WorkflowId, WorkflowDef> = Object.fromEntries(WORKFLOWS.map((w) => [w.id, w])) as Record<WorkflowId, WorkflowDef>;
