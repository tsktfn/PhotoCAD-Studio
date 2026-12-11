"""GB/T x JIS x ASME drawing-standard comparison (v0.5), read from the archived Phase 2 sheets.

Single source for two consumers: GET /api/drawing-std/standards (live, from the read-only copies under
public/demo/drawing_std) and tools/prepare_v05_assets.py, which writes the same document to
public/demo/drawing_std/standards_summary.json so the page also works with the API offline.
Standard library only. Every value is read from compliance_report.json / layout_report.json / handoff.json;
the few words that are not in those files (labels, the language name) are fixed vocabulary below.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

SCHEMA = "photocad_studio.drawing_standards/1"
STANDARDS = ("gb_t_a4", "jis_b0001_a4", "asme_y14_5_a4")
PARTS = ("u50", "mech_part")
PART_LABEL = {"u50": "U50 拉片（v0.3 交付 STEP）", "mech_part": "通用机加件（孔 + 槽 + 台阶）"}
STD_LABEL = {
    "gb_t_a4": {"short": "GB/T", "name": "国标 GB/T 4458 · GB/T 14689", "base": "GB/T 4458.1 视图 · GB/T 14689 图幅 · GB/T 10609.1 标题栏"},
    "jis_b0001_a4": {"short": "JIS", "name": "日标 JIS B 0001", "base": "JIS B 0001 機械製図 · JIS Z 8311 図面サイズ"},
    "asme_y14_5_a4": {"short": "ASME", "name": "美标 ASME Y14.5", "base": "ASME Y14.5-2018 · Y14.1 sheet · Y14.3 views"},
}
LANG = {"zh": "简体中文", "ja": "日本語", "en": "English"}
PROJECTION_CN = {"first_angle": "第一角法", "third_angle": "第三角法"}
HARD_KEYS = ("text_collisions", "text_line_hits", "view_overlaps", "out_of_frame", "line_overlaps")


def _read(p: Path) -> Any:
    return json.loads(p.read_text(encoding="utf-8"))


def _check(compliance: dict, cid: str) -> dict:
    return next((c for c in compliance.get("checks", []) if c.get("id") == cid), {})


def sheet_summary(demo: Path, part: str, std: str) -> dict[str, Any] | None:
    d = demo / "drawing_std" / part / std
    need = [d / "compliance_report.json", d / "layout_report.json", d / "handoff.json", d / f"{part}_{std}.svg"]
    if not all(p.is_file() for p in need):
        return None
    comp, lay, hand = (_read(p) for p in need[:3])
    st, sh, q = hand["standard"], hand["sheet"], lay["quality"]
    margins = _check(comp, "border_margins").get("evidence", {})
    title = _check(comp, "title_block").get("evidence", {})
    proj = _check(comp, "projection_symbol").get("evidence", {})
    hard = _check(comp, "hard_collisions").get("evidence", {}).get("counts", {})
    labels = {v["name"]: (v.get("label") or {}).get("text") for v in hand.get("views", [])}
    return {
        "part": part, "standard": std, "family": st["family"], "short": STD_LABEL[std]["short"], "name": STD_LABEL[std]["name"],
        "basis": STD_LABEL[std]["base"],
        "projection": st["projection"], "projection_cn": PROJECTION_CN.get(st["projection"], st["projection"]),
        "projection_symbol": {"circles_side": proj.get("circles_side"), "cone_left_end_h": proj.get("cone_left_end_h"),
                              "cone_right_end_h": proj.get("cone_right_end_h")},
        "language": st["language"], "language_name": LANG.get(st["language"], st["language"]),
        "general_tolerance": st["general_tolerance"],
        "border_mm": sh["border_mm"], "margins_lbrt": margins.get("margins_lbrt"), "binding_margin": bool(sh["binding_margin"]),
        "title_block": {"layout": title.get("layout"), "box_mm": title.get("box")},
        "scale": sh["scale_label"], "orientation": sh["orientation"],
        "text_orientation": st["text_orientation"], "dim_text_placement": st["dim_text_placement"],
        "diameter_symbol": st["diameter_symbol"], "count_format": st["count_format"].replace("{n}", "2").strip(),
        "section_label_placement": st["section_label_placement"], "cutting_plane": st["cutting_plane"],
        "line_thick_mm": st["line_thick_mm"], "line_thin_mm": st["line_thin_mm"], "text_height_mm": st["text_height_mm"],
        "view_labels": labels, "general_notes": lay.get("general_notes", []),
        "compliance": {"compliant": bool(comp["compliant"]), "summary": comp["summary"], "failed": comp["failed"],
                       "checks": [{"id": c["id"], "status": c["status"], "rule": c["rule"], "detail": c.get("detail", "")} for c in comp["checks"]]},
        "hard": {k: int(q.get(k, 0)) for k in HARD_KEYS} | {"hard_violations": int(q.get("hard_violations", 0)),
                                                            "static_text_clashes": int(hard.get("static_text_clashes", 0)),
                                                            "must_show_missing": int(hard.get("must_show_missing", 0))},
        "soft": {"line_crossings": int(q.get("line_crossings", 0)), "ext_crossings": int(q.get("ext_crossings", 0))},
        "dims": {"placed": int(q["dims_placed"]), "total": int(q["dims_total"]), "must_show": f"{q['must_show_placed']}/{q['must_show_total']}"},
        "score": round(float(q["score"]), 1),
        "solver": lay.get("solver", {}),
        "svg": f"/demo/drawing_std/{part}/{std}/{part}_{std}.svg",
    }


def build_summary(demo: Path) -> dict[str, Any]:
    parts = []
    for part in PARTS:
        sheets = [s for s in (sheet_summary(demo, part, std) for std in STANDARDS) if s]
        if sheets:
            cmp_png = demo / "drawing_std" / f"{part}_gb_vs_jis_vs_asme.png"
            parts.append({"part": part, "label": PART_LABEL[part], "sheets": sheets,
                          "comparison_png": f"/demo/drawing_std/{part}_gb_vs_jis_vs_asme.png" if cmp_png.is_file() else None,
                          "comparison_web": f"/demo/drawing_std/web/{part}_gb_vs_jis_vs_asme.jpg" if cmp_png.is_file() else None})
    all_sheets = [s for p in parts for s in p["sheets"]]
    return {
        "schema": SCHEMA, "standards": list(STANDARDS), "parts": parts,
        "totals": {"sheets": len(all_sheets), "compliant": sum(1 for s in all_sheets if s["compliance"]["compliant"]),
                   "hard_violations": sum(s["hard"]["hard_violations"] for s in all_sheets)},
        "values_origin": "E:\\DWG-2D-3D-cache\\photocad_phase2_drawing_std (read-only copies in public/demo/drawing_std)",
    }
