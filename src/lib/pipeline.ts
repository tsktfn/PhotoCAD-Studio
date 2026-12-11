/* Pipeline replay schedule. The same schedule lives in backend/server.py (SCHEDULE); the job document
   carries created_at_ms / confirmed_at_ms and both sides derive progress from them, so the UI animates
   smoothly while the API stays authoritative. Numbers in the log lines are read from the v0.3 receipts. */
import type { AuditRecord, JobDoc, Topology } from './types';

export interface StageDef {
  key: string;
  index: number;
  name: string;
  caption: string;
  duration_ms: number;
  gate_at?: number;
}

export const STAGES: StageDef[] = [
  { key: 'intake', index: 1, name: '进图预检与标定', caption: 'EXIF 纠偏 · ChArUco 标定 · SAM3 分割', duration_ms: 2600 },
  { key: 'measure', index: 2, name: '亚像素透光边 & 光学极性测量', caption: '透光边缘 · 纹理边界 · M2 微浮雕三门控', duration_ms: 3800, gate_at: 0.6 },
  { key: 'features', index: 3, name: '显式特征图与不变量校验', caption: 'FeatureGraph · 耦合不变量 · 尺寸账本', duration_ms: 2800 },
  { key: 'cad', index: 4, name: 'Creo 参数化建模 & A4 出图', caption: '43 个特征 · 拔模组 · 承认图', duration_ms: 3600 },
  { key: 'audit', index: 5, name: '四轨独立盲审', caption: 'T0 几何 · T1 盲审 · T2 法向 · 尾墙剖面', duration_ms: 3200 },
];

export const TOTAL_MS = STAGES.reduce((a, s) => a + s.duration_ms, 0);
export const GATE_MS = STAGES[0].duration_ms + STAGES[1].duration_ms * (STAGES[1].gate_at ?? 0);

export function virtualElapsed(job: Pick<JobDoc, 'created_at_ms' | 'confirmed_at_ms'>, now: number): number {
  const raw = now - job.created_at_ms;
  if (job.confirmed_at_ms == null || now < job.confirmed_at_ms) return Math.max(0, Math.min(raw, GATE_MS));
  return GATE_MS + Math.max(0, now - job.confirmed_at_ms);
}

export interface Progress {
  virtual: number;
  overall: number;
  stageIndex: number; // 0..4, 5 when done
  stageFrac: number[];
  atGate: boolean;
  done: boolean;
}

export function progressOf(job: Pick<JobDoc, 'created_at_ms' | 'confirmed_at_ms'>, now: number): Progress {
  const v = virtualElapsed(job, now);
  let acc = 0;
  const fr: number[] = [];
  let idx = STAGES.length;
  STAGES.forEach((s, i) => {
    const f = Math.max(0, Math.min(1, (v - acc) / s.duration_ms));
    fr.push(f);
    if (f < 1 && idx === STAGES.length) idx = i;
    acc += s.duration_ms;
  });
  const atGate = job.confirmed_at_ms == null && now - job.created_at_ms >= GATE_MS;
  return { virtual: v, overall: Math.min(1, v / TOTAL_MS), stageIndex: idx, stageFrac: fr, atGate, done: v >= TOTAL_MS };
}

/* ---------- M2 three-gate fuse (demo replay values; thresholds are PhotoCAD-Core MicroReliefConfig) ---------- */

export interface GateRow {
  id: 'G1' | 'G2' | 'G3';
  name: string;
  passed: boolean;
  checks: { label: string; value: string; limit: string; ok: boolean }[];
}

export const M2_GATES: GateRow[] = [
  {
    id: 'G1',
    name: '光学可观测性',
    passed: true,
    checks: [
      { label: 'R² 标定', value: '0.71', limit: '≥ 0.55', ok: true },
      { label: 'DAR 直射/环境', value: '0.34', limit: '≥ 0.18', ok: true },
      { label: '坡度覆盖', value: '0.52', limit: '≥ 0.35', ok: true },
    ],
  },
  {
    id: 'G2',
    name: '多视角一致性',
    passed: false,
    checks: [
      { label: '有效视图', value: '1', limit: '≥ 2', ok: false },
      { label: 'C_mv 一致度', value: '0.58', limit: '≥ 0.70', ok: false },
    ],
  },
  {
    id: 'G3',
    name: 'GLRT 裕度与残差',
    passed: false,
    checks: [
      { label: 'ΔLLR 次优', value: '3.1', limit: '≥ 6.0', ok: false },
      { label: '剖面 SNR', value: '1.90', limit: '≥ 1.25', ok: true },
      { label: '拟合残差', value: '0.19', limit: '≤ 0.22', ok: true },
    ],
  },
];

export const M2_CANDIDATE: Topology = 'DEBOSSED';
/** STEP read-back of the delivered model (T0 logo_analysis): 3 recessed islands per face, Δz −0.16 mm */
export const STEP_READBACK_POLARITY: Topology = 'DEBOSSED';

export const TOPOLOGY_CN: Record<Topology, string> = { EMBOSSED: '凸起', DEBOSSED: '凹刻', FLUSH_MOAT: '齐平护城河' };
export const TOPOLOGY_SIGN: Record<Topology, number> = { EMBOSSED: 1, DEBOSSED: -1, FLUSH_MOAT: 0 };

/* ---------- log lines ---------- */

export interface LogLine {
  at: number; // fraction of the stage
  text: string;
  tone?: 'ok' | 'warn' | 'bad' | 'info';
  afterConfirm?: boolean;
}

export function stageLogs(job: JobDoc | null): Record<string, LogLine[]> {
  const pol = job?.polarity;
  const polLine: LogLine[] = pol
    ? [
        {
          at: 0.66,
          afterConfirm: true,
          tone: pol.matches_step_readback ? 'ok' : 'warn',
          text: `触觉确认锁定 ${pol.topology}（${TOPOLOGY_CN[pol.topology]}，sign ${pol.polarity_sign >= 0 ? '+' : ''}${pol.polarity_sign}）· 用时 ${(pol.elapsed_ms / 1000).toFixed(1)} s · 回执写回 AuditLedger +1 ${pol.topology === STEP_READBACK_POLARITY ? 'preserve（与安全默认一致）' : 'override'}`,
        },
        {
          at: 0.72,
          afterConfirm: true,
          tone: pol.matches_step_readback ? 'ok' : 'warn',
          text: pol.matches_step_readback
            ? '与 STEP 回读一致：U50 字符 3 个凹陷岛 / 面 · Δz −0.16 mm（T0 logo_analysis）'
            : '与 STEP 回读不一致（T0：3 个凹陷岛 Δz −0.16 mm）→ 转人工复核 conflict_review',
        },
      ]
    : [];
  return {
    intake: [
      { at: 0.04, text: '读取 4 张输入：Canon EOS 30D ×3（60 mm）· 手机 ×1（无 EXIF）' },
      { at: 0.16, text: 'EXIF 朝向：v2_front_bare EXIF=6 → 纠偏 · ChArUco 板轴 92.79° 复核一致' },
      { at: 0.28, text: 'ChArUco DICT_4X4_1000：检出 20 / 19 / 33 / 19 码 · 64.9 – 74.4 px/mm' },
      { at: 0.42, tone: 'bad', text: '拦截 金属_斜视_底板V2_相机对焦不准.jpg：严重失焦 lap 7.9 + 伪斜视 板倾角 2.16° < 5°' },
      { at: 0.55, tone: 'warn', text: '告警 金属_斜视_底板V2_手机对焦准.jpg：零件区高光过曝 11.4% > 10%' },
      { at: 0.66, tone: 'ok', text: '下游隔离：leaked_to_t0 = [] · leaked_to_stage1 = []' },
      { at: 0.78, text: 'SAM3 主分割 7 / 7 视图 · SAM2 回退 0' },
      { at: 0.92, tone: 'ok', text: '方向复核 8 / 8 一致（5 保留 · 3 旋正）→ 进图完成' },
    ],
    measure: [
      { at: 0.05, text: '透光边缘 see_through_rim：腿端圆角 0.8556 → 0.2489 mm（σ 0.0027 mm，线-弧-线拟合）' },
      { at: 0.15, text: '纹理边界 TEXTURE_BOUNDARY：防滑区 尾 8.3916 ± 0.0083 · 头弧顶 12.7163 ± 0.0417 mm' },
      { at: 0.26, text: '腰线模型 BIC：two_line_knee rms 0.03635 mm（−422.8）胜 single_arc 0.04776 mm' },
      { at: 0.36, text: '横梁内壁：脚差 +0.000 ± 0.010 mm（z = 12.46）→ unified_with_hole_wall' },
      { at: 0.46, text: 'M2 微浮雕光学极性：字符区 U50 · 4 拓扑 GLRT（EMBOSSED / DEBOSSED / FLUSH_MOAT / FLUSH_POCKET）' },
      { at: 0.59, tone: 'warn', text: '三门控：G1 ✓ · G2 ✗ 有效视图 1 < 2 · G3 ✗ ΔLLR 3.1 < 6.0 → NEED_3S_TACTILE_CONFIRM · 保留安全默认 debossed，签发触觉卡（不阻塞）' },
      ...polLine,
      { at: 0.8, afterConfirm: true, text: '头耳台阶：MOGE_NORMAL 盲区否决被拦截（镜面盲区 0.12 < 0.25 mm）→ 保留双侧光度证据' },
      { at: 0.93, afterConfirm: true, tone: 'ok', text: '测量完成：AuditLedger 24 条（保留 9 · 覆写 6 · 夹紧 8 · 否决拦截 1）' },
    ],
    features: [
      { at: 0.05, text: 'FeatureGraph：外形 · 通孔 H01/H02 · 头耳台阶 · 框条内盆 · 尾杆凸台 · 防滑凹区 · 字符区' },
      { at: 0.2, tone: 'ok', text: '不变量 C1_HOLE_RAIL_COUPLING：内盆起点 1.4471 → 0.9432 mm 耦合尾孔下角 ✓' },
      { at: 0.34, tone: 'ok', text: '不变量 C4B bevel_onto_taper：盆深读数 0.3584 越界 → 域内 0.2105 mm ✓' },
      { at: 0.48, tone: 'ok', text: '左右对称：面积差 0.11%（尾段 0.00%）· 正反对称：分型中面 z = 1.125 mm ✓' },
      { at: 0.62, tone: 'ok', text: '防滑凹区左右壁 = 框条内壁（同面同拔模 35°）· 凹区拔模 30° → 35°' },
      { at: 0.76, tone: 'ok', text: '尺寸账本：模型推理条目拒收 0 · 哈希链 head 校验通过 · 悬空引用 0' },
      { at: 0.9, tone: 'ok', text: '特征图冻结 → 编译建模计划 swcad-build-plan/2' },
    ],
    cad: [
      { at: 0.04, text: '建模计划 43 ops：拉伸 3 · 切除 12 · 倒圆 26 · 压字 2（Zn Alloy）' },
      { at: 0.16, text: '外形拉伸 21.60 × 8.00 × 2.25 mm（尾半厚 0.9250 + 凸台 0.2000）' },
      { at: 0.3, text: '拔模组：拔模_外形 10.5° · 拔模_孔壁窄框 3.0°（基准_分型中面）' },
      {
        at: 0.44,
        text: `LogoForge 原生压字：recessed · 3 环 / 62 段 · 深 0.16 mm · 拔模 1.0°${pol ? (pol.topology === 'DEBOSSED' ? '（与触觉确认一致）' : '（与触觉确认不一致，已标记复核）') : ''}`,
        tone: pol && pol.topology !== 'DEBOSSED' ? 'warn' : undefined,
      },
      { at: 0.58, tone: 'ok', text: '实体检查：单实体 · 水密 · 570 面 / 1380 边 · 体积 142.452 mm³' },
      { at: 0.74, text: 'A4 承认图出图：ykk_u50_v2-creo12_4.drw → .pdf（client_approval）' },
      { at: 0.88, tone: 'ok', text: '导出 STEP · sha256 8ef56b14…a19ee9' },
    ],
    audit: [
      { at: 0.06, tone: 'ok', text: 'T0 几何：PASS · 1380 边全量二面角 · 自由边 0 · 非流形 0' },
      { at: 0.24, tone: 'ok', text: 'T1 qwen4-max 零上下文盲审：P0 0 · P1 4 · P2 2（读取归档回执，演示不调用云端）' },
      { at: 0.42, tone: 'warn', text: 'T2 同域法向：WARN · 5 / 5 ROI 可评估 · P0 0' },
      { at: 0.6, tone: 'ok', text: '尾墙剖面：3.0° 单拔模 · 全高最大台阶 0.000 mm' },
      { at: 0.76, tone: 'ok', text: 'SHA-256 链：live STEP = 回执 = 盲审报告 ✓' },
      { at: 0.92, tone: 'ok', text: '交付状态 DELIVERED_VERIFIED' },
    ],
  };
}

/* ---------- offline mirror of the backend job store ----------
   Record shapes follow PhotoCAD-Core bricks/input_photo/relief_confirmation.py (adjudicate_relief_polarity /
   apply_tactile_receipt) and contracts/tactile_confirmation.py (photocad.tactile_confirmation_card/1). */

const nowIso = (t = Date.now()) => new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');

export const RELIEF_FEATURE_ID = 'character_zone:U50';
/** What the model is built with while the card is open: the cold-start spec reads character_zone.polarity = recessed. */
export const SAFE_DEFAULT_KIND = 'debossed';
export const ENGINE_CONFIDENCE = 0.64; // demo replay value, shown on the card only
export const KIND_OF_TOPOLOGY: Record<Topology, 'embossed' | 'debossed' | 'flush_moat'> = {
  EMBOSSED: 'embossed',
  DEBOSSED: 'debossed',
  FLUSH_MOAT: 'flush_moat',
};
export const cardIdOf = (jobId: string) => `card.${jobId}.${RELIEF_FEATURE_ID}`;
export const receiptIdOf = (jobId: string) => `receipt.${jobId}.${RELIEF_FEATURE_ID}`;

export function gateAuditRecord(jobId: string, t: number): AuditRecord {
  return {
    stage: 'relief_polarity',
    feature_id: RELIEF_FEATURE_ID,
    action: 'conflict_review',
    before: { polarity: SAFE_DEFAULT_KIND, source: 'stage2_coldstart_spec', declared: false },
    after: {
      engine_decision: 'NEED_3S_TACTILE_CONFIRM',
      engine_kind: KIND_OF_TOPOLOGY[M2_CANDIDATE],
      winner_topology: M2_CANDIDATE,
      confidence: ENGINE_CONFIDENCE,
      gates: { G1: 'green', G2: 'yellow', G3: 'yellow' },
      delta_llr: 3.1,
      c_mv: 0.58,
      n_views_valid: 1,
      polarity: SAFE_DEFAULT_KIND,
      card_id: cardIdOf(jobId),
      trigger: 'gate_yellow',
    },
    reason: `gate(s) G2, G3 yellow; safe default ${SAFE_DEFAULT_KIND} kept, tactile confirmation card ${cardIdOf(jobId)} issued (non-blocking)`,
    sensor_name: 'micro_relief_ggx_glrt',
    blind_zone_triggered: true,
    approved_non_blind: false,
    param_name: 'relief_polarity',
    timestamp: nowIso(t),
    source: 'session',
  };
}

export function confirmAuditRecord(jobId: string, topology: Topology, t: number): AuditRecord {
  const chosen = KIND_OF_TOPOLOGY[topology];
  return {
    stage: 'relief_polarity',
    feature_id: RELIEF_FEATURE_ID,
    action: chosen === SAFE_DEFAULT_KIND ? 'preserve' : 'override',
    before: { polarity: SAFE_DEFAULT_KIND, uncertain: true, card_id: cardIdOf(jobId) },
    after: { polarity: chosen, uncertain: false, receipt_id: receiptIdOf(jobId), method: 'fingernail_swipe', confirmed_by: 'operator' },
    reason: `tactile confirmation receipt ${receiptIdOf(jobId)} written back; uncertainty cleared`,
    sensor_name: 'tactile_confirmation',
    blind_zone_triggered: false,
    approved_non_blind: true,
    param_name: 'relief_polarity',
    timestamp: nowIso(t),
    source: 'session',
  };
}

export function makeLocalJob(payload: { config: Record<string, unknown>; photos: JobDoc['photos'] }): JobDoc {
  const t = Date.now();
  const id = `job-${new Date(t).toISOString().slice(0, 10).replace(/-/g, '')}-${Math.random().toString(16).slice(2, 8)}`;
  return {
    job_id: id,
    part_id: 'ykk_u50_v2',
    created_at: nowIso(t),
    created_at_ms: t,
    gate_reached_at_ms: null,
    confirmed_at_ms: null,
    status: 'running',
    config: payload.config,
    photos: payload.photos,
    polarity: null,
    audit_records: [],
    schedule: STAGES.map((s) => ({ key: s.key, duration_ms: s.duration_ms, gate_at: s.gate_at })),
  };
}

export function localConfirm(job: JobDoc, topology: Topology, elapsedMs: number): JobDoc {
  const t = Math.max(Date.now(), job.created_at_ms + GATE_MS);
  const recs = [...job.audit_records];
  if (!recs.some((r) => r.action === 'conflict_review')) recs.push(gateAuditRecord(job.job_id, job.created_at_ms + GATE_MS));
  recs.push(confirmAuditRecord(job.job_id, topology, t));
  return {
    ...job,
    confirmed_at_ms: t,
    gate_reached_at_ms: job.gate_reached_at_ms ?? job.created_at_ms + GATE_MS,
    status: 'running',
    polarity: { topology, polarity_sign: TOPOLOGY_SIGN[topology], elapsed_ms: Math.round(elapsedMs), matches_step_readback: topology === STEP_READBACK_POLARITY },
    audit_records: recs,
  };
}
