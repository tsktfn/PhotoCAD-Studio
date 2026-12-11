"""Offline, CPU-only: build the DWG → SolidWorks demo pack (Pack 1 live delivery + 3-pack audit) for the Studio.

Reads (never writes) the archived live-run and audit outputs, and writes only under
public/demo/dwg_pack1/:

  qa/<part>_overlay.png, qa/<part>_multiview.png    byte-identical copies of the 18 QA renders
  models/<part>.glb + models/meta.json               OCP BRepMesh tessellation of the 9 delivered STEP files
  data/live_run.json                                 photocad.live_first_pack/1, internal paths reduced to file names
  data/closed_loop.json                              Track A / Track B closed-loop scores + detected orange ASM boxes
  data/audit_dashboard.json                          3-pack audit totals (no customer names, no paths)
  data/audit_packs.json                              per pack: findings, AssumptionLedger entries, ledger hashes
  data/manifest.json                                 provenance: sha256 of every source file and every output

Customer-facing text is generalised ("通用工业总成 Demo · Pack N" + drawing number); the script refuses to
finish if any output still carries an absolute path or a blocked term.

    <python with OCP + numpy + Pillow> -B -I tools/prepare_dwg_pack1.py [--source <live dir>] [--audit <audit dir>]

Axes: the STEP files come from SolidWorks (Y up, millimetres), which is already glTF's convention, so the GLB keeps
the part's own coordinates (no recentring): the viewer can show the part's local origin next to its bounding box.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

STUDIO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(STUDIO / "tools"))
from convert_step_to_glb import extract_edges, tessellate, write_glb  # noqa: E402

OUT = STUDIO / "public" / "demo" / "dwg_pack1"
DEF_LIVE = Path(r"E:\DWG-2D-3D-cache\photocad_phase2_kangfeng\sprint2_5_live\tlj300-01-01")
DEF_AUDIT = Path(r"E:\DWG-2D-3D-cache\photocad_phase2_kangfeng\kangfeng_3packs_audit")
PACKS = [  # dashboard order; Pack 1 is the one delivered live in SolidWorks
    ("tlj300-01-01", "tlj300-01-01_copper_scraper", "TLJ300-01-01"),
    ("tlj300-01-03", "tlj300-01-03_compaction_roller", "TLJ300-01-03"),
    ("tfx18c-00", "tfx18c-00_payoff_reel", "TFX18C-00"),
]
URL = "/demo/dwg_pack1"
# overlay panels appear in this order (filtered by the part's reference views)
PANEL_ORDER = ("front", "top", "left")
BLOCKED = ("kangfeng", "康丰", "DWG-2D-3D", "PhotoCAD-Core", "photocad_phase2")
ABS_PATH = re.compile(r"[A-Za-z]:[\\/]")


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def sha256_file(p: Path) -> str:
    return sha256_bytes(p.read_bytes())


def canonical_bytes(obj: Any) -> bytes:
    """contracts._base.canonical_bytes: sorted keys, compact separators, UTF-8, no NaN."""
    return json.dumps(obj, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")


def read_json(p: Path) -> Any:
    return json.loads(p.read_text(encoding="utf-8"))


def base(p: Any) -> Any:
    """Absolute Windows path -> file name."""
    if isinstance(p, str) and ABS_PATH.match(p):
        return re.split(r"[\\/]", p)[-1]
    return p


def write_json(p: Path, obj: Any) -> dict[str, Any]:
    p.parent.mkdir(parents=True, exist_ok=True)
    data = (json.dumps(obj, ensure_ascii=False, indent=1) + "\n").encode("utf-8")
    p.write_bytes(data)
    return {"path": f"{URL}/{p.relative_to(OUT).as_posix()}", "bytes": len(data), "sha256": sha256_bytes(data)}


# ---------------------------------------------------------------------------------------------------------------
# STEP -> GLB

def step_to_glb(step: Path, glb: Path, deflection: float, angular: float) -> dict[str, Any]:
    from OCP.BRepBndLib import BRepBndLib
    from OCP.BRepGProp import BRepGProp
    from OCP.Bnd import Bnd_Box
    from OCP.GProp import GProp_GProps
    from OCP.IFSelect import IFSelect_RetDone
    from OCP.STEPControl import STEPControl_Reader
    from OCP.TopAbs import TopAbs_SOLID
    from OCP.TopExp import TopExp_Explorer

    rd = STEPControl_Reader()
    if rd.ReadFile(str(step)) != IFSelect_RetDone:
        raise SystemExit(f"cannot read {step.name}")
    rd.TransferRoots()
    shape = rd.OneShape()
    n_solids = 0
    ex = TopExp_Explorer(shape, TopAbs_SOLID)
    while ex.More():
        n_solids += 1
        ex.Next()
    vp, sp = GProp_GProps(), GProp_GProps()
    BRepGProp.VolumeProperties_s(shape, vp)
    BRepGProp.SurfaceProperties_s(shape, sp)
    bb = Bnd_Box()
    BRepBndLib.AddOptimal_s(shape, bb, False, False)
    xmin, ymin, zmin, xmax, ymax, zmax = bb.Get()

    P, N, I, _F, faces = tessellate(shape, deflection, angular)
    S, T = extract_edges(shape, faces)
    # SolidWorks STEP is Y-up like glTF: keep coordinates as they are (local origin preserved)
    part = step.stem
    write_glb(glb, P, N, I.reshape(-1, 3), S, T, prefix="part", scene_name=part, root_name=part)
    data = glb.read_bytes()
    return {
        "part_id": part,
        "glb": {"path": f"{URL}/models/{glb.name}", "bytes": len(data), "sha256": sha256_bytes(data)},
        "source_step": {"file": step.name, "bytes": step.stat().st_size, "sha256": sha256_file(step)},
        "solids": n_solids, "brep_faces": len(faces), "triangles": int(I.size // 3), "vertices": int(len(P)),
        "edge_segments_sharp": int(len(S) // 2), "edge_segments_tangent": int(len(T) // 2),
        "bbox_mm": [[round(xmin, 4), round(ymin, 4), round(zmin, 4)], [round(xmax, 4), round(ymax, 4), round(zmax, 4)]],
        "size_mm": [round(xmax - xmin, 3), round(ymax - ymin, 3), round(zmax - zmin, 3)],
        "volume_mm3": round(vp.Mass(), 2), "surface_area_mm2": round(sp.Mass(), 2),
        "axes": "SolidWorks / STEP frame, Y up, mm (identical to glTF axes; not recentred)",
    }


# ---------------------------------------------------------------------------------------------------------------
# Orange "explained ASM" boxes on the overlay QA render

def _label(mask: np.ndarray) -> tuple[np.ndarray, int]:
    try:
        from scipy import ndimage  # type: ignore

        lab, n = ndimage.label(mask)
        return lab, int(n)
    except ImportError:  # small union-find fallback
        h, w = mask.shape
        lab = np.zeros((h, w), dtype=np.int32)
        n = 0
        for y0, x0 in zip(*np.nonzero(mask)):
            if lab[y0, x0]:
                continue
            n += 1
            stack = [(y0, x0)]
            lab[y0, x0] = n
            while stack:
                y, x = stack.pop()
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    yy, xx = y + dy, x + dx
                    if 0 <= yy < h and 0 <= xx < w and mask[yy, xx] and not lab[yy, xx]:
                        lab[yy, xx] = n
                        stack.append((yy, xx))
        return lab, n


def _dilate(mask: np.ndarray, r: int) -> np.ndarray:
    out = mask.copy()
    for _ in range(r):
        m = out.copy()
        m[1:, :] |= out[:-1, :]
        m[:-1, :] |= out[1:, :]
        m[:, 1:] |= out[:, :-1]
        m[:, :-1] |= out[:, 1:]
        out = m
    return out


def orange_boxes(png: Path, views: list[str], view_cites: dict[str, list[str]]) -> dict[str, Any]:
    from PIL import Image

    im = np.asarray(Image.open(png).convert("RGB")).astype(np.int16)
    H, W = im.shape[:2]
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    # hue window of the orange ink (~28 deg); red HLR ink blended into the white paper stays below 10 deg
    span = np.maximum(r - b, 1)
    hue = 60.0 * (g - b) / span
    orange = (r > 190) & (r >= g) & (g >= b) & (span > 150) & (hue > 16) & (hue < 42)
    # panel bodies: below the per-panel header strip, above the bottom margin
    body = np.zeros_like(orange)
    body[142:H - 14, :] = True
    mask = orange & body
    lab, n = _label(_dilate(mask, 12))
    order = [v for v in PANEL_ORDER if v in views] + [v for v in views if v not in PANEL_ORDER]
    n_pan = max(1, len(order))
    boxes = []
    for k in range(1, n + 1):
        ys, xs = np.nonzero((lab == k) & mask)
        if len(xs) < 60:  # stray anti-aliased pixels
            continue
        x0, x1, y0, y1 = int(xs.min()), int(xs.max()), int(ys.min()), int(ys.max())
        cx = (x0 + x1) / 2
        view = order[min(n_pan - 1, int(cx / (W / n_pan)))]
        cites = view_cites.get(view, [])
        boxes.append({
            "x": x0 - 3, "y": y0 - 3, "w": x1 - x0 + 7, "h": y1 - y0 + 7, "view": view,
            "assumption_ids": cites, "orange_px": int(len(xs)),
        })
    boxes.sort(key=lambda bx: (order.index(bx["view"]) if bx["view"] in order else 9, bx["y"] // 40, bx["x"]))
    return {"image_w": W, "image_h": H, "panel_order": order, "boxes": boxes,
            "method": "RGB threshold on the 'Explained ASM (Orange)' ink, 12 px dilation, connected components; "
                      "panel -> view by the renderer's fixed order front, top, left"}


# ---------------------------------------------------------------------------------------------------------------
# Sanitised documents

def sanitize_live(live: dict[str, Any]) -> dict[str, Any]:
    out = {k: live[k] for k in ("schema", "schema_version", "pack_id", "fresh_compile", "target_year", "started_at",
                                 "finished_at", "duration_s", "input_brick", "cad_revision", "summary")}
    parts = []
    for p in live["parts"]:
        d = p.get("delivery") or {}
        parts.append({
            "part_id": p["part_id"], "ok": p["ok"], "build_ok": p["build_ok"], "seconds": p["seconds"],
            "base_sketch_plane": p["base_sketch_plane"], "bbox_mm": p["bbox_mm"],
            "sketch_statuses": p["sketch_statuses"], "warnings": [base(w) for w in p["warnings"]],
            "files": {"sldprt": base(p["sldprt"]), "step": base(p["step"]), "dxf": base(p.get("dxf"))},
            "delivery": {"file": base(d.get("output_path")), "version_code": d.get("version_code"),
                         "file_format_head": d.get("file_format_head"), "errors": d.get("errors"), "warnings": d.get("warnings")},
        })
    out["parts"] = parts
    a = live["assembly"]
    ad = a.get("delivery") or {}
    out["assembly"] = {
        **{k: a[k] for k in ("assembly_id", "ok", "pose_mode", "pose_note_zh", "pose_note_en", "layout", "mate_count",
                             "component_count", "build_ok", "max_drift_m", "explode_step_count", "warnings",
                             "interference_count", "interferences", "exploded_views")},
        "file": base(a["sldasm"]),
        "delivery": {"file": base(ad.get("output_path")), **{k: ad.get(k) for k in (
            "version_code", "file_format_head", "redirected_reference_count", "modified_reference_count", "errors", "warnings")}},
    }
    out["drawings"] = [{
        **{k: dw[k] for k in ("drawing_id", "ok", "views", "dimensions", "bom_rows", "balloons", "compliance_passed", "seconds")},
        "file": base(dw["slddrw"]),
        "delivery": {"file": base((dw.get("delivery") or {}).get("output_path")), **{k: (dw.get("delivery") or {}).get(k) for k in (
            "version_code", "file_format_head", "redirected_reference_count", "errors", "warnings")}},
    } for dw in live["drawings"]]
    out["reopen"] = [{"file": base(r["path"]), "ok": r["ok"], "errors": r["errors"], "warnings": r["warnings"]} for r in live["reopen"]]
    return out


def sanitize_closed_loop(cl: list[dict[str, Any]], live_dir: Path) -> list[dict[str, Any]]:
    out = []
    for c in cl:
        c = json.loads(json.dumps(c))
        tb = c["track_b"]
        for k in ("overlay_png", "multiview_png"):
            tb[k] = f"{URL}/qa/{base(tb[k])}"
        view_cites = {v: d.get("cited_assumption_ids", []) for v, d in tb.get("view_details", {}).items()}
        ov = live_dir / "qa_visuals" / f"{c['part_id']}_overlay.png"
        c["overlay_annotations"] = orange_boxes(ov, c["reference_views"], view_cites)
        out.append(c)
    return out


def pack_label(i: int) -> str:
    return f"通用工业总成 Demo · Pack {i + 1}"


def sanitize_dashboard(d: dict[str, Any]) -> dict[str, Any]:
    idx = {pid: i for i, (pid, _, _) in enumerate(PACKS)}
    packs = []
    for p in d["packs"]:
        i = idx[p["pack_id"]]
        crc = p.get("crc_audit") or {}
        act, sup = crc.get("active") or {}, crc.get("superseded")
        packs.append({
            "pack_id": p["pack_id"], "pack_no": i + 1, "label_zh": pack_label(i), "drawing_no": PACKS[i][2],
            "live_delivered": i == 0,
            **{k: p[k] for k in ("drawing_count", "expected_dxf_count", "dimension_entry_count", "dimension_ledger_head_hash",
                                 "finding_count", "assumption_count", "assumption_counts_by_risk", "assumption_counts_by_status",
                                 "high_risk_assumption_count", "counts_by_class", "counts_by_severity", "passed_strict",
                                 "assumption_ledger_head_hash", "proxy_class_counts", "crc_anomaly_count", "elapsed_s")},
            "crc": {
                "active": {k: act.get(k) for k in ("total", "passed", "failed")},
                "active_files": [{k: f[k] for k in ("file", "version", "ok", "warnings")} for f in act.get("files", [])],
                "superseded": None if not sup else {k: sup.get(k) for k in ("total", "passed", "failed")},
                "superseded_files": [] if not sup else [{k: f[k] for k in ("file", "version", "ok", "warnings")} for f in sup.get("files", [])],
            },
            "crc_anomalies": [{k: a[k] for k in ("scope", "file", "version", "warnings")} for a in p["crc_anomalies"]],
        })
    hr = [{**{k: h[k] for k in h if k != "display_name_zh"}, "pack_no": idx[h["pack_id"]] + 1} for h in d["high_risk_assumptions"]]
    return {
        "schema": "photocad_studio.dwg_audit_dashboard/1",
        "source_schema": "3-pack drawing audit dashboard_summary (sanitised)",
        **{k: d[k] for k in ("ok", "input_brick", "domain_brick", "cad_brick", "verify_profile",
                             "solidworks_target_version", "solidworks_api_ceiling", "totals", "high_risk_assumptions_by_category")},
        "crc_anomalies": [{**{k: a[k] for k in ("pack_id", "scope", "file", "version", "warnings")}, "pack_no": idx[a["pack_id"]] + 1}
                          for a in d["crc_anomalies"]],
        "high_risk_assumptions": hr,
        "packs": packs,
        "redaction": "customer names, confidential terms and internal paths removed; drawing numbers kept",
        "elapsed_s": d["elapsed_s"],
    }


def build_packs(audit_dir: Path) -> tuple[dict[str, Any], dict[str, Any]]:
    packs, sources = [], {}
    for i, (pid, slug, dwg_no) in enumerate(PACKS):
        rp = audit_dir / slug / "audit_report.json"
        lp = audit_dir / slug / "audit_ledger.json"
        rep, led = read_json(rp), read_json(lp)
        sources[f"{slug}/audit_report.json"] = sha256_file(rp)
        sources[f"{slug}/audit_ledger.json"] = sha256_file(lp)
        audit_hash = sha256_bytes(canonical_bytes(led))  # contracts.human_confirmation.audit_hash_of(AuditLedger.to_bytes())
        al = rep["assumption_ledger"]
        packs.append({
            "pack_id": pid, "pack_no": i + 1, "label_zh": pack_label(i), "drawing_no": dwg_no,
            "audit_id": rep["audit_id"], "schema": f"{rep['schema']}/{rep['schema_version']}",
            "drawing_ids": rep["drawing_ids"], "passed_strict": rep["passed_strict"],
            "counts_by_class": rep["counts_by_class"], "counts_by_severity": rep["counts_by_severity"],
            "binding": {"dimension_ledger_head_hash": rep["dimension_ledger_head_hash"], "audit_hash": audit_hash},
            "audit_ledger": {"schema_version": led.get("schema_version"), "entry_count": led.get("entry_count", len(led.get("entries", [])))},
            "assumption_ledger": {k: al[k] for k in ("ledger_id", "schema", "schema_version", "head_hash")},
            "assumptions": al["entries"],
            "findings": rep["findings"],
        })
    return {"schema": "photocad_studio.dwg_audit_packs/1", "packs": packs}, sources


def leak_check(obj: Any, where: str) -> None:
    text = json.dumps(obj, ensure_ascii=False)
    for t in BLOCKED:
        if t.lower() in text.lower():
            raise SystemExit(f"{where}: blocked term {t!r} still present")
    m = ABS_PATH.search(text.replace("\\\\", "\\"))
    if m:
        s = text.replace("\\\\", "\\")
        raise SystemExit(f"{where}: absolute path still present near {s[max(0, m.start() - 40):m.start() + 60]!r}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", type=Path, default=DEF_LIVE, help="live first-pack run directory (read-only)")
    ap.add_argument("--audit", type=Path, default=DEF_AUDIT, help="3-pack audit directory (read-only)")
    ap.add_argument("--deflection", type=float, default=0.01, help="linear chordal deflection, mm")
    ap.add_argument("--angular", type=float, default=0.1, help="angular deflection, rad")
    ap.add_argument("--skip-models", action="store_true")
    args = ap.parse_args()
    t0 = time.time()
    if not str(OUT.resolve()).lower().startswith(str((STUDIO / "public").resolve()).lower()):
        raise SystemExit("refusing to write outside the studio public/ tree")
    for d in ("qa", "models", "data"):
        (OUT / d).mkdir(parents=True, exist_ok=True)
    live_dir, audit_dir = args.source, args.audit
    sources: dict[str, str] = {}
    outputs: list[dict[str, Any]] = []

    # 1. QA renders, byte-identical
    pngs = sorted((live_dir / "qa_visuals").glob("*.png"))
    if len(pngs) != 18:
        raise SystemExit(f"expected 18 QA renders, found {len(pngs)}")
    for p in pngs:
        dst = OUT / "qa" / p.name
        shutil.copyfile(p, dst)
        h = sha256_file(p)
        if sha256_file(dst) != h:
            raise SystemExit(f"copy mismatch {p.name}")
        sources[f"qa_visuals/{p.name}"] = h
        outputs.append({"path": f"{URL}/qa/{p.name}", "bytes": dst.stat().st_size, "sha256": h})

    # 2. models
    steps = sorted((live_dir / "work_sw2026" / "step").glob("*.step"))
    if len(steps) != 9:
        raise SystemExit(f"expected 9 STEP files, found {len(steps)}")
    meta_p = OUT / "models" / "meta.json"
    if args.skip_models and meta_p.is_file():
        models = read_json(meta_p)
    else:
        rows = []
        for s in steps:
            t1 = time.time()
            row = step_to_glb(s, OUT / "models" / f"{s.stem}.glb", args.deflection, args.angular)
            row["elapsed_s"] = round(time.time() - t1, 2)
            print(f"  {s.stem:22s} {row['triangles']:7d} tri  {row['glb']['bytes'] / 1024:7.1f} KB  size {row['size_mm']}", flush=True)
            rows.append(row)
        models = {"schema": "photocad_studio.dwg_models/1", "tessellator": "OCP BRepMesh_IncrementalMesh",
                  "linear_deflection_mm": args.deflection, "angular_deflection_rad": args.angular, "parts": rows}
        write_json(meta_p, models)
    for row in models["parts"]:
        sources[f"work_sw2026/step/{row['source_step']['file']}"] = row["source_step"]["sha256"]
        outputs.append(row["glb"])

    # 3. live run + closed loop
    live_p, cl_p = live_dir / "LIVE_RUN_REPORT.json", live_dir / "closed_loop_verify.json"
    live, cl = read_json(live_p), read_json(cl_p)
    sources["LIVE_RUN_REPORT.json"] = sha256_file(live_p)
    sources["closed_loop_verify.json"] = sha256_file(cl_p)
    if cl != live["closed_loop"]:
        raise SystemExit("closed_loop_verify.json differs from LIVE_RUN_REPORT.closed_loop")
    live_s = sanitize_live(live)
    cl_s = {"schema": "photocad_studio.dwg_closed_loop/1", "pack_id": live["pack_id"], "parts": sanitize_closed_loop(cl, live_dir)}
    # cross-check the model bbox against the live build's bbox (same STEP)
    by_part = {p["part_id"]: p for p in live_s["parts"]}
    for row in models["parts"]:
        lb = np.array(by_part[row["part_id"]]["bbox_mm"])
        mb = np.array(row["bbox_mm"])
        row["bbox_matches_live_build"] = bool(np.allclose(lb, mb, atol=0.05))

    # 4. audit
    dash_p = audit_dir / "dashboard_summary.json"
    sources["dashboard_summary.json"] = sha256_file(dash_p)
    dash = sanitize_dashboard(read_json(dash_p))
    packs, psrc = build_packs(audit_dir)
    sources.update(psrc)

    docs = {"live_run.json": live_s, "closed_loop.json": cl_s, "audit_dashboard.json": dash, "audit_packs.json": packs}
    for name, doc in docs.items():
        leak_check(doc, name)
    leak_check(models, "models/meta.json")
    for name, doc in docs.items():
        outputs.append(write_json(OUT / "data" / name, doc))
    outputs.append({"path": f"{URL}/models/meta.json", "bytes": meta_p.stat().st_size, "sha256": sha256_file(meta_p)})

    manifest = {
        "schema": "photocad_studio.dwg_pack_manifest/1",
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "generator": "tools/prepare_dwg_pack1.py",
        "source_note": "read-only copies of the archived SolidWorks live run (Pack 1) and the 3-pack drawing audit",
        "sources_sha256": sources,
        "outputs": outputs,
        "counts": {"qa_png": len(pngs), "glb": len(models["parts"]), "parts": len(live_s["parts"]),
                   "findings": sum(len(p["findings"]) for p in packs["packs"]),
                   "assumptions": sum(len(p["assumptions"]) for p in packs["packs"])},
        "bbox_matches_live_build": all(r.get("bbox_matches_live_build") for r in models["parts"]),
        "elapsed_s": round(time.time() - t0, 2),
    }
    leak_check(manifest, "manifest.json")
    write_json(OUT / "data" / "manifest.json", manifest)
    print(json.dumps({k: manifest[k] for k in ("counts", "bbox_matches_live_build", "elapsed_s")}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
