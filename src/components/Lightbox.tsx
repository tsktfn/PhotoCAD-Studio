import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';

export interface LightItem {
  src: string;
  thumb: string;
  title: string;
  caption?: string;
}

export function Lightbox({ items, index, onIndex, onClose }: { items: LightItem[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const it = items[index];
  const [z, setZ] = useState(1);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    setZ(1);
    setOff({ x: 0, y: 0 });
  }, [index]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') onIndex((index + 1) % items.length);
      if (e.key === 'ArrowLeft') onIndex((index - 1 + items.length) % items.length);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, items.length, onClose, onIndex]);

  return (
    <div className="lb" role="dialog" aria-modal="true" aria-label={it.title} onClick={onClose}>
      <div className="lb-bar" onClick={(e) => e.stopPropagation()}>
        <div>
          <div className="lb-t">{it.title}</div>
          {it.caption ? <div className="lb-c mono">{it.caption}</div> : null}
        </div>
        <div className="lb-act">
          <span className="mono t-dim">
            {index + 1} / {items.length} · {Math.round(z * 100)}%
          </span>
          <button type="button" className="icon-btn" onClick={() => setZ((v) => Math.min(8, v * 1.4))} aria-label="放大">
            <Icon name="zoomIn" />
          </button>
          <button type="button" className="icon-btn" onClick={() => setZ((v) => Math.max(1, v / 1.4))} aria-label="缩小">
            <Icon name="zoomOut" />
          </button>
          <button type="button" className="icon-btn" onClick={() => { setZ(1); setOff({ x: 0, y: 0 }); }} aria-label="适应">
            <Icon name="fit" />
          </button>
          <a className="icon-btn" href={it.src} target="_blank" rel="noreferrer" aria-label="新标签页打开">
            <Icon name="external" />
          </a>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <Icon name="close" />
          </button>
        </div>
      </div>
      <div
        className="lb-stage"
        onClick={(e) => e.stopPropagation()}
        onWheel={(e) => setZ((v) => Math.max(1, Math.min(8, v * (e.deltaY < 0 ? 1.15 : 1 / 1.15))))}
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, y: e.clientY, ox: off.x, oy: off.y };
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (drag.current) setOff({ x: drag.current.ox + e.clientX - drag.current.x, y: drag.current.oy + e.clientY - drag.current.y });
        }}
        onPointerUp={() => (drag.current = null)}
      >
        <img src={it.src} alt={it.title} draggable={false} style={{ transform: `translate(${off.x}px, ${off.y}px) scale(${z})` }} />
      </div>
      <button type="button" className="lb-nav lb-prev" onClick={(e) => { e.stopPropagation(); onIndex((index - 1 + items.length) % items.length); }} aria-label="上一张">
        <Icon name="arrowLeft" />
      </button>
      <button type="button" className="lb-nav lb-next" onClick={(e) => { e.stopPropagation(); onIndex((index + 1) % items.length); }} aria-label="下一张">
        <Icon name="arrowRight" />
      </button>
    </div>
  );
}
