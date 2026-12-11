"""Copy the real U50 v0.3 release material into public/demo/ (read-only on the source side).

Source folders are only ever opened for reading. Every byte-identical copy is checked by SHA-256
against the source afterwards; web-sized derivatives (downscaled JPEG/PNG) are written next to them
and recorded in public/demo/data/asset_index.json.

Run with any Python that has Pillow (the photo-lab zipper-cad env is fine):
    python -B -I tools/prepare_demo_assets.py
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import sys
from pathlib import Path

from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = None

STUDIO = Path(__file__).resolve().parents[1]
DEMO = STUDIO / "public" / "demo"
RELEASE = Path(r"E:\DWG-2D-3D-cache\photocad_phase0_fable\RELEASE_v0.3_u50_client_ready")
PHOTOS = Path(r"E:\DWG-2D-3D-runs\stage2-demo-v1-selftest\UNVERIFIED_run14_v2_hd\u50_v2_photos")

# Safety: never write anywhere but inside the studio tree.
PROTECTED_PREFIXES = ("e:\\photocad-core", "e:\\photocad-synthlab", "e:\\dwg-2d-3d")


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


index: dict[str, list[dict]] = {"copies": [], "derived": []}


def copy(src: Path, dst_rel: str) -> Path:
    dst = _guard(DEMO / dst_rel)
    shutil.copyfile(src, dst)
    s, d = sha256(src), sha256(dst)
    if s != d:
        raise SystemExit(f"sha mismatch after copy: {src}")
    index["copies"].append({"src": str(src), "dst": f"/demo/{dst_rel}", "bytes": dst.stat().st_size, "sha256": d})
    return dst


def derive(src: Path, dst_rel: str, *, max_edge: int | None, fmt: str = "JPEG", quality: int = 86,
           crop: tuple[int, int, int, int] | None = None, transpose: bool = True) -> Path:
    dst = _guard(DEMO / dst_rel)
    with Image.open(src) as im:
        if transpose:
            im = ImageOps.exif_transpose(im)
        if crop is not None:
            im = im.crop(crop)
        im = im.convert("RGB")
        if max_edge and max(im.size) > max_edge:
            im.thumbnail((max_edge, max_edge), Image.LANCZOS)
        kw = {"quality": quality, "optimize": True, "progressive": True} if fmt == "JPEG" else {"optimize": True}
        im.save(dst, fmt, **kw)
        size = im.size
    index["derived"].append({"src": str(src), "dst": f"/demo/{dst_rel}", "w": size[0], "h": size[1],
                             "bytes": dst.stat().st_size, "crop": crop})
    return dst


def find_panels(path: Path, n: int = 3) -> list[tuple[int, int, int, int]]:
    """Locate the n side-by-side panels of a track-1 evidence sheet (bright panels on a dark page)."""
    with Image.open(path) as im:
        g = im.convert("L")
        w, h = g.size
        px = g.load()
        y0, y1 = int(h * 0.35), int(h * 0.65)
        col_bright = []
        for x in range(w):
            s = 0
            for y in range(y0, y1, 4):
                s += px[x, y]
            col_bright.append(s / len(range(y0, y1, 4)))
        runs, inside, start = [], False, 0
        for x, v in enumerate(col_bright + [0]):
            if v > 40 and not inside:
                inside, start = True, x
            elif v <= 40 and inside:
                inside = False
                if x - start > w * 0.15:
                    runs.append((start, x))
        if len(runs) != n:
            raise SystemExit(f"expected {n} panels in {path.name}, found {runs}")
        x_mid = (runs[0][0] + runs[0][1]) // 2
        rows = [px[x_mid, y] for y in range(h)]
        # vertical extent: the long bright run through the panel centre line
        best, cur, cs = (0, 0), 0, 0
        for y, v in enumerate(rows + [0]):
            if v > 40:
                if cur == 0:
                    cs = y
                cur += 1
            else:
                if cur > best[1] - best[0]:
                    best = (cs, cs + cur)
                cur = 0
        return [(a, best[0], b, best[1]) for a, b in runs]


def main() -> None:
    # 1. deliverables (byte-identical)
    for name in ("ykk_u50_v2-creo12_4.stp", "ykk_u50_v2-creo12_4.pdf", "ykk_u50_v2-creo12_4.prt",
                 "ykk_u50_v2-creo12_4.drw", "creo_build_plan.json", "stage2_coldstart.spec.json"):
        copy(RELEASE / "deliver" / name, f"deliver/{name}")
    copy(RELEASE / "DELIVERY_MANIFEST.json", "deliver/DELIVERY_MANIFEST.json")
    copy(RELEASE / "SHA256SUMS.txt", "deliver/SHA256SUMS.txt")

    # 2. reports the UI reads
    data_src = {
        "DELIVERY_MANIFEST.json": RELEASE / "DELIVERY_MANIFEST.json",
        "tail_hole_wall_section.json": RELEASE / "tail_hole_wall_section.json",
        "reprojection_report.json": RELEASE / "acceptance_views" / "reprojection" / "reprojection_report.json",
        "draft_heatmap.json": RELEASE / "acceptance_views" / "draft_heatmap" / "draft_heatmap.json",
        "verify_report.json": RELEASE / "qwen4_max_blind_audit" / "verify_report.json",
        "intake_gate_report.json": RELEASE / "qwen4_max_blind_audit" / "intake" / "intake_gate_report.json",
        "track0_geom_metrics.json": RELEASE / "qwen4_max_blind_audit" / "track0" / "track0_geom_metrics.json",
        "track2_spectral_metrics.json": RELEASE / "qwen4_max_blind_audit" / "track2" / "track2_spectral_metrics.json",
        "vlm_blind_audit_parsed.json": RELEASE / "qwen4_max_blind_audit" / "track1" / "vlm_blind_audit_parsed.json",
        "QWEN4_MAX_AUDIT_SUMMARY.md": RELEASE / "qwen4_max_blind_audit" / "QWEN4_MAX_AUDIT_SUMMARY.md",
    }
    for name, src in data_src.items():
        copy(src, f"data/{name}")

    # 3. photos: originals byte-identical (ASCII names) + EXIF-upright web versions
    photos = {
        "v2_front_bare": "金属_正面_底板V2.jpg",
        "v2_side_bare": "金属_侧面_底板V2.jpg",
        "v2_oblique_phone_sharp": "金属_斜视_底板V2_手机对焦准.jpg",
        "v2_oblique_cam_blur": "金属_斜视_底板V2_相机对焦不准.jpg",
    }
    for vid, cn in photos.items():
        src = PHOTOS / cn
        copy(src, f"photos/{vid}.jpg")
        derive(src, f"photos_web/{vid}.jpg", max_edge=1800, quality=86)
        derive(src, f"photos_web/{vid}_thumb.jpg", max_edge=520, quality=82)

    # 4. acceptance views
    rp = RELEASE / "acceptance_views" / "reprojection"
    for stem in ("front_v2_front_bare_whole", "front_v2_front_bare_head", "front_v2_front_bare_tail",
                 "oblique_v2_oblique_phone_sharp_whole", "oblique_v2_oblique_phone_sharp_head",
                 "oblique_v2_oblique_phone_sharp_tail"):
        derive(rp / f"{stem}.png", f"views/reprojection/{stem}.jpg", max_edge=2400, quality=88, transpose=False)
    dh = RELEASE / "acceptance_views" / "draft_heatmap"
    for stem in ("draft_front", "draft_back", "draft_closeup_H01_head_end", "draft_closeup_H01_tail_end",
                 "draft_closeup_H02_head_end", "draft_closeup_H02_tail_end"):
        copy(dh / f"{stem}.png", f"views/draft_heatmap/{stem}.png")

    t1 = RELEASE / "qwen4_max_blind_audit" / "track1"
    for f in sorted(t1.glob("*.jpg")):
        copy(f, f"views/track1/{f.name}")
    pbr = t1 / "pbr_relight"
    for name in ("aligned_real_front.png", "front_pbr_rgb.png", "front_pbr_mask.png", "aligned_real_side.png",
                 "oblique_pbr_rgb.png"):
        copy(pbr / name, f"views/pbr/{name}")
    t2 = RELEASE / "qwen4_max_blind_audit" / "track2" / "cards"
    for f in sorted(t2.glob("*.png")):
        derive(f, f"views/track2/{f.stem}.jpg", max_edge=2092, quality=86, transpose=False)

    # 5. slider pair from the same-pose evidence sheet: panel 1 (real, aligned) vs panel 2 (CAD contour overlay)
    sheet = t1 / "05_same_pose_front_overlay.jpg"
    panels = find_panels(sheet, 3)
    w0 = min(p[2] - p[0] for p in panels)
    h0 = min(p[3] - p[1] for p in panels)
    names = ("pair_real_aligned.jpg", "pair_cad_contour.jpg", "pair_cad_pbr.jpg")
    for (x0, y0, _x1, _y1), nm in zip(panels, names):
        derive(sheet, f"views/slider/{nm}", max_edge=None, quality=92, crop=(x0, y0, x0 + w0, y0 + h0), transpose=False)
    index["slider_panels"] = [list(p) for p in panels]

    # 5b. label-free contour overlay: the sheet's panel 2 is pixel-aligned with aligned_real_front.png
    #     (panel 1 == that PNG apart from its caption). Keep the drawn contour pixels, drop the caption box.
    import numpy as np
    real = np.asarray(Image.open(pbr / "aligned_real_front.png").convert("RGB")).astype(np.int16)
    cont = np.asarray(Image.open(DEMO / "views" / "slider" / "pair_cad_contour.jpg").convert("RGB")).astype(np.int16)
    if real.shape != cont.shape:
        raise SystemExit(f"slider pair shape mismatch {real.shape} vs {cont.shape}")
    take = np.abs(cont - real).max(axis=2) > 18
    take[:58, :300] = False  # caption box of the evidence sheet
    comp = np.where(take[..., None], cont, real).astype(np.uint8)
    dst = _guard(DEMO / "views" / "slider" / "pair_cad_contour_clean.png")
    Image.fromarray(comp).save(dst, "PNG", optimize=True)
    index["derived"].append({"src": str(sheet), "dst": "/demo/views/slider/pair_cad_contour_clean.png",
                             "w": int(comp.shape[1]), "h": int(comp.shape[0]), "bytes": dst.stat().st_size,
                             "crop": "panel2 contour pixels over aligned_real_front.png, caption removed"})

    # 5c. landscape copies for the wide comparison stage (rotated 90° CCW, pixel-exact, no resampling)
    for src_rel, dst_rel in (("views/pbr/aligned_real_front.png", "views/slider/l_real_front.png"),
                             ("views/slider/pair_cad_contour_clean.png", "views/slider/l_cad_contour.png"),
                             ("views/pbr/front_pbr_rgb.png", "views/slider/l_cad_pbr.png")):
        dst = _guard(DEMO / dst_rel)
        with Image.open(DEMO / src_rel) as im:
            im.convert("RGB").transpose(Image.Transpose.ROTATE_90).save(dst, "PNG", optimize=True)
        index["derived"].append({"src": f"/demo/{src_rel}", "dst": f"/demo/{dst_rel}", "w": 1120, "h": 560,
                                 "bytes": dst.stat().st_size, "crop": "rotate 90 ccw"})

    # 6. gallery thumbnails (≤ 480 px) for every evidence image
    for f in sorted((DEMO / "views").rglob("*")):
        if f.suffix.lower() not in (".png", ".jpg") or "slider" in f.parts:
            continue
        rel = f.relative_to(DEMO / "views").with_suffix(".jpg")
        derive(f, f"views_thumb/{rel.as_posix()}", max_edge=480, quality=80, transpose=False)

    out = _guard(DEMO / "data" / "asset_index.json")
    out.write_text(json.dumps(index, ensure_ascii=False, indent=2), encoding="utf-8")
    total = sum(e["bytes"] for e in index["copies"]) + sum(e["bytes"] for e in index["derived"])
    print(f"copies={len(index['copies'])} derived={len(index['derived'])} total_bytes={total}")
    print("slider panels:", panels)


if __name__ == "__main__":
    sys.exit(main())
