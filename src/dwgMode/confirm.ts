/* photocad.human_confirmation/1 in the browser — the same rules as backend/dwg_mode.py (and PhotoCAD-Core
   contracts/human_confirmation.py), used when the local API is offline so the page still behaves identically:
   pending_user → confirmed | overridden | rejected; a decided record never moves again (the identical decision is a
   no-op); a decided record names who decided and when and is bound to the ledgers it was made against. */
import { assumptionConfirmation, type AssumptionEntry } from '../lib/confirmation';
import type {
  AuditEntry, AuditPack, ConfirmItem, DecisionInput, DwgAssumption, HcStatus, HumanConfirmation, Resolution, ResolutionOption, StatusCounts,
} from './types';

export const HC_SCHEMA = 'photocad.human_confirmation';
export const HC_STATUSES: HcStatus[] = ['pending_user', 'confirmed', 'overridden', 'rejected'];
export const STATUS_TO_SIGNOFF: Record<HcStatus, DwgAssumption['signoff_status']> = {
  pending_user: 'pending_customer',
  confirmed: 'confirmed_default',
  overridden: 'confirmed_alternative',
  rejected: 'rejected_rework',
};
const STATUS_TO_ACTION: Record<Exclude<HcStatus, 'pending_user'>, string> = { confirmed: 'preserve', overridden: 'override', rejected: 'veto_blocked' };
const REWORK = /修订|重出|另行提供|返工/;
const DRAWN = /图面实测几何值\s*([0-9.]+)\s*([a-zA-Z°]*)/;
const TEXT_UNITS = ['policy', 'material', 'standard'];

export class TransitionError extends Error {}

export function fmtValue(v: unknown): string {
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(+v.toFixed(4));
  if (v && typeof v === 'object') return Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k}=${fmtValue(x)}`).join(' · ');
  return String(v);
}

export function unitSuffix(unit: string | null | undefined): string {
  return unit && !TEXT_UNITS.includes(unit) ? ` ${unit}` : '';
}

export function resolutionOptions(e: DwgAssumption): ResolutionOption[] {
  const unit = e.unit ?? '';
  const dim = (e.category === 'dim_override_ruling' || e.category === 'scale_interpretation') && !['policy', 'material', 'standard', 'count'].includes(unit);
  const out: ResolutionOption[] = [
    { option_id: 'default', kind: 'as_labeled', label_zh: `${dim ? '确认按标注' : '确认默认'} ${fmtValue(e.default_value)}${unitSuffix(unit)}`, value: e.default_value, detail_zh: e.rationale },
  ];
  e.alternatives.forEach((a, i) => {
    if (REWORK.test(a)) return;
    const m = DRAWN.exec(a);
    if (m) out.push({ option_id: `alt_${i + 1}`, kind: 'drawn_geometry', label_zh: `改回图面 ${m[1]} ${m[2] || unit}`.trim(), value: Number(m[1]), detail_zh: a });
    else out.push({ option_id: `alt_${i + 1}`, kind: 'alternative', label_zh: a, value: a, detail_zh: '' });
  });
  return out;
}

export function reworkNote(e: DwgAssumption): string | null {
  return e.alternatives.find((a) => REWORK.test(a)) ?? null;
}

export function pendingRecord(cid: string, packId: string, e: DwgAssumption): HumanConfirmation {
  return {
    schema: HC_SCHEMA, schema_version: 1, confirmation_id: cid, subject_kind: 'drawing_assumption', subject_id: `${packId}:${e.assumption_id}`,
    status: 'pending_user', decided_by: null, timestamp: null, binding: null,
  };
}

export const cidOf = (packId: string, assumptionId: string) => `hc.${packId}.${assumptionId}`;

export interface LocalDecision {
  record: HumanConfirmation;
  resolution: Resolution;
}

export function buildItem(pack: AuditPack, e: DwgAssumption, d: LocalDecision | undefined): ConfirmItem {
  const cid = cidOf(pack.pack_id, e.assumption_id);
  const record = d ? d.record : pendingRecord(cid, pack.pack_id, e);
  const entry: DwgAssumption = { ...e, signoff_status: STATUS_TO_SIGNOFF[record.status], signoff_note: d?.resolution.note ?? null };
  const env = assumptionConfirmation(entry as unknown as AssumptionEntry);
  return {
    confirmation_id: cid, pack_id: pack.pack_id, pack_no: pack.pack_no, record,
    envelope: { ...env, confirmation_id: `assumption.${pack.pack_id}.${e.assumption_id}`, source_ref: `${pack.pack_id}:${e.assumption_id}` },
    assumption: entry, options: resolutionOptions(e), rework_note: reworkNote(e), resolution: d?.resolution ?? null, expected_binding: pack.binding,
  };
}

export function countsOf(items: ConfirmItem[]): StatusCounts {
  const c: StatusCounts = { pending_user: 0, confirmed: 0, overridden: 0, rejected: 0 };
  for (const it of items) c[it.record.status] += 1;
  return c;
}

const nowIso = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');

/** Resolve a decision locally (offline mode). Throws TransitionError on a decided record, Error on bad input. */
export function decideLocal(item: ConfirmItem, input: DecisionInput, decidedBy = 'operator'): { decision: LocalDecision; audit: AuditEntry | null; idempotent: boolean } {
  const e = item.assumption;
  const unit = e.unit ?? null;
  const status: Exclude<HcStatus, 'pending_user'> = input.decision === 'confirm' ? 'confirmed' : input.decision === 'override' ? 'overridden' : 'rejected';
  let resolution: Resolution;
  if (input.decision === 'confirm') {
    resolution = { kind: 'as_labeled', option_id: 'default', value: e.default_value, unit, note: null };
  } else if (input.decision === 'override' && 'custom' in input) {
    const raw = input.custom.trim().slice(0, 120);
    if (!raw) throw new Error('自定义数值不能为空');
    const num = Number(raw);
    const val: unknown = raw !== '' && Number.isFinite(num) && !TEXT_UNITS.includes(unit ?? '') ? num : raw;
    if (val === e.default_value) throw new Error('自定义值与默认值相同：请直接确认默认');
    resolution = { kind: 'custom', option_id: 'custom', value: val, unit, note: `自定义：${fmtValue(val)}${unitSuffix(unit)}` };
  } else if (input.decision === 'override') {
    const o = item.options.find((x) => x.option_id === input.option_id && x.option_id !== 'default');
    if (!o) throw new Error(`未知选项 ${input.option_id}`);
    resolution = { kind: o.kind, option_id: o.option_id, value: o.value, unit, note: o.label_zh };
  } else {
    resolution = { kind: 'rework', option_id: null, value: null, unit: null, note: item.rework_note ?? '驳回：退回设计方修订图纸后重出模型' };
  }
  if (item.record.status !== 'pending_user') {
    const cur = item.resolution;
    const same = item.record.status === status && item.record.decided_by === decidedBy && cur && cur.kind === resolution.kind && cur.option_id === resolution.option_id && JSON.stringify(cur.value) === JSON.stringify(resolution.value);
    if (same) return { decision: { record: item.record, resolution: cur! }, audit: null, idempotent: true };
    throw new TransitionError(`confirmation ${item.confirmation_id} already decided (${item.record.status}); it is not re-opened`);
  }
  const ts = nowIso();
  const record: HumanConfirmation = { ...item.record, status, decided_by: decidedBy, timestamp: ts, binding: { ...item.expected_binding } };
  const audit: AuditEntry = {
    stage: 'input_dwg.human_confirmation', feature_id: `${e.drawing_id}:${e.assumption_id}`, action: STATUS_TO_ACTION[status],
    before: { value: e.default_value, signoff_status: 'pending_customer' },
    after: { value: resolution.value, resolution: resolution.kind, signoff_status: STATUS_TO_SIGNOFF[status], confirmation_id: item.confirmation_id },
    reason: `${HC_SCHEMA}/1 ${item.confirmation_id} decided ${status} by ${decidedBy}${resolution.note ? `: ${resolution.note}` : ''}`,
    sensor_name: 'human_confirmation', blind_zone_triggered: false, approved_non_blind: true, param_name: e.target_feature, timestamp: ts,
  };
  return { decision: { record, resolution }, audit, idempotent: false };
}
