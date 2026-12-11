/* Capture pre-check.
   - Demo pack: verdicts and numbers come verbatim from the archived intake gate report
     (qwen4_max_blind_audit/intake/intake_gate_report.json, the same gate the v0.3 run used).
   - Uploaded photos: a browser-side quick check (EXIF + Laplacian variance + highlight clipping)
     with thresholds calibrated on the four U50 originals. ChArUco detection stays server-side. */
import { orientationText, readExif, type ExifInfo } from './exif';
import type { MetricRow, PhotoCheck, Verdict, ViewRole } from './types';

/* ---------- archived report → card ---------- */

const log01 = (v: number, max = 1000) => Math.max(0, Math.min(1, Math.log10(Math.max(v, 1)) / Math.log10(max)));

export function translateReason(raw: string): string {
  let m = raw.match(/^fake_oblique \(board_tilt=([\d.]+)deg < ([\d.]+)deg/);
  if (m) return `伪斜视：标定板倾角 ${m[1]}° < ${m[2]}°（零件被垫斜，而非相机倾斜拍摄）`;
  m = raw.match(/^severe_defocus \(lap_full=([\d.]+), lap_orig=([\d.]+), lap_board=([\d.]+)\)/);
  if (m) return `严重失焦：lap_full ${m[1]} · 原图 ${m[2]} · 标定板 ${m[3]}（复拍要求 板 ≥ 80）`;
  m = raw.match(/^highlight_overexposure \(part_rgb>=250: any=([\d.]+)%, all=([\d.]+)% > ([\d.]+)%\)/);
  if (m) return `高光过曝：零件区 RGB≥250 全通道 ${m[2]}%（任一通道 ${m[1]}%）> ${m[3]}%`;
  m = raw.match(/^side shallow-DOF soft focus \(lap_full=([\d.]+), lap_part=([\d.]+), lap_board=([\d.]+)/);
  if (m) return `侧视浅景深偏软（lap_full ${m[1]} · 零件 ${m[2]}）：侧轮廓可用，建议 f/8–f/11`;
  return raw;
}

interface ArchivedPhoto {
  file: string;
  width_px: number;
  height_px: number;
  exif: { make: string | null; model: string | null; focal_length_mm: number | null; f_number: number | null; exposure_time_s: number | null; iso: number | null; flash_fired: boolean | null; orientation: number | null };
  laplacian_full_scaled: number;
  laplacian_full_orig: number;
  full_underexposed_pct: number;
  board: { detected: boolean; aruco_count: number; aruco_dict: string; tilt_deg: number; px_per_mm: number; board_lap_var: number };
  part: { lap_part_scaled: number; part_overexposed_all_pct: number; part_overexposed_any_pct: number };
  decision: Verdict;
  reject_reasons: string[];
  warn_reasons: string[];
  info_notes: string[];
}

export function cameraText(e: { make: string | null; model: string | null; focal: number | null; f: number | null; t: number | null; iso: number | null }): string {
  if (!e.make && !e.model && e.focal == null) return '无 EXIF（手机直出）· 以 ChArUco 自标定内参';
  const parts = [[e.make, e.model?.replace(e.make ?? '', '').trim()].filter(Boolean).join(' ')];
  if (e.focal != null) parts.push(`${round(e.focal, 1)} mm`);
  if (e.f != null) parts.push(`f/${round(e.f, 1)}`);
  if (e.t != null) parts.push(e.t < 1 ? `1/${Math.round(1 / e.t)} s` : `${e.t} s`);
  if (e.iso != null) parts.push(`ISO ${e.iso}`);
  return parts.filter(Boolean).join(' · ');
}

const round = (v: number, d = 2) => Number(v.toFixed(d));

/** orientation receipts from the audit ledger (input_orientation stage) keyed by view id */
export interface OrientationReceipt {
  exif: number | null;
  before: number;
  after: number;
  turns: number;
  consistent: boolean;
}

export function checkFromArchive(p: ArchivedPhoto, orient?: OrientationReceipt): PhotoCheck {
  const isReject = p.decision === 'REJECT';
  const defocus = p.reject_reasons.some((r) => r.startsWith('severe_defocus'));
  const soft = p.info_notes.some((r) => r.includes('soft focus'));
  const fake = p.reject_reasons.some((r) => r.startsWith('fake_oblique'));
  const over = p.part.part_overexposed_all_pct;
  const o = p.exif.orientation;
  const rotated = o === 3 || o === 6 || o === 8;
  let orientVal = orientationText(o);
  if (rotated) orientVal += ' → 已纠偏';
  if (orient) orientVal += ` · 板轴 ${orient.after.toFixed(2)}° ${orient.consistent ? '复核一致' : '复核不一致'}`;

  const metrics: MetricRow[] = [
    {
      key: 'sharp',
      label: '清晰度',
      value: `lap ${p.laplacian_full_scaled.toFixed(1)} · 板 ${p.board.board_lap_var.toFixed(1)} · 件 ${p.part.lap_part_scaled.toFixed(0)}`,
      bar: log01(p.laplacian_full_scaled),
      tick: log01(50),
      tone: defocus ? 'bad' : soft ? 'warn' : 'ok',
      hint: 'Laplacian 方差（缩放后全图 / 标定板 / 零件区）；阈值 lap_full ≥ 50',
    },
    {
      key: 'exposure',
      label: '过曝',
      value: `零件 ${over.toFixed(2)}% · 欠曝 ${p.full_underexposed_pct.toFixed(2)}%`,
      bar: Math.min(over / 20, 1),
      tick: 0.5,
      tone: over > 10 ? 'warn' : 'ok',
      hint: '零件区 RGB 全通道 ≥ 250 占比；阈值 10%',
    },
    {
      key: 'camera',
      label: '焦距',
      value: cameraText({ make: p.exif.make, model: p.exif.model, focal: p.exif.focal_length_mm, f: p.exif.f_number, t: p.exif.exposure_time_s, iso: p.exif.iso }),
      tone: 'neutral',
    },
    { key: 'orient', label: 'EXIF 朝向', value: orientVal, tone: orient && !orient.consistent ? 'bad' : rotated ? 'ok' : 'neutral' },
    {
      key: 'board',
      label: '标定板',
      value: p.board.detected
        ? `ChArUco ${p.board.aruco_count} 码 · 倾角 ${p.board.tilt_deg.toFixed(2)}° · ${p.board.px_per_mm.toFixed(1)} px/mm`
        : '未检出',
      tone: fake ? 'bad' : 'ok',
    },
  ];
  return {
    verdict: p.decision,
    source: 'archive',
    metrics,
    rejectReasons: p.reject_reasons.map(translateReason),
    warnReasons: p.warn_reasons.map(translateReason),
    notes: p.info_notes.map(translateReason).concat(isReject ? ['已自动踢出：不进入 T0 与 Stage 1（泄漏检查 0 / 0）'] : []),
    widthPx: p.width_px,
    heightPx: p.height_px,
  };
}

/* ---------- browser quick check ---------- */

/** Coarse screen on the 1024-px long-edge grey image, calibrated in the browser on the four U50 originals:
    sharp front / phone oblique 2136 / 1521; soft side (accepted by the formal gate) 65.5; defocused oblique
    (rejected by the formal gate) 93.9. Pixel statistics cannot tell an acceptable shallow-DOF side view from a
    failed focus — the formal gate decides that from ChArUco-board sharpness and the board-tilt test — so a soft
    photo is flagged for review, and only a hopeless one (below every real sample) is stopped here. */
export const BROWSER_THRESHOLDS = { lapReject: 20, lapWarn: 300, centreClipWarnPct: 3 };

export interface BrowserMetrics {
  lap: number;
  clipAllPct: number;
  centreClipPct: number;
  darkPct: number;
  width: number;
  height: number;
  exif: ExifInfo;
}

export async function measureBlob(blob: Blob): Promise<BrowserMetrics> {
  const head = await blob.slice(0, 256 * 1024).arrayBuffer();
  const exif = readExif(head);
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const long = Math.max(bmp.width, bmp.height);
  const s = Math.min(1, 1024 / long);
  const w = Math.max(8, Math.round(bmp.width * s));
  const h = Math.max(8, Math.round(bmp.height * s));
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;
  ctx.drawImage(bmp, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const width = bmp.width;
  const height = bmp.height;
  bmp.close();

  const g = new Float32Array(w * h);
  let clip = 0;
  let dark = 0;
  let cClip = 0;
  let cN = 0;
  const cx0 = Math.floor(w * 0.3), cx1 = Math.ceil(w * 0.7), cy0 = Math.floor(h * 0.3), cy1 = Math.ceil(h * 0.7);
  for (let i = 0, p = 0; i < g.length; i++, p += 4) {
    const r = data[p], gg = data[p + 1], b = data[p + 2];
    g[i] = 0.299 * r + 0.587 * gg + 0.114 * b;
    const isClip = r >= 250 && gg >= 250 && b >= 250;
    if (isClip) clip++;
    if (r <= 5 && gg <= 5 && b <= 5) dark++;
    const x = i % w, y = (i / w) | 0;
    if (x >= cx0 && x < cx1 && y >= cy0 && y < cy1) {
      cN++;
      if (isClip) cClip++;
    }
  }
  // Laplacian variance over the central 80 %
  const x0 = Math.floor(w * 0.1), x1 = Math.ceil(w * 0.9), y0 = Math.floor(h * 0.1), y1 = Math.ceil(h * 0.9);
  let sum = 0, sum2 = 0, n = 0;
  for (let y = Math.max(1, y0); y < Math.min(h - 1, y1); y++) {
    for (let x = Math.max(1, x0); x < Math.min(w - 1, x1); x++) {
      const i = y * w + x;
      const l = g[i - w] + g[i + w] + g[i - 1] + g[i + 1] - 4 * g[i];
      sum += l;
      sum2 += l * l;
      n++;
    }
  }
  const mean = sum / Math.max(n, 1);
  const lap = sum2 / Math.max(n, 1) - mean * mean;
  return {
    lap,
    clipAllPct: (100 * clip) / g.length,
    centreClipPct: (100 * cClip) / Math.max(cN, 1),
    darkPct: (100 * dark) / g.length,
    width,
    height,
    exif,
  };
}

export function guessRole(name: string): ViewRole {
  const n = name.toLowerCase();
  if (/正面|front/.test(n)) return 'front';
  if (/侧面|side/.test(n)) return 'side';
  if (/斜视|oblique|iso/.test(n)) return 'oblique';
  if (/背面|back/.test(n)) return 'back';
  return 'unknown';
}

export function checkFromBrowser(m: BrowserMetrics): PhotoCheck {
  const T = BROWSER_THRESHOLDS;
  const reject: string[] = [];
  const warn: string[] = [];
  const notes: string[] = ['浏览器端快检（近似）：ChArUco 标定板检测与伪斜视判定在服务端预检中完成'];
  if (m.lap < T.lapReject) reject.push(`严重失焦：Laplacian 方差 ${m.lap.toFixed(1)} < ${T.lapReject}（低于全部实拍样本）`);
  else if (m.lap < T.lapWarn)
    warn.push(`对焦偏软：Laplacian 方差 ${m.lap.toFixed(1)} < ${T.lapWarn}；浅景深与对焦失败需正式预检按标定板清晰度 + 板倾角复核`);
  if (m.centreClipPct > T.centreClipWarnPct) warn.push(`中心区高光过曝 ${m.centreClipPct.toFixed(1)}% > ${T.centreClipWarnPct}%`);
  if (m.width * m.height < 2_000_000) warn.push(`分辨率偏低：${m.width}×${m.height}`);
  const o = m.exif.orientation;
  const rotated = o === 3 || o === 6 || o === 8;
  const verdict: Verdict = reject.length ? 'REJECT' : warn.length ? 'ACCEPT_WITH_WARN' : 'ACCEPT';
  const metrics: MetricRow[] = [
    {
      key: 'sharp',
      label: '清晰度',
      value: `lap ${m.lap.toFixed(1)}（1024 px 灰度）`,
      bar: log01(m.lap, 4000),
      tick: log01(T.lapWarn, 4000),
      tone: m.lap < T.lapReject ? 'bad' : m.lap < T.lapWarn ? 'warn' : 'ok',
      hint: `浏览器粗筛阈值（U50 实拍标定）：< ${T.lapReject} 拦截，< ${T.lapWarn} 待复核`,
    },
    {
      key: 'exposure',
      label: '过曝',
      value: `中心区 ${m.centreClipPct.toFixed(2)}% · 全图 ${m.clipAllPct.toFixed(2)}% · 欠曝 ${m.darkPct.toFixed(2)}%`,
      bar: Math.min(m.centreClipPct / (2 * T.centreClipWarnPct), 1),
      tick: 0.5,
      tone: m.centreClipPct > T.centreClipWarnPct ? 'warn' : 'ok',
    },
    {
      key: 'camera',
      label: '焦距',
      value: cameraText({ make: m.exif.make, model: m.exif.model, focal: m.exif.focalLengthMm, f: m.exif.fNumber, t: m.exif.exposureS, iso: m.exif.iso }),
      tone: 'neutral',
    },
    { key: 'orient', label: 'EXIF 朝向', value: orientationText(o) + (rotated ? ' → 已按 EXIF 纠偏显示' : ''), tone: rotated ? 'ok' : 'neutral' },
    { key: 'res', label: '分辨率', value: `${m.width} × ${m.height} px`, tone: 'neutral' },
  ];
  return { verdict, source: 'browser', metrics, rejectReasons: reject, warnReasons: warn, notes, widthPx: m.width, heightPx: m.height };
}

export async function makeThumb(blob: Blob, edge = 520): Promise<string> {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const s = Math.min(1, edge / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s);
  c.height = Math.round(bmp.height * s);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c.toDataURL('image/jpeg', 0.84);
}
