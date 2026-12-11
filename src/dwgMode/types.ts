/* Wire shapes of the DWG → SolidWorks demo pack (public/demo/dwg_pack1, built by tools/prepare_dwg_pack1.py)
   and of the /api/dwg/* endpoints (backend/dwg_mode.py). */
import type { Confirmation } from '../lib/confirmation';

export type DefectClass =
  | 'DIM_GEOM_MISMATCH'
  | 'OVERCONSTRAINED_OR_CONFLICTING_CHAIN'
  | 'OMITTED_SIMPLIFIED_FEATURE'
  | 'BOM_VIEW_OR_BALLOON_MISMATCH'
  | 'UNSCALED_OR_BROKEN_ENTITY';
export type Severity = 'blocker' | 'error' | 'warning' | 'info';
export type Risk = 'high' | 'medium' | 'low' | 'blocker';

export interface Finding {
  finding_id: string;
  defect_class: DefectClass;
  subtype: string;
  severity: Severity;
  drawing_id: string;
  view_id: string | null;
  entity_handles: string[];
  expected_value: unknown;
  observed_value: unknown;
  delta: number | null;
  unit: string | null;
  message: string;
  message_zh: string;
  recommended_action: string;
  requires_customer_confirmation: boolean;
}

/** Core AssumptionLedger entry (photocad.assumption_ledger/1) as archived by the audit. */
export interface DwgAssumption {
  assumption_id: string;
  category: string;
  drawing_id: string;
  target_feature: string;
  default_value: unknown;
  unit: string | null;
  rationale: string;
  risk_level: Risk;
  alternatives: string[];
  evidence_refs: string[];
  customer_question_zh: string;
  signoff_status: 'pending_customer' | 'confirmed_default' | 'confirmed_alternative' | 'rejected_rework';
  signoff_note: string | null;
  entry_hash?: string;
  prev_hash?: string;
}

export interface Binding {
  dimension_ledger_head_hash: string;
  audit_hash: string;
}

export interface AuditPack {
  pack_id: string;
  pack_no: number;
  label_zh: string;
  drawing_no: string;
  audit_id: string;
  schema: string;
  drawing_ids: string[];
  passed_strict: boolean;
  counts_by_class: Record<DefectClass, number>;
  counts_by_severity: Record<Severity, number>;
  binding: Binding;
  audit_ledger: { schema_version: string; entry_count: number };
  assumption_ledger: { ledger_id: string; schema: string; schema_version: number; head_hash: string };
  assumptions: DwgAssumption[];
  findings: Finding[];
}

export interface CrcFile {
  file: string;
  version: string;
  ok: boolean;
  warnings: string[];
}

export interface DashboardPack {
  pack_id: string;
  pack_no: number;
  label_zh: string;
  drawing_no: string;
  live_delivered: boolean;
  drawing_count: number;
  finding_count: number;
  assumption_count: number;
  high_risk_assumption_count: number;
  assumption_counts_by_risk: Partial<Record<Risk, number>>;
  counts_by_class: Record<DefectClass, number>;
  counts_by_severity: Record<Severity, number>;
  passed_strict: boolean;
  dimension_entry_count: number;
  dimension_ledger_head_hash: string;
  assumption_ledger_head_hash: string;
  proxy_class_counts: Record<string, number>;
  crc: {
    active: { total: number; passed: number; failed: number };
    active_files: CrcFile[];
    superseded: { total: number; passed: number; failed: number } | null;
    superseded_files: CrcFile[];
  };
  crc_anomalies: (CrcFile & { scope: string })[];
}

export interface Dashboard {
  schema: string;
  solidworks_target_version: number;
  solidworks_api_ceiling: number;
  totals: {
    packs: number;
    drawings: number;
    findings: number;
    assumptions: number;
    high_risk_assumptions: number;
    crc_anomalies: number;
    crc: { active_total: number; active_passed: number; active_failed: number; superseded_total: number; superseded_passed: number; superseded_failed: number };
    counts_by_class: Record<DefectClass, number>;
    counts_by_severity: Record<Severity, number>;
    counts_by_risk: Partial<Record<Risk, number>>;
    counts_by_status: Record<string, number>;
    proxy_class_counts: Record<string, number>;
  };
  high_risk_assumptions_by_category: Record<string, number>;
  crc_anomalies: (CrcFile & { scope: string; pack_id: string; pack_no: number })[];
  packs: DashboardPack[];
  redaction: string;
}

export interface LivePart {
  part_id: string;
  ok: boolean;
  build_ok: boolean;
  seconds: number;
  base_sketch_plane: string;
  bbox_mm: [number[], number[]];
  sketch_statuses: Record<string, number>;
  warnings: string[];
  files: { sldprt: string; step: string; dxf: string | null };
  delivery: { file: string; version_code: number; file_format_head: number; errors: number; warnings: number };
}

export interface LiveRun {
  schema: string;
  pack_id: string;
  target_year: number;
  started_at: string;
  finished_at: string;
  duration_s: number;
  cad_revision: string;
  summary: Record<string, number | boolean>;
  parts: LivePart[];
  assembly: {
    assembly_id: string;
    ok: boolean;
    pose_mode: string;
    pose_note_zh: string;
    mate_count: number;
    component_count: number;
    interference_count: number;
    explode_step_count: number;
    file: string;
    layout: { instance_id: string; part_id: string; level: number; translation_mm: number[]; extent_mm: number[] }[];
    delivery: { file: string; version_code: number; errors: number; warnings: number; redirected_reference_count: number };
  };
  drawings: { drawing_id: string; ok: boolean; views: number; dimensions: number; compliance_passed: boolean; file: string; delivery: { version_code: number; errors: number; warnings: number } }[];
  reopen: { file: string; ok: boolean; errors: number; warnings: number }[];
}

export interface ExplainedDeviation {
  assumption_id: string;
  category: string;
  view_name: string;
  reason: string;
  bbox_mm: number[];
  covered_3d_samples: number;
}

export interface TrackScores {
  raw_draw_score: number;
  explained_draw_score: number;
  visible_recall: number;
  visible_precision_raw: number;
  visible_precision_explained: number;
  unexplained_error_mm: number;
  verdict: string;
  status: string;
  views: Record<string, number>;
  cited_assumption_ids: string[];
  explained_deviations: ExplainedDeviation[];
}

export interface OverlayBox {
  x: number;
  y: number;
  w: number;
  h: number;
  view: string;
  assumption_ids: string[];
  orange_px: number;
}

export interface ClosedLoopPart {
  part_id: string;
  reference_views: string[];
  hidden_reference_views: string[];
  track_a: TrackScores & { draw_score: number; extents_error_mm: number; max_hausdorff_mm: number; view: string };
  track_b: TrackScores & {
    mean_draw_score: number;
    min_draw_score: number;
    view_details: Record<string, { raw_draw_score: number; explained_draw_score: number; visible_recall: number; verdict: string; cited_assumption_ids: string[] }>;
    overlay_png: string;
    multiview_png: string;
  };
  overall_score: number;
  overall_status: string;
  verdict: string;
  raw_draw_score: number;
  explained_draw_score: number;
  visible_recall: number;
  unexplained_error_mm: number;
  cited_assumption_ids: string[];
  audit_ledger_records: number;
  overlay_annotations: { image_w: number; image_h: number; panel_order: string[]; boxes: OverlayBox[]; method: string };
}

export interface ModelMeta {
  part_id: string;
  glb: { path: string; bytes: number; sha256: string };
  source_step: { file: string; bytes: number; sha256: string };
  solids: number;
  brep_faces: number;
  triangles: number;
  vertices: number;
  bbox_mm: [number[], number[]];
  size_mm: number[];
  volume_mm3: number;
  surface_area_mm2: number;
  bbox_matches_live_build?: boolean;
}

export interface DwgData {
  dashboard: Dashboard;
  packs: AuditPack[];
  live: LiveRun;
  closedLoop: ClosedLoopPart[];
  models: { linear_deflection_mm: number; angular_deflection_rad: number; parts: ModelMeta[] };
  manifest: { generated_at: string; counts: Record<string, number>; sources_sha256: Record<string, string> };
}

/* ---- confirmations (photocad.human_confirmation/1 + Studio envelope) ---- */
export type HcStatus = 'pending_user' | 'confirmed' | 'overridden' | 'rejected';

export interface HumanConfirmation {
  schema: 'photocad.human_confirmation';
  schema_version: 1;
  confirmation_id: string;
  subject_kind: string;
  subject_id: string;
  status: HcStatus;
  decided_by: string | null;
  timestamp: string | null;
  binding: Binding | null;
}

export type ResolutionKind = 'as_labeled' | 'drawn_geometry' | 'alternative' | 'custom' | 'rework';

export interface ResolutionOption {
  option_id: string;
  kind: ResolutionKind;
  label_zh: string;
  value: unknown;
  detail_zh: string;
}

export interface Resolution {
  kind: ResolutionKind;
  option_id: string | null;
  value: unknown;
  unit: string | null;
  note: string | null;
}

export interface AuditEntry {
  stage: string;
  feature_id: string;
  action: string;
  before: unknown;
  after: unknown;
  reason: string;
  sensor_name: string | null;
  blind_zone_triggered: boolean;
  approved_non_blind: boolean;
  param_name: string | null;
  timestamp: string;
}

export interface ConfirmItem {
  confirmation_id: string;
  pack_id: string;
  pack_no: number;
  record: HumanConfirmation;
  envelope: Confirmation;
  assumption: DwgAssumption;
  options: ResolutionOption[];
  rework_note: string | null;
  resolution: Resolution | null;
  expected_binding: Binding;
}

export type DecisionInput =
  | { decision: 'confirm' }
  | { decision: 'override'; option_id: string }
  | { decision: 'override'; custom: string }
  | { decision: 'reject' };

export type StatusCounts = Record<HcStatus, number>;
