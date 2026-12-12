"""v0.5.1 demo assets: read-only copies of today's four upstream results into public/demo/, then SHA-256 re-check.

Sources are opened read-only and never written:
  E:\\PhotoCAD-SynthLab\\outputs\\aoi_v1_1                     metal_aoi_defect v1.1: real-photo v1.0 -> v1.1 false-alarm
                                                             compare sheet (+ json), hard-negative compare, curves
  E:\\DWG-2D-3D-cache\\photocad_phase2_creo_handoff           Creo 12.4 native GB/T + JIS approval drawings (PDF, 300 DPI
                                                             PNG) and the side-by-side sheet; the two drawing hand-off
                                                             receipts are condensed into creo_live_summary.json
  E:\\DWG-2D-3D-cache\\photocad_v12_ykk_release_bundle        three-layer commercial bundle: verify_report.json and
                                                             comparison.json (isolated-run byte equality)
  E:\\DWG-2D-3D-cache\\photocad_phase1_coldstart_e2e          T1 cold-start end-to-end: three acceptance figures and
                                                             acceptance.json (V24 pending_user -> length -> watertight,
                                                             three unseen outlines)

The v1.1 model card itself is copied by tools/prepare_v05_assets.py (it copies every registered version's card).
Byte-identical copies are listed in public/demo/data/asset_index_v051.json with source and copy SHA-256; derived files
(web thumbnails, the Creo summary) carry the SHA-256 of the file(s) they were made from. Nothing is invented: a
missing source is recorded and the page shows that it is missing.

    <python> -B -I tools/prepare_v051_assets.py
"""
from __future__ import annotations

import json
import sys
import time
from datetime import datetime
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import prepare_v05_assets as P  # noqa: E402  (copy / web_copy / guard_dst / sha helpers; nothing runs on import)

DEMO = P.DEMO
CACHE = P.CACHE
AOI11_SRC = P.SYNTH / "outputs" / "aoi_v1_1"
CREO_SRC = CACHE / "photocad_phase2_creo_handoff"
YKK_SRC = CACHE / "photocad_v12_ykk_release_bundle"
COLD_SRC = CACHE / "photocad_phase1_coldstart_e2e"
CREO_STDS = (("u50_gb_t_a4", "gb", "u50_v03_gb-creo12_4"), ("u50_jis_b0001_a4", "jis", "u50_v03_jis-creo12_4"))
DIM_CN = {"overall.W": "总宽", "overall.L": "总长", "overall.T": "总厚", "front.hole0.W": "弧边孔宽", "front.hole0.L": "弧边孔长",
          "front.hole1.W": "方孔宽", "front.hole1.L": "方孔长", "front.pos.L.0": "方孔距尾端", "front.pos.L.1": "弧边孔距头端",
          "A-A.step0": "剖面台阶 1", "A-A.step1": "剖面台阶 2"}


def aoi_v11() -> dict:
    out = DEMO / "aoi" / "archive_v11"
    got = {}
    for f in ("aoi_v1_1_gate3_real_compare.jpg", "aoi_v1_1_gate3_real_compare.json", "aoi_v1_1_hardneg_compare.jpg", "aoi_v1_1_training_curves.png"):
        got[f] = P.copy(AOI11_SRC / f, out / f, "aoi_v11", optional=f != "aoi_v1_1_gate3_real_compare.jpg")
    P.web_copy(AOI11_SRC / "aoi_v1_1_gate3_real_compare.jpg", out / "web" / "gate3_real_compare_thumb.jpg", 700, "aoi_v11", 82)
    P.web_copy(AOI11_SRC / "aoi_v1_1_hardneg_compare.jpg", out / "web" / "hardneg_compare_thumb.jpg", 700, "aoi_v11", 82)
    P.web_copy(AOI11_SRC / "aoi_v1_1_training_curves.png", out / "web" / "curves_thumb.jpg", 900, "aoi_v11", 84)
    return {"available": bool(got["aoi_v1_1_gate3_real_compare.jpg"]), "source_dir": str(AOI11_SRC), "files": sorted(k for k, v in got.items() if v)}


def _receipt_summary(std_dir: str, key: str, stem: str) -> dict | None:
    rp = CREO_SRC / std_dir / "drawing_handoff_receipt.json"
    if not rp.is_file():
        P.MISSING.append({"group": "creo_live", "source": str(rp), "optional": False})
        return None
    r = json.loads(rp.read_text(encoding="utf-8"))
    st, sh = r["standard"], r["sheet"]
    signed = r["geometry_check"]["signed"]["measurements_mm"]
    dims = [{"key": k, "label_cn": DIM_CN.get(k, k), "text": d["text_value"], "value_mm": d["value"], "step_measured_mm": signed.get(k),
             "view": d["view"], "placed": d["placed"], "hit": d["hit"], "pdf_hit": d.get("pdf_hit"),
             "pdf_ink_center_error_mm": round(d.get("pdf_ink_center_error_mm") or 0.0, 4)}
            for k, d in r["dimensions"].items() if d.get("must_show")]
    files = {}
    for kind in ("pdf", "png"):
        f = r["files"][kind]
        tgt = DEMO / "creo_live" / f["file"]
        files[kind] = {"file": f["file"], "url": P.rel(tgt), "bytes": f["bytes"], "receipt_sha256": f["sha256"],
                       "copy_sha256": P.sha(tgt) if tgt.is_file() else None}
        files[kind]["receipt_sha256_match"] = files[kind]["copy_sha256"] == f["sha256"]
    live = r["live"]
    fr = r["frame"]
    pc = r["pdf_check"]
    gc = r["geometry_check"]
    return {
        "key": key, "standard": st["code"], "family": st["family"], "projection": st["projection"], "general_tolerance": st["general_tolerance"],
        "diameter_symbol": st["diameter_symbol"], "language": st["language"], "line_thick_mm": st["line_thick_mm"], "line_thin_mm": st["line_thin_mm"],
        "sheet": {"size": sh["size"], "scale": sh["scale_label"], "border_mm": sh["border_mm"], "binding_margin": sh["binding_margin"]},
        "ok": r["ok"], "errors": r["errors"],
        "must_show": {"hits": r["must_show_hits"], "total": len(dims), "dims": dims},
        "pdf_check": {k: pc.get(k) for k in ("passed", "dpi", "text_objects", "text_overlaps", "text_on_view", "text_outside_frame", "text_on_frame_or_witness_lines")},
        "geometry_check": {"method": gc["method"], "max_error_mm": gc["max_error_mm"], "max_error_nm": round(gc["max_error_mm"] * 1e6, 3),
                           "signed_volume_mm3": round(gc["signed"]["volume_mm3"], 6), "output_volume_mm3": round(gc["output"]["volume_mm3"], 6),
                           "valid_single_solid": gc["signed"]["valid_single_solid"] and gc["output"]["valid_single_solid"]},
        "frame": {"name": fr["name"], "notes_matched": fr.get("notes_matched"), "notes_displayed": fr.get("notes_displayed"),
                  "notes_text_same": fr.get("notes_text_same"), "scale_read_back": (fr.get("scale_parameter") or {}).get("read_back"),
                  "font": fr.get("font"), "line_widths_mm": fr.get("line_widths_mm")},
        "views": list(r["views"].keys()),
        "detail_options": {k: r["detail_options"].get(k) for k in ("requested", "imported", "ok")},
        "substitutions": r.get("substitutions", []),
        "limitations": r.get("limitations", []),
        "live": {"creo_version": live["version"], "started": live["started"], "finished": live["finished"],
                 "session_seconds": live["session_seconds"], "total_seconds": live["total_seconds"], "lock_released": live.get("lock_released")},
        "files": files,
        "receipt_sha256": P.sha(rp),
    }


def creo_live() -> dict:
    out = DEMO / "creo_live"
    for std_dir, _key, stem in CREO_STDS:
        P.copy(CREO_SRC / std_dir / f"{stem}.pdf", out / f"{stem}.pdf", "creo_live")
        P.copy(CREO_SRC / std_dir / f"{stem}.png", out / f"{stem}.png", "creo_live")
        P.web_copy(CREO_SRC / std_dir / f"{stem}.png", out / "web" / f"{stem}_thumb.jpg", 900, "creo_live", 84)
    if P.copy(CREO_SRC / "u50_creo_live_gb_vs_jis.png", out / "u50_creo_live_gb_vs_jis.png", "creo_live"):
        P.web_copy(CREO_SRC / "u50_creo_live_gb_vs_jis.png", out / "web" / "u50_creo_live_gb_vs_jis_thumb.jpg", 900, "creo_live", 84)
    sheets = [s for s in (_receipt_summary(d, k, stem) for d, k, stem in CREO_STDS) if s]
    doc = {"schema": "photocad_studio.creo_live_summary/1", "generated": datetime.now().isoformat(timespec="seconds"),
           "part": "u50 (v0.3 signed geometry)", "source_dir": str(CREO_SRC),
           "note": "condensed from each standard's drawing_handoff_receipt.json (Creo 12.4 session on the CAD machine); values are copied, not recomputed",
           "comparison_png": P.rel(out / "u50_creo_live_gb_vs_jis.png"), "comparison_thumb": P.rel(out / "web" / "u50_creo_live_gb_vs_jis_thumb.jpg"),
           "sheets": sheets}
    p = out / "creo_live_summary.json"
    P.guard_dst(p)
    p.write_text(json.dumps(doc, ensure_ascii=False, indent=1), encoding="utf-8")
    P.DERIVED.append({"group": "creo_live", "derived_from": [s for s in (str(CREO_SRC / d / "drawing_handoff_receipt.json") for d, _, _ in CREO_STDS)],
                      "derived_from_sha256": [s["receipt_sha256"] for s in sheets], "target": P.rel(p), "bytes": p.stat().st_size, "sha256": P.sha(p),
                      "op": "selected fields of the two drawing hand-off receipts (no absolute paths)"})
    return {"available": len(sheets) == len(CREO_STDS), "sheets": len(sheets),
            "receipt_sha256_match": all(f["receipt_sha256_match"] for s in sheets for f in s["files"].values()), "source_dir": str(CREO_SRC)}


def ykk_bundle() -> dict:
    out = DEMO / "ykk_bundle"
    ok_v = P.copy(YKK_SRC / "verify_report.json", out / "verify_report.json", "ykk_bundle")
    ok_c = P.copy(YKK_SRC / "comparison.json", out / "comparison.json", "ykk_bundle")
    st = {"available": bool(ok_v and ok_c), "source_dir": str(YKK_SRC)}
    if ok_v:
        v = json.loads((out / "verify_report.json").read_text(encoding="utf-8"))
        st.update(verify_ok=v["ok"], checks_passed=sum(1 for c in v["checks"] if c["ok"]), checks=len(v["checks"]))
    if ok_c:
        c = json.loads((out / "comparison.json").read_text(encoding="utf-8"))
        st.update(byte_equal=c["byte_equal"], ops=c["ops"])
    return st


def coldstart() -> dict:
    out = DEMO / "coldstart_e2e"
    ok = P.copy(COLD_SRC / "acceptance.json", out / "acceptance.json", "coldstart_e2e")
    figs = []
    for f in ("v24_coldstart_e2e_confirmed.png", "unseen_3parts_e2e_proof.png", "u50_coldstart_sam3_vs_v2.png"):
        if P.copy(COLD_SRC / f, out / f, "coldstart_e2e"):
            P.web_copy(COLD_SRC / f, out / "web" / f.replace(".png", "_thumb.jpg"), 900, "coldstart_e2e", 84)
            figs.append(f)
    return {"available": bool(ok) and len(figs) == 3, "figures": figs, "source_dir": str(COLD_SRC)}


def main() -> int:
    t0 = time.time()
    print("[v051] AOI v1.1 ...")
    a = aoi_v11()
    print("[v051] Creo 12.4 live GB/T + JIS ...")
    c = creo_live()
    print("[v051] three-layer release bundle ...")
    y = ykk_bundle()
    print("[v051] T1 cold-start E2E ...")
    e = coldstart()
    bad = [r["target"] for r in P.INDEX if P.sha(Path(r["source"])) != r["sha256"]]
    index = {
        "schema": "photocad_studio.asset_index/1", "version": "0.5.1", "generated": datetime.now().isoformat(timespec="seconds"),
        "copies": P.INDEX, "derived": P.DERIVED, "missing": P.MISSING,
        "summary": {"copies": len(P.INDEX), "copies_bytes": sum(r["bytes"] for r in P.INDEX), "derived": len(P.DERIVED),
                    "sha256_recheck_ok": len(P.INDEX) - len(bad), "sha256_recheck_bad": bad},
        "status": {"aoi_v11": a, "creo_live": c, "ykk_bundle": y, "coldstart_e2e": e},
    }
    out = DEMO / "data" / "asset_index_v051.json"
    P.guard_dst(out)
    out.write_text(json.dumps(index, ensure_ascii=False, indent=2), encoding="utf-8")
    required_missing = [m for m in P.MISSING if not m["optional"]]
    print(f"[v051] {len(P.INDEX)} copies ({index['summary']['copies_bytes'] / 1e6:.1f} MB), {len(P.DERIVED)} derived, "
          f"{len(P.MISSING)} missing ({len(required_missing)} required); SHA-256 re-check {len(P.INDEX) - len(bad)}/{len(P.INDEX)}; "
          f"Creo receipt SHA-256 match {c['receipt_sha256_match']}; {time.time() - t0:.1f} s")
    return 0 if not bad and not required_missing else 1


if __name__ == "__main__":
    sys.exit(main())
