// Walks the Studio in headless Edge (or Chrome) over the DevTools protocol and writes 1920x1080 PNGs.
// WebGL runs on SwiftShader (CPU) with --disable-gpu, so capturing touches no GPU.
//   node tools/capture_screenshots.mjs [baseUrl] [profileDir] [--suite=v04|v05|v051]
//   --suite=v04 (default): the five steps + v0.4 workflow pages, dark then light  -> docs/screenshots/
//   --suite=v05: V24 family / SynthLab v2 vs SAM3 / AOI live inference / GB-JIS-ASME / 2D live re-solve, light then dark
//                -> docs/screenshots/v0.5/  (also downloads the solved SVG once and checks it)
//   --suite=v051: AOI v1.1 cards / Gate 3 compare / re-run, Step 3-4 T1 cold-start E2E, Step 5 Creo 12.4 native PDF toggle
//                and the three-layer release bundle card, light then dark -> docs/screenshots/v0.5.1/
//   default baseUrl http://127.0.0.1:8787/ (start_studio.bat must be running); profileDir defaults to .cache/capture-profile[-v05|-v051]
// Every run writes capture_report.json: console errors, exceptions, and every HTTP response >= 400 / failed load.
// Node 22+ (built-in WebSocket). The browser it starts is closed at the end.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ARGS = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const SUITE = (process.argv.find((a) => a.startsWith('--suite=')) ?? '--suite=v04').slice(8);
if (!['v04', 'v05', 'v051'].includes(SUITE)) throw new Error(`unknown suite ${SUITE}`);
const BASE = ARGS[0] ?? 'http://127.0.0.1:8787/';
const PROFILE = ARGS[1] ?? join(root, '.cache', SUITE === 'v04' ? 'capture-profile' : `capture-profile-${SUITE}`);
const OUT = { v04: join(root, 'docs', 'screenshots'), v05: join(root, 'docs', 'screenshots', 'v0.5'), v051: join(root, 'docs', 'screenshots', 'v0.5.1') }[SUITE];
const DL = join(root, '.cache', 'capture-downloads');
const PORT = Number(process.env.CAPTURE_PORT ?? 9333);
const BROWSERS = [
  process.env.CAPTURE_BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].filter(Boolean);
const exe = BROWSERS.find((p) => existsSync(p));
if (!exe) throw new Error('no Edge/Chrome found; set CAPTURE_BROWSER');
mkdirSync(OUT, { recursive: true });
mkdirSync(PROFILE, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const proc = spawn(exe, [
  '--headless=new', '--disable-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check',
  '--window-size=1920,1080', '--hide-scrollbars', '--mute-audio', '--disable-extensions', 'about:blank',
], { stdio: 'ignore' });
console.log(`[capture] ${exe.split('/').pop()} pid ${proc.pid}`);

let ws;
let seq = 0;
const pending = new Map();
const events = [];
const netBad = []; // HTTP >= 400 and failed loads
const reqUrl = new Map();
const checks = {};
function send(method, params = {}) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject, method }));
}
async function js(expression) {
  const r = await send('Runtime.evaluate', { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.text}: ${r.exceptionDetails.exception?.description ?? ''}`);
  return r.result.value;
}
async function waitFor(cond, timeout = 20000, every = 200) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await js(`return !!(${cond});`)) return true;
    await sleep(every);
  }
  try {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(OUT, '_timeout_debug.png'), Buffer.from(r.data, 'base64'));
  } catch {
    /* best effort */
  }
  throw new Error(`timeout waiting for ${cond}`);
}
const shots = [];
async function shot(name, note) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(r.data, 'base64'));
  shots.push({ file: `${name}.png`, note: note ?? '' });
  console.log(`[capture] ${name}.png  ${note ?? ''}`);
}
const click = (sel, text) =>
  js(`const el=[...document.querySelectorAll(${JSON.stringify(sel)})].find(e=>${text ? `e.innerText.includes(${JSON.stringify(text)})` : 'true'}); if(!el) throw new Error('missing ${sel} ${text ?? ''}'); el.click(); return true;`);
const rail = (i) => js(`document.querySelectorAll('.step')[${i}].click(); return true;`);

async function suiteV04() {
  await send('Page.navigate', { url: BASE });
  await waitFor(`document.querySelector('.step')`);
  await js(`localStorage.setItem('pcs.theme','dark'); localStorage.setItem('pcs.scale','1'); localStorage.setItem('pcs.workflow','photo'); return 1;`);
  await send('Page.reload');
  await waitFor(`document.querySelector('.step') && document.querySelector('.api-state.on')`, 15000);
  await sleep(800);
  await shot('00-home', 'empty workspace, API online, workflow switcher');

  await click('button', '载入真实样件 U50 演示包');
  await waitFor(`document.querySelectorAll('.pcard').length === 4 && !document.querySelector('.pcard.is-checking')`);
  await sleep(1800);
  await shot('01-intake-u50', 'four real photos; the defocused oblique is kicked out');

  await click('button', '提交建模任务');
  await sleep(2600);
  await shot('02-pipeline-running', 'stage 2 running');
  await waitFor(`document.querySelector('.tc-modal')`, 15000, 100);
  await sleep(800);
  await shot('03-tactile-card', 'M2 three-gate yellow → 3 s tactile card, ConfirmationStatus pending_user');
  await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '2' })); return 1;`);
  await waitFor(`document.querySelector('.tc-modal.is-locked')`, 5000, 50);
  await sleep(300);
  await shot('04-tactile-locked', 'locked DEBOSSED = STEP read-back, ConfirmationStatus confirmed');
  await waitFor(`document.querySelector('.overall-pct')?.textContent === '100%'`, 25000);
  await sleep(900);
  await shot('05-pipeline-done', 'all five stages, DELIVERED_VERIFIED');

  const viewerReady = (key) =>
    waitFor(`document.querySelector('.viewer-host canvas') && !document.querySelector('.viewer-loading') && (document.querySelector('.vt-info-name')?.textContent ?? '').includes(${JSON.stringify(key)})`, 40000);
  await rail(2);
  await viewerReady('u50_v03');
  await sleep(4000);
  await shot('06-model-metal', 'v0.3 STEP mesh, zinc-alloy PBR, texture library panel');
  await click('.viewer-wrap button', '拔模热力图');
  await click('.viewer-wrap button', '剖切');
  await sleep(4000);
  await shot('07-model-draft-section', 'draft heat map + section at hole 2 centre');
  await click('.viewer-wrap button', '电镀锌合金');
  await click('.viewer-wrap button', '剖切');
  await click('.tabs button', '审计账本');
  await sleep(2500);
  await shot('08-model-audit-ledger', 'AuditLedger 24 records');

  await click('.lib-it', '60° 菱形滚花');
  await viewerReady('diamond_knurl');
  await sleep(4500);
  await shot('12-pattern-diamond-knurl', '60° diamond knurl, 178 cells, process card');
  await click('.lib-it', '六方球冠点阵');
  await viewerReady('hex_dots');
  await click('.viewer-wrap button', '拔模热力图');
  await sleep(5000);
  await shot('13-pattern-hex-dots-draft', 'hex spherical-cap dots + logo keep-out island, draft heat map');
  await click('.lib-it', '弧形防滑条纹');
  await viewerReady('arc_ribs');
  await click('.viewer-wrap button', '金属');
  await click('.tabs button', 'CAD 特征');
  await sleep(4500);
  await shot('14-pattern-arc-ribs-ops', 'arc ribs, CAD feature sequence + Creo / SolidWorks mapping');
  await click('.lib-it', 'U50 实体');
  await viewerReady('u50_v03');

  await rail(3);
  await waitFor(`[...document.querySelectorAll('.cmp img')].every(i => i.complete && i.naturalWidth > 0)`, 15000);
  await sleep(1500);
  await shot('09-compare-slider', 'real photo ↔ CAD reprojection, four tracks');
  await click('.subtabs button', 'AI 视觉分割引擎');
  const blindReady = `document.querySelector('.blind-zoom .zs-img')?.complete && document.querySelector('.blind-zoom .zs-img').naturalWidth > 0 && document.querySelectorAll('.cls-table tbody tr').length === 5`;
  await waitFor(blindReady, 20000);
  await sleep(1200);
  await shot('15-synthlab-u50', 'AI segmentation engine: 0 real images, 2,000 synthetic, mIoU 0.9792, U50 blind test');
  await click('.blind-presets button', '正拍 · 逐字抠出 U50');
  await sleep(1500);
  await shot('16-synthlab-u50-logo-zoom', 'zoom: U50 letters cut out one by one');
  await click('.page-actions button', 'V24 跨零件');
  await waitFor(blindReady, 20000);
  await click('.blind-presets button', '#1 逐字抠出 YKK');
  await sleep(1500);
  await shot('17-synthlab-v24-ykk-zoom', 'cross-part V24 zero-shot: YKK letters');

  await rail(4);
  await waitFor(`(document.querySelector('.pdfv-page')?.width ?? 0) > 400`, 30000);
  await click('button', '全部测试');
  await click('button', '全部校验');
  await waitFor(`document.querySelectorAll('.chk.ok').length >= 8 && [...document.querySelectorAll('.ep-s')].filter(e => e.textContent.includes('200')).length >= 15`, 40000);
  await sleep(800);
  await shot('10-delivery-pdf-api', 'Creo A4 PDF, SHA-256 8/8, API contract 15 × 200');
  await click('.page-actions button', 'MILP 矢量 A4');
  await waitFor(`document.querySelectorAll('.vs-svg text.vs-hl').length >= 2`, 20000);
  await sleep(1000);
  await shot('18-milp-vector-a4', 'MILP 4-CBL vector A4: 0 text collisions / 0 view overlaps / 0 line overlaps, 4.03 / 5.03 highlighted');
  await click('button[data-locate="4.03"]');
  await sleep(1200);
  await shot('19-milp-locate-4.03', 'lossless zoom to the 4.03 arc-edge hole width');
  await click('.page-actions button', '款压测');
  await waitFor(`document.querySelector('.stress-zoom .zs-img')?.complete && document.querySelector('.stress-zoom .zs-img').naturalWidth > 0`, 20000);
  await sleep(1000);
  await shot('20-stress-grid-11', '11 complex parts stress overview');

  await click('.wf', '2D 非 1:1 示意图');
  await click('.subtabs button', '归档样例'); // v0.5: workflow 02 opens on the live re-solve tab
  await waitFor(`document.querySelectorAll('.case-tab').length === 4 && [...document.querySelectorAll('.paper img')].every(i => i.complete && i.naturalWidth > 0)`, 20000);
  await sleep(800);
  await shot('21-sketch2d-solve', '4 distorted sketches solved 1:1 to 1e-13 mm');
  await js(`document.getElementById('sk-conflict').scrollIntoView(); return 1;`);
  await waitFor(`document.querySelector('.cc.cc-pending_user')`, 10000);
  await sleep(600);
  await shot('22-sketch2d-conflict-pending', 'conflict 60 vs 15+30+20 → review card, export blocked');
  await click('.cc-act button', '确认推荐');
  await waitFor(`document.querySelector('.cc.cc-confirmed') && [...document.querySelectorAll('.sk-figs img')].length === 2 && [...document.querySelectorAll('.sk-figs img')].every(i => i.complete && i.naturalWidth > 0)`, 10000);
  await js(`document.getElementById('sk-conflict').scrollIntoView(); return 1;`);
  await sleep(600);
  await shot('23-sketch2d-conflict-confirmed', 'confirmed X01.1 via API → archived re-solve, provisional');

  await click('.wf', '工程图 DWG/PDF');
  await waitFor(`document.querySelector('.mech .cc')`, 10000);
  await sleep(600);
  await shot('24-mechanical-preview', 'reserved mechanical line: AssumptionLedger card, HLR slider, SolidWorks slots');

  // ---------- light theme ----------
  await click('button[aria-label="切换主题"]');
  await waitFor(`document.documentElement.dataset.theme === 'light'`, 5000);
  await sleep(500);
  await shot('25-light-mechanical-preview', 'light theme · mechanical preview');
  await click('.wf', '2D 非 1:1 示意图');
  await click('.subtabs button', '归档样例'); // v0.5: workflow 02 opens on the live re-solve tab
  await waitFor(`document.querySelectorAll('.case-tab').length === 4 && [...document.querySelectorAll('.paper img')].every(i => i.complete && i.naturalWidth > 0)`, 20000);
  await sleep(600);
  await shot('26-light-sketch2d-solve', 'light theme · sketch2d');
  await js(`document.getElementById('sk-conflict').scrollIntoView(); return 1;`);
  await sleep(600);
  await shot('27-light-sketch2d-conflict', 'light theme · conflict review card');
  await click('.wf', '多视角照片');
  await rail(2);
  await viewerReady('u50_v03');
  await sleep(4000);
  await shot('11-light-theme-model', 'light theme · U50');
  await click('.lib-it', '60° 菱形滚花');
  await viewerReady('diamond_knurl');
  await sleep(4500);
  await shot('28-light-pattern-diamond-knurl', 'light theme · texture library');
  await rail(3);
  await click('.subtabs button', 'AI 视觉分割引擎');
  await waitFor(blindReady, 20000);
  await sleep(1200);
  await shot('29-light-synthlab', 'light theme · AI segmentation engine');
  await rail(4);
  await click('.page-actions button', 'MILP 矢量 A4');
  await waitFor(`document.querySelectorAll('.vs-svg text.vs-hl').length >= 2`, 20000);
  await sleep(1000);
  await shot('30-light-milp-vector-a4', 'light theme · MILP vector A4');
  await click('.page-actions button', '款压测');
  await waitFor(`document.querySelector('.stress-zoom .zs-img')?.complete`, 20000);
  await js(`document.querySelector('[data-part="irregular_plate"]').click(); return 1;`);
  await sleep(1200);
  await shot('31-light-stress-zoom', 'light theme · stress grid zoomed to irregular_plate');
  await click('button[aria-label="切换主题"]');
}

// ---------------------------------------------------------------------------------------- v0.5 suite
const viewerOk = (key, timeout = 60000) =>
  waitFor(`document.querySelector('.viewer-host canvas') && !document.querySelector('.viewer-loading') && (document.querySelector('.vt-info-name')?.textContent ?? '').includes(${JSON.stringify(key)})`, timeout);
const imgsOk = (sel) => `(() => { const a = [...document.querySelectorAll(${JSON.stringify(sel)})]; return a.length > 0 && a.every((i) => i.complete && i.naturalWidth > 0); })()`;
const setNum = (param, v) =>
  js(`const el = document.querySelector('input[data-param="${param}"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, '${v}'); el.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
const solvedLen = (v) => `(document.querySelector('[data-testid="sk-live-table"] tbody tr')?.children[2]?.textContent ?? '').startsWith('${v}.')`;
const stdOk = (short) =>
  waitFor(`(document.querySelector('.std-table th.on')?.innerText ?? '').includes(${JSON.stringify(short)}) && document.querySelectorAll('.vs-svg .vs-content *').length > 40 && (document.querySelector('.std-badge-t')?.innerText ?? '').includes(${JSON.stringify(short)})`, 20000);
const aoiIdle = async (timeout = 180000) => {
  await sleep(400);
  await waitFor(`!document.querySelector('.aoi-wait') && document.querySelector('.aoi-view .cmp') && ${imgsOk('.aoi-view .cmp img')}`, timeout, 400);
  await sleep(900);
};
const aoiState = () =>
  js(`return { verdict: document.querySelector('[data-testid="aoi-verdict"]')?.className, note: document.querySelector('.cmp-note')?.innerText?.replace(/\\s+/g, ' ').slice(0, 200), sample: document.querySelector('.aoi-sample.on')?.dataset.sample };`);

async function suiteV05() {
  await send('Page.navigate', { url: BASE });
  await waitFor(`document.querySelector('.step')`);
  await js(`localStorage.setItem('pcs.theme','light'); localStorage.setItem('pcs.scale','1'); localStorage.setItem('pcs.workflow','photo'); return 1;`);
  await send('Page.reload');
  await waitFor(`document.querySelector('.step') && document.querySelector('.api-state.on') && document.documentElement.dataset.theme === 'light'`, 15000);
  await sleep(800);
  checks.api = await js(`return document.querySelector('.api-state')?.title ?? '';`);
  await shot('01-home-four-workflows', 'light theme · four workflows in the top bar, local API 0.5.0 online');

  // workflow 01 → run the U50 demo job so steps 3–5 open
  await click('button', '载入真实样件 U50 演示包');
  await waitFor(`document.querySelectorAll('.pcard').length === 4 && !document.querySelector('.pcard.is-checking')`);
  await sleep(1200);
  await click('button', '提交建模任务');
  await waitFor(`document.querySelector('.tc-modal')`, 20000, 100);
  await sleep(700);
  await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '2' })); return 1;`);
  await waitFor(`document.querySelector('.overall-pct')?.textContent === '100%'`, 30000);
  await sleep(600);

  // Step 3 · V24 straight_rounded_tab next to U50
  await rail(2);
  await viewerOk('u50_v03');
  await click('.lib-it[data-sample="v24"]');
  await viewerOk('v24_straight_tab');
  await waitFor(`document.querySelector('[data-testid="v24-family-card"]')`, 10000);
  await sleep(4500);
  await shot('02-v24-3d-family-card', 'V24 straight_rounded_tab GLB in Three.js · family card: BIC RMS 0.975 → 0.038 mm, 122 faces, 0 free edges, head-end blind zone');
  await click('.tabs button', '外形族选型');
  await sleep(1500);
  await shot('03-v24-bic-selection', 'shape-family selection by BIC (waisted_ear inadmissible) + U50 regression 43 ops / 0 diff');
  await click('.tabs button', '质量门');
  await sleep(1500);
  await shot('04-v24-quality-gate', 'quality gate: watertight / free edges / volume, visible 14.95 of 17.10 mm, assumptions, STEP/GLB/JSON downloads');
  await click('.viewer-wrap button', '拔模热力图');
  await sleep(4000);
  await shot('05-v24-draft-heatmap', 'V24 draft heat map, U50 ↔ V24 one-click switch in the library panel');
  await click('.viewer-wrap button', '拔模热力图');

  // Step 4 · SynthLab v2 vs SAM3
  await rail(3);
  await click('.subtabs button', 'AI 视觉分割引擎');
  await waitFor(`document.querySelector('.blind-zoom .zs-img')?.complete`, 20000);
  await click('.page-actions button', 'v2 vs SAM3 实测');
  await waitFor(`document.querySelector('.ab-table') && ${imgsOk('.zs-img')}`, 30000);
  await sleep(1500);
  await shot('06-synthlab-v2-vs-sam3', 'SynthLab v2 vs SAM3 on real photos: coverage 100 vs 63.57 %, background FP 0, ONNX CPU = GPU 99.99 %');
  await click('.blind-presets button[data-preset="u50o"]');
  await sleep(1600);
  await shot('07-synthlab-ab-u50-oblique', 'zoom: U50 oblique, SAM3 56.02 % vs v2 100 %, CAD-prior guard keeps 2 holes');
  await click('.blind-presets button[data-preset="p9"]');
  await sleep(1600);
  await shot('08-synthlab-ab-known-failure', 'known failure kept visible: V24 edge-on view refused (VIEW_UNUSABLE_EDGE_ON)');

  // Step 5 · GB / JIS / ASME
  await rail(4);
  await waitFor(`(document.querySelector('.pdfv-page')?.width ?? 0) > 400`, 30000);
  await click('.page-actions button', 'GB / JIS / ASME');
  await stdOk('GB/T');
  await sleep(1200);
  await shot('09-std-gb', 'GB/T 4458: first-angle symbol, 25 mm binding margin, Chinese title block, GB/T 1804-m, 0 hard collisions');
  await click('.std-switch button', 'JIS B 0001');
  await stdOk('JIS');
  await sleep(1200);
  await shot('10-std-jis', 'JIS B 0001: third-angle symbol, 10 mm margins, Japanese title block, JIS B 0405-m, φ');
  await click('.std-switch button', 'ASME Y14.5');
  await stdOk('ASME');
  await sleep(1200);
  await shot('11-std-asme', 'ASME Y14.5: third-angle, English title block, 2X count format, 0 hard collisions');
  await click('.std-switch button', '机加件');
  await stdOk('ASME');
  await sleep(1200);
  await shot('12-std-mech-asme', 'same switch on the machined part (1:1), 16/16 checks PASS');
  await click('.std-switch button', 'GB/T 4458');
  await stdOk('GB/T');
  await click('.panel-h button', '展开');
  await sleep(1000);
  await shot('13-std-mech-gb-checks', 'GB/T sheet of the machined part with the 16 compliance checks expanded');
  await click('.std-switch button', 'U50 拉片');

  // Workflow 02 · live re-solve
  await click('.wf[data-wf="sketch2d"]');
  await waitFor(`document.querySelector('[data-testid="sk-live-after"] svg') && ${solvedLen(60)}`, 30000);
  await sleep(800);
  checks.sketch_engine = await js(`return document.querySelector('.page-actions .pill')?.innerText ?? '';`);
  await shot('14-sketch2d-live', 'live re-solve: distorted sketch → PhotoCAD-Core input_sketch_2d → 1:1 outline, residual ~1e-13');
  await setNum('length', 90);
  await setNum('pitch', 56);
  await setNum('hole_d', 10);
  await setNum('corner_r', 8);
  await waitFor(`${solvedLen(90)} && !document.querySelector('.sk-svg-box.busy')`, 30000);
  await sleep(800);
  await shot('15-sketch2d-live-edited', 'edited 90 × 40 · Ø10 · P56 · R8: outline, parameter table and history refresh at once');
  await click('#sk-inject');
  await waitFor(`document.querySelector('.sk-live-conflict') && !document.querySelector('.sk-svg-box.busy')`, 30000);
  await sleep(800);
  await shot('16-sketch2d-live-conflict', 'injected contradictory right-margin label → least-squares conflict, 4 alternatives, wrong label ranked first');
  await click('#sk-inject');
  await setNum('corner_r', 30);
  await waitFor(`document.querySelector('.sk-live-err')`, 10000);
  await sleep(500);
  await shot('17-sketch2d-live-infeasible', 'infeasible edit (R30 on a 40 mm plate) answered in place; the last valid solve stays');
  await setNum('corner_r', 8);
  await waitFor(`!document.querySelector('.sk-live-err') && !document.querySelector('.sk-svg-box.busy')`, 30000);
  // one-click SVG download, checked on disk
  rmSync(DL, { recursive: true, force: true });
  mkdirSync(DL, { recursive: true });
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DL });
  await click('.page-actions button', '下载求解 SVG');
  let got = null;
  for (let i = 0; i < 40 && !got; i++) {
    await sleep(250);
    got = readdirSync(DL).find((f) => f.endsWith('.svg'));
  }
  if (got) {
    const txt = readFileSync(join(DL, got), 'utf8');
    checks.svg_download = { file: got, bytes: statSync(join(DL, got)).size, xml: txt.startsWith('<?xml'), closed: txt.trimEnd().endsWith('</svg>'), mm_units: /width="[\d.]+mm"/.test(txt) };
  } else checks.svg_download = { file: null };
  console.log(`[capture] svg download ${JSON.stringify(checks.svg_download)}`);

  // Workflow 04 · metal AOI (first run = live CPU inference on syn_multi_10)
  await click('.wf[data-wf="aoi"]');
  await waitFor(`document.querySelector('.aoi-model')`, 15000);
  await aoiIdle();
  checks.aoi_first = await aoiState();
  await shot('18-aoi-live-multi', 'AOI live CPU ONNX inference (v1.0): 4-class mask, swipe compare, verdict review, model card with SHA-256');
  await click('.aoi-tog[data-class="stain_blister"]');
  await click('.aoi-stage .seg button', '概率热力');
  await sleep(1500);
  await shot('19-aoi-heat-layers', 'probability heat view, stain/blister layer switched off');
  await click('.aoi-stage .seg button', '缺陷掩膜');
  await click('.aoi-tog[data-class="stain_blister"]');
  await click('.aoi-sample[data-sample="real_v24_p10"]');
  await aoiIdle();
  checks.aoi_real = await aoiState();
  await shot('20-aoi-real-v24', 'real V24 photo (no ground truth): live inference, defect area %, component table');
  await click('.aoi-sample[data-sample="syn_good_07"]');
  await aoiIdle();
  checks.aoi_good = await aoiState();
  await shot('21-aoi-good-pass', 'good part: verdict pass, production-line summary card');

  // Workflow 03 (DWG mode, parallel session) — landing only, for the four-workflow tour
  await click('.wf[data-wf="mechanical"]');
  await sleep(3000);
  await shot('22-dwg-mode', 'workflow 03 DWG/PDF → SolidWorks (see DWG_MODE_DELIVERY.md)');

  // ---------- dark theme ----------
  await click('button[aria-label="切换主题"]');
  await waitFor(`document.documentElement.dataset.theme === 'dark'`, 5000);
  await click('.wf[data-wf="aoi"]');
  await waitFor(`document.querySelector('.aoi-model')`, 15000);
  await aoiIdle();
  await shot('23-dark-aoi', 'dark theme · AOI');
  await click('.wf[data-wf="sketch2d"]');
  await waitFor(`document.querySelector('[data-testid="sk-live-after"] svg') && ${solvedLen(60)}`, 30000);
  await click('#sk-inject');
  await waitFor(`document.querySelector('.sk-live-conflict') && !document.querySelector('.sk-svg-box.busy')`, 30000);
  await sleep(800);
  await shot('24-dark-sketch2d-live-conflict', 'dark theme · 2D live conflict');
  await click('.wf[data-wf="photo"]');
  await rail(4);
  await waitFor(`(document.querySelector('.pdfv-page')?.width ?? 0) > 400`, 30000);
  await click('.page-actions button', 'GB / JIS / ASME');
  await stdOk('GB/T');
  await click('.std-switch button', 'JIS B 0001');
  await stdOk('JIS');
  await sleep(1200);
  await shot('25-dark-std-jis', 'dark theme · JIS B 0001 sheet');
  await rail(2);
  await click('.lib-it[data-sample="v24"]');
  await viewerOk('v24_straight_tab');
  await sleep(4500);
  await shot('26-dark-v24-3d', 'dark theme · V24 viewer');
  await click('button[aria-label="切换主题"]');
}

// ---------------------------------------------------------------------------------------- v0.5.1 suite
const scrollTo = (sel, block = 'start') =>
  js(`const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error('missing ' + ${JSON.stringify(sel)}); el.scrollIntoView({ block: '${block}' }); return 1;`);
const scrollTop = (sel) => js(`document.querySelectorAll(${JSON.stringify(sel)}).forEach((e) => (e.scrollTop = 0)); return 1;`);
const creoOk = (fam) =>
  waitFor(`(() => { const st = document.querySelector('[data-testid="creo-live-stage"]'); const c = st?.querySelector('.pdfv-page'); return !!c && c.width > 400 && !c.classList.contains('busy') && (st.querySelector('.std-badge-t')?.innerText ?? '').includes(${JSON.stringify(fam)}) && !!document.querySelector('[data-testid="creo-live-panel"]'); })()`, 40000);
const lbOk = () => waitFor(`document.querySelector('.lb') && ${imgsOk('.lb img')}`, 20000);
const lbClose = async () => {
  await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return 1;`);
  await waitFor(`!document.querySelector('.lb')`, 5000);
};
const csOk = (testid) => waitFor(`document.querySelector('[data-testid="${testid}"]') && ${imgsOk('[data-testid="coldstart-view"] .zs-img')} && ${imgsOk('[data-testid="coldstart-view"] .cs-thumbs img')}`, 20000);
const text = (sel) => js(`return document.querySelector(${JSON.stringify(sel)})?.innerText?.replace(/\\s+/g, ' ').trim() ?? null;`);

async function suiteV051() {
  await send('Page.navigate', { url: BASE });
  await waitFor(`document.querySelector('.step')`);
  await js(`localStorage.setItem('pcs.theme','light'); localStorage.setItem('pcs.scale','1'); localStorage.setItem('pcs.workflow','photo'); return 1;`);
  await send('Page.reload');
  await waitFor(`document.querySelector('.step') && document.querySelector('.api-state.on') && document.documentElement.dataset.theme === 'light'`, 15000);
  await sleep(600);
  checks.api = await js(`return document.querySelector('.api-state')?.title ?? '';`);

  // Workflow 04 · metal AOI → v1.1 (auto-selected from the registry; first run = live CPU inference)
  await click('.wf[data-wf="aoi"]');
  await waitFor(`document.querySelector('.aoi-model[data-version="v1.1"]') && document.querySelector('[data-testid="aoi-v11-compare"]')`, 30000);
  await aoiIdle();
  checks.aoi_active = await js(`return document.querySelector('.aoi-model.on')?.dataset.version ?? null;`);
  checks.aoi_gate3_strip = await text('[data-testid="aoi-v11-gate3"]');
  checks.aoi_first = await aoiState();
  await shot('01-aoi-v11-live', 'workflow 04 · metal_aoi_defect v1.1 auto-selected (newest SHA-verified ONNX), live CPU inference; v1.0 card marked superseded, kept for rollback');
  await scrollTo('[data-testid="aoi-v11-iou"]');
  await sleep(700);
  await shot('02-aoi-v11-card-iou', 'v1.1 model card: per-class IoU vs v1.0 on the same v1 validation sets, good-part FPR, training data');
  await scrollTo('[data-testid="aoi-v11-compare"]');
  await sleep(700);
  checks.aoi_compare = await text('[data-testid="aoi-v11-compare"] .aoi-v11-k');
  await shot('03-aoi-v11-gate3-compare', 'v1.0 → v1.1 on 5 real good-part photos: false-alarm components 64 → 17 (−73 %), per photo + hard negatives');
  await scrollTo('[data-testid="aoi-v11-rerun"]');
  await sleep(700);
  await shot('04-aoi-v11-rerun', 'Studio re-ran the 10 presets on CPU with v1.1; real-photo components 105 → 26, synthetic verdicts 7/7 both, IoU drops listed');
  await click('.inspector .thumb', 'v1.0 → v1.1 · 真实照去误报对比');
  await lbOk();
  await sleep(900);
  await shot('05-aoi-gate3-real-compare-lightbox', 'lightbox: aoi_v1_1_gate3_real_compare.jpg (read-only copy), v1.0 vs v1.1 on real photos');
  await lbClose();
  await scrollTop('.inspector');
  await click('.aoi-sample[data-sample="real_v24_p10"]');
  await aoiIdle();
  checks.aoi_real = await aoiState();
  await shot('06-aoi-v11-real-v24', 'real V24 photo, live v1.1 CPU inference (v1.0 batch: 62 components on this preset)');

  // workflow 01 → run the U50 demo job so steps 3–5 open
  await click('.wf[data-wf="photo"]');
  await waitFor(`document.querySelector('.step')`, 10000);
  await rail(0);
  await click('button', '载入真实样件 U50 演示包');
  await waitFor(`document.querySelectorAll('.pcard').length === 4 && !document.querySelector('.pcard.is-checking')`);
  await sleep(1200);
  await click('button', '提交建模任务');
  await waitFor(`document.querySelector('.tc-modal')`, 20000, 100);
  await sleep(700);
  await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '2' })); return 1;`);
  await waitFor(`document.querySelector('.overall-pct')?.textContent === '100%'`, 30000);
  await sleep(600);

  // Step 3 · V24 occlusion confirmation loop + unseen blind cards
  await rail(2);
  await viewerOk('u50_v03');
  await click('.lib-it[data-sample="v24"]');
  await viewerOk('v24_straight_tab');
  await waitFor(`document.querySelector('[data-testid="famcard-coldstart"]')`, 10000);
  await sleep(4000);
  await click('[data-testid="famcard-coldstart"]');
  await waitFor(`document.querySelector('[data-testid="coldstart-pane"] [data-testid="coldstart-v24-loop"]') && ${imgsOk('[data-testid="coldstart-pane"] .cs-thumbs img')}`, 15000);
  await sleep(1200);
  checks.v24_loop = await text('[data-testid="coldstart-v24-loop"] .cs-stage.pending .cs-stage-h');
  await shot('07-v24-coldstart-loop', 'Step 3 · V24: real hanging photos, head hidden → refuses to guess the length (pending_user) → length typed → watertight 122 faces / 0 free edges');
  await scrollTo('[data-testid="coldstart-pane"] [data-testid="coldstart-unseen"]');
  await sleep(800);
  await shot('08-v24-coldstart-unseen', 'Step 3 · V24 tab: blind cards of 3 never-seen pull tabs (2 fitted to µm, star refused OUTLINE_FAMILY_MISMATCH)');

  // Step 4 · T1 cold-start cross-part E2E
  await rail(3);
  await click('.subtabs button', 'T1 冷启动跨件');
  await csOk('coldstart-v24-loop');
  await sleep(1200);
  await shot('09-coldstart-e2e-v24', 'Step 4 · T1 cold-start E2E: acceptance sheet v24_coldstart_e2e_confirmed.png, pan/zoom');
  await scrollTo('.cs-detail', 'end');
  await sleep(800);
  await shot('10-coldstart-e2e-v24-loop', 'two-stage loop under the sheet: 01 pending_user (length_mm null) → 02 length 18.0 → watertight, STEP read-back 2.6e-10');
  await scrollTop('.page-main');
  await click('.page-actions button', '3 款新拉片盲测');
  await csOk('coldstart-unseen');
  await sleep(600);
  await scrollTo('.cs-detail', 'end');
  await sleep(800);
  await shot('11-coldstart-e2e-unseen', '3 unseen pull tabs: rounded rectangle RMS 4.3 µm, taper 7.3 µm, six-lobe star refused (1.70 > 0.25 mm)');
  await scrollTop('.page-main');
  await click('.page-actions button', 'U50 两路分割');
  await csOk('coldstart-u50');
  await sleep(600);
  await scrollTo('.cs-detail', 'end');
  await sleep(800);
  await shot('12-coldstart-e2e-u50', 'U50 through SAM3 and SynthLab v2 vs the v0.3 reference: both watertight, deltas listed');
  await scrollTop('.page-main');

  // Step 5 · GB / JIS: Python vector preview ↔ Creo 12.4 native PDF
  await rail(4);
  await waitFor(`(document.querySelector('.pdfv-page')?.width ?? 0) > 400`, 30000);
  await click('.page-actions button', 'GB / JIS / ASME');
  await stdOk('GB/T');
  await click('.std-switch button', 'Creo 12.4 实机原生 PDF');
  await creoOk('GB/T');
  await sleep(1500);
  checks.creo_zero = await text('[data-testid="creo-zero"]');
  await shot('13-std-gb-creo-live', 'GB/T 4458 · Creo 12.4 native PDF in pdf.js: 11/11 must-show dims incl. 4.03 / 5.03, STEP re-check 0.34 nm');
  await scrollTo('[data-testid="creo-dims"]');
  await sleep(700);
  await shot('14-creo-must-show-dims', 'Creo session receipt: 11 must-show dims placed + found in the PDF text, 4.03 / 5.03 highlighted; files = receipt SHA-256');
  await scrollTop('.inspector');
  await click('.std-switch button', 'JIS B 0001');
  await creoOk('JIS');
  await sleep(1500);
  await shot('15-std-jis-creo-live', 'JIS B 0001 · Creo 12.4 native PDF (third angle, JIS B 0405-m); glyph substitution disclosed');
  await click('.std-switch button', 'Python 矢量预览');
  await stdOk('JIS');
  await sleep(1200);
  await shot('16-std-jis-python-vector', 'same JIS sheet back on the Python vector preview: one toggle between the two sources');
  await click('.std-switch button', 'ASME Y14.5');
  await stdOk('ASME');
  checks.creo_disabled_on_asme = await js(`return [...document.querySelectorAll('.std-switch button')].find((b) => b.innerText.includes('Creo 12.4'))?.disabled ?? null;`);
  await click('.std-switch button', 'GB/T 4458');
  await stdOk('GB/T');

  // Step 5 · delivery: three-layer release bundle card
  await click('.page-actions button', 'Creo 12.4 承认图 PDF');
  await waitFor(`(document.querySelector('.pdfv-page')?.width ?? 0) > 400`, 30000);
  await scrollTo('[data-testid="release-bundle-card"]');
  await sleep(700);
  checks.release_bundle = await text('[data-testid="release-bundle-card"] .panel-h');
  await shot('17-release-bundle-card', 'commercial three-layer bundle: 01 closed base 179 sourceless .pyc / 02 customer open-source 27 files / 03 third-party 0 GPL, 10/10 checks, isolated run 43 ops byte-identical');
  await click('.rb-toggle');
  await sleep(500);
  await scrollTo('[data-testid="release-bundle-card"]', 'end');
  await sleep(700);
  await shot('18-release-bundle-checks', 'the 10 verify checks expanded (verify_report.json, read-only copy)');

  // ---------- dark theme ----------
  await click('button[aria-label="切换主题"]');
  await waitFor(`document.documentElement.dataset.theme === 'dark'`, 5000);
  await scrollTop('.inspector');
  await click('.page-actions button', 'GB / JIS / ASME');
  await stdOk('GB/T');
  await click('.std-switch button', 'Creo 12.4 实机原生 PDF');
  await creoOk('GB/T');
  await sleep(1500);
  await shot('19-dark-std-gb-creo-live', 'dark theme · GB/T Creo 12.4 native PDF');
  await rail(3);
  await click('.subtabs button', 'T1 冷启动跨件');
  await csOk('coldstart-v24-loop');
  await sleep(1200);
  await shot('20-dark-coldstart-e2e', 'dark theme · T1 cold-start E2E');
  await click('.wf[data-wf="aoi"]');
  await waitFor(`document.querySelector('[data-testid="aoi-v11-compare"]')`, 15000);
  await aoiIdle();
  await scrollTo('[data-testid="aoi-v11-compare"]');
  await sleep(800);
  await shot('21-dark-aoi-v11-compare', 'dark theme · AOI v1.0 → v1.1 comparison');
  await click('.wf[data-wf="photo"]');
  await click('button[aria-label="切换主题"]');
}

try {
  let target;
  for (let i = 0; i < 80 && !target; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      target = list.find((t) => t.type === 'page');
    } catch {
      await sleep(250);
    }
  }
  if (!target) throw new Error('DevTools endpoint did not come up');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? p.reject(new Error(`${p.method}: ${msg.error.message}`)) : p.resolve(msg.result);
    } else if (msg.method === 'Network.requestWillBeSent') {
      reqUrl.set(msg.params.requestId, `${msg.params.request.method} ${msg.params.request.url}`);
    } else if (msg.method === 'Network.responseReceived') {
      const st = msg.params.response.status;
      if (st >= 400) netBad.push({ status: st, url: msg.params.response.url, type: msg.params.type });
    } else if (msg.method === 'Network.loadingFailed') {
      if (!msg.params.canceled) netBad.push({ status: 0, error: msg.params.errorText, url: reqUrl.get(msg.params.requestId) ?? msg.params.requestId, type: msg.params.type });
    } else if (msg.method && !msg.method.startsWith('Network.')) events.push(msg);
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  if (SUITE === 'v051') await suiteV051();
  else if (SUITE === 'v05') await suiteV05();
  else await suiteV04();

  const exceptions = events.filter((e) => e.method === 'Runtime.exceptionThrown');
  const consoleErrors = events.filter((e) => e.method === 'Runtime.consoleAPICalled' && (e.params.type === 'error' || e.params.type === 'assert'));
  const logErrors = events.filter((e) => e.method === 'Log.entryAdded' && e.params.entry.level === 'error');
  const warnings = events.filter((e) => e.method === 'Runtime.consoleAPICalled' && e.params.type === 'warning').length;
  for (const e of exceptions) console.log(`[capture] exception: ${e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text}`);
  for (const e of consoleErrors) console.log(`[capture] console.error: ${e.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300)}`);
  for (const e of logErrors) console.log(`[capture] log error: ${e.params.entry.text.slice(0, 300)} ${e.params.entry.url ?? ''}`);
  for (const n of netBad) console.log(`[capture] network ${n.status || n.error}: ${n.url}`);
  const report = {
    suite: SUITE, shots: shots.length, exceptions: exceptions.length, console_errors: consoleErrors.length, log_errors: logErrors.length, console_warnings: warnings,
    http_errors: netBad.filter((n) => n.status >= 400).length, http_404: netBad.filter((n) => n.status === 404).length, failed_loads: netBad.filter((n) => !n.status).length,
  };
  writeFileSync(join(OUT, 'capture_report.json'), JSON.stringify({ ...report, base: BASE, network_problems: netBad, checks, files: shots, at: new Date().toISOString() }, null, 2));
  console.log(`[capture] done · ${JSON.stringify(report)}`);
} finally {
  try {
    await send('Browser.close');
  } catch {
    /* already gone */
  }
  await sleep(800);
  if (proc.exitCode === null) proc.kill();
}
