"""Workflow 02 · live re-solve of a parametric plate sketch (v0.5).

The customer edits nominal dimensions (length, width, hole diameter, hole pitch, corner radius); the server draws a
deliberately distorted hand sketch of that plate (non-uniform scale, shear, rotation, per-vertex jitter), writes it
to DXF under .cache/sketch2d_live/ and solves it with PhotoCAD-Core `bricks.input_sketch_2d` when that package is
importable (read-only import, no bytecode written). Otherwise a local deterministic solver is used: the same plate
is built in closed form from the dimension labels and the horizontal dimension chain is solved by least squares, so
a contradictory chain yields the same residual split and single-label alternatives as Core. Each response states
which engine produced it.
"""
from __future__ import annotations

import hashlib
import math
import os
import sys
import threading
import time
from pathlib import Path
from typing import Any

SCHEMA = "photocad_studio.sketch2d_live/1"
CORE_ROOT = Path(os.environ.get("PHOTOCAD_CORE", r"E:\PhotoCAD-Core"))
DEFAULTS = {"length": 60.0, "width": 40.0, "hole_d": 8.0, "pitch": 30.0, "corner_r": 5.0, "thickness": 3.0}
LIMITS = {"length": (10.0, 400.0), "width": (10.0, 400.0), "hole_d": (1.0, 100.0), "pitch": (0.0, 380.0),
          "corner_r": (0.0, 100.0), "thickness": (0.5, 50.0)}
LABEL_CN = {"length": "总长 L", "width": "总宽 W", "hole_d": "孔径 Ø", "pitch": "孔距 P", "corner_r": "圆角 R",
            "thickness": "板厚 t", "margin_left": "左边距 a", "margin_right": "右边距 b"}
MIN_WALL = 1.0  # mm of material that must remain between a hole and any edge / the other hole
CONFLICT_OFFSET = 5.0  # injected error on the right-margin label


class ParamError(ValueError):
    def __init__(self, field: str, message: str) -> None:
        super().__init__(message)
        self.field = field


def _num(body: dict[str, Any], key: str) -> float:
    v = body.get(key, DEFAULTS.get(key))
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(float(v)):
        raise ParamError(key, f"{LABEL_CN.get(key, key)} 必须是有限数值")
    lo, hi = LIMITS[key]
    v = float(v)
    if not lo <= v <= hi:
        raise ParamError(key, f"{LABEL_CN[key]} = {v:g} 超出允许范围 [{lo:g}, {hi:g}] mm")
    return round(v, 4)


def validate(body: dict[str, Any]) -> dict[str, Any]:
    p = {k: _num(body, k) for k in DEFAULTS}
    L, W, D, P, R = p["length"], p["width"], p["hole_d"], p["pitch"], p["corner_r"]
    if R > min(L, W) / 2 - 0.5:
        raise ParamError("corner_r", f"圆角 R{R:g} 过大：须小于短边的一半减 0.5 mm（≤ {min(L, W) / 2 - 0.5:g}）")
    if P < D + MIN_WALL:
        raise ParamError("pitch", f"孔距 {P:g} 须 ≥ 孔径 + {MIN_WALL:g} mm（{D + MIN_WALL:g}），否则两孔相交")
    a = (L - P) / 2
    if a - D / 2 < MIN_WALL:
        raise ParamError("pitch", f"孔边到端面仅剩 {a - D / 2:.2f} mm（需 ≥ {MIN_WALL:g}）：减小孔距或孔径，或加长板")
    if W / 2 - D / 2 < MIN_WALL:
        raise ParamError("hole_d", f"孔边到侧边仅剩 {W / 2 - D / 2:.2f} mm（需 ≥ {MIN_WALL:g}）：减小孔径或加宽板")
    # a hole must also stay clear of the corner fillet (distance from hole centre to fillet centre)
    if R > 0:
        dx, dy = max(0.0, R - a), max(0.0, R - W / 2)
        if (dx or dy) and math.hypot(dx, dy) + D / 2 > R - MIN_WALL and a < R:
            raise ParamError("corner_r", f"圆角 R{R:g} 侵入孔周：减小圆角或孔径")
    inject = bool(body.get("inject_conflict", False))
    sx = float(body.get("skew", 1.3)) if isinstance(body.get("skew", 1.3), (int, float)) else 1.3
    rot = float(body.get("rot_deg", 3.0)) if isinstance(body.get("rot_deg", 3.0), (int, float)) else 3.0
    if not (0.7 <= sx <= 1.8) or not (-15 <= rot <= 15):
        raise ParamError("skew", "草图畸变超出演示范围（拉伸 0.7–1.8，旋转 ±15°）")
    seed = int(body.get("seed", 7)) if isinstance(body.get("seed", 7), int) and not isinstance(body.get("seed"), bool) else 7
    engine = body.get("engine", "auto")
    if engine not in ("auto", "core", "local"):
        raise ParamError("engine", "engine 只能是 auto / core / local")
    return {"params": p, "margin_left": round(a, 4), "margin_right": round(a, 4), "inject_conflict": inject,
            "distortion": {"sx": round(sx, 3), "sy": 1.0, "shear": 0.05, "rot_deg": round(rot, 2), "jitter": 0.006, "seed": seed},
            "engine": engine}


# ------------------------------------------------------------------------------------------------- engines
class CoreLoader:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.mods: tuple[Any, Any] | None = None
        self.error: str | None = None
        self.import_ms: float | None = None

    def get(self) -> tuple[Any, Any] | None:
        with self.lock:
            if self.mods is not None or self.error is not None:
                return self.mods
            if not (CORE_ROOT / "bricks" / "input_sketch_2d" / "pipeline.py").is_file():
                self.error = f"PhotoCAD-Core not found at {CORE_ROOT}"
                return None
            t0 = time.perf_counter()
            prev = sys.dont_write_bytecode
            sys.dont_write_bytecode = True  # Core is read-only: never drop __pycache__ into it
            added = str(CORE_ROOT) not in sys.path
            if added:
                sys.path.append(str(CORE_ROOT))
            try:
                from bricks.input_sketch_2d import synthetic as S  # type: ignore[import-not-found]
                from bricks.input_sketch_2d.pipeline import solve_drawing  # type: ignore[import-not-found]

                self.mods = (S, solve_drawing)
            except Exception as exc:  # any import-time failure means: fall back, and say why
                self.error = f"{type(exc).__name__}: {exc}"
            finally:
                sys.dont_write_bytecode = prev
            self.import_ms = round((time.perf_counter() - t0) * 1000, 1)
            return self.mods

    def status(self) -> dict[str, Any]:
        return {"root": str(CORE_ROOT), "loaded": self.mods is not None, "error": self.error, "import_ms": self.import_ms}


def _plate_part(S: Any, v: dict[str, Any]) -> Any:
    p = v["params"]
    L, W, D, P, R = p["length"], p["width"], p["hole_d"], p["pitch"], p["corner_r"]
    a = v["margin_left"]
    holes = [((a, W / 2), D / 2), ((a + P, W / 2), D / 2)]
    cl = [((-6.0, W / 2), (L + 6, W / 2)), ((L / 2, -6.0), (L / 2, W + 6))]
    if R > 0:
        loop = S._rect_fillet_loop(L, W, R)
    else:
        loop = S._poly_loop([(0.0, 0.0), (L, 0.0), (L, W), (0.0, W)])
    if v["inject_conflict"]:
        b_label = a + CONFLICT_OFFSET
        dims = [S.DimSpec("h", f"{L:g}", (0.0, 0.0 if R == 0 else R), (L, 0.0 if R == 0 else R), -16.0),
                S.DimSpec("h", f"{a:g}", (0.0, 0.0 if R == 0 else R), (a, W / 2), -8.0),
                S.DimSpec("h", f"{P:g}", (a, W / 2), (a + P, W / 2), -8.0),
                S.DimSpec("h", f"{b_label:g}", (a + P, W / 2), (L, 0.0 if R == 0 else R), -8.0),
                S.DimSpec("v", f"{W:g}", (0.0 if R == 0 else R, 0.0), (0.0 if R == 0 else R, W), -10.0),
                S.DimSpec("diameter", f"2-Ø{D:g}", (a, W / 2), (D / 2, 0.0), text_at=(a + D / 2 + 3, W / 2 + D / 2 + 6))]
    else:
        dims = [S.DimSpec("h", f"{L:g}", (0.0, R), (L, R), -10.0),
                S.DimSpec("v", f"{W:g}", (R, 0.0), (R, W), -10.0),
                S.DimSpec("h", f"{P:g}", (a, W / 2), (a + P, W / 2), W + 10),
                S.DimSpec("diameter", f"2-Ø{D:g}", (a, W / 2), (D / 2, 0.0), text_at=(a + D / 2 + 3, W / 2 + D / 2 + 6))]
    if R > 0:
        dims.append(S.DimSpec("radius", f"4-R{R:g}", (L - R, W - R), (R, 45.0), text_at=(L + 6, W + 7)))
    return S.TruthPart(name="plate_live", title=f"Plate {L:g}x{W:g}", loops=[loop], holes=holes, centerlines=cl,
                       dims=dims, thickness=p["thickness"], texts=[(f"t={p['thickness']:g}", (L + 5, -3.0))])


def _drawn_json(ds: Any) -> dict[str, Any]:
    def pt(p):
        return [round(float(p[0]), 4), round(float(p[1]), 4)]

    out = {"lines": [[pt(a), pt(b)] for a, b in ds.lines],
           "arcs": [{"center": pt(c), "radius": round(float(r), 4), "start_deg": round(float(s), 3), "end_deg": round(float(e), 3)} for c, r, s, e in ds.arcs],
           "circles": [{"center": pt(c), "radius": round(float(r), 4)} for c, r in ds.circles],
           "centerlines": [[pt(a), pt(b)] for a, b in ds.centerlines],
           "dim_lines": [[pt(a), pt(b)] for a, b in ds.dim_lines],
           "arrows": [[pt(t), pt(d)] for t, d in ds.arrows],
           "texts": [{"text": t, "at": pt(c), "height": round(float(h), 3), "rot": round(float(r), 3)} for t, c, h, r in ds.texts]}
    out["extent"] = _extent(out)
    return out


def _extent(g: dict[str, Any]) -> list[float]:
    xs: list[float] = []
    ys: list[float] = []
    for a, b in g.get("lines", []) + g.get("dim_lines", []) + g.get("centerlines", []):
        xs += [a[0], b[0]]
        ys += [a[1], b[1]]
    for c in g.get("circles", []) + g.get("arcs", []):
        xs += [c["center"][0] - c["radius"], c["center"][0] + c["radius"]]
        ys += [c["center"][1] - c["radius"], c["center"][1] + c["radius"]]
    for t in g.get("texts", []):
        xs.append(t["at"][0])
        ys.append(t["at"][1])
    return [round(min(xs), 4), round(min(ys), 4), round(max(xs), 4), round(max(ys), 4)] if xs else [0, 0, 1, 1]


def _arc_extent(arcs: list[dict[str, Any]]) -> list[tuple[float, float]]:
    pts = []
    for a in arcs:
        s, e = a["start_deg"], a["end_deg"]
        if e < s:
            e += 360.0
        angs = [s, e] + [k * 90.0 for k in range(-4, 9) if s < k * 90.0 < e]
        for t in angs:
            pts.append((a["center"][0] + a["radius"] * math.cos(math.radians(t)), a["center"][1] + a["radius"] * math.sin(math.radians(t))))
    return pts


def _measure(after: dict[str, Any]) -> dict[str, float | None]:
    pts = [tuple(p) for ln in after["lines"] for p in ln] + _arc_extent(after["arcs"])
    if not pts:
        return {}
    x0, y0 = min(p[0] for p in pts), min(p[1] for p in pts)
    x1, y1 = max(p[0] for p in pts), max(p[1] for p in pts)
    circ = sorted(after["circles"], key=lambda c: c["center"][0])
    m: dict[str, float | None] = {"length": x1 - x0, "width": y1 - y0}
    m["hole_d"] = (sum(c["radius"] for c in circ) / len(circ) * 2) if circ else None
    m["pitch"] = math.dist(circ[0]["center"], circ[-1]["center"]) if len(circ) >= 2 else None
    m["corner_r"] = (sum(a["radius"] for a in after["arcs"]) / len(after["arcs"])) if after["arcs"] else 0.0
    m["margin_left"] = (circ[0]["center"][0] - x0) if circ else None
    m["margin_right"] = (x1 - circ[-1]["center"][0]) if circ else None
    return m


def _normalise_after(g: dict[str, Any]) -> dict[str, Any]:
    """Solved geometry shifted so the outline's lower-left corner is the origin (pure translation)."""
    lines = [[ln["p1"], ln["p2"]] for ln in g["lines"].values() if not ln.get("construction")]
    arcs = [{"center": a["center"], "radius": a["radius"], "start_deg": a["start_deg"], "end_deg": a["end_deg"]} for a in g["arcs"].values()]
    circles = [{"center": c["center"], "radius": c["radius"]} for c in g["circles"].values()]
    pts = [tuple(p) for ln in lines for p in ln] + _arc_extent(arcs)
    ox, oy = (min(p[0] for p in pts), min(p[1] for p in pts)) if pts else (0.0, 0.0)

    def sh(p):
        return [round(p[0] - ox, 6), round(p[1] - oy, 6)]

    out = {"lines": [[sh(a), sh(b)] for a, b in lines],
           "arcs": [{**a, "center": sh(a["center"]), "radius": round(a["radius"], 6)} for a in arcs],
           "circles": [{**c, "center": sh(c["center"]), "radius": round(c["radius"], 6)} for c in circles],
           "origin_shift": [round(ox, 6), round(oy, 6)]}
    out["extent"] = _extent(out)
    return out


def _local_plate(v: dict[str, Any], *, length_override: float | None = None, margin_left: float | None = None,
                 pitch: float | None = None) -> dict[str, Any]:
    p = v["params"]
    L = p["length"] if length_override is None else length_override
    W, D, R = p["width"], p["hole_d"], p["corner_r"]
    a = v["margin_left"] if margin_left is None else margin_left
    P = p["pitch"] if pitch is None else pitch
    lines: list[list[list[float]]] = []
    arcs: list[dict[str, Any]] = []
    if R > 0:
        lines = [[[R, 0], [L - R, 0]], [[L, R], [L, W - R]], [[L - R, W], [R, W]], [[0, W - R], [0, R]]]
        arcs = [{"center": [L - R, R], "radius": R, "start_deg": 270.0, "end_deg": 360.0},
                {"center": [L - R, W - R], "radius": R, "start_deg": 0.0, "end_deg": 90.0},
                {"center": [R, W - R], "radius": R, "start_deg": 90.0, "end_deg": 180.0},
                {"center": [R, R], "radius": R, "start_deg": 180.0, "end_deg": 270.0}]
    else:
        lines = [[[0, 0], [L, 0]], [[L, 0], [L, W]], [[L, W], [0, W]], [[0, W], [0, 0]]]
    circles = [{"center": [a, W / 2], "radius": D / 2}, {"center": [a + P, W / 2], "radius": D / 2}]
    out = {"lines": [[[round(x, 6) for x in q] for q in ln] for ln in lines],
           "arcs": [{**c, "center": [round(x, 6) for x in c["center"]], "radius": round(c["radius"], 6)} for c in arcs],
           "circles": [{"center": [round(x, 6) for x in c["center"]], "radius": round(c["radius"], 6)} for c in circles],
           "origin_shift": [0.0, 0.0]}
    out["extent"] = _extent(out)
    return out


def _lcg(seed: int):
    state = (seed * 2654435761 + 1) & 0xFFFFFFFF

    def nxt() -> float:  # deterministic, uniform in [-1, 1)
        nonlocal state
        state = (1664525 * state + 1013904223) & 0xFFFFFFFF
        return state / 2 ** 31 - 1.0

    return nxt


def _local_before(v: dict[str, Any], after: dict[str, Any]) -> dict[str, Any]:
    """The 'hand sketch': the closed-form plate pushed through the same affine distortion and a seeded jitter."""
    d = v["distortion"]
    L, W = v["params"]["length"], v["params"]["width"]
    size = max(L, W)
    th = math.radians(d["rot_deg"])
    rnd = _lcg(d["seed"])

    def m(p, jit=False):
        x, y = p[0] * d["sx"] + d["shear"] * p[1], p[1] * d["sy"]
        x, y = x * math.cos(th) - y * math.sin(th), x * math.sin(th) + y * math.cos(th)
        if jit:
            x += rnd() * d["jitter"] * size
            y += rnd() * d["jitter"] * size
        return [round(x, 4), round(y, 4)]

    lines = [[m(a, True), m(b, True)] for a, b in after["lines"]]
    arcs = [{"center": m(c["center"]), "radius": round(c["radius"] * (d["sx"] + 1) / 2, 4),
             "start_deg": c["start_deg"] + d["rot_deg"], "end_deg": c["end_deg"] + d["rot_deg"]} for c in after["arcs"]]
    circles = [{"center": m(c["center"], True), "radius": round(c["radius"] * (d["sx"] + 1) / 2, 4)} for c in after["circles"]]
    cl = [[m([-6.0, W / 2]), m([L + 6, W / 2])], [m([L / 2, -6.0]), m([L / 2, W + 6])]]
    texts, dim_lines = [], []
    for label, a, b, off in _local_dims(v):
        p0, p1 = m([a, off]), m([b, off])
        dim_lines.append([p0, p1])
        texts.append({"text": label, "at": m([(a + b) / 2, off + 2.5]), "height": 2.5, "rot": d["rot_deg"]})
    out = {"lines": lines, "arcs": arcs, "circles": circles, "centerlines": cl, "dim_lines": dim_lines, "arrows": [], "texts": texts}
    out["extent"] = _extent(out)
    return out


def _local_dims(v: dict[str, Any]) -> list[tuple[str, float, float, float]]:
    p = v["params"]
    L, P, a = p["length"], p["pitch"], v["margin_left"]
    if v["inject_conflict"]:
        return [(f"{L:g}", 0, L, -16.0), (f"{a:g}", 0, a, -8.0), (f"{P:g}", a, a + P, -8.0), (f"{a + CONFLICT_OFFSET:g}", a + P, L, -8.0)]
    return [(f"{L:g}", 0, L, -10.0), (f"{P:g}", a, a + P, p["width"] + 10)]


def _chain_least_squares(L: float, a: float, P: float, b: float, drawn: dict[str, float]) -> dict[str, Any]:
    """x1 = a, x2 - x1 = P, x3 - x2 = b, x3 = L with x0 = 0: four labels, three unknowns.

    The least-squares solution spreads the mismatch e = a + P + b - L equally (each residual e / 4). Dropping any one
    label leaves an exactly determined chain whose implied value for that label is L - (sum of the others)."""
    e = a + P + b - L
    labels = [("k_margin_left", "左边距", a, L - P - b), ("k_total", "总长", L, a + P + b), ("k_pitch", "孔距", P, L - a - b),
              ("k_margin_right", "右边距", b, L - a - P)]
    alts = []
    for cid, name, target, implied in labels:
        dv = drawn[cid]
        alts.append({"drop_constraint": cid, "label": f"{target:g}", "name": name, "target_value": round(target, 6),
                     "implied_value": round(implied, 6), "relative_change": round(abs(implied - target) / target, 6) if target else None,
                     "drawn_value": round(dv, 6), "sketch_disagreement": round(abs(implied - dv) / dv, 6) if dv else None})
    # the sketch is drawn to scale: the label whose implied value agrees best with the drawn geometry is the likeliest typo
    alts.sort(key=lambda x: (x["sketch_disagreement"] is None, x["sketch_disagreement"] or 0.0))
    return {"mismatch": round(e, 6), "residual_each": round(abs(e) / 4, 6), "alternatives": alts,
            "x": [0.0, round(a - e / 4, 6), round(a + P - e / 2, 6), round(L + e / 4, 6)]}


# ------------------------------------------------------------------------------------------------- solve
class LiveSolver:
    def __init__(self, cache_dir: Path) -> None:
        self.cache_dir = cache_dir
        self.core = CoreLoader()
        self.lock = threading.Lock()

    def status(self) -> dict[str, Any]:
        return {"core": self.core.status(), "cache_dir": str(self.cache_dir), "defaults": DEFAULTS, "limits": LIMITS}

    def solve(self, body: dict[str, Any]) -> dict[str, Any]:
        t0 = time.perf_counter()
        v = validate(body)
        mods = None if v["engine"] == "local" else self.core.get()
        if v["engine"] == "core" and mods is None:
            raise ParamError("engine", f"PhotoCAD-Core 不可导入：{self.core.error}")
        res = self._solve_core(v, mods) if mods is not None else self._solve_local(v)
        p = v["params"]
        meas = _measure(res["after"])
        nominal = {**p, "margin_left": v["margin_left"], "margin_right": v["margin_right"]}
        labelled = dict(nominal)
        if v["inject_conflict"]:
            labelled["margin_right"] = round(v["margin_right"] + CONFLICT_OFFSET, 4)
        rows = []
        for k in ("length", "width", "hole_d", "pitch", "corner_r", "margin_left", "margin_right"):
            sv = meas.get(k)
            rows.append({"key": k, "label": LABEL_CN[k], "nominal": nominal[k], "labelled": labelled[k],
                         "solved": None if sv is None else round(sv, 4),
                         "delta": None if sv is None else round(sv - labelled[k], 6), "unit": "mm"})
        rows.append({"key": "thickness", "label": LABEL_CN["thickness"], "nominal": p["thickness"], "labelled": p["thickness"],
                     "solved": p["thickness"], "delta": 0.0, "unit": "mm", "note": "厚度来自 t= 注记，不参与平面求解"})
        res.update(schema=SCHEMA, params=p, margin_left=v["margin_left"], inject_conflict=v["inject_conflict"],
                   distortion=v["distortion"], table=rows, measured={k: (None if x is None else round(x, 6)) for k, x in meas.items()},
                   total_ms=round((time.perf_counter() - t0) * 1000, 1),
                   key=hashlib.sha256(repr(sorted({**p, **v["distortion"], "c": v["inject_conflict"]}.items())).encode()).hexdigest()[:12])
        return res

    def _solve_core(self, v: dict[str, Any], mods: tuple[Any, Any]) -> dict[str, Any]:
        S, solve_drawing = mods
        part = _plate_part(S, v)
        d = v["distortion"]
        ds = S.distort(part, S.Distortion(sx=d["sx"], sy=d["sy"], shear=d["shear"], rot_deg=d["rot_deg"], jitter=d["jitter"], seed=d["seed"]))
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        key = hashlib.sha256(repr((sorted(v["params"].items()), sorted(d.items()), v["inject_conflict"])).encode()).hexdigest()[:16]
        dxf = self.cache_dir / f"plate_{key}.dxf"
        with self.lock:
            S.write_dxf(ds, dxf)
            t1 = time.perf_counter()
            sol = solve_drawing(str(dxf))
            solve_ms = round((time.perf_counter() - t1) * 1000, 1)
        mv = sol.view("main")
        r = mv.result
        after = _normalise_after(r.geometry())
        truth = None
        if not v["inject_conflict"] and r.status != "conflict":
            try:
                truth = {k: float(x) for k, x in S.compare_to_truth(mv, part).items()}
            except Exception as exc:  # the comparison is diagnostic only
                truth = {"error": f"{type(exc).__name__}: {exc}"}
        conflicts = [c.to_dict() for c in sol.conflicts]
        return {"engine": {"name": "photocad_core", "label": "PhotoCAD-Core · bricks.input_sketch_2d", "module": "bricks.input_sketch_2d.pipeline.solve_drawing",
                           "root": str(CORE_ROOT), "import_ms": self.core.import_ms, "read_only": True},
                "status": "conflict" if (r.status == "conflict" or conflicts) else "solved", "core_status": sol.status, "view_status": r.status,
                "residual": float(r.max_residual), "dof_initial": int(r.dof_initial), "dof_final": int(r.dof_final),
                "truth_error": truth, "conflicts": conflicts,
                "constraints": [{"kind": c.kind, "value": c.value, "origin": c.origin} for c in r.sketch.constraints if c.value is not None],
                "before": _drawn_json(ds), "after": after, "solve_ms": solve_ms,
                "dxf": {"path": str(dxf), "bytes": dxf.stat().st_size, "name": dxf.name}}

    def _solve_local(self, v: dict[str, Any]) -> dict[str, Any]:
        t1 = time.perf_counter()
        p = v["params"]
        a = v["margin_left"]
        conflicts = []
        if v["inject_conflict"]:
            drawn = {"k_margin_left": a, "k_total": p["length"], "k_pitch": p["pitch"], "k_margin_right": p["length"] - a - p["pitch"]}
            ls = _chain_least_squares(p["length"], a, p["pitch"], a + CONFLICT_OFFSET, drawn)
            x = ls["x"]
            after = _local_plate(v, length_override=x[3], margin_left=x[1], pitch=x[2] - x[1])
            best = ls["alternatives"][0]
            conflicts.append({"conflict_id": "X01", "kind": "numeric_overconstraint",
                              "constraint_ids": [a_["drop_constraint"] for a_ in ls["alternatives"]],
                              "max_residual": ls["residual_each"],
                              "explanation": (f"4 个水平尺寸无法同时成立（{p['length']:g} ≠ {a:g} + {p['pitch']:g} + {a + CONFLICT_OFFSET:g}，"
                                              f"差 {ls['mismatch']:g} mm）；最小二乘残差每项 {ls['residual_each']:g}。建议：把 {best['name']} {best['label']} "
                                              f"视为笔误，其余标注推出 {best['implied_value']:g} mm。需客户确认。"),
                              "alternatives": [{"alt_id": f"X01.{i + 1}", **alt, "unit": "mm", "residual_after": 0.0,
                                                "statement": f"treat label {alt['label']} ({alt['name']}) as wrong: the other labels imply {alt['implied_value']:g} mm"}
                                               for i, alt in enumerate(ls["alternatives"])]})
            residual = ls["residual_each"]
        else:
            after = _local_plate(v)
            residual = 0.0
        before = _local_before(v, _local_plate(v))
        return {"engine": {"name": "local_deterministic", "label": "本地确定性求解器（闭式构造 + 尺寸链最小二乘）",
                           "module": "backend.sketch_live", "reason": self.core.error or "engine=local requested", "read_only": True},
                "status": "conflict" if conflicts else "solved", "core_status": None, "view_status": None,
                "residual": residual, "dof_initial": 0, "dof_final": 0, "truth_error": None, "conflicts": conflicts,
                "constraints": [{"kind": "distance_x", "value": float(lbl), "origin": "annotation"} for lbl, *_ in _local_dims(v)],
                "before": before, "after": after, "solve_ms": round((time.perf_counter() - t1) * 1000, 2), "dxf": None}
