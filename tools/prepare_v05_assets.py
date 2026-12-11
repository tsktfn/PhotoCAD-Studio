"""v0.5.0 demo assets: read-only copies of tonight's upstream outputs into public/demo/, then SHA-256 re-check.

Sources are opened read-only and never written:
  E:\\DWG-2D-3D-cache\\photocad_phase1_v24_family     V24 straight_rounded_tab STEP + report / spec / ledger / preview
  E:\\DWG-2D-3D-cache\\photocad_phase1_synth_bridge   SynthLab v2 vs SAM3 A/B figure + ab_metrics.json (optional)
  E:\\DWG-2D-3D-cache\\photocad_phase2_drawing_std    GB/T x JIS x ASME sheets (SVG + compliance / layout / handoff JSON)
  E:\\PhotoCAD-SynthLab                               metal_aoi_defect model card / registry index / Gate 2-3 figures /
                                                     a handful of synthetic val images with their ground-truth masks
  E:\\DWG-2D-3D-photo-lab\\...\\V24...\\photos         two real V24 photos (resized web copies only, as AOI samples)

Byte-identical copies are listed in public/demo/data/asset_index_v05.json with source and copy SHA-256; derived files
(web thumbnails, resized photos, the sample index) carry the SHA-256 of the file they were made from. A missing optional
source (e.g. the synth bridge has not run yet) is recorded as such and the UI falls back; nothing is invented.

    py -3 -B -I tools/prepare_v05_assets.py
"""
from __future__ import annotations

import hashlib
import json
import shutil
import sys
import time
from datetime import datetime
from pathlib import Path

from PIL import Image, ImageOps

STUDIO = Path(__file__).resolve().parents[1]
DEMO = STUDIO / "public" / "demo"
CACHE = Path(r"E:\DWG-2D-3D-cache")
V24_SRC = CACHE / "photocad_phase1_v24_family"
BRIDGE_SRC = CACHE / "photocad_phase1_synth_bridge"
STD_SRC = CACHE / "photocad_phase2_drawing_std"
SYNTH = Path(r"E:\PhotoCAD-SynthLab")
V24_PHOTOS = Path(r"E:\DWG-2D-3D-photo-lab\实验\2026-11-30-V24换件YKK裤链拉片\photos")

READ_ONLY_ROOTS = [CACHE, SYNTH, Path(r"E:\DWG-2D-3D-photo-lab"), Path(r"E:\PhotoCAD-Core")]

STANDARDS = ("gb_t_a4", "jis_b0001_a4", "asme_y14_5_a4")
STD_PARTS = ("u50", "mech_part")

# synthetic val images of metal_aoi_defect (rendered with exact ground truth) used as presets; the row reasons are the
# selection rules SynthLab used for its own showcase (outputs/aoi_v1/aoi_defect_showcase.json)
AOI_VAL = [
    ("syn_good_07", 7, "良品 · 压铸支架（近景）", "good part (first defect-free val image)"),
    ("syn_scratch_40", 40, "划痕 · 压铸支架（全景）", "scratch, instance area closest to the class median"),
    ("syn_dent_51", 51, "凹坑 + 崩边 · 六方点阵件（斜拍）", "dent_pit, instance area closest to the class median"),
    ("syn_burr_130", 130, "毛刺 / 崩边 + 划痕 · CNC 阶梯块", "burr_chip, instance area closest to the class median"),
    ("syn_stain_82", 82, "污渍 / 起泡 · 车削轮毂（近景）", "stain_blister, instance area closest to the class median"),
    ("syn_multi_10", 10, "4 类缺陷同框 · 压铸支架（全景）", "multi-defect: most distinct classes (4)"),
    ("syn_hard_19", 19, "失败样例 · 大崩边漏检", "hardest val image (lowest mean instance coverage) - a known failure mode"),
]

INDEX: list[dict] = []
DERIVED: list[dict] = []
MISSING: list[dict] = []


def sha(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def guard_dst(dst: Path) -> None:
    d = dst.resolve()
    if not str(d).lower().startswith(str(DEMO.resolve()).lower()):
        raise SystemExit(f"refusing to write outside public/demo: {d}")
    for ro in READ_ONLY_ROOTS:
        if str(d).lower().startswith(str(ro).lower()):
            raise SystemExit(f"refusing to write into a read-only tree: {d}")


def rel(p: Path) -> str:
    return "/" + p.resolve().relative_to((STUDIO / "public").resolve()).as_posix()


def copy(src: Path, dst: Path, group: str, optional: bool = False) -> bool:
    if not src.is_file():
        MISSING.append({"group": group, "source": str(src), "optional": optional})
        if not optional:
            print(f"  MISSING (required) {src}", file=sys.stderr)
        return False
    guard_dst(dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    src_sha = sha(src)
    shutil.copyfile(src, dst)  # contents only: the source's metadata is not touched
    dst_sha = sha(dst)
    INDEX.append({"group": group, "source": str(src), "target": rel(dst), "bytes": dst.stat().st_size,
                  "source_sha256": src_sha, "sha256": dst_sha, "match": src_sha == dst_sha,
                  "source_mtime": datetime.fromtimestamp(src.stat().st_mtime).isoformat(timespec="seconds")})
    return True


def web_copy(src: Path, dst: Path, long_side: int, group: str, quality: int = 86) -> dict | None:
    if not src.is_file():
        MISSING.append({"group": group, "source": str(src), "optional": True})
        return None
    guard_dst(dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im)
        if im.mode in ("RGBA", "LA", "P"):
            bg = Image.new("RGB", im.size, (255, 255, 255))
            im = im.convert("RGBA")
            bg.paste(im, mask=im.split()[-1])
            im = bg
        else:
            im = im.convert("RGB")
        w, h = im.size
        s = min(1.0, long_side / max(w, h))
        if s < 1.0:
            im = im.resize((round(w * s), round(h * s)), Image.LANCZOS)
        im.save(dst, "JPEG", quality=quality, optimize=True, progressive=True)
        size = im.size
    rec = {"group": group, "derived_from": str(src), "derived_from_sha256": sha(src), "target": rel(dst),
           "bytes": dst.stat().st_size, "sha256": sha(dst), "size_px": list(size), "op": f"exif-upright, long side <= {long_side}, JPEG q{quality}"}
    DERIVED.append(rec)
    return rec


def v24() -> None:
    out = DEMO / "v24"
    for name in ("v24_straight_tab.stp", "v24_straight_tab_report.json", "v24_straight_tab.spec.json",
                 "v24_straight_tab.audit_ledger.json", "v24_straight_tab.creo_build_plan.json", "v24_straight_tab_3d_preview.png"):
        copy(V24_SRC / name, out / name, "v24_family")
    copy(V24_SRC / "u50_regression" / "after_family" / "u50_ops_vs_v03.json", out / "u50_regression_ops_vs_v03.json", "v24_family")
    copy(V24_SRC / "u50_regression" / "baseline_c26e3d9" / "u50_ops_vs_v03.json", out / "u50_regression_baseline_ops_vs_v03.json", "v24_family")
    web_copy(V24_SRC / "v24_straight_tab_3d_preview.png", out / "web" / "v24_preview.jpg", 1800, "v24_family")


def bridge() -> dict:
    out = DEMO / "synth_bridge"
    ok_m = copy(BRIDGE_SRC / "ab_metrics.json", out / "ab_metrics.json", "synth_bridge", optional=True)
    ok_i = copy(BRIDGE_SRC / "u50_sam3_vs_synthlab_v2_ab.jpg", out / "u50_sam3_vs_synthlab_v2_ab.jpg", "synth_bridge", optional=True)
    copy(BRIDGE_SRC / "guard_audit_ledger.json", out / "guard_audit_ledger.json", "synth_bridge", optional=True)
    if ok_i:
        web_copy(BRIDGE_SRC / "u50_sam3_vs_synthlab_v2_ab.jpg", out / "web" / "ab_thumb.jpg", 900, "synth_bridge", 82)
    status = {"available": bool(ok_m and ok_i), "source_dir": str(BRIDGE_SRC),
              "fallback": None if (ok_m and ok_i) else "SynthLab v2 Gate 3 blind-test figures (public/demo/synthlab)"}
    return status


def drawing_std() -> dict:
    out = DEMO / "drawing_std"
    sheets = []
    for part in STD_PARTS:
        for std in STANDARDS:
            d = STD_SRC / part / std
            got = {}
            for f in (f"{part}_{std}.svg", "compliance_report.json", "layout_report.json", "handoff.json"):
                if copy(d / f, out / part / std / f, "drawing_std", optional=True):
                    got[f.split(".")[-1] if f.endswith(".svg") else f.replace(".json", "")] = rel(out / part / std / f)
            if got:
                sheets.append({"part": part, "standard": std, "files": got})
    for part in STD_PARTS:
        src = STD_SRC / f"{part}_gb_vs_jis_vs_asme.png"
        if copy(src, out / f"{part}_gb_vs_jis_vs_asme.png", "drawing_std", optional=True):
            web_copy(src, out / "web" / f"{part}_gb_vs_jis_vs_asme.jpg", 2400, "drawing_std", 84)
    if sheets:  # the same document /api/drawing-std/standards serves, for the static (no-API) front end
        sys.path.insert(0, str(STUDIO / "backend"))
        import standards as std_mod  # noqa: E402  (stdlib only)

        summary = out / "standards_summary.json"
        guard_dst(summary)
        summary.write_text(json.dumps(std_mod.build_summary(DEMO), ensure_ascii=False, indent=1), encoding="utf-8")
    return {"available": len(sheets) == len(STD_PARTS) * len(STANDARDS), "sheets": sheets, "source_dir": str(STD_SRC)}


def aoi() -> dict:
    out = DEMO / "aoi"
    reg = SYNTH / "model_registry"
    copy(reg / "registry_index.json", out / "registry_index.json", "aoi")
    cards = []
    mdir = reg / "metal_aoi_defect"
    for vdir in sorted(p for p in mdir.iterdir() if p.is_dir()) if mdir.is_dir() else []:
        if copy(vdir / "model_card.json", out / "cards" / f"metal_aoi_defect_{vdir.name}.json", "aoi", optional=True):
            cards.append({"version": vdir.name, "card": rel(out / "cards" / f"metal_aoi_defect_{vdir.name}.json")})
    o = SYNTH / "outputs" / "aoi_v1"
    for f in ("aoi_defect_showcase.jpg", "aoi_defect_showcase.json", "aoi_gate3_real_blind.jpg", "aoi_gate3_real_blind.json", "aoi_training_curves.png"):
        copy(o / f, out / "archive" / f, "aoi")
    web_copy(o / "aoi_defect_showcase.jpg", out / "archive" / "web" / "showcase_thumb.jpg", 700, "aoi", 82)
    web_copy(o / "aoi_gate3_real_blind.jpg", out / "archive" / "web" / "gate3_thumb.jpg", 700, "aoi", 82)
    web_copy(o / "aoi_training_curves.png", out / "archive" / "web" / "curves_thumb.jpg", 900, "aoi", 84)

    man = json.loads((SYNTH / "datasets" / "aoi_v1" / "manifest.json").read_text(encoding="utf-8"))
    val = {e["index"]: e for e in man["splits"]["val"]}
    samples = []
    for sid, idx, label, rule in AOI_VAL:
        e = val[idx]
        img = SYNTH / "datasets" / "aoi_v1" / e["image"]
        msk = SYNTH / "datasets" / "aoi_v1" / e["mask"]
        copy(img, out / "samples" / f"{sid}.jpg", "aoi_samples")
        copy(msk, out / "samples" / f"{sid}_gt.png", "aoi_samples")
        samples.append({"id": sid, "kind": "synthetic_val", "label": label, "image": rel(out / "samples" / f"{sid}.jpg"),
                        "gt_mask": rel(out / "samples" / f"{sid}_gt.png"), "has_gt": True,
                        "source": f"datasets/aoi_v1/{e['image']}", "base_part": e["base"], "camera_mode": e["camera_mode"],
                        "visible_classes": e["visible_classes"], "is_good": e["is_good"], "selection_rule": rule})
    # real photos: no ground truth exists; Gate 3 in SynthLab is qualitative for exactly these pictures
    u50 = DEMO / "photos_web" / "v2_front_bare.jpg"
    rec = web_copy(u50, out / "samples" / "real_u50_front.jpg", 1600, "aoi_samples")
    if rec:
        samples.append({"id": "real_u50_front", "kind": "real_photo", "label": "实拍 · U50 拉片正面（电镀锌合金）", "image": rec["target"],
                        "gt_mask": None, "has_gt": False, "source": "Studio demo pack 金属_正面_底板V2.jpg (web copy)",
                        "base_part": "ykk_u50_v2", "camera_mode": "full", "visible_classes": None, "is_good": None,
                        "selection_rule": "real photo used in SynthLab AOI Gate 3 (qualitative, no GT)"})
    for p in ("p10", "p12"):
        rec = web_copy(V24_PHOTOS / f"{p}.jpg", out / "samples" / f"real_v24_{p}.jpg", 1600, "aoi_samples")
        if rec:
            samples.append({"id": f"real_v24_{p}", "kind": "real_photo", "label": f"实拍 · V24 裤链拉片 {p}（手持 + 布带 + 拉链牙）",
                            "image": rec["target"], "gt_mask": None, "has_gt": False, "source": f"V24 photo {p}.jpg (web copy)",
                            "base_part": "v24_straight_tab", "camera_mode": "full", "visible_classes": None, "is_good": None,
                            "selection_rule": "real photo used in SynthLab AOI Gate 3 (qualitative, no GT)"})
    idx = {"schema": "photocad_studio.aoi_samples/1", "classes": man["classes"], "samples": samples,
           "note": "synthetic_val: SynthLab-rendered validation images with exact primary-ray ground truth (never trained on); "
                   "real_photo: real pictures without ground truth (qualitative only)"}
    p = out / "samples" / "index.json"
    guard_dst(p)
    p.write_text(json.dumps(idx, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"cards": cards, "samples": len(samples)}


def main() -> int:
    t0 = time.time()
    print("[v05] V24 family ...")
    v24()
    print("[v05] synth bridge ...")
    b = bridge()
    print("[v05] drawing standards ...")
    d = drawing_std()
    print("[v05] AOI ...")
    a = aoi()
    # re-check every copy against its source after all copies are done
    bad = [r["target"] for r in INDEX if sha(Path(r["source"])) != r["sha256"]]
    index = {
        "schema": "photocad_studio.asset_index/1", "version": "0.5.0", "generated": datetime.now().isoformat(timespec="seconds"),
        "copies": INDEX, "derived": DERIVED, "missing": MISSING,
        "summary": {"copies": len(INDEX), "copies_bytes": sum(r["bytes"] for r in INDEX), "derived": len(DERIVED),
                    "sha256_recheck_ok": len(INDEX) - len(bad), "sha256_recheck_bad": bad},
        "status": {"synth_bridge": b, "drawing_std": {k: v for k, v in d.items() if k != "sheets"} | {"sheets": len(d["sheets"])},
                   "aoi": a},
    }
    out = DEMO / "data" / "asset_index_v05.json"
    guard_dst(out)
    out.write_text(json.dumps(index, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[v05] {len(INDEX)} copies ({index['summary']['copies_bytes'] / 1e6:.1f} MB), {len(DERIVED)} derived, "
          f"{len(MISSING)} missing optional; SHA-256 re-check {len(INDEX) - len(bad)}/{len(INDEX)}; {time.time() - t0:.1f} s")
    return 0 if not bad else 1


if __name__ == "__main__":
    sys.exit(main())
