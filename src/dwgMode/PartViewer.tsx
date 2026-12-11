/* Three.js viewer for one delivered SolidWorks part (GLB tessellated from its archived STEP, original part coordinates:
   Y-up, millimetres, the part's own origin kept). Metal / wireframe, the six standard views + isometric, the bounding
   box with its three extents and the local origin triad. */
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Theme } from '../lib/types';

export type ViewKey = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom' | 'iso';
export type ShadeMode = 'metal' | 'wire';
export const VIEW_KEYS: { key: ViewKey; cn: string; hint: string }[] = [
  { key: 'front', cn: '前视', hint: '自 +Z 看' },
  { key: 'back', cn: '后视', hint: '自 −Z 看' },
  { key: 'left', cn: '左视', hint: '自 −X 看' },
  { key: 'right', cn: '右视', hint: '自 +X 看' },
  { key: 'top', cn: '上视', hint: '自 +Y 看' },
  { key: 'bottom', cn: '下视', hint: '自 −Y 看' },
  { key: 'iso', cn: '等轴测', hint: '(1,1,1)' },
];
const DIRS: Record<ViewKey, [number, number, number]> = {
  front: [0, 0, 1],
  back: [0, 0, -1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
  top: [0, 1, 0.0008],
  bottom: [0, -1, 0.0008],
  iso: [1, 1, 1],
};

interface Ctx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  root: THREE.Group;
  helpers: THREE.Group;
  metal: THREE.MeshPhysicalMaterial;
  ghost: THREE.MeshBasicMaterial;
  edge: THREE.LineBasicMaterial;
  tan: THREE.LineBasicMaterial;
  anim: { from: THREE.Vector3; to: THREE.Vector3; tf: THREE.Vector3; tt: THREE.Vector3; t0: number; dur: number } | null;
  frame: { c: THREE.Vector3; r: number } | null;
}

function textSprite(text: string, color: string, bg: string, h: number): THREE.Sprite {
  const pad = 14;
  const fs = 44;
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  g.font = `600 ${fs}px "IBM Plex Mono", Consolas, monospace`;
  const w = Math.ceil(g.measureText(text).width) + pad * 2;
  c.width = w;
  c.height = fs + pad * 1.4;
  g.font = `600 ${fs}px "IBM Plex Mono", Consolas, monospace`;
  g.fillStyle = bg;
  const rr = 10;
  g.beginPath();
  g.roundRect(0, 0, c.width, c.height, rr);
  g.fill();
  g.fillStyle = color;
  g.textBaseline = 'middle';
  g.fillText(text, pad, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const m = new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true, toneMapped: false });
  const s = new THREE.Sprite(m);
  s.scale.set((h * c.width) / c.height, h, 1);
  s.renderOrder = 10;
  return s;
}

function disposeTree(o: THREE.Object3D) {
  o.traverse((x) => {
    const m = x as THREE.Mesh;
    m.geometry?.dispose?.();
    const mat = (m as { material?: THREE.Material | THREE.Material[] }).material;
    const mats = Array.isArray(mat) ? mat : mat ? [mat] : [];
    for (const mm of mats) {
      const map = (mm as THREE.SpriteMaterial).map;
      map?.dispose();
      mm.dispose();
    }
  });
}

export function PartViewer({
  url, bbox, theme, mode, view, showBox, showOrigin, label,
}: {
  url: string;
  bbox: [number[], number[]];
  theme: Theme;
  mode: ShadeMode;
  view: { key: ViewKey; nonce: number };
  showBox: boolean;
  showOrigin: boolean;
  label: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const ctx = useRef<Ctx | null>(null);
  const [state, setState] = useState<{ loading: boolean; error: string | null; tris: number }>({ loading: true, error: null, tris: 0 });
  const viewRef = useRef(view);
  viewRef.current = view;

  /* renderer, scene, controls — once */
  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false });
    } catch (e) {
      setState({ loading: false, error: `WebGL 不可用：${e instanceof Error ? e.message : String(e)}`, tris: 0 });
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setClearColor(0x000000, 0);
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    const key = new THREE.DirectionalLight(0xffffff, 1.1);
    key.position.set(2, 3, 2.5);
    scene.add(key, new THREE.AmbientLight(0xffffff, 0.25));
    const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 100000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.12;
    controls.screenSpacePanning = true;
    const root = new THREE.Group();
    const helpers = new THREE.Group();
    scene.add(root, helpers);
    const metal = new THREE.MeshPhysicalMaterial({
      color: 0xc9cfd6, metalness: 0.92, roughness: 0.3, envMapIntensity: 1.1, clearcoat: 0.2, clearcoatRoughness: 0.4,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    });
    const ghost = new THREE.MeshBasicMaterial({ color: 0x8a93a0, transparent: true, opacity: 0.06, depthWrite: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const edge = new THREE.LineBasicMaterial({ color: 0x0f1114, transparent: true, opacity: 0.85, toneMapped: false });
    const tan = new THREE.LineBasicMaterial({ color: 0x0f1114, transparent: true, opacity: 0.22, toneMapped: false });
    const c: Ctx = { renderer, scene, camera, controls, root, helpers, metal, ghost, edge, tan, anim: null, frame: null };
    ctx.current = c;

    const resize = () => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      renderer.setSize(r.width, r.height, false);
      camera.aspect = r.width / r.height;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    let raf = 0;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      const a = c.anim;
      if (a) {
        const k = Math.min(1, (t - a.t0) / a.dur);
        const e = 1 - Math.pow(1 - k, 3);
        camera.position.lerpVectors(a.from, a.to, e);
        controls.target.lerpVectors(a.tf, a.tt, e);
        if (k >= 1) c.anim = null;
      }
      controls.update();
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      disposeTree(root);
      disposeTree(helpers);
      [metal, ghost, edge, tan].forEach((m) => m.dispose());
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      ctx.current = null;
    };
  }, []);

  /* frame a view (animated) */
  const frameView = (k: ViewKey, animate = true) => {
    const c = ctx.current;
    if (!c || !c.frame) return;
    const { c: centre, r } = c.frame;
    const d = new THREE.Vector3(...DIRS[k]).normalize();
    const dist = (r / Math.sin(THREE.MathUtils.degToRad(c.camera.fov / 2))) * (c.camera.aspect < 1 ? 1.25 / c.camera.aspect : 1.18);
    const to = centre.clone().add(d.multiplyScalar(dist));
    c.camera.near = Math.max(0.05, dist / 200);
    c.camera.far = dist * 50;
    c.camera.updateProjectionMatrix();
    if (!animate) {
      c.camera.position.copy(to);
      c.controls.target.copy(centre);
      c.anim = null;
      return;
    }
    c.anim = { from: c.camera.position.clone(), to, tf: c.controls.target.clone(), tt: centre.clone(), t0: performance.now(), dur: 520 };
  };

  /* load the part */
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    let live = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    new GLTFLoader().load(
      url,
      (gltf) => {
        if (!live || !ctx.current) {
          disposeTree(gltf.scene);
          return;
        }
        disposeTree(c.root);
        c.root.clear();
        let tris = 0;
        gltf.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.geometry) return;
          const old = (m as { material?: THREE.Material }).material;
          if (o.name.endsWith('_solid')) {
            m.material = c.metal;
            m.geometry.computeBoundingSphere();
            tris += (m.geometry.index?.count ?? 0) / 3;
          } else if (o.name.endsWith('_edges_tangent')) (m as unknown as THREE.LineSegments).material = c.tan;
          else if (o.name.endsWith('_edges_sharp')) (m as unknown as THREE.LineSegments).material = c.edge;
          old?.dispose();
        });
        c.root.add(gltf.scene);
        const [mn, mx] = bbox;
        const b = new THREE.Box3(new THREE.Vector3(...mn), new THREE.Vector3(...mx));
        const sphere = b.getBoundingSphere(new THREE.Sphere());
        c.frame = { c: sphere.center, r: Math.max(sphere.radius, 1) };
        c.controls.minDistance = sphere.radius * 0.3;
        c.controls.maxDistance = sphere.radius * 30;
        frameView(viewRef.current.key, false);
        setState({ loading: false, error: null, tris: Math.round(tris) });
      },
      undefined,
      (err) => {
        if (live) setState({ loading: false, error: `模型加载失败：${(err as Error)?.message ?? String(err)}`, tris: 0 });
      },
    );
    return () => {
      live = false;
    };
  }, [url]); // eslint-disable-line react-hooks/exhaustive-deps

  /* helpers: bbox + extents + origin + grid (rebuilt on part / theme / toggles) */
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    disposeTree(c.helpers);
    c.helpers.clear();
    const dark = theme === 'dark';
    const [mn, mx] = bbox;
    const min = new THREE.Vector3(...mn);
    const max = new THREE.Vector3(...mx);
    const size = max.clone().sub(min);
    const r = Math.max(size.length() / 2, 1);
    const lab = r * 0.07;
    const amber = dark ? '#f0b72f' : '#9a6700';
    const bg = dark ? 'rgba(16,19,22,0.86)' : 'rgba(255,255,255,0.92)';

    // ground grid at the part's lowest Y
    const span = Math.max(size.x, size.z) * 2.4;
    const grid = new THREE.GridHelper(span, 12, dark ? 0x3a424c : 0xb9c0c8, dark ? 0x232930 : 0xdde1e6);
    grid.position.set((min.x + max.x) / 2, min.y - r * 0.002, (min.z + max.z) / 2);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.7;
    c.helpers.add(grid);

    if (showBox) {
      const box = new THREE.Box3Helper(new THREE.Box3(min, max), new THREE.Color(amber));
      (box.material as THREE.LineBasicMaterial).transparent = true;
      (box.material as THREE.LineBasicMaterial).opacity = 0.9;
      c.helpers.add(box);
      const off = r * 0.08;
      const sx = textSprite(`X ${size.x.toFixed(2)}`, amber, bg, lab);
      sx.position.set((min.x + max.x) / 2, min.y - off, max.z + off);
      const sy = textSprite(`Y ${size.y.toFixed(2)}`, amber, bg, lab);
      sy.position.set(max.x + off, (min.y + max.y) / 2, max.z + off);
      const sz = textSprite(`Z ${size.z.toFixed(2)}`, amber, bg, lab);
      sz.position.set(max.x + off, min.y - off, (min.z + max.z) / 2);
      c.helpers.add(sx, sy, sz);
    }
    if (showOrigin) {
      const L = Math.max(size.x, size.y, size.z) * 0.32;
      const axes = new THREE.AxesHelper(L);
      const am = axes.material as THREE.LineBasicMaterial;
      am.depthTest = false;
      am.transparent = true;
      axes.renderOrder = 9;
      c.helpers.add(axes);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(r * 0.018, 16, 12), new THREE.MeshBasicMaterial({ color: dark ? 0xffffff : 0x121519, depthTest: false, toneMapped: false }));
      dot.renderOrder = 9;
      c.helpers.add(dot);
      const tx = textSprite('X', '#ff6b70', bg, lab * 0.8);
      tx.position.set(L * 1.12, 0, 0);
      const ty = textSprite('Y', '#4cc38a', bg, lab * 0.8);
      ty.position.set(0, L * 1.12, 0);
      const tz = textSprite('Z', '#8db5ff', bg, lab * 0.8);
      tz.position.set(0, 0, L * 1.12);
      const to = textSprite('原点 0,0,0', dark ? '#e6e8eb' : '#121519', bg, lab * 0.7);
      to.position.set(-r * 0.12, -r * 0.08, 0);
      c.helpers.add(tx, ty, tz, to);
    }
  }, [bbox, theme, showBox, showOrigin, url]);

  /* shading */
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    const dark = theme === 'dark';
    const wire = mode === 'wire';
    c.root.traverse((o) => {
      if (o.name.endsWith('_solid')) (o as THREE.Mesh).material = wire ? c.ghost : c.metal;
    });
    c.edge.color.set(wire ? (dark ? 0x8db5ff : 0x1d4ed8) : 0x0f1114);
    c.edge.opacity = wire ? 1 : 0.85;
    c.tan.color.set(wire ? (dark ? 0x8db5ff : 0x1d4ed8) : 0x0f1114);
    c.tan.opacity = wire ? 0.45 : 0.22;
    c.metal.color.set(dark ? 0xc9cfd6 : 0xb7bec7);
  }, [mode, theme, state.loading]);

  /* view requests */
  useEffect(() => {
    frameView(view.key, true);
  }, [view.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="dwg-viewer" aria-label={`${label} 三维模型`}>
      <div ref={host} className="dwg-viewer-gl" />
      {state.loading ? (
        <div className="dwg-viewer-msg">
          <span className="spinner" /> 载入 {label}…
        </div>
      ) : null}
      {state.error ? <div className="dwg-viewer-msg t-bad">{state.error}</div> : null}
      {!state.loading && !state.error ? <div className="dwg-viewer-tris mono">{state.tris.toLocaleString()} 三角面 · 左键旋转 / 右键平移 / 滚轮缩放</div> : null}
    </div>
  );
}
