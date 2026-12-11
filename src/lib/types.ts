import type { Confirmation } from './confirmation';

export type Theme = 'dark' | 'light';
export type StepId = 1 | 2 | 3 | 4 | 5;
export type WorkflowId = 'photo' | 'sketch2d' | 'mechanical' | 'aoi';
export type Verdict = 'ACCEPT' | 'ACCEPT_WITH_WARN' | 'REJECT';
export type ViewRole = 'front' | 'side' | 'oblique' | 'back' | 'unknown';

export interface MetricRow {
  key: string;
  label: string;
  value: string;
  /** 0..1 fill of the bar, omitted for text-only rows */
  bar?: number;
  /** 0..1 position of the threshold tick on the bar */
  tick?: number;
  tone?: 'ok' | 'warn' | 'bad' | 'neutral';
  hint?: string;
}

export interface PhotoCheck {
  verdict: Verdict;
  source: 'archive' | 'browser';
  metrics: MetricRow[];
  rejectReasons: string[];
  warnReasons: string[];
  notes: string[];
  widthPx: number;
  heightPx: number;
}

export interface PhotoItem {
  id: string;
  /** original file name as shot (shown in UI) */
  name: string;
  /** display image (EXIF-upright web copy, or object URL for uploads) */
  src: string;
  thumb: string;
  /** byte-identical original, for download / in-browser re-check */
  original?: string;
  role: ViewRole;
  origin: 'demo' | 'upload';
  status: 'queued' | 'checking' | 'done' | 'error';
  check: PhotoCheck | null;
  browserLap?: number;
  error?: string;
}

export type AntiSlip = 'edm' | 'knurl' | 'dots';
export type TargetCad = 'creo_12_4' | 'solidworks';

export interface JobConfig {
  mirrorLR: boolean;
  mirrorFB: boolean;
  antiSlip: AntiSlip;
  targetCad: TargetCad;
}

export type Topology = 'EMBOSSED' | 'DEBOSSED' | 'FLUSH_MOAT';

export type JobStatus = 'running' | 'awaiting_confirmation' | 'completed';

export interface JobDoc {
  job_id: string;
  part_id: string;
  created_at: string;
  created_at_ms: number;
  gate_reached_at_ms: number | null;
  confirmed_at_ms: number | null;
  status: JobStatus;
  config: Record<string, unknown>;
  photos: { view_id: string; filename: string; decision: string }[];
  polarity: null | { topology: Topology; polarity_sign: number; elapsed_ms: number; matches_step_readback: boolean };
  audit_records: AuditRecord[];
  /** photocad_studio.confirmation/1 envelope of the tactile card (API ≥ 0.4.0; null before the gate) */
  confirmation?: Confirmation | null;
  server_now_ms?: number;
  schedule?: { key: string; duration_ms: number; gate_at?: number }[];
}

export interface AuditRecord {
  stage: string;
  feature_id: string;
  action: 'preserve' | 'veto_blocked' | 'conflict_review' | 'disable' | 'clamp' | 'override';
  before: unknown;
  after: unknown;
  reason: string;
  sensor_name: string | null;
  blind_zone_triggered: boolean;
  approved_non_blind: boolean;
  param_name: string | null;
  timestamp: string;
  source?: string;
}
