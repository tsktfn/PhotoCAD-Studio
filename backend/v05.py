"""v0.5 service layer behind /api/aoi/*, /api/drawing-std/*, /api/sketch2d/solve and /api/assets/v05/*.

Kept apart from server.py so the HTTP handler only routes. Everything here is read-only towards PhotoCAD-Core,
PhotoCAD-SynthLab and DWG-2D-3D-cache; writes go to .cache/ (SHA-256 cache, live sketch DXFs) and, for the asset
refresh entry, to public/demo (+ the dist/demo mirror) through tools/prepare_v05_assets.py, which refuses any other
target.
"""
from __future__ import annotations

import base64
import binascii
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any

import aoi as A
import sketch_live as K
import standards as STD

DATA_URL_RE = re.compile(r"^data:image/(png|jpeg|jpg|webp|bmp);base64,", re.I)
MAX_UPLOAD_BYTES = 16 * 1024 * 1024  # decoded image bytes
MAX_INSPECT_BODY = 24 * 1024 * 1024  # JSON body carrying a base64 data URL
REFRESH_GROUPS = ("v24", "synth_bridge", "drawing_std", "aoi")


class V05Error(Exception):
    def __init__(self, status: int, code: str, message: str, extra: dict[str, Any] | None = None) -> None:
        super().__init__(message)
        self.status, self.code, self.message, self.extra = status, code, message, extra or {}


class V05:
    def __init__(self, root: Path, demo: Path, dist: Path) -> None:
        self.root, self.demo, self.dist = root, demo, dist
        cache = root / ".cache"
        self.sha = A.ShaCache(cache / "aoi_sha256.json")
        self.registry = A.Registry(self.sha)
        self.engine = A.Engine(self.registry)
        self.sketch = K.LiveSolver(cache / "sketch2d_live")
        self.refresh_lock = threading.Lock()
        self.last_refresh: dict[str, Any] | None = None

    # -- health ------------------------------------------------------------------------------------------------
    def health(self) -> dict[str, Any]:
        reg = self.registry.scan(start_hash=True)
        probe = self.engine.probe()
        return {"aoi": {"engine_available": probe["available"], "device": "cpu", "reason": probe["reason"],
                        "versions": [v["version"] for v in reg["versions"]], "active_version": reg["active_version"],
                        "hash_pending": reg["hash_pending"]},
                "drawing_std": {"sheets": STD.build_summary(self.demo)["totals"]["sheets"]},
                "sketch2d_live": {"core": self.sketch.core.status()}}

    # -- AOI ---------------------------------------------------------------------------------------------------
    def aoi_models(self) -> dict[str, Any]:
        reg = self.registry.scan(start_hash=True)
        probe = self.engine.probe()
        pre = self.demo / "aoi" / "precomputed" / "index.json"
        return {"schema": A.MODELS_SCHEMA, "model_id": A.MODEL_ID, "classes": [{"name": c, "cn": A.CLASS_CN[c]} for c in A.CLASSES],
                "defect_classes": list(A.DEFECTS), **A.strip_private(reg),
                "engine": {**probe, "loaded_sessions": len(self.engine.sessions)},
                "precomputed": _read_json(pre) if pre.is_file() else None,
                "policy": {"gpu": "never: providers=['CPUExecutionProvider'], CUDA_VISIBLE_DEVICES='' (SynthLab trains on GPU 0)",
                           "selection": "registry latest_accepted if its ONNX verifies, else the newest version whose ONNX matches its card SHA-256",
                           "verdict": f"review if any defect component >= {A.MIN_COMPONENT_PX} px, else pass"}}

    def aoi_samples(self) -> dict[str, Any]:
        idx = self.demo / "aoi" / "samples" / "index.json"
        if not idx.is_file():
            raise V05Error(404, "aoi_samples_missing", "public/demo/aoi/samples/index.json is missing: run tools/prepare_v05_assets.py")
        doc = _read_json(idx)
        pre_dir = self.demo / "aoi" / "precomputed"
        for s in doc.get("samples", []):
            s["precomputed"] = f"/demo/aoi/precomputed/{s['id']}.json" if (pre_dir / f"{s['id']}.json").is_file() else None
        return doc

    def _sample(self, sid: str) -> dict[str, Any]:
        if not isinstance(sid, str) or not re.fullmatch(r"[a-z0-9_]{1,64}", sid):
            raise V05Error(400, "bad_sample_id", "sample_id must match [a-z0-9_]{1,64}")
        for s in self.aoi_samples().get("samples", []):
            if s["id"] == sid:
                return s
        raise V05Error(404, "sample_not_found", f"no AOI sample {sid!r}")

    def _demo_path(self, url: str | None) -> Path | None:
        if not url:
            return None
        p = (self.demo / url.removeprefix("/demo/")).resolve()
        p.relative_to(self.demo.resolve())  # never outside public/demo
        return p

    def aoi_inspect(self, body: Any) -> dict[str, Any]:
        if not isinstance(body, dict):
            raise V05Error(400, "invalid_body", "expected a JSON object {sample_id} or {image: data URL, name}")
        mode = body.get("mode", "live")
        if mode not in ("live", "precomputed"):
            raise V05Error(400, "bad_mode", "mode must be live or precomputed")
        sid = body.get("sample_id")
        if sid is not None:
            s = self._sample(sid)
            if mode == "precomputed":
                return self._precomputed(s, reason="requested")
            img = self._demo_path(s["image"])
            gt = self._demo_path(s.get("gt_mask"))
            src = {"kind": "sample", "sample_id": s["id"], "title": s.get("label"), "origin": s.get("kind"), "has_gt": bool(s.get("has_gt")), "url": s["image"]}
            try:
                return self.engine.inspect(img.read_bytes(), source=src, gt_mask=gt)
            except A.EngineUnavailable as exc:
                return self._precomputed(s, reason=str(exc))
        data = body.get("image")
        if not isinstance(data, str) or not DATA_URL_RE.match(data):
            raise V05Error(400, "bad_image", "image must be a data:image/(png|jpeg|webp|bmp);base64,... URL")
        try:
            raw = base64.b64decode(data.split(",", 1)[1], validate=True)
        except (binascii.Error, ValueError):
            raise V05Error(400, "bad_image", "image data URL is not valid base64") from None
        if len(raw) > MAX_UPLOAD_BYTES:
            raise V05Error(413, "image_too_large", f"decoded image is {len(raw)} bytes (limit {MAX_UPLOAD_BYTES})")
        name = str(body.get("name") or "upload")[:120]
        try:
            return self.engine.inspect(raw, source={"kind": "upload", "name": name, "bytes": len(raw)})
        except A.EngineUnavailable as exc:
            raise V05Error(503, "aoi_engine_unavailable", f"CPU ONNX engine unavailable: {exc}. Uploaded images need the live engine; "
                                                         "preset samples fall back to their pre-computed results.",
                           {"mode": "offline_preset"}) from None
        except A.BadImage as exc:
            raise V05Error(400, "bad_image", str(exc)) from None

    def _precomputed(self, s: dict[str, Any], reason: str) -> dict[str, Any]:
        p = self.demo / "aoi" / "precomputed" / f"{s['id']}.json"
        if not p.is_file():
            raise V05Error(503, "aoi_engine_unavailable", f"CPU ONNX engine unavailable ({reason}) and no pre-computed result for {s['id']}",
                           {"mode": "offline_preset"})
        doc = _read_json(p)
        doc["mode"] = "precomputed"
        doc["precomputed_reason"] = reason
        return doc

    def aoi_warmup(self) -> dict[str, Any]:
        return self.engine.warmup()

    # -- drawing standards -------------------------------------------------------------------------------------
    def standards(self) -> dict[str, Any]:
        doc = STD.build_summary(self.demo)
        if not doc["totals"]["sheets"]:
            raise V05Error(404, "drawing_std_missing", "public/demo/drawing_std is empty: run tools/prepare_v05_assets.py")
        return doc

    # -- 2D live solve -----------------------------------------------------------------------------------------
    def sketch_solve(self, body: Any) -> dict[str, Any]:
        if not isinstance(body, dict):
            raise V05Error(400, "invalid_body", "expected a JSON object of nominal dimensions")
        try:
            return self.sketch.solve(body)
        except K.ParamError as exc:
            raise V05Error(422, "infeasible_parameters", str(exc), {"field": exc.field}) from None

    def sketch_status(self) -> dict[str, Any]:
        return {"schema": K.SCHEMA, **self.sketch.status(), "labels": K.LABEL_CN}

    # -- asset freshness / refresh entry -----------------------------------------------------------------------
    def assets_status(self) -> dict[str, Any]:
        idx_p = self.demo / "data" / "asset_index_v05.json"
        if not idx_p.is_file():
            return {"schema": "photocad_studio.asset_status/1", "indexed": False, "groups": {},
                    "refresh_command": "py -3 -B -I tools/prepare_v05_assets.py"}
        idx = _read_json(idx_p)
        groups: dict[str, dict[str, Any]] = {}
        for r in idx.get("copies", []):
            g = groups.setdefault(r["group"], {"files": 0, "present": 0, "source_missing": 0, "source_changed": 0})
            g["files"] += 1
            tgt = self._demo_path(r["target"])
            g["present"] += bool(tgt and tgt.is_file())
            src = Path(r["source"])
            if not src.is_file():
                g["source_missing"] += 1
            elif src.stat().st_size != r["bytes"] or time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(src.stat().st_mtime)) != r.get("source_mtime"):
                g["source_changed"] += 1
        for name, st in (idx.get("status") or {}).items():
            groups.setdefault(name, {}).update({"status": st})
        bridge_src = Path((idx.get("status") or {}).get("synth_bridge", {}).get("source_dir", r"E:\DWG-2D-3D-cache\photocad_phase1_synth_bridge"))
        return {"schema": "photocad_studio.asset_status/1", "indexed": True, "generated": idx.get("generated"), "summary": idx.get("summary"),
                "groups": groups, "missing": idx.get("missing", []),
                "synth_bridge_source_present": (bridge_src / "ab_metrics.json").is_file(),
                "stale": any(g.get("source_changed") for g in groups.values()),
                "last_refresh": self.last_refresh, "refresh_command": "py -3 -B -I tools/prepare_v05_assets.py"}

    def assets_refresh(self) -> dict[str, Any]:
        """Re-run the read-only copy script, then mirror the v0.5 folders into dist/demo so the served app sees them."""
        if not self.refresh_lock.acquire(blocking=False):
            raise V05Error(409, "refresh_running", "an asset refresh is already running")
        try:
            t0 = time.perf_counter()
            script = self.root / "tools" / "prepare_v05_assets.py"
            env = {**os.environ, "PYTHONIOENCODING": "utf-8", "CUDA_VISIBLE_DEVICES": ""}
            pr = subprocess.run([sys.executable, "-B", "-I", str(script)], cwd=str(self.root), capture_output=True, text=True,
                                encoding="utf-8", errors="replace", timeout=600, env=env)
            mirrored = []
            if pr.returncode == 0 and (self.dist / "index.html").is_file() and self.demo != self.dist / "demo":
                for g in REFRESH_GROUPS:
                    s, d = self.demo / g, self.dist / "demo" / g
                    if s.is_dir():
                        shutil.copytree(s, d, dirs_exist_ok=True)
                        mirrored.append(g)
                for f in ("data/asset_index_v05.json",):
                    if (self.demo / f).is_file():
                        (self.dist / "demo" / f).parent.mkdir(parents=True, exist_ok=True)
                        shutil.copy2(self.demo / f, self.dist / "demo" / f)
            self.last_refresh = {"ok": pr.returncode == 0, "exit_code": pr.returncode, "seconds": round(time.perf_counter() - t0, 1),
                                 "stdout_tail": pr.stdout.strip().splitlines()[-6:], "stderr_tail": pr.stderr.strip().splitlines()[-6:],
                                 "mirrored_to_dist": mirrored, "at": time.strftime("%Y-%m-%dT%H:%M:%S")}
            return {**self.assets_status(), "refresh": self.last_refresh}
        finally:
            self.refresh_lock.release()

    def check(self) -> dict[str, Any]:
        """Used by server.py --check: cheap structural checks, no inference."""
        reg = self.registry.scan(start_hash=False)
        std = STD.build_summary(self.demo)
        sk = self.sketch.solve({"engine": "local"})
        sk_c = self.sketch.solve({"engine": "local", "inject_conflict": True})
        return {"aoi_versions": [f"{v['version']}:{v.get('state')}" for v in reg["versions"]], "aoi_engine": self.engine.probe()["available"],
                "aoi_samples": len(self.aoi_samples().get("samples", [])),
                "drawing_std": f"{std['totals']['compliant']}/{std['totals']['sheets']} compliant, hard {std['totals']['hard_violations']}",
                "sketch_local": [sk["status"], sk_c["status"]]}


def _read_json(p: Path) -> Any:
    return json.loads(p.read_text(encoding="utf-8"))
