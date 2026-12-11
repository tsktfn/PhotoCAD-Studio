"""DWG / PDF → SolidWorks product mode: read-only demo pack + human confirmations (Python standard library only).

Data: public/demo/dwg_pack1/data/*.json, built offline by tools/prepare_dwg_pack1.py from the archived SolidWorks live
run (Pack 1, 9 parts) and the 3-pack drawing audit (35 drawings, 141 findings, 115 AssumptionLedger entries).

Confirmations mirror PhotoCAD-Core contracts/human_confirmation.py (photocad.human_confirmation/1):
  * closed status vocabulary pending_user / confirmed / overridden / rejected;
  * pending_user may move to any decided state, a decided state never moves again (the identical decision is a
    no-op, anything else is a ConfirmationTransitionError -> HTTP 409);
  * a decided record names who decided and when, and is bound to the ledgers it was made against:
    binding = {dimension_ledger_head_hash, audit_hash = sha256(canonical bytes of the audit ledger)};
    a decision sent with a binding that no longer matches is a BindingMismatchError -> HTTP 409.
The value a person picks (keep the labelled value, go back to the drawn geometry, a custom value) is not part of
the HumanConfirmation record; it is kept beside it as the AssumptionLedger sign-off projection
(signoff_status / signoff_note, Core core/eval/assumption_ledger.py) and as an evidence_gate.audit_ledger.v1 entry.

Decisions are kept in memory and, unless disabled, persisted to a small JSON state file inside the Studio tree
(default backend/.state/dwg_confirmations.json; PHOTOCAD_STUDIO_DWG_STATE overrides, "-" disables).
"""
from __future__ import annotations

import json
import os
import re
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

import contracts_mirror as C

# ---- contracts/human_confirmation.py (mirrored constants) ----
HC_SCHEMA_NAME = "photocad.human_confirmation"
HC_SCHEMA_VERSION = 1
HC_KEYS = ("schema", "schema_version", "confirmation_id", "subject_kind", "subject_id", "status",
           "decided_by", "timestamp", "binding")
BINDING_KEYS = ("dimension_ledger_head_hash", "audit_hash")
STATUS_VALUES = ("pending_user", "confirmed", "overridden", "rejected")
DECIDED_STATUSES = frozenset(STATUS_VALUES[1:])
ALLOWED_TRANSITIONS = {"pending_user": DECIDED_STATUSES, "confirmed": frozenset(), "overridden": frozenset(), "rejected": frozenset()}
HASH_PATTERN = re.compile(r"^[0-9a-f]{64}$")
SUBJECT_KIND = "drawing_assumption"

DECISION_TO_STATUS = {"confirm": "confirmed", "override": "overridden", "reject": "rejected"}
STATUS_TO_SIGNOFF = C.STATUS_TO_ASSUMPTION_SIGNOFF  # pending_user -> pending_customer, ...
STATUS_TO_ACTION = {"confirmed": "preserve", "overridden": "override", "rejected": "veto_blocked"}
RESOLUTION_KINDS = ("as_labeled", "drawn_geometry", "alternative", "custom", "rework")
REWORK_HINT = re.compile(r"修订|重出|另行提供|返工")
DRAWN_HINT = re.compile(r"图面实测几何值\s*([0-9.]+)\s*([a-zA-Z°]*)")


class TransitionError(Exception):
    """contracts.human_confirmation.ConfirmationTransitionError"""


class BindingMismatch(Exception):
    """contracts.human_confirmation.BindingMismatchError"""


class InvalidRequest(Exception):
    pass


def iso_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def validate_binding(b: Any, where: str = "ConfirmationBinding") -> dict[str, str]:
    if not isinstance(b, dict) or set(b) != set(BINDING_KEYS):
        raise C.ContractViolation(f"{where}: keys must be {list(BINDING_KEYS)}")
    for k in BINDING_KEYS:
        if not isinstance(b[k], str) or not HASH_PATTERN.match(b[k]):
            raise C.ContractViolation(f"{where}.{k}: 64 lowercase hex chars required")
    return {k: b[k] for k in BINDING_KEYS}


def validate_human_confirmation(rec: Any) -> None:
    """Wire check of photocad.human_confirmation/1 (HumanConfirmation.from_dict + __post_init__)."""
    w = "HumanConfirmation"
    if not isinstance(rec, dict) or set(rec) != set(HC_KEYS):
        raise C.ContractViolation(f"{w}: keys must be {list(HC_KEYS)}")
    if rec["schema"] != HC_SCHEMA_NAME or rec["schema_version"] != HC_SCHEMA_VERSION:
        raise C.ContractViolation(f"{w}: schema tag {rec['schema']!r} v{rec['schema_version']!r}")
    for k in ("confirmation_id", "subject_id"):
        if not isinstance(rec[k], str) or not C.ID_PATTERN.match(rec[k]):
            raise C.ContractViolation(f"{w}.{k}: must match ID_PATTERN, got {rec[k]!r}")
    if not isinstance(rec["subject_kind"], str) or not C.TOKEN_PATTERN.match(rec["subject_kind"]):
        raise C.ContractViolation(f"{w}.subject_kind: must match TOKEN_PATTERN")
    if rec["status"] not in STATUS_VALUES:
        raise C.ContractViolation(f"{w}.status {rec['status']!r} not in {STATUS_VALUES}")
    if rec["decided_by"] is not None and (not isinstance(rec["decided_by"], str) or not C.ID_PATTERN.match(rec["decided_by"])):
        raise C.ContractViolation(f"{w}.decided_by must match ID_PATTERN")
    if rec["timestamp"] is not None and (not isinstance(rec["timestamp"], str) or not C.TIMESTAMP_PATTERN.match(rec["timestamp"])):
        raise C.ContractViolation(f"{w}.timestamp must be ISO-8601 with zone")
    if rec["binding"] is not None:
        validate_binding(rec["binding"], f"{w}.binding")
    if rec["status"] in DECIDED_STATUSES:
        if rec["decided_by"] is None or rec["timestamp"] is None:
            raise C.ContractViolation(f"{w}: a decided confirmation names who decided and when")
        if rec["binding"] is None:
            raise C.ContractViolation(f"{w}: a decided confirmation must be bound to the ledgers it was made against")
    elif rec["decided_by"] is not None or rec["timestamp"] is not None:
        raise C.ContractViolation(f"{w}: a pending confirmation has no decider and no decision time")


def check_transition(before: str, after: str) -> None:
    if before == after:
        return
    if after not in ALLOWED_TRANSITIONS[before]:
        raise TransitionError(f"confirmation cannot move from {before!r} to {after!r}")


# ---------------------------------------------------------------------------------------------------------------

def _fmt(v: Any) -> str:
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    if isinstance(v, dict):
        return " · ".join(f"{k}={_fmt(x)}" for k, x in v.items())
    return str(v)


def resolution_options(e: dict[str, Any]) -> list[dict[str, Any]]:
    """What the card offers. `as_labeled` is the ledger default; every free-text alternative becomes an option,
    except a 'revise the drawing' alternative, which is the reject (rework) path, not a replacement value."""
    unit = e.get("unit") or ""
    dim = e["category"] in ("dim_override_ruling", "scale_interpretation") and unit not in ("policy", "material", "standard", "count")
    opts = [{"option_id": "default", "kind": "as_labeled", "label_zh": ("确认按标注 " if dim else "确认默认 ") + _fmt(e["default_value"])
             + (f" {unit}" if unit and unit not in ("policy", "material", "standard") else ""), "value": e["default_value"], "detail_zh": e["rationale"]}]
    for i, a in enumerate(e.get("alternatives") or []):
        if REWORK_HINT.search(a):
            continue
        m = DRAWN_HINT.search(a)
        if m:
            opts.append({"option_id": f"alt_{i + 1}", "kind": "drawn_geometry", "label_zh": f"改回图面 {m.group(1)} {m.group(2) or unit}".strip(),
                         "value": float(m.group(1)), "detail_zh": a})
        else:
            opts.append({"option_id": f"alt_{i + 1}", "kind": "alternative", "label_zh": a, "value": a, "detail_zh": ""})
    return opts


def rework_note(e: dict[str, Any]) -> str | None:
    return next((a for a in (e.get("alternatives") or []) if REWORK_HINT.search(a)), None)


class DwgPack:
    """Read-only demo pack + confirmation store."""

    def __init__(self, demo_dir: Path, state_file: Path | None, clock: Callable[[], str] = iso_now) -> None:
        self.dir = demo_dir / "dwg_pack1"
        data = self.dir / "data"
        self.available = (data / "audit_packs.json").is_file()
        self.clock = clock
        self.lock = threading.Lock()
        self.state_file = state_file
        self.decisions: dict[str, dict[str, Any]] = {}
        self.audit_records: list[dict[str, Any]] = []
        if not self.available:
            return
        rd = lambda n: json.loads((data / n).read_text(encoding="utf-8"))  # noqa: E731
        self.dashboard = rd("audit_dashboard.json")
        self.packs_doc = rd("audit_packs.json")
        self.live = rd("live_run.json")
        self.closed_loop = rd("closed_loop.json")
        self.manifest = rd("manifest.json")
        self.models = json.loads((self.dir / "models" / "meta.json").read_text(encoding="utf-8"))
        self.packs = {p["pack_id"]: p for p in self.packs_doc["packs"]}
        self.items: dict[str, dict[str, Any]] = {}
        for p in self.packs_doc["packs"]:
            validate_binding(p["binding"])
            for e in p["assumptions"]:
                cid = f"hc.{p['pack_id']}.{e['assumption_id']}"
                self.items[cid] = {"pack_id": p["pack_id"], "entry": e, "binding": dict(p["binding"])}
        self._load_state()

    # -- state ------------------------------------------------------------------------------------------------
    def _load_state(self) -> None:
        if not self.state_file or not self.state_file.is_file():
            return
        try:
            st = json.loads(self.state_file.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return
        for cid, d in (st.get("decisions") or {}).items():
            if cid in self.items:
                try:
                    validate_human_confirmation(d["record"])
                except (C.ContractViolation, KeyError, TypeError):
                    continue
                self.decisions[cid] = d
        self.audit_records = [r for r in st.get("audit_records") or [] if isinstance(r, dict)]

    def _save_state(self) -> None:
        if not self.state_file:
            return
        self.state_file.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.state_file.with_suffix(".tmp")
        tmp.write_text(json.dumps({"schema": "photocad_studio.dwg_confirmation_state/1", "decisions": self.decisions,
                                   "audit_records": self.audit_records}, ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(tmp, self.state_file)

    # -- views ------------------------------------------------------------------------------------------------
    def _pending_record(self, cid: str) -> dict[str, Any]:
        it = self.items[cid]
        return {"schema": HC_SCHEMA_NAME, "schema_version": HC_SCHEMA_VERSION, "confirmation_id": cid,
                "subject_kind": SUBJECT_KIND, "subject_id": f"{it['pack_id']}:{it['entry']['assumption_id']}",
                "status": "pending_user", "decided_by": None, "timestamp": None, "binding": None}

    def item_view(self, cid: str) -> dict[str, Any]:
        it = self.items[cid]
        e, d = it["entry"], self.decisions.get(cid)
        record = d["record"] if d else self._pending_record(cid)
        status = record["status"]
        signoff = STATUS_TO_SIGNOFF[status]
        note = d["resolution"].get("note") if d else None
        entry = dict(e, signoff_status=signoff, signoff_note=note)
        envelope = C.confirmation_from_assumption(entry)
        # the same assumption id occurs in several packs: make the envelope id pack-unique, then re-validate
        envelope = dict(envelope, confirmation_id=f"assumption.{it['pack_id']}.{e['assumption_id']}",
                        source_ref=f"{it['pack_id']}:{e['assumption_id']}")
        C.validate_confirmation(envelope)
        return {
            "confirmation_id": cid, "pack_id": it["pack_id"], "pack_no": self.packs[it["pack_id"]]["pack_no"],
            "record": record, "envelope": envelope, "assumption": entry,
            "options": resolution_options(e), "rework_note": rework_note(e),
            "resolution": d["resolution"] if d else None, "expected_binding": it["binding"],
        }

    def counts(self, cids: list[str] | None = None) -> dict[str, int]:
        out = {s: 0 for s in STATUS_VALUES}
        for cid in cids if cids is not None else self.items:
            d = self.decisions.get(cid)
            out[d["record"]["status"] if d else "pending_user"] += 1
        return out

    def list(self, query: dict[str, list[str]]) -> dict[str, Any]:
        q = {k: v[0] for k, v in query.items() if v}
        risks = set((q.get("risk") or "").split(",")) - {""}
        with self.lock:
            rows = []
            for cid, it in self.items.items():
                e = it["entry"]
                if q.get("pack") and it["pack_id"] != q["pack"]:
                    continue
                if risks and e["risk_level"] not in risks:
                    continue
                if q.get("category") and e["category"] != q["category"]:
                    continue
                v = self.item_view(cid)
                if q.get("status") and v["record"]["status"] != q["status"]:
                    continue
                rows.append(v)
            return {"schema": "photocad_studio.dwg_confirmation_list/1", "record_schema": f"{HC_SCHEMA_NAME}/{HC_SCHEMA_VERSION}",
                    "statuses": list(STATUS_VALUES), "count": len(rows), "counts": self.counts([r["confirmation_id"] for r in rows]),
                    "counts_all": self.counts(), "items": rows}

    def get(self, cid: str) -> dict[str, Any]:
        if cid not in self.items:
            raise KeyError(cid)
        with self.lock:
            return self.item_view(cid)

    # -- decide -----------------------------------------------------------------------------------------------
    def decide(self, body: Any, cid_from_path: str | None = None) -> dict[str, Any]:
        if not isinstance(body, dict):
            raise InvalidRequest("JSON object required")
        cid = cid_from_path or body.get("confirmation_id")
        if not isinstance(cid, str) or cid not in self.items:
            raise KeyError(cid)
        decision = body.get("decision")
        if decision not in DECISION_TO_STATUS:
            raise InvalidRequest("decision must be confirm, override or reject")
        decided_by = body.get("decided_by", "operator")
        if not isinstance(decided_by, str) or not C.ID_PATTERN.match(decided_by):
            raise InvalidRequest("decided_by must match ID_PATTERN")
        it = self.items[cid]
        e = it["entry"]
        status = DECISION_TO_STATUS[decision]
        opts = {o["option_id"]: o for o in resolution_options(e)}
        unit = e.get("unit") or ""
        res = body.get("resolution") or {}
        if not isinstance(res, dict):
            raise InvalidRequest("resolution must be an object")
        if decision == "confirm":
            o = opts["default"]
            resolution = {"kind": "as_labeled", "option_id": "default", "value": o["value"], "unit": unit or None,
                          "note": None}
        elif decision == "override":
            kind = res.get("kind")
            if kind == "custom":
                val = res.get("value")
                if isinstance(val, bool) or not isinstance(val, (int, float, str)) or (isinstance(val, str) and not val.strip()):
                    raise InvalidRequest("a custom resolution needs a value (number or text)")
                if isinstance(val, str):
                    val = val.strip()[:120]
                    try:
                        num = float(val)
                        val = num if unit not in ("policy", "material", "standard") else val
                    except ValueError:
                        pass
                if isinstance(val, float) and not (val == val and abs(val) < 1e9):
                    raise InvalidRequest("custom value must be finite")
                if val == e["default_value"]:
                    raise InvalidRequest("the custom value equals the default: confirm the default instead")
                resolution = {"kind": "custom", "option_id": "custom", "value": val, "unit": unit or None,
                              "note": f"自定义：{_fmt(val)}{(' ' + unit) if unit and unit not in ('policy', 'material', 'standard') else ''}"}
            else:
                oid = res.get("option_id")
                if oid not in opts or oid == "default":
                    raise InvalidRequest(f"override needs one of {[k for k in opts if k != 'default']} or kind=custom")
                o = opts[oid]
                resolution = {"kind": o["kind"], "option_id": oid, "value": o["value"], "unit": unit or None, "note": o["label_zh"]}
        else:
            resolution = {"kind": "rework", "option_id": None, "value": None, "unit": None,
                          "note": rework_note(e) or "驳回：退回设计方修订图纸后重出模型"}
        binding = it["binding"]
        sent = body.get("binding")
        if sent is not None:
            try:
                sent = validate_binding(sent, "request.binding")
            except C.ContractViolation as exc:
                raise InvalidRequest(str(exc)) from None
            if sent["dimension_ledger_head_hash"] != binding["dimension_ledger_head_hash"]:
                raise BindingMismatch(f"decision bound to dimension ledger head {sent['dimension_ledger_head_hash'][:12]}..., "
                                      f"applied to {binding['dimension_ledger_head_hash'][:12]}...")
            if sent["audit_hash"] != binding["audit_hash"]:
                raise BindingMismatch(f"decision bound to audit hash {sent['audit_hash'][:12]}..., applied to {binding['audit_hash'][:12]}...")
        with self.lock:
            cur = self.decisions.get(cid)
            if cur is not None:
                same = cur["record"]["status"] == status and cur["record"]["decided_by"] == decided_by and \
                    {k: cur["resolution"].get(k) for k in ("kind", "option_id", "value")} == {k: resolution.get(k) for k in ("kind", "option_id", "value")}
                if same:  # HumanConfirmation.decide: re-applying the identical decision is a no-op
                    return self._result(cid, None, idempotent=True)
                raise TransitionError(f"confirmation {cid!r} already decided ({cur['record']['status']}); it is not re-opened")
            check_transition("pending_user", status)
            ts = self.clock()
            record = dict(self._pending_record(cid), status=status, decided_by=decided_by, timestamp=ts, binding=dict(binding))
            validate_human_confirmation(record)
            audit = {
                "stage": "input_dwg.human_confirmation", "feature_id": f"{e['drawing_id']}:{e['assumption_id']}",
                "action": STATUS_TO_ACTION[status],
                "before": {"value": e["default_value"], "signoff_status": "pending_customer"},
                "after": {"value": resolution["value"], "resolution": resolution["kind"], "signoff_status": STATUS_TO_SIGNOFF[status],
                          "confirmation_id": cid},
                "reason": f"{HC_SCHEMA_NAME}/{HC_SCHEMA_VERSION} {cid} decided {status} by {decided_by}"
                          + (f": {resolution['note']}" if resolution.get("note") else ""),
                "sensor_name": "human_confirmation", "blind_zone_triggered": False, "approved_non_blind": True,
                "param_name": e["target_feature"], "timestamp": ts,
            }
            C.validate_audit_entry(audit)
            self.decisions[cid] = {"record": record, "resolution": resolution}
            self.audit_records.append(audit)
            self._save_state()
            return self._result(cid, audit, idempotent=False)

    def _result(self, cid: str, audit: dict[str, Any] | None, idempotent: bool) -> dict[str, Any]:
        v = self.item_view(cid)
        return {"item": v, "record": v["record"], "envelope": v["envelope"], "audit_record": audit,
                "idempotent": idempotent, "counts_all": self.counts()}

    def reset(self) -> dict[str, Any]:
        with self.lock:
            n = len(self.decisions)
            self.decisions.clear()
            self.audit_records.clear()
            self._save_state()
            return {"reset": True, "cleared": n, "counts_all": self.counts(),
                    "note": "demo session reset: every confirmation is pending_user again (a decided record is never re-opened in place)"}

    def audit_ledger(self) -> dict[str, Any]:
        with self.lock:
            return C.audit_ledger_wire(self.audit_records)

    # -- read-only documents ----------------------------------------------------------------------------------
    def audit_summary(self) -> dict[str, Any]:
        return self.dashboard

    def findings(self, query: dict[str, list[str]]) -> dict[str, Any]:
        q = {k: v[0] for k, v in query.items() if v}
        rows = []
        for p in self.packs_doc["packs"]:
            if q.get("pack") and p["pack_id"] != q["pack"]:
                continue
            for f in p["findings"]:
                if q.get("class") and f["defect_class"] != q["class"]:
                    continue
                if q.get("severity") and f["severity"] != q["severity"]:
                    continue
                rows.append(dict(f, pack_id=p["pack_id"], pack_no=p["pack_no"]))
        return {"schema": "photocad_studio.dwg_findings/1", "count": len(rows), "findings": rows}

    def parts(self) -> dict[str, Any]:
        cl = {c["part_id"]: c for c in self.closed_loop["parts"]}
        mm = {m["part_id"]: m for m in self.models["parts"]}
        reopen = {r["file"]: r for r in self.live["reopen"]}
        rows = []
        for p in self.live["parts"]:
            pid = p["part_id"]
            c = cl.get(pid, {})
            ro = reopen.get(f"{pid}.SLDPRT")
            rows.append({
                "part_id": pid, "ok": p["ok"], "delivery": p["delivery"], "bbox_mm": p["bbox_mm"],
                "reopen": ro, "verdict": c.get("verdict"),
                "light": "pass+ASM" if c.get("verdict") == "pass_with_explained_deviations" else ("pass" if c.get("verdict") == "pass" else "fail"),
                "scores": {k: c.get(k) for k in ("overall_score", "visible_recall", "raw_draw_score", "explained_draw_score",
                                                  "unexplained_error_mm", "cited_assumption_ids")},
                "model": mm.get(pid), "qa": {"overlay": c.get("track_b", {}).get("overlay_png"), "multiview": c.get("track_b", {}).get("multiview_png")},
            })
        return {"schema": "photocad_studio.dwg_parts/1", "pack_id": self.live["pack_id"], "target_year": self.live["target_year"],
                "summary": self.live["summary"], "assembly": self.live["assembly"], "parts": rows}

    def health(self) -> dict[str, Any]:
        if not self.available:
            return {"available": False}
        return {"available": True, "packs": len(self.packs), "parts": len(self.live["parts"]),
                "confirmations": len(self.items), "counts": self.counts(),
                "record_schema": f"{HC_SCHEMA_NAME}/{HC_SCHEMA_VERSION}", "persisted": self.state_file is not None}


def default_state_file(root: Path) -> Path | None:
    env = os.environ.get("PHOTOCAD_STUDIO_DWG_STATE")
    if env == "-":
        return None
    if env:
        return Path(env)
    return root / "backend" / ".state" / "dwg_confirmations.json"
