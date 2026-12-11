/* Loaders for the real v0.3 release material copied into public/demo/ (read-only copies). */
import type { AuditRecord } from './types';

const cache = new Map<string, Promise<unknown>>();

export function loadJson<T = any>(path: string): Promise<T> {
  if (!cache.has(path)) {
    cache.set(
      path,
      fetch(path).then((r) => {
        if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
        return r.json();
      }),
    );
  }
  return cache.get(path) as Promise<T>;
}

export function loadText(path: string): Promise<string> {
  if (!cache.has(path)) {
    cache.set(
      path,
      fetch(path).then((r) => {
        if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
        return r.text();
      }),
    );
  }
  return cache.get(path) as Promise<string>;
}

export const DATA = {
  manifest: '/demo/data/DELIVERY_MANIFEST.json',
  intake: '/demo/data/intake_gate_report.json',
  verify: '/demo/data/verify_report.json',
  track0: '/demo/data/track0_geom_metrics.json',
  track2: '/demo/data/track2_spectral_metrics.json',
  reprojection: '/demo/data/reprojection_report.json',
  draft: '/demo/data/draft_heatmap.json',
  tailWall: '/demo/data/tail_hole_wall_section.json',
  vlm: '/demo/data/vlm_blind_audit_parsed.json',
  auditSummary: '/demo/data/QWEN4_MAX_AUDIT_SUMMARY.md',
  buildPlan: '/demo/deliver/creo_build_plan.json',
  modelMeta: '/demo/model/model_meta.json',
  sha256sums: '/demo/deliver/SHA256SUMS.txt',
} as const;

export interface ManifestFile {
  role: string;
  filename: string;
  bytes: number;
  sha256: string;
}

export interface Manifest {
  schema: string;
  created_at: string;
  status: string;
  candidate_step: { filename: string; sha256: string };
  receipts_verified: Record<string, any>;
  clamps_and_overrides: { count: number; by_stage: Record<string, number>; events: AuditRecord[] };
  files: ManifestFile[];
}

/** Demo photo pack: ASCII ids for the byte-identical copies, original Chinese file names for display. */
export const DEMO_PHOTOS: { id: string; name: string; role: 'front' | 'side' | 'oblique' }[] = [
  { id: 'v2_front_bare', name: '金属_正面_底板V2.jpg', role: 'front' },
  { id: 'v2_side_bare', name: '金属_侧面_底板V2.jpg', role: 'side' },
  { id: 'v2_oblique_phone_sharp', name: '金属_斜视_底板V2_手机对焦准.jpg', role: 'oblique' },
  { id: 'v2_oblique_cam_blur', name: '金属_斜视_底板V2_相机对焦不准.jpg', role: 'oblique' },
];

export const DELIVER_DIR = '/demo/deliver/';
