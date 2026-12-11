"""Run the real metal_aoi_defect ONNX model (CPU only) on every AOI preset and store the results for offline mode.

Output: public/demo/aoi/precomputed/<sample_id>.json (+ <sample_id>_label.png, <sample_id>_<class>.png) and index.json.
Each JSON is exactly what POST /api/aoi/inspect returned for that sample, with the mask data URLs swapped for files;
the page labels these "预计算（离线）" and shows when / with which model version and ONNX SHA-256 they were made.
They are produced by the model, never edited by hand: re-run this script after a new model version is registered.

    py -3 -B -I tools/precompute_aoi.py            (system Python: onnxruntime CPU build; GPU is never used)
"""
from __future__ import annotations

import base64
import json
import os
import sys
import time
from pathlib import Path

os.environ["CUDA_VISIBLE_DEVICES"] = ""  # before onnxruntime is imported anywhere
STUDIO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(STUDIO / "backend"))
sys.dont_write_bytecode = True

import v05 as V5  # noqa: E402

DEMO = STUDIO / "public" / "demo"
OUT = DEMO / "aoi" / "precomputed"


def main() -> int:
    svc = V5.V05(STUDIO, DEMO, STUDIO / "dist")
    t0 = time.perf_counter()
    w = svc.aoi_warmup()
    print(f"[aoi] warmup: {w}", flush=True)
    if not w.get("loaded"):
        print("[aoi] engine not available: nothing written", file=sys.stderr)
        return 1
    OUT.mkdir(parents=True, exist_ok=True)
    samples = svc.aoi_samples()["samples"]
    rows = []
    for s in samples:
        r = svc.engine.inspect(svc._demo_path(s["image"]).read_bytes(),
                               source={"kind": "sample", "sample_id": s["id"], "title": s.get("label"), "origin": s.get("kind"), "has_gt": bool(s.get("has_gt")), "url": s["image"]},
                               gt_mask=svc._demo_path(s.get("gt_mask")))
        masks = r["masks"]
        files = {}
        for key, url in [("label", masks["label_png"])] + list(masks["heat_png"].items()):
            fn = f"{s['id']}_{key}.png"
            (OUT / fn).write_bytes(base64.b64decode(url.split(",", 1)[1]))
            files[key] = f"/demo/aoi/precomputed/{fn}"
        r["masks"] = {"label_png": files["label"], "heat_png": {k: files[k] for k in masks["heat_png"]}, "encoding": masks["encoding"]}
        (OUT / f"{s['id']}.json").write_text(json.dumps(r, ensure_ascii=False, indent=1), encoding="utf-8")
        gt = r.get("ground_truth")
        rows.append({"id": s["id"], "verdict": r["verdict"]["state"], "defect_pct_of_part": r["defect_pct_of_part"],
                     "components": r["components_total"], "inference_ms": r["timing_ms"]["inference"],
                     "gt_verdict": gt and gt["gt_verdict"], "defect_iou": gt and gt["defect_any"]["iou"]})
        print(f"[aoi] {s['id']:<16} {r['verdict']['state']:<6} defect {r['defect_pct_of_part']}% of part · "
              f"{r['components_total']} comps · infer {r['timing_ms']['inference']} ms"
              + (f" · GT {gt['gt_verdict']} IoU {gt['defect_any']['iou']}" if gt else ""), flush=True)
    model = r["model"]
    (OUT / "index.json").write_text(json.dumps({
        "schema": "photocad_studio.aoi_precomputed/1", "created": r["created"], "model": model, "engine": r["engine"],
        "note": "outputs of the real ONNX model on the CPU, stored for offline viewing; not edited",
        "samples": rows, "seconds": round(time.perf_counter() - t0, 1)}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"[aoi] {len(rows)} samples with {model['version']} ({model['onnx_sha256'][:12]}) in {time.perf_counter() - t0:.1f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
