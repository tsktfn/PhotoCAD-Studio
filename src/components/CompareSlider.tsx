import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';

export interface Layer {
  src: string;
  label: string;
}

/** Before/after split with a draggable divider and an optional pixel loupe (4× of the displayed size). */
export function CompareSlider({
  before, after, pos, onPos, loupe, aspect = 2, children,
}: {
  before?: Layer;
  after?: Layer;
  pos: number;
  onPos: (p: number) => void;
  loupe: boolean;
  aspect?: number;
  /** custom stage (e.g. a live 3D split render); the divider overlays it */
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const [lp, setLp] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  const setFromEvent = useCallback(
    (clientX: number) => {
      const r = ref.current!.getBoundingClientRect();
      onPos(Math.max(0, Math.min(1, (clientX - r.left) / r.width)));
    },
    [onPos],
  );

  const isImage = !children;
  const R = 92;
  const Z = 4;

  return (
    <div
      ref={ref}
      className={`cmp ${isImage ? 'cmp-img' : 'cmp-live'}`}
      style={isImage ? { aspectRatio: String(aspect) } : undefined}
      onPointerMove={(e) => {
        if (dragging.current) setFromEvent(e.clientX);
        if (loupe && isImage) {
          const r = ref.current!.getBoundingClientRect();
          setLp({ x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height });
        }
      }}
      onPointerLeave={() => setLp(null)}
      onPointerUp={() => (dragging.current = false)}
      onPointerDown={(e) => {
        if (!isImage) return;
        dragging.current = true;
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        setFromEvent(e.clientX);
      }}
    >
      {isImage && before && after ? (
        <>
          <img className="cmp-layer" src={before.src} alt={before.label} draggable={false} />
          <img className="cmp-layer" src={after.src} alt={after.label} draggable={false} style={{ clipPath: `inset(0 0 0 ${pos * 100}%)` }} />
          <span className="cmp-lab cmp-lab-l">{before.label}</span>
          <span className="cmp-lab cmp-lab-r">{after.label}</span>
        </>
      ) : (
        children
      )}
      <div
        className="cmp-div"
        style={{ left: `${pos * 100}%` }}
        role="slider"
        tabIndex={0}
        aria-label="对比分割位置"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pos * 100)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') onPos(Math.max(0, pos - 0.02));
          if (e.key === 'ArrowRight') onPos(Math.min(1, pos + 0.02));
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          dragging.current = true;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (dragging.current) setFromEvent(e.clientX);
        }}
        onPointerUp={() => (dragging.current = false)}
      >
        <span className="cmp-grip">
          <Icon name="arrowLeft" size={12} />
          <Icon name="arrowRight" size={12} />
        </span>
      </div>
      {loupe && lp && isImage && before && after ? (
        <div
          className="loupe"
          style={{
            left: lp.x - R,
            top: lp.y - R,
            width: R * 2,
            height: R * 2,
            backgroundImage: `url(${lp.x / lp.w < pos ? before.src : after.src})`,
            backgroundSize: `${lp.w * Z}px ${lp.h * Z}px`,
            backgroundPosition: `${-(lp.x * Z - R)}px ${-(lp.y * Z - R)}px`,
          }}
        >
          <span className="loupe-cross" />
          <span className="loupe-lab mono">{lp.x / lp.w < pos ? before.label : after.label} · ×{Z}</span>
        </div>
      ) : null}
    </div>
  );
}
