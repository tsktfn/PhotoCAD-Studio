"""Stdlib mirrors of the PhotoCAD-Core wire contracts the Studio API emits.

Mirrored (read-only) from PhotoCAD-Core `contracts/`:
  * audit_ledger.py           -> evidence_gate.audit_ledger.v1 (11-key entries, six actions, ISO-8601 timestamps,
                                 blind_zone_triggered and approved_non_blind never both true)
  * evidence_pack.py          -> reserved slots `preflight` / `relief_polarity`: {"schema": "<slot>[.<sub>]/<int>", "payload": {...}}
  * tactile_confirmation.py   -> photocad.tactile_confirmation_card/1 (three options in fixed order, three gates G1..G3,
                                 receipt written back once; uncertain == (receipt is None))
  * _base.py                  -> ID_PATTERN / TOKEN_PATTERN

Studio-defined (v0.4.0), shared by both product lines:
  * photocad_studio.confirmation/1 -> one ConfirmationStatus (pending_user / confirmed / overridden / rejected) for every
                                 human confirmation card: tactile card (photo line), input_sketch_2d conflict report
                                 (2D sketch line), Core AssumptionLedger entry (mechanical line). Envelopes only read the
                                 source document; a tactile card stays an unchanged tactile_confirmation_card/1.

Nothing here imports PhotoCAD-Core: the Studio must run without it. `test_contracts_mirror.py` cross-checks these
constants against a Core checkout when one is present (read-only, no bytecode written).
"""
from __future__ import annotations

import math
import re
from typing import Any, Mapping

# ---- _base.py ----
ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:\-]{0,127}$")
TOKEN_PATTERN = re.compile(r"^[a-z][a-z0-9_]{0,63}$")
TIMESTAMP_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$")

# ---- audit_ledger.py ----
AUDIT_LEDGER_SCHEMA_TAG = "evidence_gate.audit_ledger.v1"
AUDIT_ACTIONS = frozenset({"preserve", "veto_blocked", "conflict_review", "disable", "clamp", "override"})
AUDIT_ENTRY_KEYS = (
    "stage", "feature_id", "action", "before", "after", "reason", "sensor_name",
    "blind_zone_triggered", "approved_non_blind", "param_name", "timestamp",
)

# ---- evidence_pack.py ----
EVIDENCE_PACK_SCHEMA = "photocad.evidence_pack"
RESERVED_SLOT_NAMES = ("preflight", "relief_polarity")
SLOT_TAG_PATTERN = re.compile(r"^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*/[1-9][0-9]*$")

# ---- tactile_confirmation.py ----
TACTILE_SCHEMA_NAME = "photocad.tactile_confirmation_card"
TACTILE_SCHEMA_VERSION = 1
OPTION_KINDS = ("embossed", "debossed", "flush_moat")
OPTION_POLARITY = {"embossed": 1, "debossed": -1, "flush_moat": 0}
GATE_IDS = ("G1", "G2", "G3")
GATE_STATES = frozenset({"green", "yellow"})
TRIGGERS = frozenset({"gate_yellow", "declared_conflict"})
CARD_KEYS = (
    "schema", "schema_version", "card_id", "feature_id", "trigger", "options", "gates",
    "engine_choice", "confidence", "safe_default", "uncertain", "receipt",
)
OPTION_KEYS = (
    "kind", "polarity_sign", "caption", "tactile_tip", "exaggeration_factor",
    "nominal_height_mm", "section_x_mm", "section_z_mm",
)
RECEIPT_KEYS = ("receipt_id", "card_id", "feature_id", "chosen", "method", "confirmed_by", "timestamp")


# ---- photocad_studio.confirmation/1 (Studio-defined, both product lines) ----
# One status vocabulary for every human confirmation card the platform shows, whatever contract the card comes
# from. The wrapped source document is never changed: a tactile card stays a byte-for-byte
# photocad.tactile_confirmation_card/1, the envelope only reads it.
CONFIRMATION_SCHEMA = "photocad_studio.confirmation/1"
CONFIRMATION_STATUSES = ("pending_user", "confirmed", "overridden", "rejected")
CONFIRMATION_LINES = ("photo", "sketch2d", "mechanical")
CONFIRMATION_KEYS = (
    "schema", "confirmation_id", "line", "source_contract", "source_ref", "subject", "question_zh", "options",
    "default_option", "chosen_option", "status", "source_status", "receipt_ref", "blocking",
)
CONFIRMATION_OPTION_KEYS = ("option_id", "label_zh", "detail_zh")
CONFIRMATION_SOURCES = {
    "photocad.tactile_confirmation_card/1": "photo",
    "input_sketch_2d.conflict_report/1": "sketch2d",
    "photocad.assumption_ledger/1": "mechanical",
}
# Mechanical line: Core core/eval/assumption_ledger.py SIGNOFF_STATUSES, one-to-one.
ASSUMPTION_SIGNOFF_TO_STATUS = {
    "pending_customer": "pending_user",
    "confirmed_default": "confirmed",
    "confirmed_alternative": "overridden",
    "rejected_rework": "rejected",
}
STATUS_TO_ASSUMPTION_SIGNOFF = {v: k for k, v in ASSUMPTION_SIGNOFF_TO_STATUS.items()}
# Photo line: the audit action a receipt writes back (Core relief_confirmation.py) for each resolved status.
STATUS_TO_AUDIT_ACTION = {"confirmed": "preserve", "overridden": "override"}


class ContractViolation(ValueError):
    """A document the Studio is about to emit does not satisfy the mirrored contract."""


def _keys(obj: Any, keys: tuple[str, ...], where: str) -> Mapping[str, Any]:
    if not isinstance(obj, Mapping):
        raise ContractViolation(f"{where}: expected an object, got {type(obj).__name__}")
    got, want = set(obj.keys()), set(keys)
    if got != want:
        missing, extra = sorted(want - got), sorted(got - want)
        raise ContractViolation(f"{where}: keys differ (missing={missing}, extra={extra})")
    return obj


def _finite_json(value: Any, where: str) -> None:
    if value is None or isinstance(value, (str, bool)):
        return
    if isinstance(value, int):
        return
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ContractViolation(f"{where}: non-finite number")
        return
    if isinstance(value, list):
        for i, v in enumerate(value):
            _finite_json(v, f"{where}[{i}]")
        return
    if isinstance(value, Mapping):
        for k, v in value.items():
            if not isinstance(k, str):
                raise ContractViolation(f"{where}: non-string key {k!r}")
            _finite_json(v, f"{where}.{k}")
        return
    raise ContractViolation(f"{where}: not JSON ({type(value).__name__})")


def validate_audit_entry(e: Any, where: str = "AuditEntry") -> None:
    m = _keys(e, AUDIT_ENTRY_KEYS, where)
    for k in ("stage", "feature_id", "reason"):
        if not isinstance(m[k], str) or not m[k]:
            raise ContractViolation(f"{where}.{k}: non-empty string required")
    if m["action"] not in AUDIT_ACTIONS:
        raise ContractViolation(f"{where}.action: {m['action']!r} not in {sorted(AUDIT_ACTIONS)}")
    for k in ("sensor_name", "param_name"):
        if m[k] is not None and (not isinstance(m[k], str) or not m[k]):
            raise ContractViolation(f"{where}.{k}: null or non-empty string")
    for k in ("blind_zone_triggered", "approved_non_blind"):
        if not isinstance(m[k], bool):
            raise ContractViolation(f"{where}.{k}: bool required")
    if m["blind_zone_triggered"] and m["approved_non_blind"]:
        raise ContractViolation(f"{where}: blind_zone_triggered and approved_non_blind cannot both be true")
    if not isinstance(m["timestamp"], str) or not TIMESTAMP_PATTERN.match(m["timestamp"]):
        raise ContractViolation(f"{where}.timestamp: ISO-8601 with zone required, got {m['timestamp']!r}")
    _finite_json(m["before"], f"{where}.before")
    _finite_json(m["after"], f"{where}.after")


def audit_ledger_wire(entries: list[Mapping[str, Any]]) -> dict[str, Any]:
    """Build and validate a complete evidence_gate.audit_ledger.v1 document (entries trimmed to the 11 keys)."""
    out = [{k: e[k] for k in AUDIT_ENTRY_KEYS} for e in entries]
    for i, e in enumerate(out):
        validate_audit_entry(e, f"entries[{i}]")
    return {"schema_version": AUDIT_LEDGER_SCHEMA_TAG, "entry_count": len(out), "entries": out}


def validate_reserved_slot(slot_name: str, slot: Any) -> None:
    if slot_name not in RESERVED_SLOT_NAMES:
        raise ContractViolation(f"unknown reserved slot {slot_name!r}")
    if slot is None:
        return
    m = _keys(slot, ("schema", "payload"), f"EvidencePack.{slot_name}")
    if not isinstance(m["schema"], str) or not SLOT_TAG_PATTERN.match(m["schema"]):
        raise ContractViolation(f"EvidencePack.{slot_name}.schema: bad tag {m['schema']!r}")
    if m["schema"].split("/", 1)[0].split(".", 1)[0] != slot_name:
        raise ContractViolation(f"EvidencePack.{slot_name}.schema: tag must start with {slot_name!r}")
    if not isinstance(m["payload"], Mapping):
        raise ContractViolation(f"EvidencePack.{slot_name}.payload: object required")
    _finite_json(m["payload"], f"EvidencePack.{slot_name}.payload")


def validate_receipt(r: Any, where: str = "ConfirmationReceipt") -> None:
    m = _keys(r, RECEIPT_KEYS, where)
    for k in ("receipt_id", "card_id", "feature_id", "confirmed_by"):
        if not isinstance(m[k], str) or not ID_PATTERN.match(m[k]):
            raise ContractViolation(f"{where}.{k}: must match ID_PATTERN, got {m[k]!r}")
    if m["chosen"] not in OPTION_KINDS:
        raise ContractViolation(f"{where}.chosen: {m['chosen']!r} not in {OPTION_KINDS}")
    if not isinstance(m["method"], str) or not TOKEN_PATTERN.match(m["method"]):
        raise ContractViolation(f"{where}.method: must match TOKEN_PATTERN, got {m['method']!r}")
    if not isinstance(m["timestamp"], str) or not TIMESTAMP_PATTERN.match(m["timestamp"]):
        raise ContractViolation(f"{where}.timestamp: bad timestamp {m['timestamp']!r}")


def validate_tactile_card(card: Any) -> None:
    w = "TactileConfirmationCard"
    m = _keys(card, CARD_KEYS, w)
    if m["schema"] != TACTILE_SCHEMA_NAME or m["schema_version"] != TACTILE_SCHEMA_VERSION:
        raise ContractViolation(f"{w}: schema tag {m['schema']!r} v{m['schema_version']!r}")
    for k in ("card_id", "feature_id"):
        if not isinstance(m[k], str) or not ID_PATTERN.match(m[k]):
            raise ContractViolation(f"{w}.{k}: must match ID_PATTERN, got {m[k]!r}")
    if m["trigger"] not in TRIGGERS:
        raise ContractViolation(f"{w}.trigger: {m['trigger']!r}")
    opts = m["options"]
    if not isinstance(opts, list) or len(opts) != 3:
        raise ContractViolation(f"{w}.options: exactly three options required")
    for i, o in enumerate(opts):
        om = _keys(o, OPTION_KEYS, f"{w}.options[{i}]")
        if om["kind"] != OPTION_KINDS[i]:
            raise ContractViolation(f"{w}.options: kinds must be {list(OPTION_KINDS)} in that order")
        if om["polarity_sign"] != OPTION_POLARITY[om["kind"]]:
            raise ContractViolation(f"{w}.options[{i}].polarity_sign does not match kind")
        if not (isinstance(om["exaggeration_factor"], (int, float)) and om["exaggeration_factor"] >= 1.0):
            raise ContractViolation(f"{w}.options[{i}].exaggeration_factor must be >= 1")
        if not (isinstance(om["nominal_height_mm"], (int, float)) and om["nominal_height_mm"] > 0):
            raise ContractViolation(f"{w}.options[{i}].nominal_height_mm must be > 0")
        xs, zs = om["section_x_mm"], om["section_z_mm"]
        if not isinstance(xs, list) or len(xs) < 2 or not isinstance(zs, list) or len(zs) != len(xs):
            raise ContractViolation(f"{w}.options[{i}]: section x/z length mismatch")
        if any(b <= a for a, b in zip(xs, xs[1:])):
            raise ContractViolation(f"{w}.options[{i}].section_x_mm must be strictly increasing")
        _finite_json(xs, f"{w}.options[{i}].section_x_mm")
        _finite_json(zs, f"{w}.options[{i}].section_z_mm")
    gates = m["gates"]
    if not isinstance(gates, list) or [g.get("gate_id") for g in gates] != list(GATE_IDS):
        raise ContractViolation(f"{w}.gates: ids must be {list(GATE_IDS)} in that order")
    for i, g in enumerate(gates):
        gm = _keys(g, ("gate_id", "name", "state", "reasons"), f"{w}.gates[{i}]")
        if not TOKEN_PATTERN.match(str(gm["name"])):
            raise ContractViolation(f"{w}.gates[{i}].name must be a token")
        if gm["state"] not in GATE_STATES:
            raise ContractViolation(f"{w}.gates[{i}].state {gm['state']!r}")
        if gm["state"] == "green" and gm["reasons"]:
            raise ContractViolation(f"{w}.gates[{i}]: a green gate carries no reasons")
        if gm["state"] == "yellow" and not gm["reasons"]:
            raise ContractViolation(f"{w}.gates[{i}]: a yellow gate must say why")
    for k in ("engine_choice", "safe_default"):
        if m[k] not in OPTION_KINDS:
            raise ContractViolation(f"{w}.{k}: {m[k]!r}")
    if not (isinstance(m["confidence"], (int, float)) and 0.0 <= m["confidence"] <= 1.0):
        raise ContractViolation(f"{w}.confidence must be in [0, 1]")
    if m["trigger"] == "gate_yellow" and all(g["state"] == "green" for g in gates):
        raise ContractViolation(f"{w}: trigger 'gate_yellow' but all three gates are green")
    if m["trigger"] == "declared_conflict" and m["engine_choice"] == m["safe_default"]:
        raise ContractViolation(f"{w}: trigger 'declared_conflict' but the engine agrees with the default")
    if not isinstance(m["uncertain"], bool) or m["uncertain"] != (m["receipt"] is None):
        raise ContractViolation(f"{w}: uncertain must be true exactly while no receipt is attached")
    if m["receipt"] is not None:
        validate_receipt(m["receipt"], f"{w}.receipt")
        if m["receipt"]["card_id"] != m["card_id"]:
            raise ContractViolation(f"{w}.receipt names card {m['receipt']['card_id']!r}")
        if m["receipt"]["feature_id"] != m["feature_id"]:
            raise ContractViolation(f"{w}.receipt names feature {m['receipt']['feature_id']!r}")


# ---- photocad_studio.confirmation/1: adapters and validation ----

def _opt(option_id: str, label_zh: str, detail_zh: str = "") -> dict[str, Any]:
    return {"option_id": option_id, "label_zh": label_zh, "detail_zh": detail_zh}


def status_from_choice(chosen: str | None, default: str | None, rejected: bool = False) -> str:
    """The one rule every line shares: nobody answered -> pending_user; the default kept -> confirmed;
    another option -> overridden; every option refused -> rejected."""
    if rejected:
        return "rejected"
    if chosen is None:
        return "pending_user"
    return "confirmed" if chosen == default else "overridden"


def tactile_confirmation_status(card: Mapping[str, Any]) -> str:
    """ConfirmationStatus of a photocad.tactile_confirmation_card/1 (the card format has no reject option)."""
    receipt = card["receipt"]
    return status_from_choice(None if receipt is None else receipt["chosen"], card["safe_default"])


_TACTILE_LABELS = {"embossed": ("凸起（阳文）", "字面高于周边平面"), "debossed": ("凹刻（阴文）", "字面低于周边平面"),
                   "flush_moat": ("齐平护城河", "字顶齐平，外圈一道细窄环槽")}


def confirmation_from_tactile(card: Mapping[str, Any]) -> dict[str, Any]:
    """Envelope for a tactile card. Reads the card; the card itself stays the unchanged /1 document."""
    validate_tactile_card(card)
    receipt = card["receipt"]
    env = {
        "schema": CONFIRMATION_SCHEMA, "confirmation_id": card["card_id"], "line": "photo",
        "source_contract": f"{TACTILE_SCHEMA_NAME}/{TACTILE_SCHEMA_VERSION}", "source_ref": card["card_id"],
        "subject": card["feature_id"], "question_zh": "用指甲轻划字符 0.5 秒，选出手感一致的剖面（凸起 / 凹刻 / 齐平护城河）",
        "options": [_opt(o["kind"], *_TACTILE_LABELS[o["kind"]]) for o in card["options"]],
        "default_option": card["safe_default"], "chosen_option": None if receipt is None else receipt["chosen"],
        "status": tactile_confirmation_status(card), "source_status": "uncertain" if card["uncertain"] else "receipt_attached",
        "receipt_ref": None if receipt is None else receipt["receipt_id"],
        "blocking": False,  # the pipeline keeps the safe default and runs on; the card only clears the uncertainty
    }
    validate_confirmation(env)
    return env


def confirmation_from_assumption(entry: Mapping[str, Any]) -> dict[str, Any]:
    """Envelope for one Core AssumptionLedger entry (photocad.assumption_ledger/1, mechanical line).

    The entry's alternatives are free text; option ids are `default` and `alt_<n>`. A confirmed_alternative
    sign-off does not say which alternative was taken, so chosen_option is `alternative` for it."""
    signoff = entry["signoff_status"]
    if signoff not in ASSUMPTION_SIGNOFF_TO_STATUS:
        raise ContractViolation(f"AssumptionEntry.signoff_status {signoff!r} not in {sorted(ASSUMPTION_SIGNOFF_TO_STATUS)}")
    unit = entry.get("unit") or ""
    options = [_opt("default", f"按默认 {entry['default_value']}{(' ' + unit) if unit and unit not in ('policy', 'standard', 'material') else ''}", entry["rationale"])]
    options += [_opt(f"alt_{i + 1}", a) for i, a in enumerate(entry["alternatives"])]
    if signoff == "confirmed_alternative":
        options.append(_opt("alternative", "备选方案（签核备注为准）", entry.get("signoff_note") or ""))
    status = ASSUMPTION_SIGNOFF_TO_STATUS[signoff]
    chosen = {"confirmed": "default", "overridden": "alternative"}.get(status)
    env = {
        "schema": CONFIRMATION_SCHEMA, "confirmation_id": f"assumption.{entry['assumption_id']}", "line": "mechanical",
        "source_contract": "photocad.assumption_ledger/1", "source_ref": entry["assumption_id"],
        "subject": entry["target_feature"], "question_zh": entry["customer_question_zh"], "options": options,
        "default_option": "default", "chosen_option": chosen, "status": status, "source_status": signoff,
        "receipt_ref": None, "blocking": status in ("pending_user", "rejected") and entry.get("risk_level") in ("high", "blocker"),
    }
    validate_confirmation(env)
    return env


def confirmation_from_sketch_conflict(report: Mapping[str, Any], case_id: str, decision: str | None = None,
                                      alt_id: str | None = None) -> dict[str, Any]:
    """Envelope for an input_sketch_2d ConflictReport (requires_confirmation until a person decides).

    decision: None (open), "confirm" (take the recommended alternative), "override" (take another one), "reject"."""
    alts = report["alternatives"]
    ids = [a["alt_id"] for a in alts]
    rec = report["recommended"]
    if decision is None:
        chosen, rejected, src = None, False, "requires_confirmation"
    elif decision == "confirm":
        chosen, rejected, src = rec, False, "confirmed"
    elif decision == "override":
        if alt_id not in ids or alt_id == rec:
            raise ContractViolation(f"override needs one of {[i for i in ids if i != rec]}, got {alt_id!r}")
        chosen, rejected, src = alt_id, False, "confirmed"
    elif decision == "reject":
        chosen, rejected, src = None, True, "rejected"
    else:
        raise ContractViolation(f"decision {decision!r} not in confirm / override / reject")
    unit = lambda a: a.get("unit") or ""  # noqa: E731
    options = [_opt(a["alt_id"], f"标注 {a['label']} 有误 → 应为 {a['implied_value']:.4f} {unit(a)}".rstrip(),
                    f"约束 {a['drop_constraint']} · 相对改动 {a['relative_change'] * 100:.1f}% · 草图偏离 {a['sketch_disagreement']:.4f}")
               for a in alts]
    env = {
        "schema": CONFIRMATION_SCHEMA, "confirmation_id": f"sketch2d.{case_id}.{report['conflict_id']}", "line": "sketch2d",
        "source_contract": "input_sketch_2d.conflict_report/1", "source_ref": report["conflict_id"],
        "subject": f"{report.get('view_id') or 'view'}:{report['kind']}", "question_zh": "多个尺寸标注无法同时成立：哪一个标注是错的？",
        "options": options, "default_option": rec, "chosen_option": chosen,
        "status": status_from_choice(chosen, rec, rejected), "source_status": src, "receipt_ref": None,
        "blocking": chosen is None,  # an unresolved or rejected conflict keeps the export blocked
    }
    validate_confirmation(env)
    return env


def validate_confirmation(env: Any) -> None:
    w = "Confirmation"
    m = _keys(env, CONFIRMATION_KEYS, w)
    if m["schema"] != CONFIRMATION_SCHEMA:
        raise ContractViolation(f"{w}.schema {m['schema']!r}")
    for k in ("confirmation_id", "source_ref"):
        if not isinstance(m[k], str) or not ID_PATTERN.match(m[k]):
            raise ContractViolation(f"{w}.{k}: must match ID_PATTERN, got {m[k]!r}")
    if m["line"] not in CONFIRMATION_LINES:
        raise ContractViolation(f"{w}.line {m['line']!r}")
    if CONFIRMATION_SOURCES.get(m["source_contract"]) != m["line"]:
        raise ContractViolation(f"{w}.source_contract {m['source_contract']!r} does not belong to line {m['line']!r}")
    if m["status"] not in CONFIRMATION_STATUSES:
        raise ContractViolation(f"{w}.status {m['status']!r} not in {CONFIRMATION_STATUSES}")
    for k in ("subject", "question_zh", "source_status"):
        if not isinstance(m[k], str) or not m[k]:
            raise ContractViolation(f"{w}.{k}: non-empty string required")
    opts = m["options"]
    if not isinstance(opts, list) or not opts:
        raise ContractViolation(f"{w}.options: at least one option")
    ids = []
    for i, o in enumerate(opts):
        om = _keys(o, CONFIRMATION_OPTION_KEYS, f"{w}.options[{i}]")
        if not isinstance(om["option_id"], str) or not ID_PATTERN.match(om["option_id"]):
            raise ContractViolation(f"{w}.options[{i}].option_id {om['option_id']!r}")
        if not isinstance(om["label_zh"], str) or not om["label_zh"] or not isinstance(om["detail_zh"], str):
            raise ContractViolation(f"{w}.options[{i}]: label_zh non-empty, detail_zh string")
        ids.append(om["option_id"])
    if len(set(ids)) != len(ids):
        raise ContractViolation(f"{w}.options: duplicate option_id")
    if m["default_option"] is not None and m["default_option"] not in ids:
        raise ContractViolation(f"{w}.default_option {m['default_option']!r} is not an option")
    st, ch = m["status"], m["chosen_option"]
    if st in ("pending_user", "rejected"):
        if ch is not None:
            raise ContractViolation(f"{w}: status {st} carries no chosen_option")
    else:
        if ch not in ids:
            raise ContractViolation(f"{w}: status {st} needs a chosen_option among the options")
        if (st == "confirmed") != (ch == m["default_option"]):
            raise ContractViolation(f"{w}: confirmed means the default was kept, overridden means it was not")
    if st == "pending_user" and m["receipt_ref"] is not None:
        raise ContractViolation(f"{w}: a pending confirmation has no receipt")
    if m["receipt_ref"] is not None and (not isinstance(m["receipt_ref"], str) or not ID_PATTERN.match(m["receipt_ref"])):
        raise ContractViolation(f"{w}.receipt_ref {m['receipt_ref']!r}")
    if not isinstance(m["blocking"], bool):
        raise ContractViolation(f"{w}.blocking: bool required")
    if m["blocking"] and st in ("confirmed", "overridden"):
        raise ContractViolation(f"{w}: a resolved confirmation cannot block")
