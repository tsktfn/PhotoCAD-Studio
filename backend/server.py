#!/usr/bin/env python3
"""PhotoCAD Studio local API — Python standard library only (3.9+), bound to 127.0.0.1.

Endpoints (wire shapes mirror PhotoCAD-Core contracts/, see contracts_mirror.py):
  GET  /api/health
  GET  /api/jobs                               job list
  POST /api/jobs                               create a modelling job (pipeline replay on the v0.3 release)
  GET  /api/jobs/:id                           job document; progress derives from created_at_ms / confirmed_at_ms
  GET  /api/jobs/:id/tactile-card              photocad.tactile_confirmation_card/1 (issued when the M2 gate turns yellow)
  POST /api/jobs/:id/confirm-polarity          ConfirmationReceipt written back + AuditLedger record
  GET  /api/jobs/:id/audit-ledger              evidence_gate.audit_ledger.v1 (24 release records + this session)
  GET  /api/jobs/:id/evidence-slots            EvidencePack reserved slots preflight.* / relief_polarity.*
  GET  /api/jobs/:id/artifacts                 delivery files (role, bytes, sha256, url)
  GET  /api/jobs/:id/artifacts/<filename>      one file (attachment; ?inline=1 for in-browser)
  GET  /api/jobs/:id/bundle.zip                every delivery file + this job's receipts in one zip
  GET  /api/jobs/:id/confirmations             photocad_studio.confirmation/1 envelopes for this job's cards
  GET  /api/confirmations/schema               ConfirmationStatus vocabulary + mapping to each source contract
  GET  /api/sketch2d/conflicts                 the archived input_sketch_2d conflict case as a confirmation envelope
  POST /api/sketch2d/conflicts/:cid/resolve    confirm / override / reject (stateless; returns status + export state)
  --- DWG / PDF -> SolidWorks mode (backend/dwg_mode.py; data public/demo/dwg_pack1, built by tools/prepare_dwg_pack1.py)
  GET  /api/dwg/summary                        pack counts, live-run summary, confirmation counts
  GET  /api/dwg/audit                          3-pack drawing audit dashboard (35 drawings, 141 findings, 115 assumptions)
  GET  /api/dwg/audit/findings                 findings, ?pack= &class= &severity=
  GET  /api/dwg/parts                          the 9 delivered parts (SW 2024 reopen, closed-loop verdict, GLB, QA renders)
  GET  /api/dwg/closed-loop                    Track A / Track B scores per part + orange ASM boxes on the overlay
  GET  /api/dwg/confirmations                  photocad.human_confirmation/1 records + envelopes, ?pack= &risk= &status= &category=
  POST /api/dwg/confirmations                  decide one {confirmation_id, decision, resolution, decided_by, binding}
  GET  /api/dwg/confirmations/:cid             one record;  POST /api/dwg/confirmations/:cid decides it
  POST /api/dwg/confirmations/reset            demo session reset (every record pending_user again)
  GET  /api/dwg/audit-ledger                   evidence_gate.audit_ledger.v1 of this session's decisions
  --- v0.5 (backend/v05.py: aoi.py, standards.py, sketch_live.py)
  GET  /api/aoi/models                         metal_aoi_defect registry: versions, metrics, SHA-256 state, engine (CPU only)
  GET  /api/aoi/samples                        preset AOI images (SynthLab val with ground truth + real photos)
  POST /api/aoi/inspect                        {sample_id} | {image: data URL, name}; live CPU ONNX, or labelled pre-computed
  POST /api/aoi/warmup                         load the ONNX session (CPUExecutionProvider)
  GET  /api/drawing-std/standards              GB/T 4458 x JIS B 0001 x ASME Y14.5 sheet comparison (2 parts x 3 standards)
  GET  /api/sketch2d/live                      live-solve engine status (PhotoCAD-Core importable?), defaults, limits
  POST /api/sketch2d/solve                     re-solve a parametric plate sketch (Core input_sketch_2d, else local solver)
  GET  /api/assets/v05/status                  v0.5 demo copies vs their read-only sources (freshness)
  POST /api/assets/v05/refresh                 re-run tools/prepare_v05_assets.py (read-only sources -> public/demo)
Everything else is served from ../dist (the built front end), so one port runs the whole Studio.

Honesty notes: the CAD files, receipts and photos are the archived v0.3 release (read-only copies under
public/demo). The pipeline is a timed replay of that release; the M2 gate numbers are demo replay values.
Nothing here starts Creo, touches a GPU or calls a cloud model: AOI inference runs onnxruntime on the CPU only.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import os
import secrets
import shutil
import sys
import threading
import time
import zipfile
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlsplit

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import contracts_mirror as C  # noqa: E402
import dwg_mode as D  # noqa: E402
import v05 as V5  # noqa: E402

VERSION = "0.5.0"
ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
DEMO = next((p for p in (ROOT / "public" / "demo", DIST / "demo") if (p / "deliver").is_dir()), ROOT / "public" / "demo")
PART_ID = "ykk_u50_v2"
SEED_JOB_ID = "u50-v0.3-release"
MAX_BODY = 256 * 1024
MAX_JOBS = 400

# ---------------------------------------------------------------------------------------------------------------
# Replay schedule — identical to src/lib/pipeline.ts (STAGES). Progress is a pure function of the job's
# created_at_ms / confirmed_at_ms and the clock, so the browser can animate locally between polls.
SCHEDULE = [
    {"key": "intake", "name": "进图预检与标定", "duration_ms": 2600},
    {"key": "measure", "name": "亚像素透光边 & 光学极性测量", "duration_ms": 3800, "gate_at": 0.6},
    {"key": "features", "name": "显式特征图与不变量校验", "duration_ms": 2800},
    {"key": "cad", "name": "Creo 参数化建模 & A4 出图", "duration_ms": 3600},
    {"key": "audit", "name": "四轨独立盲审", "duration_ms": 3200},
]
TOTAL_MS = sum(s["duration_ms"] for s in SCHEDULE)
GATE_MS = SCHEDULE[0]["duration_ms"] + SCHEDULE[1]["duration_ms"] * SCHEDULE[1]["gate_at"]

TOPOLOGIES = {"EMBOSSED": ("embossed", 1), "DEBOSSED": ("debossed", -1), "FLUSH_MOAT": ("flush_moat", 0)}
STEP_READBACK = "DEBOSSED"  # T0 logo_analysis on the delivered STEP: 3 recessed islands per face, dz -0.16 mm
RELIEF_FEATURE_ID = "character_zone:U50"
SAFE_DEFAULT_KIND = "debossed"  # stage2_coldstart.spec character_zone.polarity = recessed (an estimate, not a declaration)
CHAR_DEPTH_MM = 0.157  # stage2_coldstart.spec character_zone.depth_mm
ENGINE_KIND = "debossed"
ENGINE_CONFIDENCE = 0.64  # demo replay value
M2_METRICS = {  # demo replay values; thresholds are PhotoCAD-Core MicroReliefConfig defaults
    "r2_calib": 0.71, "dar": 0.34, "slope_coverage": 0.52,
    "n_views_valid": 1, "c_mv": 0.58,
    "delta_llr": 3.1, "profile_relief_snr": 1.90, "fit_residual": 0.19,
}
M2_GATES = [
    {"gate_id": "G1", "name": "optical_observability", "state": "green", "reasons": []},
    {"gate_id": "G2", "name": "multiview_consistency", "state": "yellow",
     "reasons": ["n_views_valid 1 < min_views 2", "c_mv 0.58 < 0.70"]},
    {"gate_id": "G3", "name": "glrt_margin_and_residual", "state": "yellow", "reasons": ["delta_llr 3.1 < 6.0"]},
]
PHOTO_IDS = {
    "金属_正面_底板V2.jpg": "v2_front_bare",
    "金属_侧面_底板V2.jpg": "v2_side_bare",
    "金属_斜视_底板V2_手机对焦准.jpg": "v2_oblique_phone_sharp",
    "金属_斜视_底板V2_相机对焦不准.jpg": "v2_oblique_cam_blur",
}

MEDIA = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png",
    ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon",
    ".woff2": "font/woff2", ".woff": "font/woff", ".glb": "model/gltf-binary", ".stl": "model/stl",
    ".stp": "model/step", ".step": "model/step", ".pdf": "application/pdf", ".md": "text/markdown; charset=utf-8",
    ".txt": "text/plain; charset=utf-8", ".prt": "application/octet-stream", ".drw": "application/octet-stream",
    ".zip": "application/zip", ".map": "application/json",
}


def now_ms() -> int:
    return int(time.time() * 1000)


def iso(t_ms: float) -> str:
    return datetime.fromtimestamp(t_ms / 1000.0, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def read_json(p: Path) -> Any:
    return json.loads(p.read_text(encoding="utf-8"))


# ---------------------------------------------------------------------------------------------------------------
# Release data (read once at start-up)

class Release:
    def __init__(self) -> None:
        self.manifest = read_json(DEMO / "deliver" / "DELIVERY_MANIFEST.json")
        self.intake = read_json(DEMO / "data" / "intake_gate_report.json")
        meta_p = DEMO / "model" / "model_meta.json"
        self.model_meta = read_json(meta_p) if meta_p.is_file() else {}
        self.artifacts: list[dict[str, Any]] = []
        sums: dict[str, str] = {}  # reference hashes shipped with the release (SHA256SUMS.txt: "<sha> *./<path>")
        sums_p = DEMO / "deliver" / "SHA256SUMS.txt"
        if sums_p.is_file():
            for line in sums_p.read_text(encoding="utf-8").splitlines():
                parts = line.split(maxsplit=1)
                if len(parts) == 2:
                    sums[parts[1].lstrip("*").removeprefix("./")] = parts[0].lower()
        for f in self.manifest["files"]:
            self._add(f["role"], f["filename"], DEMO / "deliver" / f["filename"], f["sha256"])
        stl = DEMO / "model" / f"{PART_ID}-creo12_4.stl"
        if stl.is_file():
            want = ((self.model_meta.get("files") or {}).get("stl") or {}).get("sha256")
            self._add("studio_mesh_stl", stl.name, stl, want)
        self._add("delivery_manifest", "DELIVERY_MANIFEST.json", DEMO / "deliver" / "DELIVERY_MANIFEST.json", sums.get("DELIVERY_MANIFEST.json"))
        self._add("sha256sums", "SHA256SUMS.txt", DEMO / "deliver" / "SHA256SUMS.txt", None)
        self.by_name = {a["filename"]: a for a in self.artifacts}
        # release ledger: 24 records from DELIVERY_MANIFEST.clamps_and_overrides (validated against the v1 wire)
        self.ledger = [{k: e[k] for k in C.AUDIT_ENTRY_KEYS} for e in self.manifest["clamps_and_overrides"]["events"]]
        C.audit_ledger_wire(self.ledger)
        # v0.4: archived input_sketch_2d demo (read-only copy); its conflict case feeds the 2D-sketch confirmation card
        sk = DEMO / "sketch2d" / "demo_summary.json"
        self.sketch2d = read_json(sk) if sk.is_file() else None

    def _add(self, role: str, filename: str, path: Path, expected: str | None) -> None:
        if not path.is_file():
            return
        digest = sha256_file(path)
        self.artifacts.append({
            "role": role, "filename": filename, "path": path, "bytes": path.stat().st_size, "sha256": digest,
            # None = no reference hash to compare with (SHA256SUMS.txt itself); never counted as verified
            "sha256_expected": expected, "sha256_verified": None if expected is None else digest == expected,
            "media_type": MEDIA.get(path.suffix.lower(), "application/octet-stream"),
        })


# ---------------------------------------------------------------------------------------------------------------
# Tactile confirmation card (port of Core micro_relief_polarity.build_tactile_confirm_cards, wired as
# contracts/tactile_confirmation.py TactileConfirmationCard)

def _tactile_options(depth_mm: float) -> list[dict[str, Any]]:
    h_base = min(0.35, max(0.08, depth_mm))
    exag = 5.0
    h_vis = round(h_base * exag, 3)
    n, w, half = 113, 0.06, 0.5
    xs = [-1.4 + 2.8 * i / (n - 1) for i in range(n)]
    th = math.tanh
    z_emb = [h_vis * 0.5 * (th((x + half) / w) - th((x - half) / w)) for x in xs]
    z_deb = [-z for z in z_emb]
    z_moat = [-h_vis * (0.5 * (th((x + 0.68) / w) - th((x + 0.36) / w)) + 0.5 * (th((x - 0.36) / w) - th((x - 0.68) / w))) for x in xs]
    spec = [
        ("embossed", 1, "A. 凸起文字（阳文） | Embossed", "指甲滑过字面时明显高于底面，边缘呈向外凸起的台阶感。 | The nail rides up onto the characters.", z_emb),
        ("debossed", -1, "B. 凹陷文字（阴文） | Debossed", "指甲滑过字面会掉进凹槽里，字面低于周边平面。 | The nail drops into the characters.", z_deb),
        ("flush_moat", 0, "C. 护城河齐平（平顶 + 环槽） | Flush-Moat", "字顶与外围大平面基本齐平，但字轮廓外圈有一道细窄凹槽。 | Flush top with a narrow ring groove.", z_moat),
    ]
    return [{
        "kind": kind, "polarity_sign": sign, "caption": cap, "tactile_tip": tip, "exaggeration_factor": exag,
        "nominal_height_mm": round(h_base, 3), "section_x_mm": [round(x, 4) for x in xs], "section_z_mm": [round(z, 5) for z in zs],
    } for kind, sign, cap, tip, zs in spec]


def card_id_of(job_id: str) -> str:
    return f"card.{job_id}.{RELIEF_FEATURE_ID}"


def receipt_id_of(job_id: str) -> str:
    return f"receipt.{job_id}.{RELIEF_FEATURE_ID}"


def new_card(job_id: str) -> dict[str, Any]:
    card = {
        "schema": C.TACTILE_SCHEMA_NAME, "schema_version": C.TACTILE_SCHEMA_VERSION,
        "card_id": card_id_of(job_id), "feature_id": RELIEF_FEATURE_ID, "trigger": "gate_yellow",
        "options": _tactile_options(CHAR_DEPTH_MM), "gates": json.loads(json.dumps(M2_GATES)),
        "engine_choice": ENGINE_KIND, "confidence": ENGINE_CONFIDENCE, "safe_default": SAFE_DEFAULT_KIND,
        "uncertain": True, "receipt": None,
    }
    C.validate_tactile_card(card)
    return card


# ---------------------------------------------------------------------------------------------------------------
# AuditLedger records (shapes from Core bricks/input_photo/relief_confirmation.py)

def gate_record(job_id: str, t_ms: float) -> dict[str, Any]:
    return {
        "stage": "relief_polarity", "feature_id": RELIEF_FEATURE_ID, "action": "conflict_review",
        "before": {"polarity": SAFE_DEFAULT_KIND, "source": "stage2_coldstart_spec", "declared": False},
        "after": {
            "engine_decision": "NEED_3S_TACTILE_CONFIRM", "engine_kind": ENGINE_KIND, "winner_topology": "DEBOSSED",
            "confidence": ENGINE_CONFIDENCE, "gates": {g["gate_id"]: g["state"] for g in M2_GATES},
            "delta_llr": M2_METRICS["delta_llr"], "c_mv": M2_METRICS["c_mv"], "n_views_valid": M2_METRICS["n_views_valid"],
            "polarity": SAFE_DEFAULT_KIND, "card_id": card_id_of(job_id), "trigger": "gate_yellow",
        },
        "reason": f"gate(s) G2, G3 yellow; safe default {SAFE_DEFAULT_KIND} kept, tactile confirmation card {card_id_of(job_id)} issued (non-blocking)",
        "sensor_name": "micro_relief_ggx_glrt", "blind_zone_triggered": True, "approved_non_blind": False,
        "param_name": "relief_polarity", "timestamp": iso(t_ms),
    }


def receipt_record(receipt: dict[str, Any], card: dict[str, Any]) -> dict[str, Any]:
    return {
        "stage": "relief_polarity", "feature_id": card["feature_id"],
        "action": "preserve" if receipt["chosen"] == card["safe_default"] else "override",
        "before": {"polarity": card["safe_default"], "uncertain": True, "card_id": card["card_id"]},
        "after": {"polarity": receipt["chosen"], "uncertain": False, "receipt_id": receipt["receipt_id"],
                  "method": receipt["method"], "confirmed_by": receipt["confirmed_by"]},
        "reason": f"tactile confirmation receipt {receipt['receipt_id']} written back; uncertainty cleared",
        "sensor_name": "tactile_confirmation", "blind_zone_triggered": False, "approved_non_blind": True,
        "param_name": "relief_polarity", "timestamp": receipt["timestamp"],
    }


# ---------------------------------------------------------------------------------------------------------------
# Job store

class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, extra: dict[str, Any] | None = None) -> None:
        super().__init__(message)
        self.status, self.code, self.message, self.extra = status, code, message, extra or {}


def virtual_elapsed(job: dict[str, Any], now: int) -> float:
    raw = now - job["created_at_ms"]
    c = job["confirmed_at_ms"]
    if c is None or now < c:
        return max(0.0, min(raw, GATE_MS))
    return GATE_MS + max(0, now - c)


def progress(job: dict[str, Any], now: int) -> dict[str, Any]:
    v = virtual_elapsed(job, now)
    acc, idx, fracs = 0.0, len(SCHEDULE), []
    for i, s in enumerate(SCHEDULE):
        f = max(0.0, min(1.0, (v - acc) / s["duration_ms"]))
        fracs.append(round(f, 4))
        if f < 1 and idx == len(SCHEDULE):
            idx = i
        acc += s["duration_ms"]
    return {
        "virtual_ms": round(v), "overall": round(min(1.0, v / TOTAL_MS), 4),
        "stage_key": SCHEDULE[idx]["key"] if idx < len(SCHEDULE) else None, "stage_fraction": fracs,
        "at_gate": job["confirmed_at_ms"] is None and now - job["created_at_ms"] >= GATE_MS,
        "done": v >= TOTAL_MS,
    }


class Store:
    def __init__(self, release: Release) -> None:
        self.release = release
        self.lock = threading.Lock()
        self.jobs: dict[str, dict[str, Any]] = {}
        self._seed()

    def _seed(self) -> None:
        done = int(datetime.fromisoformat(self.release.manifest["created_at"]).timestamp() * 1000)
        created = done - TOTAL_MS
        self.jobs[SEED_JOB_ID] = {
            "job_id": SEED_JOB_ID, "part_id": PART_ID, "origin": "release_archive",
            "created_at": iso(created), "created_at_ms": created, "gate_reached_at_ms": None,
            "confirmed_at_ms": created + GATE_MS, "completed_at_ms": done, "status": "completed",
            "config": {"mirror_left_right": True, "mirror_front_back": True, "anti_slip": "edm", "target_cad": "creo_12_4"},
            "photos": [{"view_id": PHOTO_IDS.get(n, n), "filename": n, "decision": d}
                       for n, d in self.release.intake["metrics"]["decisions"].items()],
            # The archived release took its polarity from the cold-start spec, confirmed by the T0 STEP read-back;
            # it was not run through this Studio's tactile card, so no card or receipt is invented for it.
            "polarity": {"topology": "DEBOSSED", "polarity_sign": -1, "elapsed_ms": 0, "matches_step_readback": True,
                         "kind": "debossed", "source": "stage2_coldstart_spec + T0 STEP read-back"},
            "audit_records": [], "card": None,
        }

    # -- lifecycle --------------------------------------------------------------------------------------------
    def _refresh(self, job: dict[str, Any], now: int) -> None:
        if job.get("origin") == "release_archive":
            return
        gate_t = job["created_at_ms"] + GATE_MS
        if job["gate_reached_at_ms"] is None and (now >= gate_t or job["confirmed_at_ms"] is not None):
            job["gate_reached_at_ms"] = gate_t
            job["card"] = new_card(job["job_id"])
            job["audit_records"].append(gate_record(job["job_id"], gate_t))
        if job["confirmed_at_ms"] is None:
            job["status"] = "awaiting_confirmation" if now >= gate_t else "running"
        elif virtual_elapsed(job, now) >= TOTAL_MS:
            job["status"] = "completed"
            job["completed_at_ms"] = job["confirmed_at_ms"] + (TOTAL_MS - GATE_MS)
        else:
            job["status"] = "running"

    def view(self, job: dict[str, Any], now: int) -> dict[str, Any]:
        out = {k: v for k, v in job.items() if k not in ("card",)}
        out["audit_records"] = [dict(r, source="session") for r in job["audit_records"]]
        out["tactile_card_id"] = job["card"]["card_id"] if job.get("card") else None
        out["confirmation"] = C.confirmation_from_tactile(job["card"]) if job.get("card") else None
        out["server_now_ms"] = now
        out["schedule"] = SCHEDULE
        out["progress"] = progress(job, now)
        jid = job["job_id"]
        out["links"] = {k: f"/api/jobs/{jid}{s}" for k, s in (
            ("self", ""), ("tactile_card", "/tactile-card"), ("confirm_polarity", "/confirm-polarity"),
            ("audit_ledger", "/audit-ledger"), ("evidence_slots", "/evidence-slots"), ("artifacts", "/artifacts"),
            ("confirmations", "/confirmations"), ("bundle", "/bundle.zip"))}
        return out

    def get(self, job_id: str) -> tuple[dict[str, Any], int]:
        now = now_ms()
        with self.lock:
            job = self.jobs.get(job_id)
            if job is None:
                raise ApiError(404, "job_not_found", f"no job {job_id!r}")
            self._refresh(job, now)
            return json.loads(json.dumps(job)), now

    def list(self) -> dict[str, Any]:
        now = now_ms()
        with self.lock:
            rows = []
            for job in sorted(self.jobs.values(), key=lambda j: j["created_at_ms"], reverse=True):
                self._refresh(job, now)
                rows.append({"job_id": job["job_id"], "part_id": job["part_id"], "status": job["status"],
                             "created_at": job["created_at"], "origin": job.get("origin", "studio_session"),
                             "polarity": (job["polarity"] or {}).get("topology"), "url": f"/api/jobs/{job['job_id']}"})
        return {"schema": "photocad_studio.job_list/1", "count": len(rows), "jobs": rows, "server_now_ms": now}

    def create(self, body: Any) -> dict[str, Any]:
        if not isinstance(body, dict):
            raise ApiError(422, "invalid_body", "JSON object required")
        part_id = body.get("part_id", PART_ID)
        if not isinstance(part_id, str) or not C.ID_PATTERN.match(part_id):
            raise ApiError(422, "invalid_part_id", "part_id must match ID_PATTERN")
        config = body.get("config", {})
        if not isinstance(config, dict):
            raise ApiError(422, "invalid_config", "config must be an object")
        photos_in = body.get("photos", [])
        if not isinstance(photos_in, list) or len(photos_in) > 32:
            raise ApiError(422, "invalid_photos", "photos must be a list of at most 32 entries")
        photos = []
        for i, p in enumerate(photos_in):
            if not isinstance(p, dict):
                raise ApiError(422, "invalid_photos", f"photos[{i}] must be an object")
            photos.append({"view_id": str(p.get("view_id", f"view_{i}"))[:128], "filename": str(p.get("filename", ""))[:256],
                           "decision": str(p.get("decision", "PENDING"))[:32]})
        cfg = {k: config[k] for k in list(config)[:16] if isinstance(k, str)}
        t = now_ms()
        jid = f"job-{datetime.fromtimestamp(t / 1000, tz=timezone.utc).strftime('%Y%m%d-%H%M%S')}-{secrets.token_hex(3)}"
        job = {
            "job_id": jid, "part_id": part_id, "origin": "studio_session", "created_at": iso(t), "created_at_ms": t,
            "gate_reached_at_ms": None, "confirmed_at_ms": None, "completed_at_ms": None, "status": "running",
            "config": json.loads(json.dumps(cfg)), "photos": photos, "polarity": None, "audit_records": [], "card": None,
        }
        with self.lock:
            self.jobs[jid] = job
            if len(self.jobs) > MAX_JOBS:
                old = sorted((j for j in self.jobs.values() if j["job_id"] != SEED_JOB_ID), key=lambda j: j["created_at_ms"])
                for j in old[: len(self.jobs) - MAX_JOBS]:
                    del self.jobs[j["job_id"]]
            return self.view(job, t)

    def confirm(self, job_id: str, body: Any) -> dict[str, Any]:
        if not isinstance(body, dict):
            raise ApiError(422, "invalid_body", "JSON object required")
        topology = body.get("topology")
        if topology not in TOPOLOGIES:
            raise ApiError(422, "invalid_topology", f"topology must be one of {sorted(TOPOLOGIES)}")
        confirmed_by = body.get("confirmed_by", "operator")
        method = body.get("method", "fingernail_swipe")
        if not isinstance(confirmed_by, str) or not C.ID_PATTERN.match(confirmed_by):
            raise ApiError(422, "invalid_confirmed_by", "confirmed_by must match ID_PATTERN")
        if not isinstance(method, str) or not C.TOKEN_PATTERN.match(method):
            raise ApiError(422, "invalid_method", "method must match TOKEN_PATTERN (e.g. fingernail_swipe)")
        elapsed = body.get("elapsed_ms", 0)
        if isinstance(elapsed, bool) or not isinstance(elapsed, (int, float)) or not math.isfinite(elapsed) or not 0 <= elapsed <= 3_600_000:
            raise ApiError(422, "invalid_elapsed_ms", "elapsed_ms must be a number in [0, 3600000]")
        kind, sign = TOPOLOGIES[topology]
        now = now_ms()
        with self.lock:
            job = self.jobs.get(job_id)
            if job is None:
                raise ApiError(404, "job_not_found", f"no job {job_id!r}")
            if job.get("origin") == "release_archive":
                raise ApiError(409, "release_job_read_only", "the archived release job is read-only")
            self._refresh(job, now)
            if job["polarity"] is not None:
                card = job["card"]
                if job["polarity"]["topology"] == topology:  # same answer again: no-op (Core apply_receipt)
                    rec = next(r for r in reversed(job["audit_records"]) if r["sensor_name"] == "tactile_confirmation")
                    return self._confirm_result(job, rec, now, idempotent=True)
                raise ApiError(409, "card_already_resolved",
                               f"card {card['card_id']} already resolved by {card['receipt']['receipt_id']} ({card['receipt']['chosen']})",
                               {"job": self.view(job, now)})
            t = max(now, job["created_at_ms"] + GATE_MS)  # an early answer waits for the gate instant (continuity)
            if job["gate_reached_at_ms"] is None:
                job["gate_reached_at_ms"] = job["created_at_ms"] + GATE_MS
                job["card"] = new_card(job_id)
                job["audit_records"].append(gate_record(job_id, job["gate_reached_at_ms"]))
            card = job["card"]
            receipt = {"receipt_id": receipt_id_of(job_id), "card_id": card["card_id"], "feature_id": card["feature_id"],
                       "chosen": kind, "method": method, "confirmed_by": confirmed_by, "timestamp": iso(t)}
            resolved = dict(card, receipt=receipt, uncertain=False)
            C.validate_tactile_card(resolved)
            rec = receipt_record(receipt, card)
            C.validate_audit_entry(rec)
            job["card"] = resolved
            job["audit_records"].append(rec)
            job["confirmed_at_ms"] = t
            job["polarity"] = {"topology": topology, "polarity_sign": sign, "elapsed_ms": int(round(elapsed)),
                               "matches_step_readback": topology == STEP_READBACK, "kind": kind, "receipt_id": receipt["receipt_id"]}
            self._refresh(job, now)
            return self._confirm_result(job, rec, now, idempotent=False)

    def _confirm_result(self, job: dict[str, Any], rec: dict[str, Any], now: int, idempotent: bool) -> dict[str, Any]:
        return {"job": self.view(job, now), "audit_record": rec, "receipt": job["card"]["receipt"],
                "tactile_card": job["card"], "confirmation": C.confirmation_from_tactile(job["card"]),
                "evidence_slot": self.relief_slot(job), "idempotent": idempotent}

    # -- contract documents -----------------------------------------------------------------------------------
    def tactile_card(self, job_id: str) -> dict[str, Any]:
        job, now = self.get(job_id)
        if not job.get("card"):
            if job.get("origin") == "release_archive":
                raise ApiError(404, "no_card", "the archived release took its polarity from the spec and STEP read-back; no card was issued")
            wait = max(0, job["created_at_ms"] + GATE_MS - now)
            raise ApiError(409, "card_not_issued", f"the M2 gate is reached {wait} ms from now; the card is issued then", {"retry_after_ms": wait})
        C.validate_tactile_card(job["card"])
        return job["card"]

    def audit_ledger(self, job_id: str) -> tuple[dict[str, Any], dict[str, str]]:
        job, _ = self.get(job_id)
        wire = C.audit_ledger_wire(self.release.ledger + job["audit_records"])
        return wire, {"X-Ledger-Sources": f"release_manifest={len(self.release.ledger)}; session={len(job['audit_records'])}"}

    def relief_slot(self, job: dict[str, Any]) -> dict[str, Any] | None:
        if not job.get("card"):
            return None
        card = job["card"]
        slot = {"schema": "relief_polarity.micro_relief/1", "payload": {
            "engine_schema": "micro_relief_polarity", "values_origin": "studio_demo_replay",
            "decision": "NEED_3S_TACTILE_CONFIRM", "winner_topology": "DEBOSSED", "polarity_sign": -1,
            "runner_up_topology": "EMBOSSED", "metrics": M2_METRICS,
            "gates": {g["gate_id"]: {"name": g["name"], "state": g["state"], "reasons": g["reasons"]} for g in card["gates"]},
            "depth_estimate": {"depth_mm": CHAR_DEPTH_MM, "source": "stage2_coldstart_spec.character_zone"},
            "topology_scores": {}, "parallax_diagnostics": {}, "view_ids": ["v2_oblique_phone_sharp"],
            "tactile_confirm_card_ids": [o["kind"] for o in card["options"]],
            "tactile_card_id": card["card_id"], "receipt": card["receipt"],
            "resolved_kind": card["receipt"]["chosen"] if card["receipt"] else card["safe_default"],
        }}
        C.validate_reserved_slot("relief_polarity", slot)
        return slot

    def preflight_slot(self, job: dict[str, Any]) -> dict[str, Any]:
        m = self.release.intake["metrics"]
        items = []
        for p in m["photos"]:
            board = p.get("board") or {}
            items.append({
                "label": p["file"], "view_id": PHOTO_IDS.get(p["file"], p["file"]), "view_hint": p.get("view_hint"),
                "decision": p.get("decision"), "width_px": p.get("width_px"), "height_px": p.get("height_px"),
                "laplacian_full_scaled": p.get("laplacian_full_scaled"),
                "board": {k: board[k] for k in ("detected", "kind", "aruco_count", "aruco_dict", "tilt_deg") if k in board},
                "reject_reasons": p.get("reject_reasons", []), "warn_reasons": p.get("warn_reasons", []),
            })
        counts = m["counts"]
        slot = {"schema": "preflight.capture_batch/1", "payload": {
            "engine_schema": "capture-preflight-batch/1", "values_origin": "v0.3 intake_gate_report (archived)",
            "status": self.release.intake["status"], "passed": counts.get("reject", 0) == 0,
            "summary": {"total": m["photo_count"], "pass_count": counts.get("accept", 0),
                        "warn_count": counts.get("accept_with_warn", 0), "reject_count": counts.get("reject", 0)},
            "items": items, "excluded_from_downstream": [Path(f).name for f in m.get("rejected_files", [])],
            "session_photos": job["photos"],
        }}
        C.validate_reserved_slot("preflight", slot)
        return slot

    def evidence_slots(self, job_id: str) -> dict[str, Any]:
        job, _ = self.get(job_id)
        return {"pack_schema": C.EVIDENCE_PACK_SCHEMA, "pack_schema_version": 1, "job_id": job_id,
                "reserved_slots": {"preflight": self.preflight_slot(job), "relief_polarity": self.relief_slot(job)}}

    def confirmations(self, job_id: str) -> dict[str, Any]:
        job, now = self.get(job_id)
        cards = [C.confirmation_from_tactile(job["card"])] if job.get("card") else []
        note = None
        if not cards:
            note = ("archived release: polarity came from the spec and the STEP read-back, no card was issued"
                    if job.get("origin") == "release_archive" else
                    f"the M2 gate is reached {max(0, job['created_at_ms'] + GATE_MS - now)} ms from now; the card is issued then")
        return {"schema": "photocad_studio.confirmation_list/1", "job_id": job_id, "statuses": list(C.CONFIRMATION_STATUSES),
                "count": len(cards), "confirmations": cards, "note": note}

    # -- 2D sketch line (archived input_sketch_2d demo) -------------------------------------------------------
    def _sketch_conflict(self, conflict_id: str) -> dict[str, Any]:
        sk = self.release.sketch2d
        if not sk:
            raise ApiError(404, "sketch2d_not_available", "public/demo/sketch2d/demo_summary.json is missing")
        for r in sk["conflict_case"]["reports"]:
            if r["conflict_id"] == conflict_id:
                return r
        raise ApiError(404, "conflict_not_found", f"no conflict {conflict_id!r}")

    def sketch2d_conflicts(self) -> dict[str, Any]:
        sk = self.release.sketch2d
        if not sk:
            raise ApiError(404, "sketch2d_not_available", "public/demo/sketch2d/demo_summary.json is missing")
        cc = sk["conflict_case"]
        return {"schema": "photocad_studio.sketch2d_conflicts/1", "case_id": SKETCH_CONFLICT_CASE, "status": cc["status"],
                "export": {"state": "blocked", "message": cc["export"]},
                "confirmations": [C.confirmation_from_sketch_conflict(r, SKETCH_CONFLICT_CASE) for r in cc["reports"]],
                "reports": cc["reports"], "audit_actions": cc["audit_actions"],
                "values_origin": "archived PhotoCAD-Core input_sketch_2d demo (read-only copy); the Studio does not run the solver"}

    def sketch2d_resolve(self, conflict_id: str, body: Any) -> dict[str, Any]:
        if not isinstance(body, dict):
            raise ApiError(422, "invalid_body", "JSON object required")
        report = self._sketch_conflict(conflict_id)
        decision, alt_id = body.get("decision"), body.get("option_id")
        confirmed_by = body.get("confirmed_by", "operator")
        if decision not in ("confirm", "override", "reject"):
            raise ApiError(422, "invalid_decision", "decision must be confirm, override or reject")
        if not isinstance(confirmed_by, str) or not C.ID_PATTERN.match(confirmed_by):
            raise ApiError(422, "invalid_confirmed_by", "confirmed_by must match ID_PATTERN")
        if decision == "confirm" and alt_id not in (None, report["recommended"]):
            raise ApiError(422, "not_recommended", f"confirm takes the recommended alternative {report['recommended']}; use override for {alt_id!r}")
        try:
            env = C.confirmation_from_sketch_conflict(report, SKETCH_CONFLICT_CASE, decision, alt_id)
        except C.ContractViolation as exc:
            raise ApiError(422, "invalid_option", str(exc)) from None
        cc = self.release.sketch2d["conflict_case"]
        alt = next((a for a in report["alternatives"] if a["alt_id"] == env["chosen_option"]), None)
        if env["status"] == "rejected":
            export = {"state": "blocked", "message": "rejected by the reviewer: the drawing goes back for corrected labels; nothing is exported"}
        elif alt["alt_id"] == report["recommended"]:
            export = {"state": cc.get("after_confirmed_resolution", "provisional"),
                      "message": "re-solved with the confirmed correction (archived result)", "archived": True}
        else:
            export = {"state": "resolve_pending", "archived": False,
                      "message": "re-solve with this alternative in PhotoCAD-Core; only the recommended alternative has an archived result"}
        return {"confirmation": env, "export": export, "alternative": alt, "confirmed_by": confirmed_by if env["status"] != "pending_user" else None,
                "audit_action": {"confirmed": "preserve", "overridden": "override", "rejected": "veto_blocked"}[env["status"]]}

    def artifacts(self, job_id: str) -> dict[str, Any]:
        job, _ = self.get(job_id)
        man = self.release.manifest
        return {
            "job_id": job_id, "schema": man["schema"], "release_status": man["status"], "job_status": job["status"],
            "ready": job["status"] == "completed",
            "origin": "v0.3 release archive (read-only copies); a replay job lists the same files",
            "candidate_step_sha256": man["candidate_step"]["sha256"],
            "artifacts": [{"role": a["role"], "filename": a["filename"], "bytes": a["bytes"], "sha256": a["sha256"],
                           "sha256_verified": a["sha256_verified"], "media_type": a["media_type"],
                           "url": f"/api/jobs/{job_id}/artifacts/{a['filename']}"} for a in self.release.artifacts],
            "bundle_url": f"/api/jobs/{job_id}/bundle.zip",
        }

    def bundle(self, job_id: str) -> bytes:
        job, now = self.get(job_id)
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as z:
            for a in self.release.artifacts:
                folder = "deliver" if a["role"] not in ("studio_mesh_stl",) else "studio"
                z.write(a["path"], f"{folder}/{a['filename']}")
            z.writestr(f"studio/{job_id}.job.json", json.dumps(self.view(job, now), ensure_ascii=False, indent=2))
            z.writestr("studio/audit_ledger.json", json.dumps(self.audit_ledger(job_id)[0], ensure_ascii=False, indent=2))
            z.writestr("studio/evidence_slots.json", json.dumps(self.evidence_slots(job_id), ensure_ascii=False, indent=2))
            if job.get("card"):
                z.writestr("studio/tactile_confirmation_card.json", json.dumps(job["card"], ensure_ascii=False, indent=2))
                z.writestr("studio/confirmation.json", json.dumps(C.confirmation_from_tactile(job["card"]), ensure_ascii=False, indent=2))
            z.writestr("README.txt", (
                f"PhotoCAD Studio bundle — {PART_ID} — job {job_id}\r\n"
                f"deliver/: the v0.3 release files (DELIVERED_VERIFIED); check them against deliver/SHA256SUMS.txt.\r\n"
                f"studio/: this job's receipts (audit ledger, evidence slots, tactile card) and the Studio preview mesh.\r\n"
                f"Built {iso(now)} by PhotoCAD Studio API {VERSION}.\r\n"))
        return buf.getvalue()

    def health(self) -> dict[str, Any]:
        arts = self.release.artifacts
        return {
            "service": "photocad-studio-api", "version": VERSION, "status": "ok", "pid": os.getpid(),
            "uptime_s": round(time.time() - STARTED, 1), "jobs": len(self.jobs), "seed_job": SEED_JOB_ID,
            "contracts": {
                "audit_ledger": C.AUDIT_LEDGER_SCHEMA_TAG, "evidence_pack": f"{C.EVIDENCE_PACK_SCHEMA}/1",
                "tactile_card": f"{C.TACTILE_SCHEMA_NAME}/{C.TACTILE_SCHEMA_VERSION}",
                "delivery_manifest": self.release.manifest["schema"], "job": "photocad_studio.job/1",
                "confirmation": C.CONFIRMATION_SCHEMA,
            },
            "release": {"status": self.release.manifest["status"], "candidate_step_sha256": self.release.manifest["candidate_step"]["sha256"],
                        "artifacts": len(arts), "artifacts_with_reference_sha": sum(1 for a in arts if a["sha256_expected"]),
                        "artifacts_verified": sum(1 for a in arts if a["sha256_verified"] is True)},
            "replay": {"total_ms": TOTAL_MS, "gate_ms": GATE_MS},
            "serving_frontend": DIST.joinpath("index.html").is_file(),
        }


STARTED = time.time()
SKETCH_CONFLICT_CASE = "plate_conflict"


def confirmation_schema_doc() -> dict[str, Any]:
    return {
        "schema": C.CONFIRMATION_SCHEMA, "statuses": list(C.CONFIRMATION_STATUSES), "lines": list(C.CONFIRMATION_LINES),
        "envelope_keys": list(C.CONFIRMATION_KEYS), "option_keys": list(C.CONFIRMATION_OPTION_KEYS),
        "meaning": {"pending_user": "waiting for a person", "confirmed": "a person kept the default / recommended option",
                    "overridden": "a person chose another option", "rejected": "a person refused every option (rework)"},
        "sources": {
            "photocad.tactile_confirmation_card/1": {"line": "photo", "card_unchanged": True,
                                                    "rule": "receipt null -> pending_user; receipt.chosen == safe_default -> confirmed; else overridden",
                                                    "audit_action": C.STATUS_TO_AUDIT_ACTION},
            "input_sketch_2d.conflict_report/1": {"line": "sketch2d",
                                                  "rule": "requires_confirmation -> pending_user; recommended alternative -> confirmed; another alternative -> overridden; reject -> rejected"},
            "photocad.assumption_ledger/1": {"line": "mechanical", "signoff_status": C.ASSUMPTION_SIGNOFF_TO_STATUS},
        },
    }


# ---------------------------------------------------------------------------------------------------------------
# HTTP

class Handler(BaseHTTPRequestHandler):
    server_version = f"PhotoCADStudio/{VERSION}"
    sys_version = ""
    protocol_version = "HTTP/1.1"
    store: Store
    dwg: D.DwgPack | None = None
    v05: V5.V05 | None = None
    quiet = False

    # -- plumbing ---------------------------------------------------------------------------------------------
    def log_message(self, fmt: str, *args: Any) -> None:  # noqa: D401
        if not self.quiet:
            sys.stderr.write(f"[{datetime.now().strftime('%H:%M:%S')}] {self.address_string()} {fmt % args}\n")

    def _cors(self) -> None:
        origin = self.headers.get("Origin", "")
        if origin.startswith(("http://127.0.0.1:", "http://localhost:")) or origin in ("http://127.0.0.1", "http://localhost"):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Expose-Headers", "X-Ledger-Sources, Content-Disposition, Content-Length")

    def _send(self, status: int, body: bytes, ctype: str, headers: dict[str, str] | None = None, head_only: bool = False) -> None:
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self._cors()
        self.end_headers()
        if not head_only:
            self.wfile.write(body)

    def _json(self, status: int, obj: Any, headers: dict[str, str] | None = None) -> None:
        body = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self._send(status, body, "application/json; charset=utf-8", dict({"Cache-Control": "no-store"}, **(headers or {})))

    def _error(self, e: ApiError) -> None:
        self._json(e.status, dict({"error": e.code, "message": e.message, "status": e.status}, **e.extra))

    def _body(self, limit: int = MAX_BODY) -> Any:
        n = int(self.headers.get("Content-Length") or 0)
        if n > limit:
            raise ApiError(413, "body_too_large", f"request body over {limit} bytes")
        raw = self.rfile.read(n) if n else b""
        if not raw:
            return {}
        try:
            return json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ApiError(400, "invalid_json", f"body is not JSON: {exc}") from None

    def _send_file(self, path: Path, ctype: str, headers: dict[str, str], head_only: bool = False) -> None:
        st = path.stat()
        size = st.st_size
        etag = f'W/"{size:x}-{int(st.st_mtime):x}"'
        if self.headers.get("If-None-Match") == etag:  # revalidation for Cache-Control: no-cache
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Content-Length", "0")
            self._cors()
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("ETag", etag)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(size))
        self.send_header("X-Content-Type-Options", "nosniff")
        for k, v in headers.items():
            self.send_header(k, v)
        self._cors()
        self.end_headers()
        if not head_only:
            with path.open("rb") as f:
                shutil.copyfileobj(f, self.wfile, 1 << 16)

    # -- verbs ------------------------------------------------------------------------------------------------
    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self.send_header("Content-Length", "0")
        self._cors()
        self.end_headers()

    def do_HEAD(self) -> None:  # noqa: N802
        self._dispatch("HEAD")

    def do_GET(self) -> None:  # noqa: N802
        self._dispatch("GET")

    def do_POST(self) -> None:  # noqa: N802
        self._dispatch("POST")

    def _dispatch(self, method: str) -> None:
        url = urlsplit(self.path)
        path = unquote(url.path)
        try:
            if path == "/api" or path.startswith("/api/"):
                self._api(method, path, parse_qs(url.query))
            elif method in ("GET", "HEAD"):
                self._static(path, head_only=method == "HEAD")
            else:
                raise ApiError(405, "method_not_allowed", f"{method} {path}")
        except ApiError as e:
            self._error(e)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass
        except Exception as exc:  # noqa: BLE001 - never leak a traceback to the client
            sys.stderr.write(f"internal error on {method} {path}: {type(exc).__name__}: {exc}\n")
            try:
                self._json(500, {"error": "internal", "message": type(exc).__name__, "status": 500})
            except OSError:
                pass

    def _api(self, method: str, path: str, query: dict[str, list[str]]) -> None:
        s = self.store
        parts = [p for p in path.split("/") if p][1:]  # drop "api"
        get = method in ("GET", "HEAD")
        if parts == ["health"] and get:
            h = s.health()
            h["dwg_mode"] = self.dwg.health() if self.dwg else {"available": False}
            h["v05"] = self.v05.health() if self.v05 else {"available": False}
            return self._json(200, h)
        if parts[:1] in (["aoi"], ["drawing-std"], ["assets"]) or parts in (["sketch2d", "solve"], ["sketch2d", "live"]):
            return self._v05(method, parts)
        if parts[:1] == ["dwg"]:
            return self._dwg(method, parts[1:], query)
        if parts == ["confirmations", "schema"] and get:
            return self._json(200, confirmation_schema_doc())
        if parts == ["sketch2d", "conflicts"] and get:
            return self._json(200, s.sketch2d_conflicts())
        if len(parts) == 4 and parts[:2] == ["sketch2d", "conflicts"] and parts[3] == "resolve":
            if method != "POST":
                raise ApiError(405, "method_not_allowed", f"{method} {path}")
            return self._json(200, s.sketch2d_resolve(parts[2], self._body()))
        if parts == ["jobs"]:
            if get:
                return self._json(200, s.list())
            if method == "POST":
                return self._json(200, s.create(self._body()))
        if len(parts) >= 2 and parts[0] == "jobs":
            jid = parts[1]
            if not C.ID_PATTERN.match(jid):
                raise ApiError(404, "job_not_found", "malformed job id")
            rest = parts[2:]
            if rest == [] and get:
                job, now = s.get(jid)
                return self._json(200, s.view(job, now))
            if rest == ["confirm-polarity"] and method == "POST":
                return self._json(200, s.confirm(jid, self._body()))
            if rest == ["tactile-card"] and get:
                return self._json(200, s.tactile_card(jid))
            if rest == ["audit-ledger"] and get:
                wire, hdr = s.audit_ledger(jid)
                return self._json(200, wire, hdr)
            if rest == ["evidence-slots"] and get:
                return self._json(200, s.evidence_slots(jid))
            if rest == ["artifacts"] and get:
                return self._json(200, s.artifacts(jid))
            if rest == ["confirmations"] and get:
                return self._json(200, s.confirmations(jid))
            if len(rest) == 2 and rest[0] == "artifacts" and get:
                s.get(jid)  # 404 for unknown jobs
                a = s.release.by_name.get(rest[1])
                if a is None:
                    raise ApiError(404, "artifact_not_found", f"no artifact {rest[1]!r}")
                inline = query.get("inline", ["0"])[0] in ("1", "true")
                disp = "inline" if inline else "attachment"
                return self._send_file(a["path"], a["media_type"], {
                    "Content-Disposition": f'{disp}; filename="{a["filename"]}"', "Cache-Control": "no-cache",
                    "X-Artifact-SHA256": a["sha256"]}, head_only=method == "HEAD")
            if rest == ["bundle.zip"] and get:
                data = s.bundle(jid)
                return self._send(200, data, "application/zip", {
                    "Content-Disposition": f'attachment; filename="{PART_ID}-{jid}-bundle.zip"', "Cache-Control": "no-store"},
                    head_only=method == "HEAD")
            known = rest == [] or (len(rest) == 1 and rest[0] in (
                "confirm-polarity", "tactile-card", "audit-ledger", "evidence-slots", "artifacts", "bundle.zip", "confirmations"
            )) or (len(rest) == 2 and rest[0] == "artifacts")
            if known:
                raise ApiError(405, "method_not_allowed", f"{method} {path}")
        raise ApiError(404, "not_found", f"no endpoint {method} {path}")

    def _v05(self, method: str, parts: list[str]) -> None:
        v = self.v05
        if v is None:
            raise ApiError(503, "v05_not_available", "v0.5 services not initialised")
        get, post = method in ("GET", "HEAD"), method == "POST"
        routes = {
            ("aoi", "models"): ("GET", v.aoi_models), ("aoi", "samples"): ("GET", v.aoi_samples),
            ("aoi", "warmup"): ("POST", v.aoi_warmup), ("drawing-std", "standards"): ("GET", v.standards),
            ("sketch2d", "live"): ("GET", v.sketch_status), ("assets", "v05", "status"): ("GET", v.assets_status),
            ("assets", "v05", "refresh"): ("POST", v.assets_refresh),
        }
        try:
            key = tuple(parts)
            if key in routes:
                want, fn = routes[key]
                if (want == "GET" and not get) or (want == "POST" and not post):
                    raise ApiError(405, "method_not_allowed", f"{method} /api/{'/'.join(parts)}")
                return self._json(200, fn())
            if key == ("aoi", "inspect"):
                if not post:
                    raise ApiError(405, "method_not_allowed", f"{method} /api/aoi/inspect")
                return self._json(200, v.aoi_inspect(self._body(V5.MAX_INSPECT_BODY)))
            if key == ("sketch2d", "solve"):
                if not post:
                    raise ApiError(405, "method_not_allowed", f"{method} /api/sketch2d/solve")
                return self._json(200, v.sketch_solve(self._body()))
        except V5.V05Error as e:
            raise ApiError(e.status, e.code, e.message, e.extra) from None
        raise ApiError(404, "not_found", f"no endpoint {method} /api/{'/'.join(parts)}")

    def _dwg(self, method: str, rest: list[str], query: dict[str, list[str]]) -> None:
        d = self.dwg
        if d is None or not d.available:
            raise ApiError(404, "dwg_pack_not_available", "public/demo/dwg_pack1 is missing: run tools/prepare_dwg_pack1.py")
        get = method in ("GET", "HEAD")
        try:
            if rest == ["summary"] and get:
                return self._json(200, {"schema": "photocad_studio.dwg_summary/1", **d.health(),
                                        "live_summary": d.live["summary"], "target_year": d.live["target_year"],
                                        "manifest_counts": d.manifest["counts"], "totals": d.dashboard["totals"]})
            if rest == ["audit"] and get:
                return self._json(200, d.audit_summary())
            if rest == ["audit", "findings"] and get:
                return self._json(200, d.findings(query))
            if rest == ["parts"] and get:
                return self._json(200, d.parts())
            if rest == ["closed-loop"] and get:
                return self._json(200, d.closed_loop)
            if rest == ["audit-ledger"] and get:
                return self._json(200, d.audit_ledger())
            if rest == ["confirmations"]:
                if get:
                    return self._json(200, d.list(query))
                if method == "POST":
                    return self._json(200, d.decide(self._body()))
            if rest == ["confirmations", "reset"] and method == "POST":
                return self._json(200, d.reset())
            if len(rest) == 2 and rest[0] == "confirmations" and rest[1] != "reset":
                if get:
                    return self._json(200, d.get(rest[1]))
                if method == "POST":
                    return self._json(200, d.decide(self._body(), rest[1]))
        except KeyError as exc:
            raise ApiError(404, "confirmation_not_found", f"no confirmation {exc.args[0]!r}") from None
        except D.InvalidRequest as exc:
            raise ApiError(422, "invalid_decision", str(exc)) from None
        except D.TransitionError as exc:
            raise ApiError(409, "confirmation_already_decided", str(exc)) from None
        except D.BindingMismatch as exc:
            raise ApiError(409, "binding_mismatch", str(exc)) from None
        known = rest in (["summary"], ["audit"], ["audit", "findings"], ["parts"], ["closed-loop"], ["audit-ledger"],
                         ["confirmations"], ["confirmations", "reset"]) or (len(rest) == 2 and rest[0] == "confirmations")
        if known:
            raise ApiError(405, "method_not_allowed", f"{method} /api/dwg/{'/'.join(rest)}")
        raise ApiError(404, "not_found", f"no endpoint {method} /api/dwg/{'/'.join(rest)}")

    def _static(self, path: str, head_only: bool) -> None:
        if not DIST.joinpath("index.html").is_file():
            raise ApiError(404, "frontend_not_built", "dist/ is missing: run `npm run build` (or use `npm run dev` on :5173)")
        rel = path.lstrip("/") or "index.html"
        target = (DIST / rel).resolve()
        try:
            target.relative_to(DIST.resolve())
        except ValueError:
            raise ApiError(404, "not_found", path) from None
        if not target.is_file():
            if Path(rel).suffix:  # a missing asset is a real 404; an extension-less route is the SPA
                raise ApiError(404, "not_found", path)
            target = DIST / "index.html"
        ctype = MEDIA.get(target.suffix.lower(), "application/octet-stream")
        cache = "public, max-age=31536000, immutable" if "/assets/" in target.as_posix() else "no-cache"
        self._send_file(target, ctype, {"Cache-Control": cache}, head_only=head_only)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="PhotoCAD Studio local API (stdlib)")
    ap.add_argument("--host", default="127.0.0.1", help="bind address (default 127.0.0.1, local only)")
    ap.add_argument("--port", type=int, default=int(os.environ.get("PHOTOCAD_STUDIO_PORT", "8787")))
    ap.add_argument("--quiet", action="store_true", help="no access log")
    ap.add_argument("--check", action="store_true", help="load the release, validate every contract document, exit")
    args = ap.parse_args(argv)

    release = Release()
    store = Store(release)
    if args.check:
        job = store.create({"part_id": PART_ID, "config": {}, "photos": []})
        res = store.confirm(job["job_id"], {"topology": "DEBOSSED", "elapsed_ms": 1500})
        store.audit_ledger(job["job_id"]); store.evidence_slots(job["job_id"]); store.tactile_card(job["job_id"])
        conf = store.confirmations(job["job_id"])["confirmations"]
        sk = store.sketch2d_conflicts() if release.sketch2d else None
        bad = [a["filename"] for a in release.artifacts if a["sha256_verified"] is False]
        dwg = D.DwgPack(DEMO, None)  # in memory only: --check never writes the state file
        dwg_check = None
        if dwg.available:
            lst = dwg.list({})
            cid = "hc.tlj300-01-01.ASM-0005"
            item = dwg.get(cid)
            r1 = dwg.decide({"confirmation_id": cid, "decision": "override", "binding": item["expected_binding"],
                             "resolution": {"option_id": next(o["option_id"] for o in item["options"] if o["kind"] == "drawn_geometry")}})
            dwg_check = {"confirmations": lst["count"], "parts": len(dwg.parts()["parts"]), "decided": r1["record"]["status"],
                         "audit_ledger_entries": dwg.audit_ledger()["entry_count"]}
        v05_check = V5.V05(ROOT, DEMO, DIST).check()
        print(json.dumps({"ok": not bad, "artifacts": len(release.artifacts), "sha_mismatch": bad,
                          "ledger_entries": len(release.ledger) + len(res["job"]["audit_records"]),
                          "confirmation": [c["status"] for c in conf],
                          "sketch2d_conflicts": [c["status"] for c in sk["confirmations"]] if sk else None,
                          "dwg_mode": dwg_check, "v05": v05_check}, ensure_ascii=False))
        return 0 if not bad else 1

    Handler.store = store
    Handler.dwg = D.DwgPack(DEMO, D.default_state_file(ROOT))
    Handler.v05 = V5.V05(ROOT, DEMO, DIST)
    Handler.quiet = args.quiet
    try:
        httpd = ThreadingHTTPServer((args.host, args.port), Handler)
    except OSError as exc:
        print(f"[photocad-studio] cannot bind {args.host}:{args.port}: {exc}", file=sys.stderr)
        return 2
    httpd.daemon_threads = True
    h = store.health()
    print(f"[photocad-studio] API {VERSION} on http://{args.host}:{args.port}  (pid {os.getpid()})", flush=True)
    print(f"[photocad-studio] release {h['release']['status']} · sha256 {h['release']['artifacts_verified']}/{h['release']['artifacts_with_reference_sha']} match reference"
          f" · front end {'dist/ served' if h['serving_frontend'] else 'not built (dev server on :5173)'}", flush=True)
    dh = Handler.dwg.health()
    print(f"[photocad-studio] DWG mode {'ready' if dh.get('available') else 'not available'}"
          + (f" · {dh['parts']} parts · {dh['confirmations']} confirmations ({dh['counts']['pending_user']} pending)" if dh.get("available") else ""), flush=True)
    vh = Handler.v05.health()
    print(f"[photocad-studio] v0.5 · AOI engine {'CPU ready' if vh['aoi']['engine_available'] else 'unavailable (pre-computed presets)'}"
          f" · AOI versions {','.join(vh['aoi']['versions']) or 'none'} · drawing-std sheets {vh['drawing_std']['sheets']}", flush=True)
    try:
        httpd.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
