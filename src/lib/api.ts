/* Client for the local PhotoCAD Studio API (backend/server.py, Python stdlib).
   Contract tags mirror PhotoCAD-Core contracts/: evidence_gate.audit_ledger.v1,
   EvidencePack reserved slots preflight.* / relief_polarity.*. */
import type { Confirmation, ConfirmationStatus, Decision, SketchAlternative, SketchConflict } from './confirmation';
import type { JobDoc, Topology } from './types';

export interface CallResult<T = unknown> {
  ok: boolean;
  status: number;
  ms: number;
  json: T | null;
  error?: string;
}

export async function call<T = unknown>(method: string, path: string, body?: unknown, timeoutMs = 6000): Promise<CallResult<T>> {
  const t0 = performance.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(path, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctl.signal,
    });
    const ms = performance.now() - t0;
    const ct = r.headers.get('content-type') ?? '';
    const json = ct.includes('application/json') ? ((await r.json()) as T) : null;
    return { ok: r.ok, status: r.status, ms, json };
  } catch (e) {
    return { ok: false, status: 0, ms: performance.now() - t0, json: null, error: e instanceof Error ? e.message : String(e) };
  } finally {
    clearTimeout(timer);
  }
}

export interface Health {
  service: string;
  version: string;
  status: string;
  contracts: Record<string, string>;
  release: { status: string; candidate_step_sha256: string };
}

export const api = {
  health: () => call<Health>('GET', '/api/health', undefined, 2500),
  createJob: (payload: unknown) => call<JobDoc>('POST', '/api/jobs', payload),
  getJob: (id: string) => call<JobDoc>('GET', `/api/jobs/${encodeURIComponent(id)}`),
  confirmPolarity: (id: string, topology: Topology, elapsedMs: number) =>
    call<{ job: JobDoc; audit_record: unknown; evidence_slot: unknown }>('POST', `/api/jobs/${encodeURIComponent(id)}/confirm-polarity`, {
      topology,
      elapsed_ms: Math.round(elapsedMs),
      confirmed_by: 'operator',
      method: 'fingernail_swipe',
    }),
  artifacts: (id: string) => call<{ job_id: string; artifacts: ArtifactEntry[] }>('GET', `/api/jobs/${encodeURIComponent(id)}/artifacts`),
  confirmations: (id: string) => call<ConfirmationList>('GET', `/api/jobs/${encodeURIComponent(id)}/confirmations`),
  sketchConflicts: () => call<SketchConflictList>('GET', '/api/sketch2d/conflicts'),
  resolveSketchConflict: (conflictId: string, d: Decision) =>
    call<SketchResolution>('POST', `/api/sketch2d/conflicts/${encodeURIComponent(conflictId)}/resolve`, {
      decision: d.decision,
      option_id: d.decision === 'override' ? d.option_id : undefined,
      confirmed_by: 'operator',
    }),
};

export interface ConfirmationList {
  schema: string;
  job_id: string;
  statuses: ConfirmationStatus[];
  count: number;
  confirmations: Confirmation[];
}
export interface SketchExport {
  state: 'blocked' | 'provisional' | 'resolve_pending' | string;
  message: string;
  archived?: boolean;
}
export interface SketchConflictList {
  schema: string;
  case_id: string;
  status: string;
  export: SketchExport;
  confirmations: Confirmation[];
  reports: SketchConflict[];
  audit_actions: string[];
  values_origin: string;
}
export interface SketchResolution {
  confirmation: Confirmation;
  export: SketchExport;
  alternative: SketchAlternative | null;
  confirmed_by: string | null;
  audit_action: 'preserve' | 'override' | 'veto_blocked';
}

export interface ArtifactEntry {
  role: string;
  filename: string;
  bytes: number;
  sha256: string;
  url: string;
  media_type: string;
}

/** The endpoints the Studio front end relies on; Step 5 can exercise them one by one. */
export function contractEndpoints(jobId: string | null): { method: 'GET' | 'POST'; path: string; contract: string; body?: unknown }[] {
  const id = jobId ?? '{id}';
  return [
    { method: 'GET', path: '/api/health', contract: 'photocad_studio.health/1' },
    { method: 'GET', path: '/api/jobs', contract: 'photocad_studio.job_list/1' },
    { method: 'GET', path: `/api/jobs/${id}`, contract: 'photocad_studio.job/1' },
    { method: 'POST', path: `/api/jobs/${id}/confirm-polarity`, contract: 'photocad.tactile_confirmation_card/1 · receipt + audit_ledger.v1', body: { topology: 'DEBOSSED', elapsed_ms: 1600, confirmed_by: 'operator', method: 'fingernail_swipe' } },
    { method: 'GET', path: `/api/jobs/${id}/tactile-card`, contract: 'photocad.tactile_confirmation_card/1' },
    { method: 'GET', path: `/api/jobs/${id}/artifacts`, contract: 'photocad_delivery_manifest/1' },
    { method: 'GET', path: `/api/jobs/${id}/audit-ledger`, contract: 'evidence_gate.audit_ledger.v1' },
    { method: 'GET', path: `/api/jobs/${id}/evidence-slots`, contract: 'photocad.evidence_pack/1 · reserved slots' },
    { method: 'GET', path: `/api/jobs/${id}/confirmations`, contract: 'photocad_studio.confirmation/1 · list' },
    { method: 'GET', path: '/api/confirmations/schema', contract: 'photocad_studio.confirmation/1 · schema' },
    { method: 'GET', path: '/api/sketch2d/conflicts', contract: 'input_sketch_2d.conflict_report/1 → confirmation/1' },
    { method: 'POST', path: '/api/sketch2d/conflicts/X01/resolve', contract: 'photocad_studio.confirmation/1 · confirm', body: { decision: 'confirm', confirmed_by: 'operator' } },
  ];
}
