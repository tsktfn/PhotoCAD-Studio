/* photocad_studio.confirmation/1 — one ConfirmationStatus for every human confirmation card, both product lines.
   Mirrors backend/contracts_mirror.py (CONFIRMATION_*): the photo line's tactile card, the 2D-sketch conflict report
   and the mechanical line's AssumptionLedger entry are all shown through the same envelope and the same component.
   The wrapped source document is never changed (a tactile card stays photocad.tactile_confirmation_card/1). */
import type { JobDoc, Topology } from './types';

export const CONFIRMATION_SCHEMA = 'photocad_studio.confirmation/1';
export const CONFIRMATION_STATUSES = ['pending_user', 'confirmed', 'overridden', 'rejected'] as const;
export type ConfirmationStatus = (typeof CONFIRMATION_STATUSES)[number];
export type ConfirmationLine = 'photo' | 'sketch2d' | 'mechanical';
export type SourceContract = 'photocad.tactile_confirmation_card/1' | 'input_sketch_2d.conflict_report/1' | 'photocad.assumption_ledger/1';

export interface ConfirmationOption {
  option_id: string;
  label_zh: string;
  detail_zh: string;
}

export interface Confirmation {
  schema: typeof CONFIRMATION_SCHEMA;
  confirmation_id: string;
  line: ConfirmationLine;
  source_contract: SourceContract;
  source_ref: string;
  subject: string;
  question_zh: string;
  options: ConfirmationOption[];
  default_option: string | null;
  chosen_option: string | null;
  status: ConfirmationStatus;
  source_status: string;
  receipt_ref: string | null;
  blocking: boolean;
}

/** What a person can do on any card. */
export type Decision = { decision: 'confirm' } | { decision: 'override'; option_id: string } | { decision: 'reject' };

export const STATUS_META: Record<ConfirmationStatus, { cn: string; tone: 'warn' | 'ok' | 'info' | 'bad'; icon: string; hint: string }> = {
  pending_user: { cn: '待人工确认', tone: 'warn', icon: 'hand', hint: '等待人工判断，系统保持安全默认，不会静默改写' },
  confirmed: { cn: '已确认', tone: 'ok', icon: 'check', hint: '人工确认保留默认 / 推荐选项' },
  overridden: { cn: '已改选', tone: 'info', icon: 'refresh', hint: '人工选择了另一个选项，覆写默认并写入审计' },
  rejected: { cn: '已驳回', tone: 'bad', icon: 'x', hint: '全部选项被驳回，退回返工，下游保持阻断' },
};

export const LINE_CN: Record<ConfirmationLine, string> = { photo: '照片线', sketch2d: '2D 示意图线', mechanical: '工程图线（机械）' };

/** The one rule every line shares (contracts_mirror.status_from_choice). */
export function statusFromChoice(chosen: string | null, def: string | null, rejected = false): ConfirmationStatus {
  if (rejected) return 'rejected';
  if (chosen == null) return 'pending_user';
  return chosen === def ? 'confirmed' : 'overridden';
}

/** Mechanical line: Core core/eval/assumption_ledger.py SIGNOFF_STATUSES, one-to-one. */
export const ASSUMPTION_SIGNOFF_TO_STATUS: Record<string, ConfirmationStatus> = {
  pending_customer: 'pending_user',
  confirmed_default: 'confirmed',
  confirmed_alternative: 'overridden',
  rejected_rework: 'rejected',
};

const TACTILE_OPTIONS: ConfirmationOption[] = [
  { option_id: 'embossed', label_zh: '凸起（阳文）', detail_zh: '字面高于周边平面' },
  { option_id: 'debossed', label_zh: '凹刻（阴文）', detail_zh: '字面低于周边平面' },
  { option_id: 'flush_moat', label_zh: '齐平护城河', detail_zh: '字顶齐平，外圈一道细窄环槽' },
];
const KIND: Record<Topology, string> = { EMBOSSED: 'embossed', DEBOSSED: 'debossed', FLUSH_MOAT: 'flush_moat' };

/** Envelope for the job's tactile card: the API sends it (job.confirmation); in local replay it is derived the same way. */
export function tactileConfirmation(job: JobDoc | null, gateReached: boolean): Confirmation | null {
  if (!job) return null;
  if (job.confirmation) return job.confirmation;
  if (!gateReached && !job.polarity) return null;
  const cardId = `card.${job.job_id}.character_zone:U50`;
  const chosen = job.polarity ? KIND[job.polarity.topology] : null;
  return {
    schema: CONFIRMATION_SCHEMA, confirmation_id: cardId, line: 'photo', source_contract: 'photocad.tactile_confirmation_card/1',
    source_ref: cardId, subject: 'character_zone:U50', question_zh: '用指甲轻划字符 0.5 秒，选出手感一致的剖面（凸起 / 凹刻 / 齐平护城河）',
    options: TACTILE_OPTIONS, default_option: 'debossed', chosen_option: chosen, status: statusFromChoice(chosen, 'debossed'),
    source_status: chosen ? 'receipt_attached' : 'uncertain', receipt_ref: chosen ? `receipt.${job.job_id}.character_zone:U50` : null, blocking: false,
  };
}

/** input_sketch_2d ConflictReport (as archived in demo_summary.json). */
export interface SketchAlternative {
  alt_id: string;
  drop_constraint: string;
  label: string;
  target_value: number;
  implied_value: number;
  unit: string;
  relative_change: number;
  sketch_disagreement: number;
  residual_after: number;
  statement: string;
}
export interface SketchConflict {
  conflict_id: string;
  kind: string;
  constraint_ids: string[];
  max_residual: number;
  explanation: string;
  alternatives: SketchAlternative[];
  recommended: string;
  requires_confirmation: boolean;
  view_id: string | null;
}

export function sketchConflictConfirmation(r: SketchConflict, caseId: string, d: Decision | null): Confirmation {
  const chosen = !d || d.decision === 'reject' ? null : d.decision === 'confirm' ? r.recommended : d.option_id;
  const rejected = d?.decision === 'reject';
  return {
    schema: CONFIRMATION_SCHEMA, confirmation_id: `sketch2d.${caseId}.${r.conflict_id}`, line: 'sketch2d',
    source_contract: 'input_sketch_2d.conflict_report/1', source_ref: r.conflict_id, subject: `${r.view_id ?? 'view'}:${r.kind}`,
    question_zh: '多个尺寸标注无法同时成立：哪一个标注是错的？',
    options: r.alternatives.map((a) => ({
      option_id: a.alt_id,
      label_zh: `标注 ${a.label} 有误 → 应为 ${a.implied_value.toFixed(4)} ${a.unit}`.trim(),
      detail_zh: `约束 ${a.drop_constraint} · 相对改动 ${(a.relative_change * 100).toFixed(1)}% · 草图偏离 ${a.sketch_disagreement.toFixed(4)}`,
    })),
    default_option: r.recommended, chosen_option: chosen, status: statusFromChoice(chosen, r.recommended, rejected),
    source_status: !d ? 'requires_confirmation' : rejected ? 'rejected' : 'confirmed', receipt_ref: null, blocking: chosen == null,
  };
}

/** Core AssumptionLedger entry (photocad.assumption_ledger/1) — the mechanical-line card uses the same component. */
export interface AssumptionEntry {
  assumption_id: string;
  category: string;
  drawing_id: string;
  target_feature: string;
  default_value: unknown;
  unit: string | null;
  rationale: string;
  risk_level: 'low' | 'medium' | 'high' | 'blocker';
  alternatives: string[];
  evidence_refs: string[];
  customer_question_zh: string;
  signoff_status: keyof typeof ASSUMPTION_SIGNOFF_TO_STATUS;
  signoff_note: string | null;
}

export function assumptionConfirmation(e: AssumptionEntry): Confirmation {
  const status = ASSUMPTION_SIGNOFF_TO_STATUS[e.signoff_status];
  const unit = e.unit && !['policy', 'standard', 'material'].includes(e.unit) ? ` ${e.unit}` : '';
  const options: ConfirmationOption[] = [
    { option_id: 'default', label_zh: `按默认 ${String(e.default_value)}${unit}`, detail_zh: e.rationale },
    ...e.alternatives.map((a, i) => ({ option_id: `alt_${i + 1}`, label_zh: a, detail_zh: '' })),
  ];
  if (e.signoff_status === 'confirmed_alternative') options.push({ option_id: 'alternative', label_zh: '备选方案（签核备注为准）', detail_zh: e.signoff_note ?? '' });
  return {
    schema: CONFIRMATION_SCHEMA, confirmation_id: `assumption.${e.assumption_id}`, line: 'mechanical', source_contract: 'photocad.assumption_ledger/1',
    source_ref: e.assumption_id, subject: e.target_feature, question_zh: e.customer_question_zh, options, default_option: 'default',
    chosen_option: status === 'confirmed' ? 'default' : status === 'overridden' ? 'alternative' : null, status, source_status: e.signoff_status,
    receipt_ref: null, blocking: (status === 'pending_user' || status === 'rejected') && (e.risk_level === 'high' || e.risk_level === 'blocker'),
  };
}
