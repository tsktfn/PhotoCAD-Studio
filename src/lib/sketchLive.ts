/* Workflow 02 · live re-solve (v0.5). POST /api/sketch2d/solve runs PhotoCAD-Core input_sketch_2d when it is
   importable, else the backend's local deterministic solver. With the API offline the browser runs the same local
   solver (closed-form plate + least-squares on the horizontal dimension chain) and says so. */
import { call } from './api';

export type ParamKey = 'length' | 'width' | 'hole_d' | 'pitch' | 'corner_r' | 'thickness';
export type Params = Record<ParamKey, number>;
export const DEFAULTS: Params = { length: 60, width: 40, hole_d: 8, pitch: 30, corner_r: 5, thickness: 3 };
export const LIMITS: Record<ParamKey, [number, number]> = {
  length: [10, 400], width: [10, 400], hole_d: [1, 100], pitch: [0, 380], corner_r: [0, 100], thickness: [0.5, 50],
};
export const LABEL: Record<string, string> = {
  length: '总长 L', width: '总宽 W', hole_d: '孔径 Ø', pitch: '孔距 P', corner_r: '圆角 R', thickness: '板厚 t', margin_left: '左边距 a', margin_right: '右边距 b',
};
const MIN_WALL = 1;
export const CONFLICT_OFFSET = 5;

export type Pt = [number, number];
export interface Arc {
  center: Pt;
  radius: number;
  start_deg: number;
  end_deg: number;
}
export interface Circle {
  center: Pt;
  radius: number;
}
export interface Geometry {
  lines: [Pt, Pt][];
  arcs: Arc[];
  circles: Circle[];
  centerlines?: [Pt, Pt][];
  dim_lines?: [Pt, Pt][];
  arrows?: [Pt, Pt][];
  texts?: { text: string; at: Pt; height: number; rot: number }[];
  extent: [number, number, number, number];
}
export interface TableRow {
  key: string;
  label: string;
  nominal: number;
  labelled: number;
  solved: number | null;
  delta: number | null;
  unit: string;
  note?: string;
}
export interface LiveAlt {
  alt_id: string;
  label: string;
  name?: string;
  drop_constraint: string;
  target_value: number;
  implied_value: number;
  relative_change: number | null;
  sketch_disagreement?: number | null;
  statement: string;
}
export interface LiveConflict {
  conflict_id: string;
  kind: string;
  constraint_ids: string[];
  max_residual: number;
  explanation: string;
  alternatives: LiveAlt[];
}
export interface LiveResult {
  schema: string;
  engine: { name: 'photocad_core' | 'local_deterministic' | 'browser_local'; label: string; module?: string; root?: string; import_ms?: number | null; reason?: string };
  status: 'solved' | 'conflict';
  core_status?: string | null;
  residual: number;
  dof_initial: number;
  dof_final: number;
  truth_error: Record<string, number> | null;
  conflicts: LiveConflict[];
  constraints: { kind: string; value: number; origin: string }[];
  before: Geometry;
  after: Geometry;
  solve_ms: number;
  total_ms: number;
  dxf: { name: string; bytes: number } | null;
  params: Params;
  margin_left: number;
  inject_conflict: boolean;
  distortion: { sx: number; sy: number; shear: number; rot_deg: number; jitter: number; seed: number };
  table: TableRow[];
  measured: Record<string, number | null>;
}
export interface SolveRequest extends Params {
  inject_conflict: boolean;
  skew: number;
  rot_deg: number;
  seed: number;
  engine?: 'auto' | 'core' | 'local';
}
export class ParamError extends Error {
  constructor(public field: string, message: string) {
    super(message);
  }
}

const g = (v: number) => String(Number(v.toFixed(4)));

export function validate(b: SolveRequest): { p: Params; a: number } {
  const p = {} as Params;
  for (const k of Object.keys(DEFAULTS) as ParamKey[]) {
    const v = b[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new ParamError(k, `${LABEL[k]} 必须是有限数值`);
    const [lo, hi] = LIMITS[k];
    if (v < lo || v > hi) throw new ParamError(k, `${LABEL[k]} = ${g(v)} 超出允许范围 [${lo}, ${hi}] mm`);
    p[k] = Number(v.toFixed(4));
  }
  const { length: L, width: W, hole_d: D, pitch: P, corner_r: R } = p;
  if (R > Math.min(L, W) / 2 - 0.5) throw new ParamError('corner_r', `圆角 R${g(R)} 过大：须小于短边的一半减 0.5 mm（≤ ${g(Math.min(L, W) / 2 - 0.5)}）`);
  if (P < D + MIN_WALL) throw new ParamError('pitch', `孔距 ${g(P)} 须 ≥ 孔径 + ${MIN_WALL} mm（${g(D + MIN_WALL)}），否则两孔相交`);
  const a = (L - P) / 2;
  if (a - D / 2 < MIN_WALL) throw new ParamError('pitch', `孔边到端面仅剩 ${(a - D / 2).toFixed(2)} mm（需 ≥ ${MIN_WALL}）：减小孔距或孔径，或加长板`);
  if (W / 2 - D / 2 < MIN_WALL) throw new ParamError('hole_d', `孔边到侧边仅剩 ${(W / 2 - D / 2).toFixed(2)} mm（需 ≥ ${MIN_WALL}）：减小孔径或加宽板`);
  if (R > 0) {
    const dx = Math.max(0, R - a);
    const dy = Math.max(0, R - W / 2);
    if ((dx || dy) && Math.hypot(dx, dy) + D / 2 > R - MIN_WALL && a < R) throw new ParamError('corner_r', `圆角 R${g(R)} 侵入孔周：减小圆角或孔径`);
  }
  if (b.skew < 0.7 || b.skew > 1.8 || b.rot_deg < -15 || b.rot_deg > 15) throw new ParamError('skew', '草图畸变超出演示范围（拉伸 0.7–1.8，旋转 ±15°）');
  return { p, a: Number(a.toFixed(4)) };
}

function extent(gm: Omit<Geometry, 'extent'>): [number, number, number, number] {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [a, b] of [...gm.lines, ...(gm.dim_lines ?? []), ...(gm.centerlines ?? [])]) {
    xs.push(a[0], b[0]);
    ys.push(a[1], b[1]);
  }
  for (const c of [...gm.circles, ...gm.arcs]) {
    xs.push(c.center[0] - c.radius, c.center[0] + c.radius);
    ys.push(c.center[1] - c.radius, c.center[1] + c.radius);
  }
  for (const t of gm.texts ?? []) {
    xs.push(t.at[0]);
    ys.push(t.at[1]);
  }
  return xs.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : [0, 0, 1, 1];
}

function plate(L: number, W: number, D: number, R: number, a: number, P: number): Geometry {
  const lines: [Pt, Pt][] =
    R > 0
      ? [[[R, 0], [L - R, 0]], [[L, R], [L, W - R]], [[L - R, W], [R, W]], [[0, W - R], [0, R]]]
      : [[[0, 0], [L, 0]], [[L, 0], [L, W]], [[L, W], [0, W]], [[0, W], [0, 0]]];
  const arcs: Arc[] =
    R > 0
      ? [
          { center: [L - R, R], radius: R, start_deg: 270, end_deg: 360 },
          { center: [L - R, W - R], radius: R, start_deg: 0, end_deg: 90 },
          { center: [R, W - R], radius: R, start_deg: 90, end_deg: 180 },
          { center: [R, R], radius: R, start_deg: 180, end_deg: 270 },
        ]
      : [];
  const circles: Circle[] = [
    { center: [a, W / 2], radius: D / 2 },
    { center: [a + P, W / 2], radius: D / 2 },
  ];
  const gm = { lines, arcs, circles };
  return { ...gm, extent: extent(gm) };
}

function lcg(seed: number) {
  let s = (seed * 2654435761 + 1) % 4294967296;
  return () => {
    s = (1664525 * s + 1013904223) % 4294967296;
    return s / 2 ** 31 - 1;
  };
}

function arcPoints(arcs: Arc[]): Pt[] {
  const out: Pt[] = [];
  for (const a of arcs) {
    let e = a.end_deg;
    if (e < a.start_deg) e += 360;
    const angs = [a.start_deg, e];
    for (let k = -4; k <= 8; k++) if (k * 90 > a.start_deg && k * 90 < e) angs.push(k * 90);
    for (const t of angs) out.push([a.center[0] + a.radius * Math.cos((t * Math.PI) / 180), a.center[1] + a.radius * Math.sin((t * Math.PI) / 180)]);
  }
  return out;
}

export function measure(after: Geometry): Record<string, number | null> {
  const pts: Pt[] = [...after.lines.flat(), ...arcPoints(after.arcs)];
  if (!pts.length) return {};
  const x0 = Math.min(...pts.map((p) => p[0]));
  const y0 = Math.min(...pts.map((p) => p[1]));
  const x1 = Math.max(...pts.map((p) => p[0]));
  const y1 = Math.max(...pts.map((p) => p[1]));
  const c = [...after.circles].sort((a, b) => a.center[0] - b.center[0]);
  return {
    length: x1 - x0,
    width: y1 - y0,
    hole_d: c.length ? (c.reduce((s, k) => s + k.radius, 0) / c.length) * 2 : null,
    pitch: c.length >= 2 ? Math.hypot(c[c.length - 1].center[0] - c[0].center[0], c[c.length - 1].center[1] - c[0].center[1]) : null,
    corner_r: after.arcs.length ? after.arcs.reduce((s, k) => s + k.radius, 0) / after.arcs.length : 0,
    margin_left: c.length ? c[0].center[0] - x0 : null,
    margin_right: c.length ? x1 - c[c.length - 1].center[0] : null,
  };
}

/** Browser twin of backend/sketch_live.py `_solve_local` (used only while the API is offline). */
export function solveLocal(b: SolveRequest): LiveResult {
  const t0 = performance.now();
  const { p, a } = validate(b);
  const { length: L, width: W, hole_d: D, pitch: P, corner_r: R } = p;
  const conflicts: LiveConflict[] = [];
  let after: Geometry;
  let residual = 0;
  const bLab = a + CONFLICT_OFFSET;
  if (b.inject_conflict) {
    const e = a + P + bLab - L;
    const x = [0, a - e / 4, a + P - e / 2, L + e / 4];
    after = plate(x[3], W, D, R, x[1], x[2] - x[1]);
    residual = Math.abs(e) / 4;
    const drawn: Record<string, number> = { k_margin_left: a, k_total: L, k_pitch: P, k_margin_right: L - a - P };
    const labels: [string, string, number, number][] = [
      ['k_margin_left', '左边距', a, L - P - bLab],
      ['k_total', '总长', L, a + P + bLab],
      ['k_pitch', '孔距', P, L - a - bLab],
      ['k_margin_right', '右边距', bLab, L - a - P],
    ];
    const alts = labels
      .map(([cid, name, target, implied]) => ({
        drop_constraint: cid, label: g(target), name, target_value: target, implied_value: implied,
        relative_change: target ? Math.abs(implied - target) / target : null,
        sketch_disagreement: drawn[cid] ? Math.abs(implied - drawn[cid]) / drawn[cid] : null,
      }))
      .sort((x, y) => (x.sketch_disagreement ?? 1e9) - (y.sketch_disagreement ?? 1e9))
      .map((x, i) => ({ ...x, alt_id: `X01.${i + 1}`, statement: `treat label ${x.label} (${x.name}) as wrong: the other labels imply ${g(x.implied_value)} mm` }));
    const best = alts[0];
    conflicts.push({
      conflict_id: 'X01', kind: 'numeric_overconstraint', constraint_ids: alts.map((x) => x.drop_constraint), max_residual: residual,
      explanation: `4 个水平尺寸无法同时成立（${g(L)} ≠ ${g(a)} + ${g(P)} + ${g(bLab)}，差 ${g(e)} mm）；最小二乘残差每项 ${g(residual)}。建议：把 ${best.name} ${best.label} 视为笔误，其余标注推出 ${g(best.implied_value)} mm。需客户确认。`,
      alternatives: alts,
    });
  } else {
    after = plate(L, W, D, R, a, P);
  }
  // the "hand sketch": the nominal plate through the same affine distortion and a seeded jitter
  const nominal = plate(L, W, D, R, a, P);
  const th = (b.rot_deg * Math.PI) / 180;
  const sx = b.skew;
  const shear = 0.05;
  const jit = 0.006 * Math.max(L, W);
  const rnd = lcg(b.seed);
  const m = (q: Pt, j = false): Pt => {
    let x = q[0] * sx + shear * q[1];
    let y = q[1];
    [x, y] = [x * Math.cos(th) - y * Math.sin(th), x * Math.sin(th) + y * Math.cos(th)];
    if (j) {
      x += rnd() * jit;
      y += rnd() * jit;
    }
    return [x, y];
  };
  const dims: [string, number, number, number][] = b.inject_conflict
    ? [[g(L), 0, L, -16], [g(a), 0, a, -8], [g(P), a, a + P, -8], [g(bLab), a + P, L, -8]]
    : [[g(L), 0, L, -10], [g(P), a, a + P, W + 10]];
  const beforeG = {
    lines: nominal.lines.map(([u, v]) => [m(u, true), m(v, true)] as [Pt, Pt]),
    arcs: nominal.arcs.map((c) => ({ center: m(c.center), radius: (c.radius * (sx + 1)) / 2, start_deg: c.start_deg + b.rot_deg, end_deg: c.end_deg + b.rot_deg })),
    circles: nominal.circles.map((c) => ({ center: m(c.center, true), radius: (c.radius * (sx + 1)) / 2 })),
    centerlines: [[m([-6, W / 2]), m([L + 6, W / 2])], [m([L / 2, -6]), m([L / 2, W + 6])]] as [Pt, Pt][],
    dim_lines: dims.map(([, x0, x1, off]) => [m([x0, off]), m([x1, off])] as [Pt, Pt]),
    arrows: [] as [Pt, Pt][],
    texts: dims.map(([t, x0, x1, off]) => ({ text: t, at: m([(x0 + x1) / 2, off + 2.5]), height: 2.5, rot: b.rot_deg })),
  };
  const before: Geometry = { ...beforeG, extent: extent(beforeG) };
  const meas = measure(after);
  const nominalVals: Record<string, number> = { ...p, margin_left: a, margin_right: a };
  const labelled: Record<string, number> = { ...nominalVals, margin_right: b.inject_conflict ? bLab : a };
  const table: TableRow[] = (['length', 'width', 'hole_d', 'pitch', 'corner_r', 'margin_left', 'margin_right'] as const).map((k) => ({
    key: k, label: LABEL[k], nominal: nominalVals[k], labelled: labelled[k], solved: meas[k] ?? null, delta: meas[k] == null ? null : (meas[k] as number) - labelled[k], unit: 'mm',
  }));
  table.push({ key: 'thickness', label: LABEL.thickness, nominal: p.thickness, labelled: p.thickness, solved: p.thickness, delta: 0, unit: 'mm', note: '厚度来自 t= 注记，不参与平面求解' });
  const ms = performance.now() - t0;
  return {
    schema: 'photocad_studio.sketch2d_live/1',
    engine: { name: 'browser_local', label: '浏览器本地确定性求解器（API 离线）', reason: 'API 离线' },
    status: conflicts.length ? 'conflict' : 'solved', residual, dof_initial: 0, dof_final: 0, truth_error: null, conflicts,
    constraints: dims.map(([t]) => ({ kind: 'distance_x', value: Number(t), origin: 'annotation' })),
    before, after, solve_ms: ms, total_ms: ms, dxf: null, params: p, margin_left: a, inject_conflict: b.inject_conflict,
    distortion: { sx, sy: 1, shear, rot_deg: b.rot_deg, jitter: 0.006, seed: b.seed }, table, measured: meas,
  };
}

export async function solve(b: SolveRequest, apiOnline: boolean): Promise<{ result: LiveResult | null; error?: ParamError | string; ms: number }> {
  const t0 = performance.now();
  // same feasibility rules as backend/sketch_live.py validate(): an infeasible edit is answered here, without a request
  try {
    validate(b);
  } catch (e) {
    return { result: null, error: e instanceof ParamError ? e : String(e), ms: performance.now() - t0 };
  }
  if (apiOnline) {
    const r = await call<LiveResult & { message?: string; field?: string }>('POST', '/api/sketch2d/solve', b, 20000);
    if (r.ok && r.json) return { result: r.json, ms: performance.now() - t0 };
    if (r.status === 422 && r.json) return { result: null, error: new ParamError(r.json.field ?? '', r.json.message ?? '参数不可行'), ms: r.ms };
    if (r.status && r.status !== 0) return { result: null, error: (r.json as any)?.message ?? `HTTP ${r.status}`, ms: r.ms };
  }
  try {
    return { result: solveLocal(b), ms: performance.now() - t0 };
  } catch (e) {
    return { result: null, error: e instanceof ParamError ? e : String(e), ms: performance.now() - t0 };
  }
}

/* ---------------------------------------------------------------------------------------------- SVG */
const f = (v: number) => (Math.abs(v) < 1e-9 ? '0' : v.toFixed(3).replace(/\.?0+$/, ''));
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function frame(ext: [number, number, number, number], pad: number) {
  const [x0, y0, x1, y1] = ext;
  const w = x1 - x0 + 2 * pad;
  const h = y1 - y0 + 2 * pad;
  const X = (x: number) => x - x0 + pad;
  const Y = (y: number) => y1 - y + pad; // CAD y-up -> SVG y-down
  return { w, h, X, Y };
}

function arcPath(a: Arc, X: (x: number) => number, Y: (y: number) => number): string {
  let e = a.end_deg;
  if (e <= a.start_deg) e += 360;
  const s = (a.start_deg * Math.PI) / 180;
  const t = (e * Math.PI) / 180;
  const p0 = [X(a.center[0] + a.radius * Math.cos(s)), Y(a.center[1] + a.radius * Math.sin(s))];
  const p1 = [X(a.center[0] + a.radius * Math.cos(t)), Y(a.center[1] + a.radius * Math.sin(t))];
  return `M${f(p0[0])} ${f(p0[1])}A${f(a.radius)} ${f(a.radius)} 0 ${e - a.start_deg > 180 ? 1 : 0} 1 ${f(p1[0])} ${f(p1[1])}`;
}

/** The distorted input sketch, as drawn (no dimension is to scale). */
export function beforeSvg(gm: Geometry): string {
  const span = Math.max(gm.extent[2] - gm.extent[0], gm.extent[3] - gm.extent[1]);
  const pad = span * 0.06;
  const { w, h, X, Y } = frame(gm.extent, pad);
  const sw = span / 300;
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(w)} ${f(h)}" class="sk-svg">`);
  out.push(`<rect width="${f(w)}" height="${f(h)}" fill="#ffffff"/>`);
  out.push(`<g fill="none" stroke="#9aa3ad" stroke-width="${f(sw * 0.8)}" stroke-dasharray="${f(sw * 10)} ${f(sw * 3)} ${f(sw * 1.5)} ${f(sw * 3)}">`);
  for (const [a, b] of gm.centerlines ?? []) out.push(`<line x1="${f(X(a[0]))}" y1="${f(Y(a[1]))}" x2="${f(X(b[0]))}" y2="${f(Y(b[1]))}"/>`);
  out.push('</g>');
  out.push(`<g fill="none" stroke="#3a6fd8" stroke-width="${f(sw * 0.7)}">`);
  for (const [a, b] of gm.dim_lines ?? []) out.push(`<line x1="${f(X(a[0]))}" y1="${f(Y(a[1]))}" x2="${f(X(b[0]))}" y2="${f(Y(b[1]))}"/>`);
  out.push('</g>');
  out.push(`<g fill="#3a6fd8">`);
  for (const [tip, d] of gm.arrows ?? []) {
    const L = sw * 9;
    const W = sw * 3;
    const bx = tip[0] - d[0] * L;
    const by = tip[1] - d[1] * L;
    const nx = -d[1] * W;
    const ny = d[0] * W;
    out.push(`<path d="M${f(X(tip[0]))} ${f(Y(tip[1]))}L${f(X(bx + nx))} ${f(Y(by + ny))}L${f(X(bx - nx))} ${f(Y(by - ny))}Z"/>`);
  }
  out.push('</g>');
  out.push(`<g fill="none" stroke="#1d2329" stroke-width="${f(sw * 1.6)}" stroke-linecap="round">`);
  for (const [a, b] of gm.lines) out.push(`<line x1="${f(X(a[0]))}" y1="${f(Y(a[1]))}" x2="${f(X(b[0]))}" y2="${f(Y(b[1]))}"/>`);
  for (const a of gm.arcs) out.push(`<path d="${arcPath(a, X, Y)}"/>`);
  for (const c of gm.circles) out.push(`<circle cx="${f(X(c.center[0]))}" cy="${f(Y(c.center[1]))}" r="${f(c.radius)}"/>`);
  out.push('</g>');
  out.push(`<g fill="#2856b8" font-family="Consolas, ui-monospace, monospace" text-anchor="middle" dominant-baseline="central">`);
  for (const t of gm.texts ?? []) {
    out.push(`<text x="${f(X(t.at[0]))}" y="${f(Y(t.at[1]))}" font-size="${f(Math.max(t.height * 1.15, span / 42))}" transform="rotate(${f(-t.rot)} ${f(X(t.at[0]))} ${f(Y(t.at[1]))})">${esc(t.text)}</text>`);
  }
  out.push('</g></svg>');
  return out.join('');
}

/** The solved 1:1 outline with dimensions generated from the solved geometry (values in mm). */
export function afterSvg(r: LiveResult, opts: { standalone?: boolean } = {}): string {
  const gm = r.after;
  const m = r.measured;
  const [x0, y0, x1, y1] = gm.extent;
  const L = x1 - x0;
  const W = y1 - y0;
  const span = Math.max(L, W);
  const dimGap = span * 0.13;
  const ext: [number, number, number, number] = [x0 - dimGap * 1.1, y0 - dimGap * 1.25, x1 + dimGap * 0.9, y1 + dimGap * 1.25];
  const { w, h, X, Y } = frame(ext, span * 0.04);
  const sw = span / 320;
  const fs = span / 26;
  const c = [...gm.circles].sort((a, b) => a.center[0] - b.center[0]);
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(w)} ${f(h)}"${opts.standalone ? ` width="${f(w)}mm" height="${f(h)}mm"` : ' class="sk-svg"'}>`);
  out.push(`<rect width="${f(w)}" height="${f(h)}" fill="#ffffff"/>`);
  if (opts.standalone) out.push(`<desc>PhotoCAD Studio v0.5 · ${esc(r.engine.label)} · residual ${r.residual.toExponential(2)} · units mm (1 user unit = 1 mm)</desc>`);
  // fine 5 mm grid inside the part box
  out.push(`<g stroke="#e8edf2" stroke-width="${f(sw * 0.5)}">`);
  for (let gx = Math.ceil(x0 / 5) * 5; gx <= x1; gx += 5) out.push(`<line x1="${f(X(gx))}" y1="${f(Y(y0))}" x2="${f(X(gx))}" y2="${f(Y(y1))}"/>`);
  for (let gy = Math.ceil(y0 / 5) * 5; gy <= y1; gy += 5) out.push(`<line x1="${f(X(x0))}" y1="${f(Y(gy))}" x2="${f(X(x1))}" y2="${f(Y(gy))}"/>`);
  out.push('</g>');
  // centre lines
  out.push(`<g stroke="#9aa3ad" stroke-width="${f(sw * 0.7)}" stroke-dasharray="${f(sw * 12)} ${f(sw * 3)} ${f(sw * 2)} ${f(sw * 3)}">`);
  if (c.length) out.push(`<line x1="${f(X(x0 - span * 0.04))}" y1="${f(Y(c[0].center[1]))}" x2="${f(X(x1 + span * 0.04))}" y2="${f(Y(c[0].center[1]))}"/>`);
  for (const k of c) out.push(`<line x1="${f(X(k.center[0]))}" y1="${f(Y(k.center[1] - k.radius * 1.5))}" x2="${f(X(k.center[0]))}" y2="${f(Y(k.center[1] + k.radius * 1.5))}"/>`);
  out.push('</g>');
  // outline
  out.push(`<g fill="none" stroke="#0f7a3d" stroke-width="${f(sw * 2.2)}" stroke-linecap="round">`);
  for (const [a, b] of gm.lines) out.push(`<line x1="${f(X(a[0]))}" y1="${f(Y(a[1]))}" x2="${f(X(b[0]))}" y2="${f(Y(b[1]))}"/>`);
  for (const a of gm.arcs) out.push(`<path d="${arcPath(a, X, Y)}"/>`);
  for (const k of c) out.push(`<circle cx="${f(X(k.center[0]))}" cy="${f(Y(k.center[1]))}" r="${f(k.radius)}"/>`);
  out.push('</g>');
  // dimensions
  const dim = (ax: number, ay: number, bx: number, by: number, off: Pt, text: string) => {
    const pa: Pt = [ax + off[0], ay + off[1]];
    const pb: Pt = [bx + off[0], by + off[1]];
    const al = sw * 9;
    const dx = pb[0] - pa[0];
    const dy = pb[1] - pa[1];
    const n = Math.hypot(dx, dy) || 1;
    const ux = dx / n;
    const uy = dy / n;
    const arrow = (p: Pt, s: number) =>
      `<path d="M${f(X(p[0]))} ${f(Y(p[1]))}L${f(X(p[0] + s * (ux * al - uy * al * 0.3)))} ${f(Y(p[1] + s * (uy * al + ux * al * 0.3)))}L${f(X(p[0] + s * (ux * al + uy * al * 0.3)))} ${f(Y(p[1] + s * (uy * al - ux * al * 0.3)))}Z" fill="#2856b8"/>`;
    const tx = (pa[0] + pb[0]) / 2;
    const ty = (pa[1] + pb[1]) / 2;
    const vertical = Math.abs(dy) > Math.abs(dx);
    return [
      `<line x1="${f(X(ax))}" y1="${f(Y(ay))}" x2="${f(X(pa[0] + Math.sign(off[0]) * sw * 4))}" y2="${f(Y(pa[1] + Math.sign(off[1]) * sw * 4))}" stroke="#2856b8" stroke-width="${f(sw * 0.6)}"/>`,
      `<line x1="${f(X(bx))}" y1="${f(Y(by))}" x2="${f(X(pb[0] + Math.sign(off[0]) * sw * 4))}" y2="${f(Y(pb[1] + Math.sign(off[1]) * sw * 4))}" stroke="#2856b8" stroke-width="${f(sw * 0.6)}"/>`,
      `<line x1="${f(X(pa[0]))}" y1="${f(Y(pa[1]))}" x2="${f(X(pb[0]))}" y2="${f(Y(pb[1]))}" stroke="#2856b8" stroke-width="${f(sw * 0.8)}"/>`,
      arrow(pa, 1),
      arrow(pb, -1),
      vertical
        ? `<text x="${f(X(tx) - fs * 0.45)}" y="${f(Y(ty))}" font-size="${f(fs)}" transform="rotate(-90 ${f(X(tx) - fs * 0.45)} ${f(Y(ty))})">${esc(text)}</text>`
        : `<text x="${f(X(tx))}" y="${f(Y(ty) - fs * 0.45)}" font-size="${f(fs)}">${esc(text)}</text>`,
    ].join('');
  };
  out.push(`<g fill="#2856b8" font-family="Consolas, ui-monospace, monospace" text-anchor="middle">`);
  out.push(dim(x0, y0, x1, y0, [0, -dimGap * 0.85], f(m.length ?? L)));
  out.push(dim(x0, y0, x0, y1, [-dimGap * 0.7, 0], f(m.width ?? W)));
  if (c.length >= 2) {
    const yTop = y1 + dimGap * 0.55;
    out.push(dim(c[0].center[0], c[0].center[1], c[c.length - 1].center[0], c[0].center[1], [0, yTop - c[0].center[1]], f(m.pitch ?? 0)));
    out.push(dim(x0, c[0].center[1], c[0].center[0], c[0].center[1], [0, y0 - dimGap * 0.35 - c[0].center[1]], f(m.margin_left ?? 0)));
  }
  if (c.length) {
    // hole callout: 60° leader from the left hole (at 120° on its rim) up past the top edge, then a short shoulder
    // to the left with the text sitting on it, clear of the pitch dimension (which starts at the hole centre)
    const k = c[0];
    const p0: Pt = [k.center[0] - k.radius * 0.5, k.center[1] + k.radius * 0.866];
    const yT = y1 + dimGap * 0.28;
    const label = `${c.length}-Ø${f(m.hole_d ?? k.radius * 2)}`;
    const textW = label.length * 0.62 * fs;
    // 60° when there is room; steeper (down to vertical) on tall plates so the text stays inside the left margin
    const room = p0[0] - (x0 - dimGap * 0.9) - textW - fs * 0.7;
    const p1: Pt = [p0[0] - Math.max(0, Math.min((yT - p0[1]) * 0.577, room)), yT];
    const p2: Pt = [p1[0] - fs * 0.5, yT];
    out.push(`<polyline points="${f(X(p0[0]))},${f(Y(p0[1]))} ${f(X(p1[0]))},${f(Y(p1[1]))} ${f(X(p2[0]))},${f(Y(p2[1]))}" fill="none" stroke="#2856b8" stroke-width="${f(sw * 0.6)}"/>`);
    out.push(`<text x="${f(X(p2[0]) - fs * 0.15)}" y="${f(Y(yT) - fs * 0.22)}" font-size="${f(fs)}" text-anchor="end">${label}</text>`);
  }
  if (gm.arcs.length) {
    const a = gm.arcs.find((q) => q.start_deg >= 0 && q.start_deg < 90) ?? gm.arcs[0];
    const px = a.center[0] + a.radius * 0.707;
    const py = a.center[1] + a.radius * 0.707;
    out.push(`<line x1="${f(X(px))}" y1="${f(Y(py))}" x2="${f(X(px + span * 0.05))}" y2="${f(Y(py + span * 0.07))}" stroke="#2856b8" stroke-width="${f(sw * 0.6)}"/>`);
    out.push(`<text x="${f(X(px + span * 0.05) + fs * 0.2)}" y="${f(Y(py + span * 0.07) - fs * 0.2)}" font-size="${f(fs)}" text-anchor="start">${gm.arcs.length}-R${f(m.corner_r ?? a.radius)}</text>`);
  }
  out.push(`<text x="${f(X(x1))}" y="${f(Y(y0 - dimGap * 1.15))}" font-size="${f(fs * 0.8)}" text-anchor="end" fill="#5b6470">t=${f(r.params.thickness)} · 1:1 · mm</text>`);
  out.push('</g></svg>');
  return out.join('');
}
