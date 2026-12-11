/* Meshes the Step 3 viewer can show. Every GLB is tessellated offline (CPU, OCP) from a delivered or accepted STEP with
   the same convention: glTF (x, y, z) = STEP (x, z, −y) − centre, pull direction STEP +Z = world +Y. */
import { loadJson } from './data';

export type StepAxis = 'x' | 'y' | 'z';

export interface ModelSpec {
  key: string;
  url: string;
  /** file name shown while loading */
  file: string;
  /** STEP bounding box, mm: xmin, ymin, zmin, xmax, ymax, zmax */
  bbox: [number, number, number, number, number, number];
  centre: [number, number, number];
  /** rotation of the model group about world Y, radians (puts the long STEP axis along world X) */
  rotY: number;
  /** STEP axis the "length" section runs along */
  lengthAxis: 'x' | 'y';
}

export const U50_MODEL: ModelSpec = {
  key: 'u50',
  url: '/demo/model/u50_v03.glb',
  file: 'u50_v03.glb',
  bbox: [-4, 0, 0, 4, 21.6, 2.25],
  centre: [0, 10.8, 1.125],
  rotY: -Math.PI / 2,
  lengthAxis: 'y',
};

/** V24 straight_rounded_tab (v0.5): second real shape family, STEP from photocad_phase1_v24_family, GLB tessellated offline. */
export const V24_MODEL: ModelSpec = {
  key: 'v24',
  url: '/demo/v24/v24_straight_tab.glb',
  file: 'v24_straight_tab.glb',
  bbox: [-3.46631, 0, 0, 3.46631, 17.1, 0.9],
  centre: [0, 8.55, 0.45],
  rotY: -Math.PI / 2,
  lengthAxis: 'y',
};

export const V24_DATA = {
  report: '/demo/v24/v24_straight_tab_report.json',
  meta: '/demo/v24/v24_meta.json',
  regression: '/demo/v24/u50_regression_ops_vs_v03.json',
  step: '/demo/v24/v24_straight_tab.stp',
  glb: '/demo/v24/v24_straight_tab.glb',
  preview: '/demo/v24/web/v24_preview.jpg',
} as const;

export type PatternKey = 'diamond_knurl' | 'hex_dots' | 'arc_ribs';
export type SampleKey = 'u50' | 'v24' | PatternKey;

export interface PatternMesh {
  key: PatternKey;
  source_step: string;
  source_step_sha256: string;
  solids: number;
  brep_faces: number;
  triangles: number;
  bbox_step_mm: [number, number, number, number, number, number];
  size_mm: { x: number; y: number; z: number };
  centre_step_mm: [number, number, number];
  volume_mm3: number;
  surface_area_mm2: number;
  linear_deflection_mm: number;
  glb: { path: string; bytes: number; sha256: string };
}

export function patternModel(m: PatternMesh): ModelSpec {
  return { key: m.key, url: m.glb.path, file: m.glb.path.split('/').pop() ?? m.key, bbox: m.bbox_step_mm, centre: m.centre_step_mm, rotY: 0, lengthAxis: 'x' };
}

export const PATTERN_DATA = {
  meta: '/demo/patterns/patterns_meta.json',
  summary: '/demo/patterns/showcase_summary.json',
  ops: (k: PatternKey) => `/demo/patterns/anti_slip_${k}.cad_ops.json`,
  step: (k: PatternKey) => `/demo/patterns/anti_slip_${k}.stp`,
  showcase: '/demo/patterns/web/showcase.jpg',
  showcaseFull: '/demo/patterns/anti_slip_3d_showcase.png',
} as const;

export const loadPatternMeta = () => loadJson<{ samples: PatternMesh[] }>(PATTERN_DATA.meta);

export type SectionAxis = 'length' | 'width' | 'thickness';

export function sectionStepAxis(m: ModelSpec, a: SectionAxis): StepAxis {
  if (a === 'thickness') return 'z';
  if (a === 'length') return m.lengthAxis;
  return m.lengthAxis === 'x' ? 'y' : 'x';
}

/** [lo, hi, STEP axis letter] of a section slider for this model */
export function sectionRange(m: ModelSpec, a: SectionAxis): [number, number, string] {
  const ax = sectionStepAxis(m, a);
  const i = ax === 'x' ? 0 : ax === 'y' ? 1 : 2;
  return [m.bbox[i], m.bbox[i + 3], ax.toUpperCase()];
}

/** half-diagonal of the bbox, used to frame the camera */
export function modelRadius(m: ModelSpec): number {
  const [a, b, c, d, e, f] = m.bbox;
  return 0.5 * Math.hypot(d - a, e - b, f - c);
}
