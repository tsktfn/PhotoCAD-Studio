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
export interface AoiSummary {
  mIoU_defect4: number | null;
  mIoU_all6: number | null;
  per_class_iou: Record<string, number>;
  good_part_fpr: { '@8px': number | null; '@25px': number | null; '@64px': number | null; n_images: number | null };
  defect_image_recall: number | null;
  'instance_recall_mean@20': number | null;
  'instance_recall_per_class@20': Record<string, number>;
  'instance_recall_per_size@20': Record<string, number>;
  latency_gpu_ms: { bf16_1024: number | null; fp32_1024: number | null; device: string | null };
  training: { train: number; val: number; val_good_eval_only: number; real_images_used: number; manual_annotations: number; epochs: number; best_epoch: number };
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

const CARD_V10 = '/demo/aoi/cards/metal_aoi_defect_v1.0.json';

/** Models from the API, or (API offline) the read-only card copy, with SHA-256 marked as not checked here. */
export async function loadModels(): Promise<AoiModels> {
  const r = await call<AoiModels>('GET', '/api/aoi/models', undefined, 8000);
  if (r.ok && r.json) return r.json;
  const card = await loadJson<any>(CARD_V10);
  const g2 = card.metrics?.gate2_val ?? {};
  const good = card.metrics?.gate2_val_good_parts?.image_level ?? {};
  const onnx = (card.weights ?? []).find((w: any) => w.format === 'onnx');
  return {
    model_id: card.model_id,
    offline: true,
    active_version: null,
    active_reason: 'API 离线：未在本机校验权重，只显示预计算结果',
    latest_accepted: null,
    hash_pending: [],
    engine: { available: false, reason: 'API 离线', device: 'cpu', providers: ['CPUExecutionProvider'], threads: 0 },
    versions: [
      {
        version: card.version,
        state: 'offline',
        status: card.status,
        created: card.created,
        weights: onnx ? [{ format: 'onnx', path: onnx.path, bytes_expected: onnx.bytes, sha256_expected: onnx.sha256, sha256: null, state: 'offline', verified: null }] : [],
        summary: {
          mIoU_defect4: g2.mIoU_defect4 ?? null,
          mIoU_all6: g2.mIoU_all6 ?? null,
          per_class_iou: g2.per_class_iou ?? {},
          good_part_fpr: { '@8px': good['good_part_fpr@8px'] ?? null, '@25px': good['good_part_fpr@25px'] ?? null, '@64px': good['good_part_fpr@64px'] ?? null, n_images: card.metrics?.gate2_val_good_parts?.n_images ?? null },
          defect_image_recall: g2.image_level?.defect_image_recall ?? null,
          'instance_recall_mean@20': card.metrics?.gate2_val_instance?.['mean_class_recall@20_tol1'] ?? null,
          'instance_recall_per_class@20': {},
          'instance_recall_per_size@20': {},
          latency_gpu_ms: { bf16_1024: card.inference?.latency_ms?.bf16_1024_ms ?? null, fp32_1024: card.inference?.latency_ms?.fp32_1024_ms ?? null, device: card.inference?.latency_ms?.device ?? null },
          training: card.training_data ?? {},
          architecture: card.architecture ?? {},
          pixel_scale: null,
          caveats: card.caveats ?? [],
        },
      },
    ],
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
