/* Port of PhotoCAD-Core bricks/input_photo/micro_relief_polarity.py::build_tactile_confirm_cards.
   Same tanh cross-section profiles, same 5x exaggeration, same depth clamp 0.08..0.35 mm. */
import type { Topology } from './types';

export interface TactileCard {
  card_id: 'embossed' | 'debossed' | 'flush_moat';
  topology: Topology;
  polarity_sign: number;
  label: string;
  label_en: string;
  title_cn: string;
  tip_cn: string;
  nominal_height_mm: number;
  exaggerated_height_mm: number;
  profile: [number, number][];
  polygon: [number, number][];
  highlight: [number, number];
  annotations: { x: number; z: number; label: string }[];
  recommended_by_engine: boolean;
}

const EXAGGERATION = 5.0;

function linspace(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}

export function buildTactileCards(depthMm: number, recommended: Topology | null): TactileCard[] {
  const hBase = Math.min(0.35, Math.max(0.08, depthMm));
  const hVis = Number((hBase * EXAGGERATION).toFixed(3));
  const xs = linspace(-1.4, 1.4, 113);
  const w = 0.06;
  const half = 0.5;
  const zEmb = xs.map((x) => hVis * 0.5 * (Math.tanh((x + half) / w) - Math.tanh((x - half) / w)));
  const zDeb = zEmb.map((z) => -z);
  const zMoat = xs.map(
    (x) => -hVis * (0.5 * (Math.tanh((x + 0.68) / w) - Math.tanh((x + 0.36) / w)) + 0.5 * (Math.tanh((x - 0.36) / w) - Math.tanh((x - 0.68) / w))),
  );
  const zBottom = Math.min(-1.1, -hVis - 0.7);
  const poly = (zs: number[]): [number, number][] => {
    const zb = Math.min(zBottom, Math.min(...zs) - 0.7);
    return [...xs.map((x, i) => [x, zs[i]] as [number, number]), [xs[xs.length - 1], zb], [xs[0], zb]];
  };
  const mk = (
    card_id: TactileCard['card_id'], topology: Topology, sign: number, label: string, label_en: string, title_cn: string, tip_cn: string,
    zs: number[], highlight: [number, number], annotations: TactileCard['annotations'],
  ): TactileCard => ({
    card_id, topology, polarity_sign: sign, label, label_en, title_cn, tip_cn,
    nominal_height_mm: Number(hBase.toFixed(3)), exaggerated_height_mm: hVis,
    profile: xs.map((x, i) => [x, zs[i]]), polygon: poly(zs), highlight, annotations,
    recommended_by_engine: recommended === topology,
  });
  return [
    mk('embossed', 'EMBOSSED', 1, '凸起', 'Embossed', 'A. 凸起文字（阳文）', '指甲滑过字面时明显高于底面，边缘呈向外凸起的台阶感。', zEmb, [-half, half], [
      { x: 0, z: hVis + 0.22, label: '凸起字顶 (+h)' },
      { x: 1.0, z: 0.18, label: '周边底面 (0)' },
    ]),
    mk('debossed', 'DEBOSSED', -1, '凹刻', 'Debossed', 'B. 凹陷文字（阴文）', '指甲滑过字面会掉进凹槽里，字面低于周边平面。', zDeb, [-half, half], [
      { x: 0, z: -hVis - 0.28, label: '凹槽字底 (−h)' },
      { x: 1.0, z: 0.18, label: '周边平面 (0)' },
    ]),
    mk('flush_moat', 'FLUSH_MOAT', 0, '齐平护城河', 'Flush-Moat', 'C. 护城河齐平（平顶 + 环槽）', '字顶与外围大平面基本齐平，但字轮廓外圈有一道细窄凹槽。', zMoat, [-0.36, 0.36], [
      { x: 0, z: 0.2, label: '齐平字顶 (0)' },
      { x: 0.52, z: -hVis - 0.28, label: '环绕凹槽 (−h)' },
    ]),
  ];
}
