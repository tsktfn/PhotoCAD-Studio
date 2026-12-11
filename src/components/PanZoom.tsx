import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';

/** Screen transform of the content: screen = content * s + (tx, ty). */
export interface Xf {
  s: number;
  tx: number;
  ty: number;
  W: number;
  H: number;
}
export interface FocusRect {
  x: number;
  y: number;
  w: number;
  h: number;
  nonce: number;
}

function fitXf(cw: number, ch: number, W: number, H: number, pad = 0.96): Xf {
  const s = Math.min(W / cw, H / ch) * pad;
  return { s, tx: (W - cw * s) / 2, ty: (H - ch * s) / 2, W, H };
}

/** Wheel / drag / double-click zoom over content of a fixed size. Raster content is drawn with a CSS transform;
 *  vector content can turn the transform into an SVG viewBox so it is re-rendered sharp at every zoom. */
export function ZoomStage({
  cw, ch, render, focus, maxZoom = 24, className = '', pixelLabel = true, overlay, onXf,
}: {
  cw: number;
  ch: number;
  render: (xf: Xf) => ReactNode;
  focus?: FocusRect | null;
  maxZoom?: number;
  className?: string;
  /** show "100% = 1 image pixel per screen pixel" (raster); vector content shows the zoom relative to fit */
  pixelLabel?: boolean;
  overlay?: ReactNode;
  onXf?: (xf: Xf) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [xf, setXf] = useState<Xf | null>(null);
  const fit = useRef<Xf | null>(null);
  const drag = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null);
  const xfRef = useRef<Xf | null>(null);
  xfRef.current = xf;

  const refit = useCallback(() => {
    const r = host.current?.getBoundingClientRect();
    if (!r || r.width < 2 || r.height < 2) return;
    fit.current = fitXf(cw, ch, r.width, r.height);
    setXf(fit.current);
  }, [cw, ch]);

  useLayoutEffect(() => {
    refit();
    const ro = new ResizeObserver(() => {
      const r = host.current?.getBoundingClientRect();
      if (!r) return;
      const cur = xfRef.current;
      fit.current = fitXf(cw, ch, r.width, r.height);
      // keep the zoom but recentre on resize; a fitted view stays fitted
      if (!cur || Math.abs(cur.s - (fitXf(cw, ch, cur.W, cur.H).s)) < 1e-9) setXf(fit.current);
      else setXf({ ...cur, W: r.width, H: r.height });
    });
    if (host.current) ro.observe(host.current);
    return () => ro.disconnect();
  }, [refit, cw, ch]);

  useEffect(() => {
    if (xf) onXf?.(xf);
  }, [xf, onXf]);

  const zoomAt = useCallback(
    (k: number, px?: number, py?: number) => {
      setXf((cur) => {
        if (!cur || !fit.current) return cur;
        const min = fit.current.s * 0.6;
        const max = fit.current.s * maxZoom;
        const s = Math.max(min, Math.min(max, cur.s * k));
        const x = px ?? cur.W / 2;
        const y = py ?? cur.H / 2;
        return { ...cur, s, tx: x - (x - cur.tx) * (s / cur.s), ty: y - (y - cur.ty) * (s / cur.s) };
      });
    },
    [maxZoom],
  );

  // wheel needs a non-passive native listener so the page does not scroll underneath
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  useEffect(() => {
    if (!focus || !fit.current) return;
    setXf((cur) => {
      if (!cur) return cur;
      const s = Math.min(cur.W / focus.w, cur.H / focus.h) * 0.92;
      return { ...cur, s, tx: cur.W / 2 - (focus.x + focus.w / 2) * s, ty: cur.H / 2 - (focus.y + focus.h / 2) * s };
    });
  }, [focus?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const pct = xf && fit.current ? (pixelLabel ? xf.s : xf.s / fit.current.s) : 1;

  return (
    <div className={`zs ${className}`}>
      <div
        ref={host}
        className="zs-host"
        onPointerDown={(e) => {
          if (!xf || e.button !== 0) return;
          drag.current = { x: e.clientX, y: e.clientY, tx: xf.tx, ty: xf.ty, moved: false };
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.x;
          const dy = e.clientY - d.y;
          if (Math.abs(dx) + Math.abs(dy) > 2) d.moved = true;
          setXf((cur) => (cur ? { ...cur, tx: d.tx + dx, ty: d.ty + dy } : cur));
        }}
        onPointerUp={() => (drag.current = null)}
        onDoubleClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          zoomAt(2, e.clientX - r.left, e.clientY - r.top);
        }}
      >
        {xf ? render(xf) : null}
      </div>
      {overlay}
      <div className="zs-bar" onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" className="icon-btn sm" onClick={() => zoomAt(1 / 1.5)} aria-label="缩小" title="缩小">
          <Icon name="zoomOut" size={14} />
        </button>
        <span className="zs-pct mono" title={pixelLabel ? '100% = 原图 1 像素对应屏幕 1 像素' : '相对适合窗口'}>
          {Math.round(pct * 100)}%
        </span>
        <button type="button" className="icon-btn sm" onClick={() => zoomAt(1.5)} aria-label="放大" title="放大">
          <Icon name="zoomIn" size={14} />
        </button>
        <button type="button" className="icon-btn sm" onClick={refit} aria-label="适合窗口" title="适合窗口">
          <Icon name="fit" size={14} />
        </button>
      </div>
    </div>
  );
}

/** Raster image in a ZoomStage. */
export function ZoomImage({ src, w, h, alt, focus, overlay, className }: { src: string; w: number; h: number; alt: string; focus?: FocusRect | null; overlay?: ReactNode; className?: string }) {
  return (
    <ZoomStage
      cw={w}
      ch={h}
      focus={focus}
      overlay={overlay}
      className={className}
      render={(xf) => (
        <img
          className="zs-img"
          src={src}
          alt={alt}
          draggable={false}
          width={w}
          height={h}
          style={{ transform: `translate(${xf.tx}px, ${xf.ty}px) scale(${xf.s})`, imageRendering: xf.s > 2 ? 'pixelated' : 'auto' }}
        />
      )}
    />
  );
}

/** Strip anything executable from an SVG we inline (local, read-only copy, but inlined markup is treated as data). */
function sanitizeSvg(text: string): { inner: string; vb: [number, number, number, number] } | null {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const svg = doc.documentElement;
  if (!svg || svg.nodeName.toLowerCase() !== 'svg' || doc.getElementsByTagName('parsererror').length) return null;
  svg.querySelectorAll('script, foreignObject, iframe, object, embed').forEach((n) => n.remove());
  svg.querySelectorAll('*').forEach((el) => {
    for (const a of [...el.attributes]) {
      const v = a.value.trim().toLowerCase();
      if (a.name.toLowerCase().startsWith('on') || ((a.name === 'href' || a.name === 'xlink:href') && v.startsWith('javascript:'))) el.removeAttribute(a.name);
    }
  });
  const vb = (svg.getAttribute('viewBox') ?? '0 0 297 210').split(/[\s,]+/).map(Number) as [number, number, number, number];
  return { inner: svg.innerHTML, vb };
}

export interface SheetLocate {
  text: string;
  nonce: number;
}

/** Inline vector drawing: zoom changes the SVG viewBox, so text and lines stay sharp at any magnification.
 *  `highlight` marks <text> elements whose content matches (with a halo drawn behind them). */
export function VectorSheet({ url, highlight = [], locate, overlay }: { url: string; highlight?: string[]; locate?: SheetLocate | null; overlay?: ReactNode }) {
  const [svg, setSvg] = useState<{ inner: string; vb: [number, number, number, number] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [focus, setFocus] = useState<FocusRect | null>(null);
  const [holder, setHolder] = useState<SVGSVGElement | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.text();
      })
      .then((t) => {
        if (!alive) return;
        const s = sanitizeSvg(t);
        if (!s) throw new Error('not an SVG document');
        setSvg(s);
      })
      .catch((e) => alive && setErr(String(e?.message ?? e)));
    return () => {
      alive = false;
    };
  }, [url]);

  // highlight halos (DOM-level: the inlined markup string never changes, so React leaves these nodes alone)
  useEffect(() => {
    const root = holder?.querySelector('g.vs-content');
    if (!root) return;
    root.querySelectorAll('.vs-halo').forEach((n) => n.remove());
    root.querySelectorAll('text.vs-hl').forEach((n) => n.classList.remove('vs-hl'));
    for (const t of root.querySelectorAll('text')) {
      if (!highlight.includes((t.textContent ?? '').trim())) continue;
      t.classList.add('vs-hl');
      const b = (t as SVGGraphicsElement).getBBox();
      const halo = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      halo.setAttribute('class', 'vs-halo');
      halo.setAttribute('x', String(b.x - 1.2));
      halo.setAttribute('y', String(b.y - 0.8));
      halo.setAttribute('width', String(b.width + 2.4));
      halo.setAttribute('height', String(b.height + 1.6));
      halo.setAttribute('rx', '0.8');
      t.parentNode?.insertBefore(halo, t);
    }
  }, [holder, svg, highlight.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!locate || !svg || !holder) return;
    const root = holder.querySelector('g.vs-content');
    const t = [...(root?.querySelectorAll('text') ?? [])].find((n) => (n.textContent ?? '').trim() === locate.text);
    if (!t) return;
    const b = (t as SVGGraphicsElement).getBBox();
    const w = 70;
    const h = 46;
    setFocus({ x: b.x + b.width / 2 - svg.vb[0] - w / 2, y: b.y + b.height / 2 - svg.vb[1] - h / 2, w, h, nonce: locate.nonce });
  }, [locate?.nonce, svg, holder]); // eslint-disable-line react-hooks/exhaustive-deps

  if (err) return <div className="viewer-loading t-bad">矢量图加载失败：{err}</div>;
  if (!svg) return <div className="viewer-loading">加载矢量 A4 · SVG…</div>;
  const [vx, vy, vw, vh] = svg.vb;
  return (
    <ZoomStage
      cw={vw}
      ch={vh}
      maxZoom={40}
      pixelLabel={false}
      focus={focus}
      overlay={overlay}
      className="zs-vector"
      render={(xf) => (
        <svg
          ref={setHolder}
          className="vs-svg"
          width={xf.W}
          height={xf.H}
          viewBox={`${vx - xf.tx / xf.s} ${vy - xf.ty / xf.s} ${xf.W / xf.s} ${xf.H / xf.s}`}
          role="img"
          aria-label="Phase 2 MILP 自动排版 A4 工程图"
        >
          <rect className="vs-sheet-shadow" x={vx} y={vy} width={vw} height={vh} />
          <g className="vs-content" dangerouslySetInnerHTML={{ __html: svg.inner }} />
        </svg>
      )}
    />
  );
}
