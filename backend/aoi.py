"""Workflow 04 · metal-surface AOI defect inspection (v0.5): SynthLab model registry + CPU-only ONNX inference.

Registry (read-only): E:\\PhotoCAD-SynthLab\\model_registry\\metal_aoi_defect\\v*/model_card.json. Every version
directory is listed; the version used for inference is the registry's `latest_accepted` if its ONNX weights verify,
otherwise the newest version whose ONNX file matches the SHA-256 in its card (v1.0 today; v1.1 is picked up
automatically once it is registered). A weight file whose hash does not match, or that is still being written, is
never loaded.

Inference: onnxruntime with providers=["CPUExecutionProvider"] only and CUDA_VISIBLE_DEVICES cleared before the
import, so no GPU is ever touched (SynthLab trains on GPU 0). numpy / onnxruntime / Pillow / scipy are optional: if
any is missing the API answers 503 `aoi_engine_unavailable` and the page shows the pre-computed results, labelled
as such. No result is ever synthesised without running the model.
"""
from __future__ import annotations

import base64
import hashlib
import io
import json
import os
import re
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SCHEMA = "photocad_studio.aoi_inspection/1"
MODELS_SCHEMA = "photocad_studio.aoi_models/1"
MODEL_ID = "metal_aoi_defect"
CLASSES = ("background", "good_metal", "scratch", "dent_pit", "burr_chip", "stain_blister")
DEFECTS = CLASSES[2:]
CLASS_CN = {"background": "背景", "good_metal": "良品金属", "scratch": "划痕", "dent_pit": "凹坑 / 针孔",
            "burr_chip": "毛刺 / 崩边", "stain_blister": "污渍 / 起泡"}
MIN_COMPONENT_PX = 25  # the model card's good-part false-positive rate is quoted at >= 25 px components
INPUT = 1024
MEAN = (0.485, 0.456, 0.406)
STD = (0.229, 0.224, 0.225)
MAX_PIXELS = 48_000_000
MAX_COMPONENTS = 60
VERSION_RE = re.compile(r"^v(\d+)(?:\.(\d+))?(?:\.(\d+))?$")


def synth_root() -> Path:
    return Path(os.environ.get("PHOTOCAD_SYNTHLAB", r"E:\PhotoCAD-SynthLab"))


def _vkey(v: str) -> tuple[int, int, int]:
    m = VERSION_RE.match(v)
    return tuple(int(g or 0) for g in m.groups()) if m else (-1, -1, -1)  # type: ignore[return-value]


def _now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


# ------------------------------------------------------------------------------------------------- SHA-256 cache
class ShaCache:
    """SHA-256 of large weight files, computed once in a background thread and cached by (path, size, mtime)."""

    def __init__(self, cache_file: Path) -> None:
        self.file = cache_file
        self.lock = threading.Lock()
        self.busy: set[str] = set()
        try:
            self.data: dict[str, str] = json.loads(cache_file.read_text(encoding="utf-8")) if cache_file.is_file() else {}
        except (OSError, json.JSONDecodeError):
            self.data = {}

    @staticmethod
    def key(p: Path) -> str:
        st = p.stat()
        return f"{p.resolve()}|{st.st_size}|{st.st_mtime_ns}"

    def get(self, p: Path, start: bool = True) -> str | None:
        k = self.key(p)
        with self.lock:
            if k in self.data:
                return self.data[k]
            if not start or k in self.busy:
                return None
            self.busy.add(k)
        threading.Thread(target=self._run, args=(p, k), daemon=True, name="aoi-sha256").start()
        return None

    def compute_now(self, p: Path) -> str:
        k = self.key(p)
        with self.lock:
            if k in self.data:
                return self.data[k]
        digest = _sha_file(p)
        self._store(k, digest)
        return digest

    def _run(self, p: Path, k: str) -> None:
        try:
            self._store(k, _sha_file(p))
        except OSError:
            pass  # file vanished / still being written: stays "pending", reported by the caller
        finally:
            with self.lock:
                self.busy.discard(k)

    def _store(self, k: str, digest: str) -> None:
        with self.lock:
            self.data[k] = digest
            try:
                self.file.parent.mkdir(parents=True, exist_ok=True)
                self.file.write_text(json.dumps(self.data, indent=1), encoding="utf-8")
            except OSError:
                pass  # the cache is an optimisation; the in-memory value is authoritative


def _sha_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 22), b""):
            h.update(chunk)
    return h.hexdigest()


# ------------------------------------------------------------------------------------------------- registry
def _fpr(image_level: dict[str, Any] | None) -> dict[str, Any]:
    il = image_level or {}
    return {"@8px": il.get("good_part_fpr@8px"), "@25px": il.get("good_part_fpr@25px"), "@64px": il.get("good_part_fpr@64px")}


def _card_summary(card: dict[str, Any]) -> dict[str, Any]:
    """Headline numbers of a model card. v1.0 cards carry `gate2_val*`; v1.1 cards (and later ones of that layout)
    carry `gate2_v11.{v1_val, v1_val_good, v11_val, v11_val_good}` plus the v1.0 model re-measured on the same sets
    (`gate2_v10_same_sets`) and the real-photo false-alarm comparison (`gate3_real_compare`). The headline values
    are always taken on the v1 validation sets, so versions stay comparable; the v1.1 extras go to `v11`."""
    m = card.get("metrics", {})
    if "gate2_v11" in m:
        return _card_summary_v11(card)
    g2 = m.get("gate2_val", {})
    good = m.get("gate2_val_good_parts", {}).get("image_level", {})
    inst = m.get("gate2_val_instance", {})
    lat = card.get("inference", {}).get("latency_ms", {})
    td = card.get("training_data", {})
    return {
        "layout": "v1.0",
        "eval_set": "datasets/aoi_v1 val (150) + val_good (100)",
        "headline": m.get("headline"),
        "mIoU_defect4": g2.get("mIoU_defect4"), "mIoU_all6": g2.get("mIoU_all6"),
        "per_class_iou": g2.get("per_class_iou", {}),
        "per_class_pixel_recall": g2.get("per_class_pixel_recall", {}),
        "good_part_fpr": {"@8px": good.get("good_part_fpr@8px"), "@25px": good.get("good_part_fpr@25px"),
                          "@64px": good.get("good_part_fpr@64px"), "n_images": m.get("gate2_val_good_parts", {}).get("n_images")},
        "good_metal_pixel_fp_rate": m.get("gate2_val_good_parts", {}).get("good_metal_fp_rate"),
        "defect_image_recall": g2.get("image_level", {}).get("defect_image_recall"),
        "instance_recall_mean@20": inst.get("mean_class_recall@20_tol1"),
        "instance_recall_per_class@20": {k: v.get("recall@20_tol1") for k, v in inst.get("per_class", {}).items()},
        "instance_recall_per_size@20": {k: v.get("recall@20_tol1") for k, v in inst.get("per_size", {}).items()},
        "latency_gpu_ms": {"bf16_1024": lat.get("bf16_1024_ms"), "fp32_1024": lat.get("fp32_1024_ms"), "device": lat.get("device")},
        "training": {"train": td.get("train"), "val": td.get("val"), "val_good_eval_only": td.get("val_good_eval_only"),
                     "real_images_used": td.get("real_images_used"), "manual_annotations": td.get("manual_annotations"),
                     "epochs": td.get("training", {}).get("epochs"), "best_epoch": td.get("training", {}).get("best_epoch")},
        "architecture": {k: card.get("architecture", {}).get(k) for k in ("name", "backbone", "head", "params_millions")},
        "pixel_scale": card.get("inference", {}).get("recommended_pixel_scale_mm"),
        "caveats": card.get("caveats", []),
        "license": card.get("license", {}),
    }


def _card_summary_v11(card: dict[str, Any]) -> dict[str, Any]:
    m = card.get("metrics", {})
    g = m.get("gate2_v11", {})
    old = m.get("gate2_v10_same_sets", {})
    v1, v1g, v11, v11g = (g.get(k, {}) for k in ("v1_val", "v1_val_good", "v11_val", "v11_val_good"))
    lat = card.get("inference", {}).get("latency_ms", {})
    td = card.get("training_data", {})
    sets = td.get("datasets", {})
    tot = lambda k: sum(int(s.get(k) or 0) for s in sets.values()) or None  # noqa: E731
    hn, hng = m.get("hard_negatives_v11_val", {}), m.get("hard_negatives_v11_val_good", {})

    def hard(group: str) -> dict[str, Any]:
        def one(src: dict[str, Any], ver: str) -> dict[str, Any] | None:
            r = (src.get(ver) or {}).get(group)
            return None if r is None else {"images": r.get("images"), "image_false_alarm_rate": r.get("image_false_alarm_rate(>=25px comp)"),
                                            "pixel_false_alarm_rate": r.get("pixel_false_alarm_rate"), "images_with_alarm": r.get("images_with_alarm")}
        return {"val": {"v1.0": one(hn, "v1.0"), "v1.1": one(hn, "v1.1")}, "val_good": {"v1.0": one(hng, "v1.0"), "v1.1": one(hng, "v1.1")}}

    g3 = m.get("gate3_real_compare", {})
    t_old = (g3.get("totals") or {}).get("v1.0", {})
    t_new = (g3.get("totals") or {}).get("v1.1", {})
    c_old, c_new = t_old.get("defect_components_ge25px_total"), t_new.get("defect_components_ge25px_total")
    return {
        "layout": "v1.1",
        "eval_set": "datasets/aoi_v1 val (150) + val_good (100) — same sets as v1.0",
        "headline": m.get("headline"),
        "mIoU_defect4": v1.get("mIoU_defect4"), "mIoU_all6": None,
        "per_class_iou": v1.get("per_class_iou", {}),
        "per_class_pixel_recall": {},
        "good_part_fpr": {**_fpr(v1g.get("image_level")), "n_images": v1g.get("n_images")},
        "good_metal_pixel_fp_rate": v1g.get("good_metal_fp_rate"),
        "defect_image_recall": (v1.get("image_level") or {}).get("defect_image_recall"),
        "instance_recall_mean@20": v1.get("instance_mean_class_recall@20_tol1"),
        "instance_recall_per_class@20": {},
        "instance_recall_per_size@20": {},
        "latency_gpu_ms": {"bf16_1024": lat.get("bf16_1024_ms"), "fp32_1024": lat.get("fp32_1024_ms"), "device": lat.get("device")},
        "training": {"train": tot("train"), "val": tot("val"), "val_good_eval_only": tot("val_good_eval_only"),
                     "real_images_used": td.get("real_images_used"), "manual_annotations": td.get("manual_annotations"),
                     "epochs": td.get("training", {}).get("epochs"), "best_epoch": td.get("training", {}).get("best_epoch"),
                     "init": td.get("training", {}).get("init"), "per_dataset": sets},
        "architecture": {k: card.get("architecture", {}).get(k) for k in ("name", "backbone", "head", "params_millions")},
        "pixel_scale": card.get("inference", {}).get("recommended_pixel_scale_mm"),
        "caveats": card.get("caveats", []),
        "license": card.get("license", {}),
        "supersedes": card.get("supersedes"),
        "description": card.get("description"),
        # v1.0 measured on exactly the same sets, as recorded in the v1.1 card (not recomputed here)
        "compare_v10": {
            "v1_val": {"mIoU_defect4": (old.get("v1_val") or {}).get("mIoU_defect4"), "per_class_iou": (old.get("v1_val") or {}).get("per_class_iou", {}),
                       "defect_image_recall": ((old.get("v1_val") or {}).get("image_level") or {}).get("defect_image_recall")},
            "v1_val_good_fpr": _fpr((old.get("v1_val_good") or {}).get("image_level")),
            "v11_val": {"mIoU_defect4": (old.get("v11_val") or {}).get("mIoU_defect4"), "per_class_iou": (old.get("v11_val") or {}).get("per_class_iou", {})},
            "v11_val_good_fpr": _fpr((old.get("v11_val_good") or {}).get("image_level")),
        },
        "v11": {
            "v11_val": {"mIoU_defect4": v11.get("mIoU_defect4"), "per_class_iou": v11.get("per_class_iou", {}),
                        "instance_recall_mean@20": v11.get("instance_mean_class_recall@20_tol1"),
                        "defect_image_recall": (v11.get("image_level") or {}).get("defect_image_recall")},
            "v11_val_good_fpr": {**_fpr(v11g.get("image_level")), "n_images": v11g.get("n_images")},
            "hard_negatives": {k: hard(k) for k in ("all distractors", "fingers (skin+glove)", "zipper chain (tape+teeth)", "fabric sheet",
                                                    "adhesive tape", "all good-surface features", "engraving + laser mark", "frosted")},
        },
        "gate3_real": {
            "sheet": g3.get("sheet"),
            "totals": g3.get("totals"),
            "components_ge25px": {"v1.0": c_old, "v1.1": c_new,
                                  "reduction_pct": round(100.0 * (c_old - c_new) / c_old, 1) if c_old and c_new is not None else None},
            "per_photo": g3.get("per_photo", []),
            "note": "defect-free real pull-tab photos: measures false alarms only (no recall)",
        } if g3 else None,
    }


class Registry:
    def __init__(self, sha: ShaCache) -> None:
        self.sha = sha

    def scan(self, start_hash: bool = True) -> dict[str, Any]:
        root = synth_root()
        reg = root / "model_registry"
        index: dict[str, Any] = {}
        idx_p = reg / "registry_index.json"
        if idx_p.is_file():
            try:
                index = json.loads(idx_p.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                index = {}
        entry = (index.get("models") or {}).get(MODEL_ID, {})
        versions: list[dict[str, Any]] = []
        mdir = reg / MODEL_ID
        for vdir in sorted((p for p in mdir.iterdir() if p.is_dir() and VERSION_RE.match(p.name)), key=lambda p: _vkey(p.name)) if mdir.is_dir() else []:
            card_p = vdir / "model_card.json"
            v: dict[str, Any] = {"version": vdir.name, "dir": str(vdir), "registered": vdir.name in (entry.get("versions") or {}),
                                 "index_status": ((entry.get("versions") or {}).get(vdir.name) or {}).get("status")}
            if not card_p.is_file():
                v.update(state="incomplete", reason="model_card.json not written yet (version still being produced)", weights=[])
                versions.append(v)
                continue
            try:
                card = json.loads(card_p.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError) as exc:
                v.update(state="invalid_card", reason=f"model_card.json unreadable: {exc}", weights=[])
                versions.append(v)
                continue
            weights = []
            for w in card.get("weights", []):
                p = (root / w["path"]).resolve()
                rec = {"format": w.get("format"), "role": w.get("role"), "path": w["path"], "bytes_expected": w.get("bytes"),
                       "sha256_expected": w.get("sha256"), "exists": p.is_file()}
                if not p.is_file():
                    rec.update(state="missing", sha256=None, verified=False)
                elif w.get("bytes") is not None and p.stat().st_size != w["bytes"]:
                    rec.update(state="size_mismatch", sha256=None, verified=False, bytes=p.stat().st_size)
                else:
                    digest = self.sha.get(p, start=start_hash and w.get("format") == "onnx")
                    rec["bytes"] = p.stat().st_size
                    if digest is None:
                        rec.update(state="pending" if w.get("format") == "onnx" else "not_checked", sha256=None, verified=None)
                    else:
                        ok = digest == (w.get("sha256") or "").lower()
                        rec.update(state="verified" if ok else "sha256_mismatch", sha256=digest, verified=ok)
                rec["_abs"] = str(p)
                weights.append(rec)
            onnx = next((w for w in weights if w["format"] == "onnx"), None)
            v.update(state="ready" if onnx and onnx["verified"] else (onnx["state"] if onnx else "no_onnx"),
                     status=card.get("status"), task=card.get("task"), created=card.get("created"),
                     classes=[{"id": c["id"], "name": c["name"], "cn": CLASS_CN.get(c["name"], c["name"]), "desc": c.get("desc", "")} for c in card.get("classes", [])],
                     input=card.get("input", {}), output=card.get("output", {}), summary=_card_summary(card),
                     weights=weights, card_path=str(card_p))
            versions.append(v)
        latest_acc = entry.get("latest_accepted")
        active, reason = None, "no version with SHA-256-verified ONNX weights"
        ready = [v for v in versions if v.get("state") == "ready"]
        if latest_acc and any(v["version"] == latest_acc for v in ready):
            active, reason = latest_acc, f"registry latest_accepted = {latest_acc}"
        elif ready:
            active = ready[-1]["version"]
            reason = f"newest version with verified ONNX weights (registry has no accepted version; status {ready[-1].get('status')})"
        pending = [v["version"] for v in versions if v.get("state") in ("pending",)]
        return {"registry_root": str(reg), "registry_index": bool(index), "registry_verified_sha256": index.get("verified_sha256"),
                "latest_accepted": latest_acc, "versions": versions, "active_version": active, "active_reason": reason,
                "hash_pending": pending,
                "other_models": [{"model_id": k, "latest_accepted": m.get("latest_accepted"),
                                  "versions": {vk: {"status": vv.get("status"), "headline": vv.get("headline")} for vk, vv in (m.get("versions") or {}).items()}}
                                 for k, m in (index.get("models") or {}).items() if k != MODEL_ID]}


# ------------------------------------------------------------------------------------------------- engine
class Engine:
    def __init__(self, registry: Registry, threads: int | None = None) -> None:
        self.registry = registry
        self.threads = threads or int(os.environ.get("PHOTOCAD_AOI_THREADS", "8"))
        self.lock = threading.Lock()
        self.sessions: dict[str, Any] = {}
        self._probe: dict[str, Any] | None = None

    def probe(self) -> dict[str, Any]:
        """Which optional packages are importable; never raises."""
        if self._probe is not None:
            return self._probe
        os.environ["CUDA_VISIBLE_DEVICES"] = ""  # before onnxruntime is imported: this process never sees a GPU
        info: dict[str, Any] = {"available": False, "device": "cpu", "providers": ["CPUExecutionProvider"], "threads": self.threads}
        missing = []
        try:
            import numpy  # noqa: F401
            info["numpy"] = numpy.__version__
        except ImportError:
            missing.append("numpy")
        try:
            import PIL  # noqa: F401
            info["pillow"] = PIL.__version__
        except ImportError:
            missing.append("Pillow")
        try:
            import onnxruntime as ort
            info["onnxruntime"] = ort.__version__
            info["providers_installed"] = ort.get_available_providers()
        except ImportError:
            missing.append("onnxruntime")
        try:
            import scipy  # noqa: F401
            info["scipy"] = scipy.__version__
        except ImportError:
            info["scipy"] = None  # components are then counted with a slower pure-numpy fallback
        info["available"] = not missing
        info["reason"] = None if not missing else f"missing Python packages: {', '.join(missing)}"
        self._probe = info
        return info

    def _session(self, version: dict[str, Any]) -> Any:
        onnx = next(w for w in version["weights"] if w["format"] == "onnx")
        key = f"{onnx['_abs']}|{onnx['sha256']}"
        if key in self.sessions:
            return self.sessions[key]
        import onnxruntime as ort
        so = ort.SessionOptions()
        so.intra_op_num_threads = self.threads
        so.inter_op_num_threads = 1
        so.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        s = ort.InferenceSession(onnx["_abs"], sess_options=so, providers=["CPUExecutionProvider"])
        if s.get_providers() != ["CPUExecutionProvider"]:
            raise RuntimeError(f"refusing non-CPU providers {s.get_providers()}")
        self.sessions = {key: s}  # keep a single model in memory
        return s

    def active(self) -> tuple[dict[str, Any] | None, dict[str, Any]]:
        reg = self.registry.scan()
        v = next((x for x in reg["versions"] if x["version"] == reg["active_version"]), None)
        return v, reg

    def warmup(self) -> dict[str, Any]:
        info = self.probe()
        if not info["available"]:
            return {"loaded": False, "reason": info["reason"]}
        v, reg = self.active()
        if v is None:
            # hash still being computed: do it now (blocking) for the newest ready-looking version
            for cand in reversed(reg["versions"]):
                onnx = next((w for w in cand.get("weights", []) if w["format"] == "onnx" and w["exists"]), None)
                if onnx and onnx["state"] == "pending":
                    self.registry.sha.compute_now(Path(onnx["_abs"]))
                    v, reg = self.active()
                    break
        if v is None:
            return {"loaded": False, "reason": reg["active_reason"]}
        t0 = time.perf_counter()
        with self.lock:
            self._session(v)
        return {"loaded": True, "version": v["version"], "load_ms": round((time.perf_counter() - t0) * 1000, 1)}

    # -- inference ----------------------------------------------------------------------------------------------
    def inspect(self, image_bytes: bytes, *, source: dict[str, Any], gt_mask: Path | None = None) -> dict[str, Any]:
        info = self.probe()
        if not info["available"]:
            raise EngineUnavailable(info["reason"])
        v, reg = self.active()
        if v is None:
            self.warmup()
            v, reg = self.active()
        if v is None:
            raise EngineUnavailable(reg["active_reason"])
        import numpy as np
        from PIL import Image, ImageOps

        t0 = time.perf_counter()
        try:
            im = Image.open(io.BytesIO(image_bytes))
            if im.width * im.height > MAX_PIXELS:
                raise BadImage(f"image has {im.width * im.height} pixels (limit {MAX_PIXELS})")
            im = ImageOps.exif_transpose(im).convert("RGB")
        except BadImage:
            raise
        except Exception as exc:  # PIL raises many types for broken / unsupported files
            raise BadImage(f"cannot decode the image: {type(exc).__name__}") from None
        w0, h0 = im.size
        t_dec = time.perf_counter()
        s = INPUT / max(w0, h0)
        rw, rh = max(1, round(w0 * s)), max(1, round(h0 * s))
        imr = im.resize((rw, rh), Image.LANCZOS) if (rw, rh) != (w0, h0) else im
        a = np.asarray(imr, dtype=np.float32) / 255.0
        if (rh, rw) != (INPUT, INPUT):
            a = np.pad(a, ((0, INPUT - rh), (0, INPUT - rw), (0, 0)), mode="reflect" if min(rh, rw) > 1 else "edge")
        x = ((a - np.asarray(MEAN, np.float32)) / np.asarray(STD, np.float32)).transpose(2, 0, 1)[None].astype(np.float32)
        t_pre = time.perf_counter()
        with self.lock:
            sess = self._session(v)
            t_run0 = time.perf_counter()
            logits = sess.run(None, {sess.get_inputs()[0].name: x})[0][0, :, :rh, :rw]
            t_run = time.perf_counter()
        z = logits - logits.max(axis=0, keepdims=True)
        e = np.exp(z, dtype=np.float32)
        prob = e / e.sum(axis=0, keepdims=True)
        label = logits.argmax(axis=0).astype(np.uint8)
        counts = np.bincount(label.ravel(), minlength=len(CLASSES))
        n = int(label.size)
        part_px = int(counts[1:].sum())
        defect_px = int(counts[2:].sum())
        comps = _components(label, prob)
        kept = [c for c in comps if c["area_px"] >= MIN_COMPONENT_PX]
        by_class = {d: sum(1 for c in kept if c["class"] == d) for d in DEFECTS}
        verdict = "pass" if not kept else "review"
        heat = {}
        for ci, d in enumerate(DEFECTS, start=2):
            heat[d] = _png_data_url(np.clip(prob[ci] * 255.0 + 0.5, 0, 255).astype(np.uint8))
        out: dict[str, Any] = {
            "schema": SCHEMA, "mode": "live_cpu", "created": _now_iso(), "source": source,
            "model": {"model_id": MODEL_ID, "version": v["version"], "status": v.get("status"),
                      "onnx_sha256": next(w for w in v["weights"] if w["format"] == "onnx")["sha256"], "sha256_verified": True,
                      "selected_because": reg["active_reason"]},
            "engine": {"runtime": f"onnxruntime {info.get('onnxruntime')}", "providers": ["CPUExecutionProvider"], "device": "cpu",
                       "threads": self.threads, "cuda_visible_devices": os.environ.get("CUDA_VISIBLE_DEVICES", "")},
            "image": {"width": w0, "height": h0, "processed_width": rw, "processed_height": rh, "scale": round(s, 6),
                      "input": f"1x3x{INPUT}x{INPUT} (long side resized to {INPUT}, reflect-padded, ImageNet-normalised)"},
            "timing_ms": {"decode": _ms(t0, t_dec), "preprocess": _ms(t_dec, t_pre), "inference": _ms(t_run0, t_run),
                          "postprocess": _ms(t_run, time.perf_counter()), "total": None},
            "class_pixels": {c: int(counts[i]) for i, c in enumerate(CLASSES)},
            "class_pct_of_image": {c: round(100.0 * counts[i] / n, 4) for i, c in enumerate(CLASSES)},
            "part_px": part_px, "defect_px": defect_px,
            "defect_pct_of_part": round(100.0 * defect_px / part_px, 4) if part_px else None,
            "defect_pct_by_class_of_part": {d: (round(100.0 * counts[i] / part_px, 4) if part_px else None) for i, d in enumerate(CLASSES) if d in DEFECTS},
            "components": kept[:MAX_COMPONENTS], "components_total": len(kept), "components_by_class": by_class,
            "components_below_threshold": len(comps) - len(kept),
            "verdict": {"state": verdict, "rule": f"any predicted defect component >= {MIN_COMPONENT_PX} px -> review (good-part FPR is quoted at this size in the model card)",
                        "min_component_px": MIN_COMPONENT_PX},
            "masks": {"label_png": _png_data_url(label), "heat_png": heat, "encoding": "label: uint8 class id per pixel; heat: uint8 = round(255 x softmax probability)"},
        }
        if gt_mask is not None and gt_mask.is_file():
            out["ground_truth"] = _gt_compare(label, np.asarray(Image.open(gt_mask)), (rw, rh))
        out["timing_ms"]["total"] = _ms(t0, time.perf_counter())
        return out


class EngineUnavailable(Exception):
    pass


class BadImage(Exception):
    pass


def _ms(a: float, b: float) -> float:
    return round((b - a) * 1000.0, 1)


def _png_data_url(arr) -> str:
    from PIL import Image

    buf = io.BytesIO()
    Image.fromarray(arr, mode="L").save(buf, format="PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def _components(label, prob) -> list[dict[str, Any]]:
    import numpy as np

    out = []
    try:
        from scipy import ndimage

        def lab(mask):
            return ndimage.label(mask, structure=np.ones((3, 3), dtype=bool))

        def objs(lbl):
            return ndimage.find_objects(lbl)
    except ImportError:
        lab, objs = _label_numpy, _find_objects_numpy
    for ci, d in enumerate(DEFECTS, start=2):
        mask = label == ci
        if not mask.any():
            continue
        lbl, nlab = lab(mask)
        for k, sl in enumerate(objs(lbl), start=1):
            if sl is None:
                continue
            sub = lbl[sl] == k
            area = int(sub.sum())
            out.append({"class": d, "area_px": area,
                        "bbox": [int(sl[1].start), int(sl[0].start), int(sl[1].stop), int(sl[0].stop)],
                        "mean_prob": round(float(prob[ci][sl][sub].mean()), 4)})
    out.sort(key=lambda c: -c["area_px"])
    return out


def _label_numpy(mask):  # 8-connected labelling without scipy (slow but correct)
    import numpy as np

    lbl = np.zeros(mask.shape, dtype=np.int32)
    n = 0
    ys, xs = np.nonzero(mask)
    for y0, x0 in zip(ys.tolist(), xs.tolist()):
        if lbl[y0, x0]:
            continue
        n += 1
        stack = [(y0, x0)]
        lbl[y0, x0] = n
        while stack:
            y, x = stack.pop()
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    yy, xx = y + dy, x + dx
                    if 0 <= yy < mask.shape[0] and 0 <= xx < mask.shape[1] and mask[yy, xx] and not lbl[yy, xx]:
                        lbl[yy, xx] = n
                        stack.append((yy, xx))
    return lbl, n


def _find_objects_numpy(lbl):
    import numpy as np

    out = []
    for k in range(1, int(lbl.max()) + 1):
        ys, xs = np.nonzero(lbl == k)
        out.append((slice(int(ys.min()), int(ys.max()) + 1), slice(int(xs.min()), int(xs.max()) + 1)) if len(ys) else None)
    return out


def _gt_compare(label, gt, size: tuple[int, int]) -> dict[str, Any]:
    import numpy as np
    from PIL import Image

    if gt.shape != label.shape:
        gt = np.asarray(Image.fromarray(gt).resize(size, Image.NEAREST))
    per = {}
    for ci, c in enumerate(CLASSES):
        p, g = label == ci, gt == ci
        inter, union = int((p & g).sum()), int((p | g).sum())
        if g.any() or p.any():
            per[c] = {"iou": round(inter / union, 4) if union else None, "gt_px": int(g.sum()), "pred_px": int(p.sum()),
                      "recall": round(inter / int(g.sum()), 4) if g.any() else None}
    gd, pd = gt >= 2, label >= 2
    union = int((gd | pd).sum())
    return {"per_class": per, "defect_any": {"iou": round(int((gd & pd).sum()) / union, 4) if union else None,
                                             "note": None if union else "no defect pixels in prediction or ground truth (IoU undefined; both say pass)",
                                             "gt_px": int(gd.sum()), "pred_px": int(pd.sum())},
            "gt_defect_classes": [c for i, c in enumerate(CLASSES) if i >= 2 and (gt == i).any()],
            "gt_verdict": "review" if gd.any() else "pass"}


def strip_private(doc: Any) -> Any:
    """Drop internal absolute paths (keys starting with '_') before a registry document leaves the server."""
    if isinstance(doc, dict):
        return {k: strip_private(v) for k, v in doc.items() if not k.startswith("_")}
    if isinstance(doc, list):
        return [strip_private(v) for v in doc]
    return doc
