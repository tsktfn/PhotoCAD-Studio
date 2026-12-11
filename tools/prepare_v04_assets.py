"""v0.4.0: copy the four newly accepted Phase-2 / SynthLab result sets into public/demo/ (read-only on the source side).

Sources are only opened for reading. Each byte-identical copy is checked by SHA-256 against its source; web-sized
derivatives (thumbnails, per-case crops) are written next to them. Everything is recorded in
public/demo/data/asset_index_v04.json.

    <python with Pillow> -B -I tools/prepare_v04_assets.py
"""
from __future__ import annotations

import hashlib
import json
import shutil
import sys
from pathlib import Path

from PIL import Image

Image.MAX_IMAGE_PIXELS = None

STUDIO = Path(__file__).resolve().parents[1]
DEMO = STUDIO / "public" / "demo"
PATTERNS = Path(r"E:\DWG-2D-3D-cache\photocad_phase2_patterns")
DRAWING = Path(r"E:\DWG-2D-3D-cache\photocad_phase2_drawing")
SKETCH = Path(r"E:\DWG-2D-3D-cache\photocad_phase2_sketch2d")
SYNTH = Path(r"E:\PhotoCAD-SynthLab\outputs")

PROTECTED_PREFIXES = ("e:\\photocad-core", "e:\\photocad-synthlab", "e:\\dwg-2d-3d")

index: dict[str, list[dict]] = {"copies": [], "derived": []}


def _guard(dst: Path) -> Path:
    d = str(dst.resolve()).lower()
    if not d.startswith(str(STUDIO.resolve()).lower()):
        raise SystemExit(f"refusing to write outside studio: {dst}")
    if any(d.startswith(p) for p in PROTECTED_PREFIXES):
        raise SystemExit(f"refusing to write into protected root: {dst}")
    dst.parent.mkdir(parents=True, exist_ok=True)
    return dst


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def copy(src: Path, dst_rel: str) -> Path:
    dst = _guard(DEMO / dst_rel)
    shutil.copyfile(src, dst)
    s, d = sha256(src), sha256(dst)
    if s != d:
        raise SystemExit(f"sha mismatch after copy: {src}")
    index["copies"].append({"src": str(src), "dst": f"/demo/{dst_rel}", "bytes": dst.stat().st_size, "sha256": d})
    return dst


def derive(src: Path, dst_rel: str, *, max_edge: int | None = None, crop: tuple[int, int, int, int] | None = None,
           fmt: str = "JPEG", quality: int = 86, bg: tuple[int, int, int] = (255, 255, 255)) -> Path:
    dst = _guard(DEMO / dst_rel)
    with Image.open(src) as im:
        if crop is not None:
            im = im.crop(crop)
        if im.mode in ("RGBA", "LA", "P"):
            im = im.convert("RGBA")
            flat = Image.new("RGB", im.size, bg)
            flat.paste(im, mask=im.split()[-1])
            im = flat
        else:
            im = im.convert("RGB")
        if max_edge and max(im.size) > max_edge:
            im.thumbnail((max_edge, max_edge), Image.LANCZOS)
        kw = {"quality": quality, "optimize": True, "progressive": True} if fmt == "JPEG" else {"optimize": True}
        im.save(dst, fmt, **kw)
        size = im.size
    index["derived"].append({"src": str(src), "dst": f"/demo/{dst_rel}", "w": size[0], "h": size[1],
                             "bytes": dst.stat().st_size, "crop": crop})
    return dst


def main() -> int:
    # 1 · anti-slip micro-texture samples (3 watertight STEP + reports + showcase)
    for key in ("diamond_knurl", "hex_dots", "arc_ribs"):
        copy(PATTERNS / f"anti_slip_{key}.stp", f"patterns/anti_slip_{key}.stp")
        copy(PATTERNS / f"anti_slip_{key}.report.json", f"patterns/anti_slip_{key}.report.json")
        copy(PATTERNS / f"anti_slip_{key}.cad_ops.json", f"patterns/anti_slip_{key}.cad_ops.json")
    copy(PATTERNS / "showcase_summary.json", "patterns/showcase_summary.json")
    show = copy(PATTERNS / "anti_slip_3d_showcase.png", "patterns/anti_slip_3d_showcase.png")
    derive(show, "patterns/web/showcase.jpg", max_edge=2400)
    # the showcase is a 3 x 2 grid (3840 x 2223): top row = whole sample, bottom row = close-up
    cols = [(22, 1254), (1300, 2532), (2576, 3808)]
    for (x0, x1), key in zip(cols, ("diamond_knurl", "hex_dots", "arc_ribs")):
        derive(show, f"patterns/web/{key}_whole.jpg", crop=(x0, 224, x1, 1106), max_edge=720)
        derive(show, f"patterns/web/{key}_closeup.jpg", crop=(x0, 1122, x1, 2005), max_edge=1200)
    # U50 library thumbnail from the existing Studio PBR render (already a derived file inside the studio)
    u50 = DEMO / "views" / "pbr" / "oblique_pbr_rgb.png"
    if u50.is_file():
        derive(u50, "patterns/web/u50_whole.jpg", max_edge=720, bg=(214, 219, 226))

    # 2 · SynthLab zero-annotation segmentation engine (Gate 2 metrics + Gate 3 blind tests)
    for src, rel in ((SYNTH / "gate3" / "gate3_u50_blind_test.jpg", "synthlab/gate3_u50_blind_test.jpg"),
                     (SYNTH / "gate3" / "gate3_v24_blind_test.jpg", "synthlab/gate3_v24_blind_test.jpg"),
                     (SYNTH / "gate3" / "gate3_blind_stats.json", "synthlab/gate3_blind_stats.json"),
                     (SYNTH / "gate2" / "training_curves.png", "synthlab/training_curves.png"),
                     (SYNTH / "gate2" / "gate2_val_metrics.json", "synthlab/gate2_val_metrics.json")):
        copy(src, rel)
    derive(SYNTH / "gate3" / "gate3_u50_blind_test.jpg", "synthlab/web/u50_thumb.jpg", max_edge=520)
    derive(SYNTH / "gate3" / "gate3_v24_blind_test.jpg", "synthlab/web/v24_thumb.jpg", max_edge=520)
    derive(SYNTH / "gate2" / "training_curves.png", "synthlab/web/training_curves_thumb.jpg", max_edge=520)

    # 3 · Phase-2 MILP collision-free vector A4 drawing
    for name in ("u50_v03_auto_layout_a4.svg", "u50_v03_auto_layout_a4.png", "u50_v03_auto_layout_a4.json", "stress_grid.png"):
        copy(DRAWING / name, f"drawing_v2/{name}")
    derive(DRAWING / "stress_grid.png", "drawing_v2/web/stress_grid_thumb.jpg", max_edge=520)
    derive(DRAWING / "u50_v03_auto_layout_a4.png", "drawing_v2/web/a4_thumb.jpg", max_edge=520)

    # 4 · 2D non-1:1 sketch -> 1:1 constraint solve
    for name in ("preview_before_after.png", "preview_conflict.png", "demo_summary.json"):
        copy(SKETCH / name, f"sketch2d/{name}")
    # preview_before_after.png (1430 x 1892) holds four BEFORE | AFTER rows, one per case, in demo_summary order
    rows = [(104, 556), (560, 1004), (1068, 1356), (1452, 1888)]
    cases = [c["part"] for c in json.loads((SKETCH / "demo_summary.json").read_text(encoding="utf-8"))["cases"]]
    pba = SKETCH / "preview_before_after.png"
    for part, (y0, y1) in zip(cases, rows):
        derive(pba, f"sketch2d/web/{part}_before.png", crop=(0, y0, 715, y1), fmt="PNG")
        derive(pba, f"sketch2d/web/{part}_after.png", crop=(715, y0, 1430, y1), fmt="PNG")
    pc = SKETCH / "preview_conflict.png"
    derive(pc, "sketch2d/web/conflict_before.png", crop=(0, 50, 715, 473), fmt="PNG")
    derive(pc, "sketch2d/web/conflict_after.png", crop=(715, 50, 1430, 473), fmt="PNG")

    out = _guard(DEMO / "data" / "asset_index_v04.json")
    out.write_text(json.dumps({"schema": "photocad_studio.asset_index/1", "release": "0.4.0", **index}, indent=2, ensure_ascii=False),
                   encoding="utf-8")
    print(f"copies {len(index['copies'])} (all SHA-256 identical) · derived {len(index['derived'])}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
