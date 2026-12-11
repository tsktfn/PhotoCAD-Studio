import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { U50_MODEL, modelRadius, sectionStepAxis, type ModelSpec, type SectionAxis } from '../lib/models';
import type { Theme } from '../lib/types';

export type RenderMode = 'metal' | 'wire' | 'draft';
export type ViewName = 'front' | 'back' | 'side' | 'end' | 'iso';
export type { SectionAxis };

export interface ProbeInfo {
  x: number; // STEP mm
  y: number;
  z: number;
  leanDeg: number;
  sx: number; // screen px within the viewer
  sy: number;
}

export interface ViewerProps {
  mode: RenderMode;
  showEdges: boolean;
  showTangent: boolean;
  showGrid: boolean;
  section: { enabled: boolean; axis: SectionAxis; pos: number };
  view: { name: ViewName; nonce: number };
  split?: { pos: number; left: RenderMode; right: RenderMode } | null;
  theme: Theme;
  /** which STEP-derived GLB to show; default: the delivered U50 v0.3 */
  model?: ModelSpec;
  onProbe?: (p: ProbeInfo | null) => void;
  onReady?: (info: { triangles: number; ms: number; key: string }) => void;
}

/* draft colour map: lean of the face from the pull direction (0° = vertical wall) */
const STOPS: [number, string][] = [
  [0, '#30123b'], [2, '#4145ab'], [5, '#4675ed'], [10, '#39a2fc'], [15, '#1bcfd4'], [20, '#24eca6'],
  [30, '#a4fc3c'], [40, '#f3c63a'], [50, '#fe7a1f'], [60, '#d02f05'], [80, '#7a0403'],
];
const STOP_COLORS = STOPS.map(([d, c]) => [d, new THREE.Color(c)] as const);
const LEVEL = new THREE.Color('#c9ccd1');
export function draftColor(deg: number, out = new THREE.Color()): THREE.Color {
  if (deg >= 80) return out.copy(LEVEL);
  for (let i = 1; i < STOP_COLORS.length; i++) {
    const [d1, c1] = STOP_COLORS[i];
    if (deg <= d1) {
      const [d0, c0] = STOP_COLORS[i - 1];
      return out.copy(c0).lerp(c1, (deg - d0) / (d1 - d0));
    }
  }
  return out.copy(STOP_COLORS[STOP_COLORS.length - 1][1]);
}
export const DRAFT_LEGEND = STOPS.filter(([d]) => d <= 60).map(([d, c]) => ({ deg: d, color: c }));

function makeLabel(text: string, color: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.font = '600 38px "IBM Plex Mono", Consolas, monospace';
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 32, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  s.scale.setScalar(0.55);
  return s;
}

const VIEW_DIRS: Record<ViewName, THREE.Vector3> = {
  front: new THREE.Vector3(0, 1, 0.0006),
  back: new THREE.Vector3(0, -1, 0.0006),
  side: new THREE.Vector3(0, 0, 1),
  end: new THREE.Vector3(1, 0, 0),
  iso: new THREE.Vector3(0.62, 0.5, 0.78),
};

/* STEP axis → glTF local direction (glTF = STEP (x, z, −y)) */
const LOCAL_DIR = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 0, -1), z: new THREE.Vector3(0, 1, 0) } as const;

interface Ctx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  group: THREE.Group;
  solid: THREE.Mesh | null;
  cap: THREE.Mesh | null;
  sharp: THREE.LineSegments | null;
  tangent: THREE.LineSegments | null;
  mats: Record<RenderMode, THREE.Material>;
  capMat: THREE.MeshBasicMaterial;
  edgeMat: THREE.LineBasicMaterial;
  tanMat: THREE.LineBasicMaterial;
  plane: THREE.Plane;
  planeOutline: THREE.LineLoop;
  grid: THREE.GridHelper;
  gizmoScene: THREE.Scene;
  gizmoAxes: THREE.Group;
  gizmoCam: THREE.OrthographicCamera;
  frames: number;
  tween: null | { from: THREE.Vector3; to: THREE.Vector3; t0: number; dur: number };
  props: ViewerProps;
  model: ModelSpec;
  size: { w: number; h: number };
  loadSeq: number;
}

export function ModelViewer(props: ViewerProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const ctxRef = useRef<Ctx | null>(null);
  const model = props.model ?? U50_MODEL;
  const [loading, setLoading] = useState<{ pct: number; err?: string; file: string } | null>({ pct: 0, file: model.file });

  // keep latest props visible to the render loop
  if (ctxRef.current) ctxRef.current.props = props;

  /* ---------- init once ---------- */
  useEffect(() => {
    const host = hostRef.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power', preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.localClippingEnabled = true;
    renderer.autoClear = false;
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    const key = new THREE.DirectionalLight(0xffffff, 1.4);
    key.position.set(-14, 26, 18);
    scene.add(key);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x404040, 0.35));

    const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 2000);
    camera.position.copy(VIEW_DIRS.iso).normalize().multiplyScalar(52);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.12;
    controls.minDistance = 8;
    controls.maxDistance = 260;
    controls.zoomToCursor = true;

    const group = new THREE.Group();
    scene.add(group);

    const plane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0);
    const metal = new THREE.MeshPhysicalMaterial({
      color: 0xd5d9de, metalness: 1, roughness: 0.27, envMapIntensity: 1.15, clearcoat: 0.25, clearcoatRoughness: 0.35,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    });
    const draft = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.62, envMapIntensity: 0.9, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const wire = new THREE.MeshBasicMaterial({ color: 0x8a93a0, transparent: true, opacity: 0.07, depthWrite: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const capMat = new THREE.MeshBasicMaterial({ color: 0xd9822b, side: THREE.BackSide });
    const edgeMat = new THREE.LineBasicMaterial({ color: 0x0f1114, transparent: true, opacity: 0.85 });
    const tanMat = new THREE.LineBasicMaterial({ color: 0x0f1114, transparent: true, opacity: 0.25 });

    // section outline lives in the model group (local glTF coordinates)
    const outline = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xd9822b, transparent: true, opacity: 0.9 }));
    outline.visible = false;
    group.add(outline);

    const grid = new THREE.GridHelper(80, 80, 0x3a4048, 0x262a30);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.55;
    scene.add(grid);

    // axis gizmo, labelled with STEP axes and turned with the model group
    const gizmoScene = new THREE.Scene();
    const gizmoAxes = new THREE.Group();
    gizmoScene.add(gizmoAxes);
    const gizmoCam = new THREE.OrthographicCamera(-1.6, 1.6, 1.6, -1.6, 0.1, 10);
    const axes: [THREE.Vector3, number, string][] = [
      [LOCAL_DIR.x, 0xe5484d, 'X'],
      [LOCAL_DIR.y, 0x30a46c, 'Y'],
      [LOCAL_DIR.z, 0x4c8dff, 'Z'],
    ];
    for (const [dir, col, name] of axes) {
      gizmoAxes.add(new THREE.ArrowHelper(dir, new THREE.Vector3(), 1, col, 0.28, 0.14));
      const lab = makeLabel(name, `#${col.toString(16).padStart(6, '0')}`);
      lab.position.copy(dir).multiplyScalar(1.32);
      gizmoAxes.add(lab);
    }

    const ctx: Ctx = {
      renderer, scene, camera, controls, group, solid: null, cap: null, sharp: null, tangent: null,
      mats: { metal, draft, wire }, capMat, edgeMat, tanMat, plane, planeOutline: outline, grid, gizmoScene, gizmoAxes, gizmoCam,
      frames: 4, tween: null, props, model, size: { w: 1, h: 1 }, loadSeq: 0,
    };
    ctxRef.current = ctx;
    const invalidate = (n = 3) => {
      ctx.frames = Math.max(ctx.frames, n);
    };
    controls.addEventListener('change', () => invalidate(2));

    const resize = () => {
      const r = host.getBoundingClientRect();
      const w = Math.max(1, Math.floor(r.width));
      const h = Math.max(1, Math.floor(r.height));
      ctx.size = { w, h };
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = `${w}px`;
      renderer.domElement.style.height = `${h}px`;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      invalidate(3);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    // probe (throttled to animation frames)
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let pending: PointerEvent | null = null;
    const nrm = new THREE.Vector3();
    const loc = new THREE.Vector3();
    const doProbe = () => {
      const e = pending;
      pending = null;
      if (!e || !ctx.solid || !ctx.props.onProbe) return;
      const rect = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hits = ray.intersectObject(ctx.solid, false).filter((h) => !ctx.props.section.enabled || ctx.plane.distanceToPoint(h.point) >= 0);
      const h = hits[0];
      if (!h || !h.face) {
        ctx.props.onProbe(null);
        return;
      }
      nrm.copy(h.face.normal).transformDirection(ctx.solid.matrixWorld);
      group.worldToLocal(loc.copy(h.point));
      const [cx, cy, cz] = ctx.model.centre;
      ctx.props.onProbe({
        x: loc.x + cx, y: -loc.z + cy, z: loc.y + cz,
        leanDeg: THREE.MathUtils.radToDeg(Math.asin(Math.min(1, Math.abs(nrm.y)))),
        sx: e.clientX - rect.left, sy: e.clientY - rect.top,
      });
    };
    const onMove = (e: PointerEvent) => {
      if (e.buttons) return;
      if (!pending) requestAnimationFrame(doProbe);
      pending = e;
    };
    const onLeave = () => ctx.props.onProbe?.(null);
    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerleave', onLeave);

    // render loop (renders only while something changes)
    let raf = 0;
    const tmp = new THREE.Vector3();
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (ctx.tween) {
        const k = Math.min(1, (t - ctx.tween.t0) / ctx.tween.dur);
        const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        tmp.copy(ctx.tween.from).lerp(ctx.tween.to, e);
        const dist = THREE.MathUtils.lerp(ctx.tween.from.length(), ctx.tween.to.length(), e);
        camera.position.copy(tmp.normalize().multiplyScalar(dist)).add(controls.target);
        camera.lookAt(controls.target);
        if (k >= 1) ctx.tween = null;
        ctx.frames = Math.max(ctx.frames, 2);
      }
      const changed = controls.update();
      if (changed) ctx.frames = Math.max(ctx.frames, 2);
      if (ctx.frames <= 0) return;
      ctx.frames--;
      draw(ctx);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointermove', onMove);
      renderer.domElement.removeEventListener('pointerleave', onLeave);
      controls.dispose();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose?.();
      });
      [metal, draft, wire, capMat, edgeMat, tanMat].forEach((m) => m.dispose());
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      ctxRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- (re)load the mesh when the model changes ---------- */
  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    const seq = ++ctx.loadSeq;
    const t0 = performance.now();
    setLoading({ pct: 0, file: model.file });
    new GLTFLoader().load(
      model.url,
      (gltf) => {
        if (seq !== ctx.loadSeq || ctxRef.current !== ctx) {
          gltf.scene.traverse((o) => (o as THREE.Mesh).geometry?.dispose?.());
          return;
        }
        // drop the previous model
        for (const o of [ctx.solid, ctx.sharp, ctx.tangent]) {
          if (o) {
            ctx.group.remove(o);
            o.geometry.dispose();
          }
        }
        if (ctx.cap) ctx.group.remove(ctx.cap);
        ctx.solid = ctx.cap = ctx.sharp = ctx.tangent = null;
        ctx.model = model;
        ctx.group.rotation.y = model.rotY;
        ctx.gizmoAxes.rotation.y = model.rotY;
        ctx.group.updateMatrixWorld(true);
        ctx.grid.position.y = model.bbox[2] - model.centre[2] - 0.02;

        gltf.scene.traverse((o) => {
          if ((o as THREE.Mesh).isMesh && o.name.endsWith('_solid')) {
            const geo = (o as THREE.Mesh).geometry as THREE.BufferGeometry;
            const n = geo.getAttribute('normal') as THREE.BufferAttribute;
            const cols = new Float32Array(n.count * 3);
            const c = new THREE.Color();
            for (let i = 0; i < n.count; i++) {
              const lean = THREE.MathUtils.radToDeg(Math.asin(Math.min(1, Math.abs(n.getY(i)))));
              draftColor(lean, c);
              cols[i * 3] = c.r;
              cols[i * 3 + 1] = c.g;
              cols[i * 3 + 2] = c.b;
            }
            geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
            ctx.solid = new THREE.Mesh(geo, ctx.mats.metal);
            ctx.cap = new THREE.Mesh(geo, ctx.capMat);
            ctx.cap.visible = false;
            ctx.cap.renderOrder = 1;
            ctx.group.add(ctx.solid, ctx.cap);
          }
          if ((o as THREE.LineSegments).isLineSegments) {
            const tangentEdges = o.name.includes('tangent');
            const seg = new THREE.LineSegments((o as THREE.LineSegments).geometry, tangentEdges ? ctx.tanMat : ctx.edgeMat);
            if (tangentEdges) ctx.tangent = seg;
            else ctx.sharp = seg;
            ctx.group.add(seg);
          }
        });
        // (assigned inside the traverse callback above; TypeScript does not follow that)
        const solid = ctx.solid as THREE.Mesh | null;
        const tris = solid ? (solid.geometry.index?.count ?? 0) / 3 : 0;
        setLoading(null);
        applyProps(ctx);
        frameView(ctx, ctx.props.view.name, 420);
        ctx.frames = Math.max(ctx.frames, 6);
        ctx.props.onReady?.({ triangles: tris, ms: performance.now() - t0, key: model.key });
      },
      (ev) => {
        if (ev.total && seq === ctx.loadSeq) setLoading({ pct: ev.loaded / ev.total, file: model.file });
      },
      (err) => {
        if (seq === ctx.loadSeq) setLoading({ pct: 0, err: String((err as Error)?.message ?? err), file: model.file });
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model.url]);

  /* ---------- prop changes ---------- */
  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    applyProps(ctx);
    ctx.frames = Math.max(ctx.frames, 3);
  }, [props.mode, props.showEdges, props.showTangent, props.showGrid, props.section.enabled, props.section.axis, props.section.pos, props.theme, props.split?.pos, props.split?.left, props.split?.right]);

  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    frameView(ctx, props.view.name, 520);
  }, [props.view.nonce, props.view.name]);

  return (
    <div className="viewer-host" ref={hostRef}>
      {loading ? (
        <div className="viewer-loading">
          {loading.err ? (
            <span className="t-bad">模型加载失败：{loading.err}</span>
          ) : (
            <>
              <span>加载 STEP 网格 · {loading.file}</span>
              <span className="vl-bar">
                <span style={{ width: `${Math.round(loading.pct * 100)}%` }} />
              </span>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

function frameView(ctx: Ctx, name: ViewName, dur: number) {
  const dir = VIEW_DIRS[name].clone().normalize();
  const { w, h } = ctx.size;
  const vHalf = THREE.MathUtils.degToRad(ctx.camera.fov / 2);
  const hHalf = Math.atan(Math.tan(vHalf) * (w / h));
  const R = modelRadius(ctx.model) * 1.01;
  const dist = (R / Math.sin(Math.min(vHalf, hHalf))) * 1.02;
  ctx.controls.target.set(0, 0, 0);
  ctx.tween = { from: ctx.camera.position.clone(), to: dir.multiplyScalar(dist), t0: performance.now(), dur };
  ctx.frames = Math.max(ctx.frames, 3);
}

function applyProps(ctx: Ctx) {
  const p = ctx.props;
  const m = ctx.model;
  const dark = p.theme === 'dark';
  ctx.edgeMat.color.set(dark ? 0x0b0c0e : 0x15181c);
  ctx.tanMat.color.set(dark ? 0x0b0c0e : 0x15181c);
  const gm = ctx.grid.material as THREE.LineBasicMaterial;
  gm.opacity = dark ? 0.5 : 0.65;
  ctx.grid.visible = p.showGrid;

  // section plane: keep the part where STEP coordinate <= pos; built in local glTF space, then moved to world
  const sec = p.section;
  const planes = sec.enabled ? [ctx.plane] : [];
  if (sec.enabled) {
    const ax = sectionStepAxis(m, sec.axis);
    const [cx, cy, cz] = m.centre;
    const [x0, y0, z0, x1, y1, z1] = m.bbox;
    const pad = 0.6;
    let local: THREE.Plane;
    let pts: [number, number, number][];
    if (ax === 'x') {
      local = new THREE.Plane(new THREE.Vector3(-1, 0, 0), sec.pos - cx);
      const c = sec.pos - cx;
      const zs = [-(y1 - cy) - pad, -(y0 - cy) + pad];
      const ys = [z0 - cz - pad, z1 - cz + pad];
      pts = [[c, ys[0], zs[0]], [c, ys[1], zs[0]], [c, ys[1], zs[1]], [c, ys[0], zs[1]]];
    } else if (ax === 'y') {
      local = new THREE.Plane(new THREE.Vector3(0, 0, 1), sec.pos - cy);
      const c = -(sec.pos - cy);
      const xs = [x0 - cx - pad, x1 - cx + pad];
      const ys = [z0 - cz - pad, z1 - cz + pad];
      pts = [[xs[0], ys[0], c], [xs[1], ys[0], c], [xs[1], ys[1], c], [xs[0], ys[1], c]];
    } else {
      local = new THREE.Plane(new THREE.Vector3(0, -1, 0), sec.pos - cz);
      const c = sec.pos - cz;
      const xs = [x0 - cx - pad, x1 - cx + pad];
      const zs = [-(y1 - cy) - pad, -(y0 - cy) + pad];
      pts = [[xs[0], c, zs[0]], [xs[1], c, zs[0]], [xs[1], c, zs[1]], [xs[0], c, zs[1]]];
    }
    ctx.group.updateMatrixWorld(true);
    ctx.plane.copy(local).applyMatrix4(ctx.group.matrixWorld);
    ctx.planeOutline.geometry.setFromPoints(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  }
  ctx.planeOutline.visible = sec.enabled;
  for (const mat of [...Object.values(ctx.mats), ctx.capMat, ctx.edgeMat, ctx.tanMat]) {
    if ((mat.clippingPlanes?.length ?? 0) !== planes.length) {
      mat.clippingPlanes = planes;
      mat.needsUpdate = true;
    }
  }
  if (ctx.cap) ctx.cap.visible = sec.enabled;
}

function setMode(ctx: Ctx, mode: RenderMode) {
  const p = ctx.props;
  if (ctx.solid) ctx.solid.material = ctx.mats[mode];
  const edgesOn = mode === 'wire' ? true : p.showEdges;
  if (ctx.sharp) ctx.sharp.visible = edgesOn;
  if (ctx.tangent) ctx.tangent.visible = mode === 'wire' ? true : p.showEdges && p.showTangent;
  const dark = p.theme === 'dark';
  if (mode === 'wire') {
    ctx.edgeMat.color.set(dark ? 0xd7dbe0 : 0x1b1f24);
    ctx.tanMat.color.set(0x7d8792);
    ctx.tanMat.opacity = 0.55;
  } else {
    ctx.edgeMat.color.set(dark ? 0x0b0c0e : 0x15181c);
    ctx.tanMat.color.set(dark ? 0x0b0c0e : 0x15181c);
    ctx.tanMat.opacity = 0.25;
  }
}

function draw(ctx: Ctx) {
  const { renderer, scene, camera, size } = ctx;
  const p = ctx.props;
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, size.w, size.h);
  renderer.clear(true, true, true);
  if (p.split) {
    const cut = Math.round(size.w * p.split.pos);
    renderer.setScissorTest(true);
    setMode(ctx, p.split.left);
    renderer.setScissor(0, 0, cut, size.h);
    renderer.render(scene, camera);
    setMode(ctx, p.split.right);
    renderer.setScissor(cut, 0, size.w - cut, size.h);
    renderer.render(scene, camera);
    renderer.setScissorTest(false);
  } else {
    setMode(ctx, p.mode);
    renderer.render(scene, camera);
  }
  // gizmo in the lower-left corner
  const g = 96;
  const dir = new THREE.Vector3().subVectors(camera.position, ctx.controls.target).normalize();
  ctx.gizmoCam.position.copy(dir.multiplyScalar(4));
  ctx.gizmoCam.up.copy(camera.up);
  ctx.gizmoCam.lookAt(0, 0, 0);
  renderer.clearDepth();
  renderer.setScissorTest(true);
  renderer.setScissor(12, 12, g, g);
  renderer.setViewport(12, 12, g, g);
  renderer.render(ctx.gizmoScene, ctx.gizmoCam);
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, size.w, size.h);
}
