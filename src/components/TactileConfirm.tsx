import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';
import { M2_CANDIDATE, M2_GATES } from '../lib/pipeline';
import { buildTactileCards, type TactileCard } from '../lib/tactile';
import type { Topology } from '../lib/types';
import type { ConfirmationStatus } from '../lib/confirmation';
import { ConfirmationStatusPill } from './ConfirmationCard';

/** Logo depth from the T0 STEP read-back (|Δz| of the 3 islands); the cards draw it ×5. */
const DEPTH_MM = 0.157; // stage2_coldstart.spec character_zone.depth_mm

function Profile({ card, active }: { card: TactileCard; active: boolean }) {
  // world box: x -1.4..1.4, z -1.6..1.3 → SVG 280 × 150
  const W = 280, H = 150;
  const sx = (x: number) => ((x + 1.4) / 2.8) * W;
  const sz = (z: number) => H - ((z + 1.6) / 2.9) * H;
  const poly = card.polygon.map(([x, z]) => `${sx(x).toFixed(1)},${sz(z).toFixed(1)}`).join(' ');
  const line = card.profile.map(([x, z], i) => `${i ? 'L' : 'M'}${sx(x).toFixed(1)} ${sz(z).toFixed(1)}`).join(' ');
  const [h0, h1] = card.highlight;
  const zeroY = sz(0);
  const hatchId = `hatch-${card.card_id}`;
  return (
    <svg className={`tc-svg ${active ? 'on' : ''}`} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${card.title_cn} 剖面示意`}>
      <defs>
        <pattern id={hatchId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="6" className="tc-hatch" />
        </pattern>
      </defs>
      <line x1="0" x2={W} y1={zeroY} y2={zeroY} className="tc-datum" />
      <polygon points={poly} className="tc-body" />
      <polygon points={poly} fill={`url(#${hatchId})`} />
      <rect x={sx(h0)} width={sx(h1) - sx(h0)} y={6} height={H - 12} className="tc-zone" />
      <path d={line} className="tc-surface" />
      {/* fingernail travel arrow */}
      <g className="tc-nail">
        <path d={`M ${sx(-1.25)} ${sz(card.exaggerated_height_mm + 0.42)} L ${sx(1.25)} ${sz(card.exaggerated_height_mm + 0.42)}`} />
        <path d={`M ${sx(1.25) - 6} ${sz(card.exaggerated_height_mm + 0.42) - 4} L ${sx(1.25)} ${sz(card.exaggerated_height_mm + 0.42)} L ${sx(1.25) - 6} ${sz(card.exaggerated_height_mm + 0.42) + 4}`} />
      </g>
      {card.annotations.map((a) => (
        <g key={a.label} className="tc-ann">
          <circle cx={sx(a.x)} cy={sz(Math.max(-1.45, Math.min(1.2, a.z)))} r={2} />
          <text x={sx(a.x) + (a.x > 0.6 ? -4 : 5)} y={sz(Math.max(-1.45, Math.min(1.2, a.z))) - 5} textAnchor={a.x > 0.6 ? 'end' : 'start'}>
            {a.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function TactileConfirm({
  locked, lockedMatches, onPick, onClose, onDefer, status,
}: {
  locked: Topology | null;
  lockedMatches: boolean | null;
  /** photocad_studio.confirmation/1 status of this card (the card itself stays tactile_confirmation_card/1) */
  status?: ConfirmationStatus;
  onPick: (t: Topology) => Promise<void>;
  onClose: () => void;
  onDefer: () => void;
}) {
  const cards = useMemo(() => buildTactileCards(DEPTH_MM, M2_CANDIDATE), []);
  const [hover, setHover] = useState<number>(-1);
  const [pending, setPending] = useState<Topology | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const t0 = useRef(performance.now());
  const firstBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    firstBtn.current?.focus();
  }, []);

  // 3-second guide ring
  useEffect(() => {
    if (locked) return;
    const t = window.setInterval(() => setElapsed(performance.now() - t0.current), 100);
    return () => window.clearInterval(t);
  }, [locked]);

  // close shortly after the lock is visible. The parent re-renders every frame while the pipeline clock runs,
  // so the latest onClose is read through a ref and the timer depends on the lock alone.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!locked) return;
    const t = window.setTimeout(() => onCloseRef.current(), 1100);
    return () => window.clearTimeout(t);
  }, [locked]);

  const pick = async (t: Topology) => {
    if (locked || pending) return;
    setPending(t);
    await onPick(t);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (locked) return;
      if (e.key === '1' || e.key === '2' || e.key === '3') pick(cards[Number(e.key) - 1].topology);
      if (e.key === 'Escape') onDefer();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const frac = Math.min(1, elapsed / 3000);
  const chosen = locked ?? pending;

  return (
    <div className="modal-scrim" role="presentation">
      <div className={`modal tc-modal ${locked ? 'is-locked' : ''}`} role="dialog" aria-modal="true" aria-labelledby="tc-title">
        <header className="tc-head">
          <div className="tc-toprow">
            <div className="tc-signal">
              <span className="tc-lamp" />
              <span>{locked ? 'M2 微浮雕光学引擎 · 触觉回执已写回 · 绿灯' : 'M2 微浮雕光学引擎 · 三门控黄灯'}</span>
            </div>
            {status ? <ConfirmationStatusPill status={status} /> : null}
          </div>
          <h2 id="tc-title">用指甲轻划样件字符「U50」0.5 秒，选出手感一致的剖面</h2>
          <p className="tc-sub">
            光学证据不足以自动判定字符凹凸（失焦斜视已被预检拦截，只剩 1 个有效斜视视角）。人工 3 秒触觉确认后立即锁定并续跑，流水线不中断。
          </p>
          <div className="tc-gates">
            {M2_GATES.map((g) => (
              <div key={g.id} className={`tc-gate ${g.passed ? 'ok' : 'warn'}`}>
                <div className="tc-gate-h">
                  <span className="mono">{g.id}</span>
                  <span>{g.name}</span>
                  <Icon name={g.passed ? 'check' : 'warn'} size={13} />
                </div>
                <div className="tc-gate-b">
                  {g.checks.map((c) => (
                    <span key={c.label} className={c.ok ? '' : 'miss'}>
                      {c.label} <b className="mono">{c.value}</b> <i className="mono">{c.limit}</i>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </header>

        <div className="tc-cards">
          {cards.map((c, i) => {
            const isChosen = chosen === c.topology;
            return (
              <button
                key={c.card_id}
                ref={i === 0 ? firstBtn : undefined}
                type="button"
                className={`tc-card ${isChosen ? (locked ? 'locked' : 'pending') : ''} ${chosen && !isChosen ? 'dim' : ''}`}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(-1)}
                onClick={() => pick(c.topology)}
                disabled={!!locked}
                aria-pressed={isChosen}
              >
                <div className="tc-card-h">
                  <span className="tc-key mono">{i + 1}</span>
                  <span className="tc-name">
                    {c.label} <span className="tc-en">{c.label_en}</span>
                  </span>
                  {c.recommended_by_engine ? <span className="tc-rec">光学倾向 · 裕度不足</span> : null}
                </div>
                <Profile card={c} active={hover === i || isChosen} />
                <div className="tc-title">{c.title_cn}</div>
                <p className="tc-tip">{c.tip_cn}</p>
                <div className="tc-foot mono">
                  sign {c.polarity_sign > 0 ? '+1' : c.polarity_sign < 0 ? '−1' : '0'} · h {c.nominal_height_mm.toFixed(2)} mm · 绘制 ×5
                </div>
                {isChosen && locked ? (
                  <div className="tc-lockbadge">
                    <Icon name="lock" size={14} /> 已锁定
                  </div>
                ) : null}
              </button>
            );
          })}
        </div>

        <footer className="tc-footer">
          <div className="tc-timer">
            <svg viewBox="0 0 36 36" width="34" height="34" aria-hidden>
              <circle cx="18" cy="18" r="15" className="tc-ring-bg" />
              <circle cx="18" cy="18" r="15" className="tc-ring" strokeDasharray={`${(locked ? 1 : frac) * 94.25} 94.25`} transform="rotate(-90 18 18)" />
            </svg>
            <div>
              <div className="tc-timer-v mono">{(elapsed / 1000).toFixed(1)} s</div>
              <div className="tc-timer-l">建议 3 秒内完成</div>
            </div>
          </div>
          <div className="tc-footer-msg">
            {locked ? (
              <span className={lockedMatches ? 't-ok' : 't-warn'}>
                <Icon name={lockedMatches ? 'check' : 'warn'} size={14} />
                {lockedMatches
                  ? `已锁定 ${locked} · 与交付 STEP 回读一致（3 个凹陷岛，Δz −0.16 mm）· 续跑中`
                  : `已锁定 ${locked} · 与 STEP 回读不一致，已记入 AuditLedger 待复核 · 续跑中`}
              </span>
            ) : (
              <span>
                按 <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> 快速选择 · 剖面按 PhotoCAD-Core <span className="mono">build_tactile_confirm_cards</span> 同式生成 · 门控数值为演示回放示意
              </span>
            )}
          </div>
          {!locked ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onDefer}>
              稍后确认 <kbd>Esc</kbd>
            </button>
          ) : null}
        </footer>
      </div>
    </div>
  );
}
