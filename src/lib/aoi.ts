/* Workflow 04 · metal-surface AOI: client for /api/aoi/* with an offline path that only ever shows results the real
   model produced earlier (public/demo/aoi/precomputed, written by tools/precompute_aoi.py) and labels them as such. */
import { call } from './api';
import { loadJson } from './data';

export const DEFECTS = ['scratch', 'dent_pit', 'burr_chip', 'stain_blister'] as const;
export type Defect = (typeof DEFECTS)[number];
export const DEFECT_META: Record<Defect, { cn: string; color: string; rgb: [number, number, number]; id: number }> = {
  scratch: { cn: '划痕', color: '#ff4d4f', rgb: [255, 77, 79], id: 2 },
  dent_pit: { cn: '凹坑 / 针孔', color: '#ffb020', rgb: [255, 176, 32], id: 3 },
  burr_chip: { cn: '毛刺 / 崩边', color: '#b46cff', rgb: [180, 108, 255], id: 4 },
  stain_blister: { cn: '污渍 / 起泡', color: '#1fc2e6', rgb: [31, 194, 230], id: 5 },
};

export interface AoiWeight {
  format: string;
  path: string;
  bytes?: number;
  bytes_expected?: number;
  sha256_expected?: string;
  sha256: string | null;
  state: 'verified' | 'pending' | 'sha256_mismatch' | 'missing' | 'size_mismatch' | 'not_checked' | 'offline';
  verified: boolean | null;
}
export interface Fpr {
  '@8px': number | null;
  '@25px': number | null;
  '@64px': number | null;
  n_images?: number | null;
}
export interface HardNegRow {
  images: number | null;
  image_false_alarm_rate: number | null;
  pixel_false_alarm_rate: number | null;
  images_with_alarm: number | null;
}
export interface Gate3Photo {
  label: string;
  'v1.0': { defect_px_pct_of_image: number; defect_components_ge25px: number };
  'v1.1': { defect_px_pct_of_image: number; defect_components_ge25px: number };
}
export interface AoiSummary {
  layout?: 'v1.0' | 'v1.1';
  eval_set?: string;
  supersedes?: string | null;
  /** v1.1 cards: the v1.0 model measured on the same sets (values recorded in the v1.1 card) */
  compare_v10?: {
    v1_val: { mIoU_defect4: number | null; per_class_iou: Record<string, number>; defect_image_recall: number | null };
    v1_val_good_fpr: Fpr;
    v11_val: { mIoU_defect4: number | null; per_class_iou: Record<string, number> };
    v11_val_good_fpr: Fpr;
  };
  v11?: {
    v11_val: { mIoU_defect4: number | null; per_class_iou: Record<string, number>; 'instance_recall_mean@20': number | null; defect_image_recall: number | null };
    v11_val_good_fpr: Fpr;
    hard_negatives: Record<string, { val: Record<'v1.0' | 'v1.1', HardNegRow | null>; val_good: Record<'v1.0' | 'v1.1', HardNegRow | null> }>;
  };
  gate3_real?: {
    sheet: string;
    totals: Record<'v1.0' | 'v1.1', { defect_components_ge25px_total: number; mean_defect_px_pct_of_image: number }>;
    components_ge25px: { 'v1.0': number; 'v1.1': number; reduction_pct: number | null };
    per_photo: Gate3Photo[];
    note: string;
  } | null;
  mIoU_defect4: number | null;
  mIoU_all6: number | null;
  per_class_iou: Record<string, number>;
  good_part_fpr: { '@8px': number | null; '@25px': number | null; '@64px': number | null; n_images: number | null };
  defect_image_recall: number | null;
  'instance_recall_mean@20': number | null;
  'instance_recall_per_class@20': Record<string, number>;
  'instance_recall_per_size@20': Record<string, number>;
  latency_gpu_ms: { bf16_1024: number | null; fp32_1024: number | null; device: string | null };
  training: { train: number; val: number; val_good_eval_only: number; real_images_used: number; manual_annotations: number; epochs: number; best_epoch: number; init?: string };
  architecture: { name: string; backbone: string; head: string; params_millions: number };
  pixel_scale: unknown;
  caveats: string[];
}
export interface AoiVersion {
  version: string;
  state: string;
  status?: string;
  reason?: string;
  created?: string;
  registered?: boolean;
  summary?: AoiSummary;
  weights: AoiWeight[];
}
export interface AoiModels {
  model_id: string;
  versions: AoiVersion[];
  active_version: string | null;
  active_reason: string;
  latest_accepted: string | null;
  hash_pending: string[];
  engine: { available: boolean; reason: string | null; device: string; providers: string[]; threads: number; onnxruntime?: string };
  policy?: Record<string, string>;
  offline?: boolean;
}
export interface AoiSample {
  id: string;
  kind: 'synthetic_val' | 'real_photo';
  label: string;
  image: string;
  gt_mask: string | null;
  has_gt: boolean;
  source: string;
  base_part: string;
  visible_classes: string[] | null;
  is_good: boolean | null;
  precomputed?: string | null;
}
export interface AoiComponent {
  class: Defect;
  area_px: number;
  bbox: [number, number, number, number];
  mean_prob: number;
}
export interface AoiResult {
  schema: string;
  mode: 'live_cpu' | 'precomputed';
  precomputed_reason?: string;
  created: string;
  source: { kind: 'sample' | 'upload'; sample_id?: string; title?: string; name?: string; url?: string; has_gt?: boolean };
  model: { model_id: string; version: string; status: string; onnx_sha256: string; sha256_verified: boolean; selected_because: string };
  engine: { runtime: string; providers: string[]; device: string; threads: number };
  image: { width: number; height: number; processed_width: number; processed_height: number; scale: number; input: string };
  timing_ms: { decode: number; preprocess: number; inference: number; postprocess: number; total: number };
  class_pixels: Record<string, number>;
  class_pct_of_image: Record<string, number>;
  part_px: number;
  defect_px: number;
  defect_pct_of_part: number | null;
  defect_pct_by_class_of_part: Record<Defect, number | null>;
  components: AoiComponent[];
  components_total: number;
  components_by_class: Record<Defect, number>;
  components_below_threshold: number;
  verdict: { state: 'pass' | 'review'; rule: string; min_component_px: number };
  masks: { label_png: string; heat_png: Record<Defect, string>; encoding: string };
  ground_truth?: {
    per_class: Record<string, { iou: number | null; gt_px: number; pred_px: number; recall: number | null }>;
    defect_any: { iou: number | null; gt_px: number; pred_px: number; note?: string | null };
    gt_defect_classes: string[];
    gt_verdict: 'pass' | 'review';
  };
}
export interface AoiBatch {
  created: string;
  model: { version: string; onnx_sha256: string };
  engine: { runtime: string; providers: string[] };
  samples: { id: string; verdict: 'pass' | 'review'; defect_pct_of_part: number | null; components: number; inference_ms: number; gt_verdict: string | null; defect_iou: number | null }[];
  seconds: number;
}

const CARDS_DIR = '/demo/aoi/cards/';
const fprOf = (il: any): Fpr => ({ '@8px': il?.['good_part_fpr@8px'] ?? null, '@25px': il?.['good_part_fpr@25px'] ?? null, '@64px': il?.['good_part_fpr@64px'] ?? null });

/** Same headline numbers as backend/aoi.py `_card_summary`, for the static (API offline) page. v1.1 cards keep their
 *  headline on the v1 validation sets (comparable with v1.0) and add the v1.0-on-same-sets / real-photo extras. */
export function summaryFromCard(card: any): AoiSummary {
  const m = card.metrics ?? {};
  const lat = card.inference?.latency_ms ?? {};
  const base = {
    'instance_recall_per_class@20': {},
    'instance_recall_per_size@20': {},
    latency_gpu_ms: { bf16_1024: lat.bf16_1024_ms ?? null, fp32_1024: lat.fp32_1024_ms ?? null, device: lat.device ?? null },
    architecture: card.architecture ?? {},
    pixel_scale: card.inference?.recommended_pixel_scale_mm ?? null,
    caveats: card.caveats ?? [],
  };
  if (m.gate2_v11) {
    const g = m.gate2_v11;
    const old = m.gate2_v10_same_sets ?? {};
    const td = card.training_data ?? {};
    const sets: any[] = Object.values(td.datasets ?? {});
    const tot = (k: string) => sets.reduce((a, s) => a + (Number(s?.[k]) || 0), 0);
    const g3 = m.gate3_real_compare;
    const cOld = g3?.totals?.['v1.0']?.defect_components_ge25px_total;
    const cNew = g3?.totals?.['v1.1']?.defect_components_ge25px_total;
    const hard = (group: string) => {
      const one = (src: any, ver: string): HardNegRow | null => {
        const r = src?.[ver]?.[group];
        return r ? { images: r.images ?? null, image_false_alarm_rate: r['image_false_alarm_rate(>=25px comp)'] ?? null, pixel_false_alarm_rate: r.pixel_false_alarm_rate ?? null, images_with_alarm: r.images_with_alarm ?? null } : null;
      };
      const hn = m.hard_negatives_v11_val;
      const hng = m.hard_negatives_v11_val_good;
      return { val: { 'v1.0': one(hn, 'v1.0'), 'v1.1': one(hn, 'v1.1') }, val_good: { 'v1.0': one(hng, 'v1.0'), 'v1.1': one(hng, 'v1.1') } };
    };
    return {
      ...base,
      layout: 'v1.1',
      eval_set: 'datasets/aoi_v1 val (150) + val_good (100) — same sets as v1.0',
      supersedes: card.supersedes ?? null,
      mIoU_defect4: g.v1_val?.mIoU_defect4 ?? null,
      mIoU_all6: null,
      per_class_iou: g.v1_val?.per_class_iou ?? {},
      good_part_fpr: { ...fprOf(g.v1_val_good?.image_level), n_images: g.v1_val_good?.n_images ?? null },
      defect_image_recall: g.v1_val?.image_level?.defect_image_recall ?? null,
      'instance_recall_mean@20': g.v1_val?.['instance_mean_class_recall@20_tol1'] ?? null,
      training: { train: tot('train'), val: tot('val'), val_good_eval_only: tot('val_good_eval_only'), real_images_used: td.real_images_used, manual_annotations: td.manual_annotations, epochs: td.training?.epochs, best_epoch: td.training?.best_epoch, init: td.training?.init },
      compare_v10: {
        v1_val: { mIoU_defect4: old.v1_val?.mIoU_defect4 ?? null, per_class_iou: old.v1_val?.per_class_iou ?? {}, defect_image_recall: old.v1_val?.image_level?.defect_image_recall ?? null },
        v1_val_good_fpr: fprOf(old.v1_val_good?.image_level),
        v11_val: { mIoU_defect4: old.v11_val?.mIoU_defect4 ?? null, per_class_iou: old.v11_val?.per_class_iou ?? {} },
        v11_val_good_fpr: fprOf(old.v11_val_good?.image_level),
      },
      v11: {
        v11_val: { mIoU_defect4: g.v11_val?.mIoU_defect4 ?? null, per_class_iou: g.v11_val?.per_class_iou ?? {}, 'instance_recall_mean@20': g.v11_val?.['instance_mean_class_recall@20_tol1'] ?? null, defect_image_recall: g.v11_val?.image_level?.defect_image_recall ?? null },
        v11_val_good_fpr: { ...fprOf(g.v11_val_good?.image_level), n_images: g.v11_val_good?.n_images ?? null },
        hard_negatives: Object.fromEntries(HARD_GROUPS.map((k) => [k, hard(k)])),
      },
      gate3_real: g3
        ? {
            sheet: g3.sheet,
            totals: g3.totals,
            components_ge25px: { 'v1.0': cOld, 'v1.1': cNew, reduction_pct: cOld ? Math.round((1000 * (cOld - cNew)) / cOld) / 10 : null },
            per_photo: g3.per_photo ?? [],
            note: 'defect-free real pull-tab photos: measures false alarms only (no recall)',
          }
        : null,
    };
  }
  const g2 = m.gate2_val ?? {};
  const td = card.training_data ?? {};
  return {
    ...base,
    layout: 'v1.0',
    eval_set: 'datasets/aoi_v1 val (150) + val_good (100)',
    mIoU_defect4: g2.mIoU_defect4 ?? null,
    mIoU_all6: g2.mIoU_all6 ?? null,
    per_class_iou: g2.per_class_iou ?? {},
    good_part_fpr: { ...fprOf(m.gate2_val_good_parts?.image_level), n_images: m.gate2_val_good_parts?.n_images ?? null },
    defect_image_recall: g2.image_level?.defect_image_recall ?? null,
    'instance_recall_mean@20': m.gate2_val_instance?.['mean_class_recall@20_tol1'] ?? null,
    'instance_recall_per_class@20': Object.fromEntries(Object.entries(m.gate2_val_instance?.per_class ?? {}).map(([k, v]: [string, any]) => [k, v?.['recall@20_tol1']])),
    training: { train: td.train, val: td.val, val_good_eval_only: td.val_good_eval_only, real_images_used: td.real_images_used, manual_annotations: td.manual_annotations, epochs: td.training?.epochs, best_epoch: td.training?.best_epoch },
  };
}

export const HARD_GROUPS = ['all distractors', 'fingers (skin+glove)', 'zipper chain (tape+teeth)', 'fabric sheet', 'adhesive tape', 'all good-surface features', 'engraving + laser mark', 'frosted'];

/** Models from the API, or (API offline) the read-only card copies of every registered version, SHA-256 not checked here. */
export async function loadModels(): Promise<AoiModels> {
  const r = await call<AoiModels>('GET', '/api/aoi/models', undefined, 8000);
  if (r.ok && r.json) return r.json;
  let names: string[] = ['v1.0'];
  try {
    const idx = await loadJson<any>('/demo/aoi/registry_index.json');
    const v = Object.keys(idx?.models?.metal_aoi_defect?.versions ?? {});
    if (v.length) names = v.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  } catch {
    /* index copy missing: fall back to the v1.0 card */
  }
  const cards = (await Promise.all(names.map((v) => loadJson<any>(`${CARDS_DIR}metal_aoi_defect_${v}.json`).catch(() => null)))).filter(Boolean);
  return {
    model_id: cards[0]?.model_id ?? 'metal_aoi_defect',
    offline: true,
    active_version: null,
    active_reason: 'API 离线：未在本机校验权重，只显示预计算结果',
    latest_accepted: null,
    hash_pending: [],
    engine: { available: false, reason: 'API 离线', device: 'cpu', providers: ['CPUExecutionProvider'], threads: 0 },
    versions: cards.map((card) => {
      const onnx = (card.weights ?? []).find((w: any) => w.format === 'onnx');
      return {
        version: card.version,
        state: 'offline',
        status: card.status,
        created: card.created,
        weights: onnx ? [{ format: 'onnx', path: onnx.path, bytes_expected: onnx.bytes, sha256_expected: onnx.sha256, sha256: null, state: 'offline', verified: null }] : [],
        summary: summaryFromCard(card),
      };
    }),
  };
}

export async function loadSamples(): Promise<AoiSample[]> {
  const r = await call<{ samples: AoiSample[] }>('GET', '/api/aoi/samples', undefined, 6000);
  if (r.ok && r.json) return r.json.samples;
  const d = await loadJson<{ samples: AoiSample[] }>('/demo/aoi/samples/index.json');
  return d.samples.map((s) => ({ ...s, precomputed: `/demo/aoi/precomputed/${s.id}.json` }));
}

export const loadBatch = () => loadJson<AoiBatch>('/demo/aoi/precomputed/index.json');

export interface InspectOutcome {
  result: AoiResult | null;
  error?: string;
  offline?: boolean;
}

export async function inspectSample(id: string, mode: 'live' | 'precomputed', apiOnline: boolean): Promise<InspectOutcome> {
  if (apiOnline) {
    const r = await call<AoiResult & { message?: string }>('POST', '/api/aoi/inspect', { sample_id: id, mode }, 180000);
    if (r.ok && r.json) return { result: r.json };
    if (r.status && r.status !== 0) return { result: null, error: (r.json as any)?.message ?? `HTTP ${r.status}` };
  }
  try {
    const res = await fetch(`/demo/aoi/precomputed/${id}.json`);
    if (!res.ok) return { result: null, error: `离线且没有预计算结果（HTTP ${res.status}）`, offline: true };
    const doc = (await res.json()) as AoiResult;
    return { result: { ...doc, mode: 'precomputed', precomputed_reason: 'API 离线' }, offline: true };
  } catch (e) {
    return { result: null, error: e instanceof Error ? e.message : String(e), offline: true };
  }
}

export async function inspectUpload(dataUrl: string, name: string): Promise<InspectOutcome> {
  const r = await call<AoiResult & { message?: string }>('POST', '/api/aoi/inspect', { image: dataUrl, name }, 180000);
  if (r.ok && r.json) return { result: r.json };
  if (r.status === 0) return { result: null, error: '上传图片需要本地 API（CPU ONNX 推理）：当前 API 离线，未做任何推理。', offline: true };
  return { result: null, error: (r.json as any)?.message ?? `HTTP ${r.status}` };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, bad) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => bad(new Error(`cannot load ${src.slice(0, 60)}`));
    im.src = src;
  });
}

async function pixels(src: string, w: number, h: number): Promise<Uint8ClampedArray> {
  const im = await loadImage(src);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingEnabled = false;
  g.drawImage(im, 0, 0, w, h);
  return g.getImageData(0, 0, w, h).data;
}

export interface MaskCache {
  key: string;
  base: HTMLImageElement;
  label: Uint8ClampedArray;
  heat: Record<Defect, Uint8ClampedArray>;
  w: number;
  h: number;
}

export async function loadMasks(baseSrc: string, r: AoiResult): Promise<MaskCache> {
  const w = r.image.processed_width;
  const h = r.image.processed_height;
  const [base, label, ...heats] = await Promise.all([
    loadImage(baseSrc),
    pixels(r.masks.label_png, w, h),
    ...DEFECTS.map((d) => pixels(r.masks.heat_png[d], w, h)),
  ]);
  const heat = Object.fromEntries(DEFECTS.map((d, i) => [d, heats[i]])) as Record<Defect, Uint8ClampedArray>;
  return { key: `${r.created}|${r.source.sample_id ?? r.source.name}`, base, label, heat, w, h };
}

/** Composite the original image with the enabled defect classes (hard mask or softmax heat) and component rings. */
export function renderOverlay(m: MaskCache, r: AoiResult, on: Record<Defect, boolean>, mode: 'mask' | 'heat'): string {
  const { w, h } = m;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.drawImage(m.base, 0, 0, w, h);
  const img = g.getImageData(0, 0, w, h);
  const px = img.data;
  const ids = DEFECTS.filter((d) => on[d]).map((d) => [DEFECT_META[d].id, DEFECT_META[d].rgb, d] as const);
  for (let i = 0, p = 0; i < w * h; i++, p += 4) {
    if (mode === 'mask') {
      const cls = m.label[p];
      for (const [id, rgb] of ids) {
        if (cls === id) {
          px[p] = px[p] * 0.25 + rgb[0] * 0.75;
          px[p + 1] = px[p + 1] * 0.25 + rgb[1] * 0.75;
          px[p + 2] = px[p + 2] * 0.25 + rgb[2] * 0.75;
        }
      }
    } else {
      for (const [, rgb, d] of ids) {
        const a = m.heat[d][p] / 255;
        if (a > 0.08) {
          const k = Math.min(0.9, a);
          px[p] = px[p] * (1 - k) + rgb[0] * k;
          px[p + 1] = px[p + 1] * (1 - k) + rgb[1] * k;
          px[p + 2] = px[p + 2] * (1 - k) + rgb[2] * k;
        }
      }
    }
  }
  g.putImageData(img, 0, 0);
  const s = Math.max(w, h) / 1024;
  g.lineWidth = Math.max(1.5, 2 * s);
  g.font = `${Math.round(13 * s)}px ui-monospace, Consolas, monospace`;
  // every component gets its ring; only the largest MAX_LABELS get a text tag, and a tag that would overlap one
  // already placed is skipped (the component table below lists them all)
  const MAX_LABELS = 10;
  const shown = r.components.filter((c) => on[c.class]);
  const ranked = new Set([...shown].sort((a, b) => b.area_px - a.area_px).slice(0, MAX_LABELS));
  const placed: [number, number, number, number][] = [];
  const pad = 7 * s;
  for (const comp of shown) {
    const [x0, y0, x1, y1] = comp.bbox;
    g.strokeStyle = DEFECT_META[comp.class].color;
    g.strokeRect(x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad);
  }
  for (const comp of shown) {
    if (!ranked.has(comp)) continue;
    const [x0, y0, , y1] = comp.bbox;
    const t = `${DEFECT_META[comp.class].cn} ${comp.area_px}px`;
    const tw = g.measureText(t).width + 8 * s;
    const th = 18 * s;
    const tx = Math.min(Math.max(0, x0 - pad), w - tw);
    const ty = y0 - pad - th < 0 ? y1 + pad : y0 - pad - th;
    if (placed.some(([a, b, c, d]) => tx < c && tx + tw > a && ty < d && ty + th > b)) continue;
    placed.push([tx, ty, tx + tw, ty + th]);
    g.fillStyle = 'rgba(10,12,14,0.78)';
    g.fillRect(tx, ty, tw, th);
    g.fillStyle = DEFECT_META[comp.class].color;
    g.fillText(t, tx + 4 * s, ty + 13.5 * s);
  }
  return c.toDataURL('image/png');
}

export function readAsDataUrl(f: File): Promise<string> {
  return new Promise((ok, bad) => {
    const fr = new FileReader();
    fr.onload = () => ok(String(fr.result));
    fr.onerror = () => bad(fr.error);
    fr.readAsDataURL(f);
  });
}
