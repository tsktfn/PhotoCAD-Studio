/* Step 5 · GB / JIS / ASME (v0.5.1): the Python vector preview next to the real Creo 12.4 native approval drawings.
   PDFs / 300 DPI PNGs are read-only copies of E:\DWG-2D-3D-cache\photocad_phase2_creo_handoff (tools/prepare_v051_assets.py);
   creo_live_summary.json condenses the two drawing hand-off receipts (values copied, nothing recomputed here). */
import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { Lightbox } from '../components/Lightbox';
import { PdfViewer } from '../components/PdfViewer';
import { KV, Pill, fmtBytes, shortSha } from '../components/ui';
import { loadJson } from '../lib/data';
import type { StdKey } from './DrawingStandards';

export interface CreoDim {
  key: string;
  label_cn: string;
  text: string;
  value_mm: number;
  step_measured_mm: number;
  view: string;
  placed: boolean;
  hit: boolean;
  pdf_hit: boolean;
  pdf_ink_center_error_mm: number;
}
export interface CreoSheet {
  key: 'gb' | 'jis';
  standard: StdKey;
  family: string;
  projection: string;
  general_tolerance: string;
  diameter_symbol: string;
  language: string;
  sheet: { size: string; scale: string; border_mm: number[]; binding_margin: boolean };
  ok: boolean;
  errors: unknown[];
  must_show: { hits: number; total: number; dims: CreoDim[] };
  pdf_check: { passed: boolean; dpi: number; text_objects: number; text_overlaps: number; text_on_view: number; text_outside_frame: number; text_on_frame_or_witness_lines: number };
  geometry_check: { method: string; max_error_mm: number; max_error_nm: number; signed_volume_mm3: number; output_volume_mm3: number; valid_single_solid: boolean };
  frame: { name: string; notes_matched: number; notes_displayed: number; notes_text_same: number; scale_read_back: string; font: string };
  views: string[];
  detail_options: { requested: number; imported: boolean; ok: boolean };
  substitutions: { original: string; rendered: string; reason: string }[];
  limitations: string[];
  live: { creo_version: string; started: string; finished: string; session_seconds: number; total_seconds: number; lock_released: boolean };
  files: Record<'pdf' | 'png', { file: string; url: string; bytes: number; receipt_sha256: string; copy_sha256: string | null; receipt_sha256_match: boolean }>;
}
export interface CreoLiveDoc {
  schema: string;
  generated: string;
  part: string;
  comparison_png: string;
  comparison_thumb: string;
  sheets: CreoSheet[];
}

export type StdSource = 'vector' | 'creo';
export const CREO_STDS: StdKey[] = ['gb_t_a4', 'jis_b0001_a4'];
const PROJ_CN: Record<string, string> = { first_angle: '第一角法', third_angle: '第三角法' };
const LANG_CN: Record<string, string> = { zh: '简体中文', ja: '日本語', en: 'English' };
/** the two must-show widths the customer checks first on the U50 sheet */
export const KEY_DIMS = ['4.03', '5.03'];

export function useCreoLive() {
  const [doc, setDoc] = useState<CreoLiveDoc | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    loadJson<CreoLiveDoc>('/demo/creo_live/creo_live_summary.json').then(setDoc, (e) => setErr(e instanceof Error ? e.message : String(e)));
  }, []);
  return { doc, err };
}

export const creoSheetFor = (doc: CreoLiveDoc | null, std: StdKey) => doc?.sheets.find((s) => s.standard === std) ?? null;

export const nm = (s: CreoSheet) => `${s.geometry_check.max_error_nm.toFixed(2)} nm`;

/** Main stage: the native Creo PDF in pdf.js, with what it is and what was checked pinned on top. */
export function CreoLiveStage({ sheet }: { sheet: CreoSheet }) {
  return (
    <div className="creo-live" data-testid="creo-live-stage">
      <PdfViewer key={sheet.files.pdf.url} url={sheet.files.pdf.url} />
      <div className="creo-live-badge">
        <span className="creo-live-tag mono">Creo {sheet.live.creo_version}</span>
        <div>
          <div className="std-badge-t">实机原生 PDF · {sheet.family === 'GB' ? 'GB/T 4458' : 'JIS B 0001'}</div>
          <div className="mono small">
            {PROJ_CN[sheet.projection] ?? sheet.projection} · {sheet.general_tolerance} · {sheet.sheet.scale} · {LANG_CN[sheet.language] ?? sheet.language}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Inspector: the receipt of the Creo session (must-show dims, PDF text check, STEP re-check, files). */
export function CreoLivePanel({ doc, sheet }: { doc: CreoLiveDoc; sheet: CreoSheet }) {
  const [lb, setLb] = useState<number | null>(null);
  const items = [
    ...doc.sheets.map((s) => ({
      src: s.files.png.url,
      thumb: s.files.png.url.replace(/\/([^/]+)\.png$/, '/web/$1_thumb.jpg'),
      title: `Creo ${s.live.creo_version} · ${s.family === 'GB' ? 'GB/T 4458' : 'JIS B 0001'} · ${s.sheet.scale}`,
      caption: `${s.files.png.file}（只读副本 · ${s.pdf_check.dpi} DPI · ${fmtBytes(s.files.png.bytes)}）`,
    })),
    { src: doc.comparison_png, thumb: doc.comparison_thumb, title: 'Creo 实机 GB/T ↔ JIS 并排', caption: 'u50_creo_live_gb_vs_jis.png（只读副本 · 300 DPI）' },
  ];
  const g = sheet.geometry_check;
  const p = sheet.pdf_check;
  return (
    <>
      <section className="panel creo-panel" data-testid="creo-live-panel">
        <header className="panel-h">
          <h3>Creo {sheet.live.creo_version} 实机出图回执 · {sheet.family === 'GB' ? 'GB/T' : 'JIS'}</h3>
          {sheet.ok && sheet.must_show.hits === sheet.must_show.total ? <Pill tone="ok" icon="check">built · ok</Pill> : <Pill tone="bad">未通过</Pill>}
        </header>
        <div className="panel-b">
          <div className="creo-k">
            <div className="ok">
              <span className="mono">
                {sheet.must_show.hits}/{sheet.must_show.total}
              </span>
              <small>必显尺寸 · 图面 + PDF 双命中</small>
            </div>
            <div className="ok">
              <span className="mono">{nm(sheet)}</span>
              <small>STEP 复核最大误差</small>
            </div>
            <div className="ok">
              <span className="mono">{p.text_overlaps + p.text_on_view + p.text_outside_frame + p.text_on_frame_or_witness_lines}</span>
              <small>PDF 文字压盖 / 出框</small>
            </div>
          </div>
          <table className="fit-table cls-table creo-dims" data-testid="creo-dims">
            <thead>
              <tr>
                <th>必显尺寸</th>
                <th>图面</th>
                <th>STEP 实测 mm</th>
                <th>PDF</th>
              </tr>
            </thead>
            <tbody>
              {sheet.must_show.dims.map((d) => (
                <tr key={d.key} className={KEY_DIMS.includes(d.text) ? 'key' : ''}>
                  <td title={d.key}>
                    {d.label_cn} <span className="mono t-dim small">{d.view}</span>
                  </td>
                  <td className="mono strong">{d.text}</td>
                  <td className="mono t-dim">{d.step_measured_mm.toFixed(6)}</td>
                  <td className={d.pdf_hit && d.hit ? 't-ok' : 't-bad'}>{d.pdf_hit && d.hit ? '✓' : '✗'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="kvs">
            <KV k="Creo 会话" v={`${sheet.live.creo_version} · ${sheet.live.session_seconds.toFixed(1)} s · ${sheet.live.started.slice(0, 16).replace('T', ' ')}`} />
            <KV k="视图" v={sheet.views.join(' · ')} />
            <KV k="比例（写入 → 回读）" v={`${sheet.sheet.scale} → ${sheet.frame.scale_read_back}`} tone={sheet.sheet.scale === sheet.frame.scale_read_back ? 'ok' : 'bad'} />
            <KV k="图框注记 显示 / 文字一致" v={`${sheet.frame.notes_displayed}/${sheet.frame.notes_matched} · ${sheet.frame.notes_text_same}/${sheet.frame.notes_matched}`} />
            <KV k="出图选项（.dtl）" v={`${sheet.detail_options.requested} 项 · ${sheet.detail_options.ok ? '导入一致' : '有差异'}`} />
            <KV k={`PDF 文字检查（${p.dpi} DPI）`} v={`${p.text_objects} 个对象 · 重叠 ${p.text_overlaps} · 压视图 ${p.text_on_view} · 出框 ${p.text_outside_frame}`} />
            <KV k="STEP 复核" v={`${g.max_error_mm.toExponential(2)} mm · 体积 ${g.output_volume_mm3.toFixed(4)} mm³`} tone="ok" />
          </div>
          <div className="small t-dim creo-method">{g.method}；签名几何与出图模型逐尺寸比对，最大差 {nm(sheet)}。</div>
          {sheet.substitutions.length ? (
            <div className="creo-subs small">
              <Icon name="warn" size={12} />
              <span>
                字形替换 {sheet.substitutions.length} 处：「{sheet.substitutions[0].original}」→「{sheet.substitutions[0].rendered}」（{sheet.substitutions[0].reason === 'SimHei lacks U+30FB' ? 'SimHei 无「・」字形' : sheet.substitutions[0].reason}）
              </span>
            </div>
          ) : null}
          <ul className="files creo-files">
            {(['pdf', 'png'] as const).map((k) => {
              const f = sheet.files[k];
              return (
                <li key={k} className="file">
                  <span className={`ftag ftag-${k}`}>{k.toUpperCase()}</span>
                  <span className="file-m">
                    <span className="file-n mono" title={f.file}>
                      {f.file}
                    </span>
                    <span className="file-s">
                      {k === 'pdf' ? 'Creo 原生矢量 PDF' : `${p.dpi} DPI 位图`} · {fmtBytes(f.bytes)} ·{' '}
                      <span className={`mono ${f.receipt_sha256_match ? 't-ok' : 't-bad'}`} title={`回执 SHA-256 ${f.receipt_sha256}`}>
                        {shortSha(f.receipt_sha256)} {f.receipt_sha256_match ? '= 回执' : '≠ 回执'}
                      </span>
                    </span>
                  </span>
                  <a className="icon-btn sm" href={f.url} download={f.file} title={`下载 ${f.file}`} aria-label="下载">
                    <Icon name="download" size={14} />
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      </section>
      <div className="thumbs creo-thumbs">
        {items.map((it, i) => (
          <button key={it.src} type="button" className="thumb" onClick={() => setLb(i)}>
            <img src={it.thumb} alt={it.title} />
            <span>{it.title}</span>
          </button>
        ))}
      </div>
      {lb !== null ? <Lightbox items={items} index={lb} onIndex={setLb} onClose={() => setLb(null)} /> : null}
    </>
  );
}
