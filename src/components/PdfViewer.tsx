import { useEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Icon } from './Icon';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

type Doc = Awaited<ReturnType<typeof pdfjs.getDocument>['promise']>;

/** In-app A4 drawing viewer rendered with pdf.js (Apache-2.0); independent of the browser's PDF plug-in. */
export function PdfViewer({ url }: { url: string }) {
  const host = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState<'fit' | number>('fit');
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<{ wmm: number; hmm: number; scale: number } | null>(null);
  const [rendering, setRendering] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // CJK title-block text needs pdf.js's CMaps; both folders are copied to public/pdfjs by tools/copy_pdfjs_assets.mjs
    const task = pdfjs.getDocument({ url, cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdfjs/standard_fonts/' });
    task.promise.then(
      (d) => !cancelled && setDoc(d),
      (e) => !cancelled && setErr(String(e?.message ?? e)),
    );
    return () => {
      cancelled = true;
      task.destroy();
    };
  }, [url]);

  useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    let gen = 0;
    let current: { cancel: () => void; promise: Promise<void> } | null = null;
    let lastBox = '';
    // One render at a time: a newer request cancels the running one and waits for it to settle. Each page is
    // drawn off-screen and copied in one step, so the visible canvas is never resized while pdf.js draws.
    const draw = async () => {
      const my = ++gen;
      if (current) {
        current.cancel();
        try {
          await current.promise;
        } catch {
          /* cancelled */
        }
        current = null;
      }
      if (cancelled || my !== gen || !host.current) return;
      const p = await doc.getPage(page);
      if (cancelled || my !== gen || !host.current) return;
      const base = p.getViewport({ scale: 1 });
      const box = host.current.getBoundingClientRect();
      lastBox = `${Math.round(box.width)}x${Math.round(box.height)}`;
      const fit = Math.min((box.width - 48) / base.width, (box.height - 48) / base.height);
      const scale = zoom === 'fit' ? fit : zoom;
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const vp = p.getViewport({ scale: scale * dpr });
      const off = document.createElement('canvas');
      off.width = Math.floor(vp.width);
      off.height = Math.floor(vp.height);
      setRendering(true);
      const task = p.render({ canvas: off, viewport: vp });
      current = task;
      try {
        await task.promise;
      } catch {
        return; // superseded by a newer render
      } finally {
        if (current === task) current = null;
      }
      if (cancelled || my !== gen) return;
      const c = canvasRef.current!;
      c.width = off.width;
      c.height = off.height;
      c.style.width = `${Math.floor(vp.width / dpr)}px`;
      c.style.height = `${Math.floor(vp.height / dpr)}px`;
      c.getContext('2d')!.drawImage(off, 0, 0);
      setRendering(false);
      setInfo({ wmm: (base.width / 72) * 25.4, hmm: (base.height / 72) * 25.4, scale });
    };
    draw();
    let t = 0;
    const ro = new ResizeObserver((entries) => {
      if (zoom !== 'fit') return;
      const r = entries[0].target.getBoundingClientRect(); // same measure as draw() uses
      if (`${Math.round(r.width)}x${Math.round(r.height)}` === lastBox) return; // the initial callback, or no change
      window.clearTimeout(t);
      t = window.setTimeout(draw, 120);
    });
    ro.observe(host.current!);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
      ro.disconnect();
      current?.cancel();
    };
  }, [doc, page, zoom]);

  const cur = typeof zoom === 'number' ? zoom : info?.scale ?? 1;
  return (
    <div className="pdfv">
      <div className="pdfv-bar">
        <span className="mono t-dim">
          {doc ? `第 ${page} / ${doc.numPages} 页` : err ? '加载失败' : '加载中…'}
          {info ? ` · ${info.wmm.toFixed(0)} × ${info.hmm.toFixed(0)} mm${Math.abs(info.wmm - 297) < 3 || Math.abs(info.hmm - 297) < 3 ? '（A4）' : ''}` : ''}
        </span>
        <div className="pdfv-act">
          <button type="button" className="icon-btn sm" disabled={!doc || page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="上一页">
            <Icon name="arrowLeft" size={14} />
          </button>
          <button type="button" className="icon-btn sm" disabled={!doc || page >= (doc?.numPages ?? 1)} onClick={() => setPage((p) => p + 1)} aria-label="下一页">
            <Icon name="arrowRight" size={14} />
          </button>
          <span className="pdfv-sep" />
          <button type="button" className="icon-btn sm" onClick={() => setZoom(Math.max(0.3, cur / 1.25))} aria-label="缩小">
            <Icon name="zoomOut" size={14} />
          </button>
          <span className="mono pdfv-z">{Math.round(cur * 100)}%</span>
          <button type="button" className="icon-btn sm" onClick={() => setZoom(Math.min(6, cur * 1.25))} aria-label="放大">
            <Icon name="zoomIn" size={14} />
          </button>
          <button type="button" className={`icon-btn sm ${zoom === 'fit' ? 'on' : ''}`} onClick={() => setZoom('fit')} aria-label="适应窗口">
            <Icon name="fit" size={14} />
          </button>
          <a className="icon-btn sm" href={url} target="_blank" rel="noreferrer" aria-label="新标签页打开">
            <Icon name="external" size={14} />
          </a>
        </div>
      </div>
      <div className="pdfv-stage" ref={host}>
        {err ? <div className="t-bad">PDF 加载失败：{err}</div> : null}
        <canvas ref={canvasRef} className={`pdfv-page ${rendering ? 'busy' : ''}`} aria-label="A4 承认图" />
      </div>
    </div>
  );
}
