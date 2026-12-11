"""Tests for the Studio API job store and the stdlib contract mirrors.

Run from E:\\PhotoCAD-Studio:   py -3 -B -m unittest discover -s backend -v

Optional cross-check: when a PhotoCAD-Core checkout that ships contracts/tactile_confirmation.py is found
(PHOTOCAD_CORE_DIR, else E:\\PhotoCAD-Core-m3, else E:\\PhotoCAD-Core), the Studio's documents are parsed with
Core's own contract classes. That checkout is only read: bytecode writing is switched off before the import,
and nothing is written there. Without a checkout those tests are skipped.
"""
from __future__ import annotations

import ast
import importlib
import io
import json
import os
import sys
import threading
import unittest
import urllib.error
import urllib.request
import zipfile
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import contracts_mirror as C  # noqa: E402
import server as S  # noqa: E402


def _core_root() -> Path | None:
    cands = [os.environ.get("PHOTOCAD_CORE_DIR"), r"E:\PhotoCAD-Core-m3", r"E:\PhotoCAD-Core"]
    for c in cands:
        if c and (Path(c) / "contracts" / "tactile_confirmation.py").is_file():
            return Path(c)
    return None


class Clock:
    def __init__(self, t: int) -> None:
        self.t = t

    def __call__(self) -> int:
        return self.t


class StoreTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.release = S.Release()

    def setUp(self) -> None:
        self.clock = Clock(1_800_000_000_000)
        self.patch = mock.patch.object(S, "now_ms", self.clock)
        self.patch.start()
        self.store = S.Store(self.release)

    def tearDown(self) -> None:
        self.patch.stop()

    def test_release_artifacts_match_manifest(self) -> None:
        roles = {a["role"] for a in self.release.artifacts}
        self.assertTrue({"candidate_step", "creo_prt", "creo_drw", "approval_drawing_pdf"} <= roles)
        checked = [a for a in self.release.artifacts if a["sha256_expected"]]
        self.assertGreaterEqual(len(checked), 8)  # 6 release files + Studio STL + DELIVERY_MANIFEST.json
        self.assertTrue(all(a["sha256_verified"] is True for a in checked))
        self.assertTrue(all(a["sha256_verified"] is None for a in self.release.artifacts if not a["sha256_expected"]))
        self.assertEqual(len(self.release.ledger), 24)

    def test_seed_job_is_completed_and_read_only(self) -> None:
        job, _ = self.store.get(S.SEED_JOB_ID)
        self.assertEqual(job["status"], "completed")
        self.assertEqual(job["audit_records"], [])
        with self.assertRaises(S.ApiError) as cm:
            self.store.confirm(S.SEED_JOB_ID, {"topology": "DEBOSSED"})
        self.assertEqual(cm.exception.status, 409)

    def test_gate_then_confirm_then_complete(self) -> None:
        job = self.store.create({"part_id": "ykk_u50_v2", "config": {"anti_slip": "edm"}, "photos": []})
        jid = job["job_id"]
        self.assertEqual(job["status"], "running")
        with self.assertRaises(S.ApiError) as cm:
            self.store.tactile_card(jid)
        self.assertEqual(cm.exception.status, 409)

        self.clock.t += int(S.GATE_MS) + 10
        doc, _ = self.store.get(jid)
        self.assertEqual(doc["status"], "awaiting_confirmation")
        self.assertEqual([r["action"] for r in doc["audit_records"]], ["conflict_review"])
        card = self.store.tactile_card(jid)
        self.assertTrue(card["uncertain"])
        self.assertEqual([o["kind"] for o in card["options"]], list(C.OPTION_KINDS))

        # waiting at the gate does not advance the pipeline
        self.clock.t += 30_000
        v_before = S.virtual_elapsed(self.store.jobs[jid], self.clock.t)
        self.assertEqual(v_before, S.GATE_MS)
        res = self.store.confirm(jid, {"topology": "DEBOSSED", "elapsed_ms": 1800, "confirmed_by": "operator", "method": "fingernail_swipe"})
        self.assertFalse(res["idempotent"])
        self.assertEqual(res["audit_record"]["action"], "preserve")  # chosen == safe default
        self.assertTrue(res["job"]["polarity"]["matches_step_readback"])
        self.assertFalse(res["tactile_card"]["uncertain"])
        self.assertEqual(S.virtual_elapsed(self.store.jobs[jid], self.clock.t), S.GATE_MS)  # continuity at confirm

        # same answer again: no-op; a different answer: 409
        again = self.store.confirm(jid, {"topology": "DEBOSSED"})
        self.assertTrue(again["idempotent"])
        self.assertEqual(len(again["job"]["audit_records"]), 2)
        with self.assertRaises(S.ApiError) as cm:
            self.store.confirm(jid, {"topology": "EMBOSSED"})
        self.assertEqual(cm.exception.status, 409)

        self.clock.t += int(S.TOTAL_MS - S.GATE_MS) + 1
        doc, _ = self.store.get(jid)
        self.assertEqual(doc["status"], "completed")

    def test_early_confirm_waits_for_gate_instant(self) -> None:
        job = self.store.create({"photos": []})
        jid = job["job_id"]
        self.clock.t += 500  # long before the gate
        res = self.store.confirm(jid, {"topology": "EMBOSSED", "elapsed_ms": 400})
        j = self.store.jobs[jid]
        self.assertEqual(j["confirmed_at_ms"], j["created_at_ms"] + S.GATE_MS)
        self.assertEqual(res["audit_record"]["action"], "override")  # embossed != safe default debossed
        self.assertFalse(res["job"]["polarity"]["matches_step_readback"])
        # virtual time never jumps backwards or forwards at the confirm instant
        prev = -1.0
        for dt in range(0, int(S.TOTAL_MS) + 2000, 250):
            v = S.virtual_elapsed(j, j["created_at_ms"] + dt)
            self.assertGreaterEqual(v, prev)
            self.assertLessEqual(v - max(prev, 0), 250 + 1e-6)
            prev = v

    def test_input_validation(self) -> None:
        jid = self.store.create({})["job_id"]
        for body, code in (({"topology": "RAISED"}, "invalid_topology"),
                           ({"topology": "DEBOSSED", "method": "fingernail_0.5s"}, "invalid_method"),
                           ({"topology": "DEBOSSED", "confirmed_by": "a b"}, "invalid_confirmed_by"),
                           ({"topology": "DEBOSSED", "elapsed_ms": -1}, "invalid_elapsed_ms"),
                           ([], "invalid_body")):
            with self.assertRaises(S.ApiError) as cm:
                self.store.confirm(jid, body)
            self.assertEqual((cm.exception.status, cm.exception.code), (422, code))
        with self.assertRaises(S.ApiError) as cm:
            self.store.get("nope")
        self.assertEqual(cm.exception.status, 404)

    def test_documents_satisfy_mirrors(self) -> None:
        jid = self.store.create({"photos": [{"view_id": "v2_front_bare", "filename": "x.jpg", "decision": "ACCEPT"}]})["job_id"]
        self.store.confirm(jid, {"topology": "FLUSH_MOAT"})
        wire, hdr = self.store.audit_ledger(jid)
        self.assertEqual(wire["schema_version"], C.AUDIT_LEDGER_SCHEMA_TAG)
        self.assertEqual(wire["entry_count"], 26)
        self.assertIn("session=2", hdr["X-Ledger-Sources"])
        slots = self.store.evidence_slots(jid)["reserved_slots"]
        self.assertEqual(slots["preflight"]["schema"], "preflight.capture_batch/1")
        self.assertEqual(slots["relief_polarity"]["schema"], "relief_polarity.micro_relief/1")
        self.assertEqual(slots["relief_polarity"]["payload"]["resolved_kind"], "flush_moat")
        C.validate_tactile_card(self.store.tactile_card(jid))

    def test_bundle_contains_release_and_receipts(self) -> None:
        jid = self.store.create({})["job_id"]
        self.store.confirm(jid, {"topology": "DEBOSSED"})
        names = set(zipfile.ZipFile(io.BytesIO(self.store.bundle(jid))).namelist())
        self.assertTrue({"deliver/ykk_u50_v2-creo12_4.stp", "deliver/ykk_u50_v2-creo12_4.pdf", "deliver/SHA256SUMS.txt",
                         "studio/audit_ledger.json", "studio/tactile_confirmation_card.json", f"studio/{jid}.job.json"} <= names)


class MirrorNegativeTests(unittest.TestCase):
    def test_audit_entry_rules(self) -> None:
        ok = S.gate_record("job-x", 1_800_000_000_000)
        C.validate_audit_entry(ok)
        for patch in ({"action": "approve"}, {"timestamp": "2026-12-11 04:00:00"},
                      {"blind_zone_triggered": True, "approved_non_blind": True}):
            with self.assertRaises(C.ContractViolation):
                C.validate_audit_entry(dict(ok, **patch))
        with self.assertRaises(C.ContractViolation):
            C.validate_audit_entry(dict(ok, source="session"))  # wire entries carry exactly 11 keys

    def test_slot_tags(self) -> None:
        C.validate_reserved_slot("preflight", {"schema": "preflight.capture_batch/1", "payload": {}})
        for bad in ({"schema": "relief_polarity.micro_relief/1", "payload": {}}, {"schema": "preflight/0", "payload": {}},
                    {"schema": "preflight.Capture/1", "payload": {}}):
            with self.assertRaises(C.ContractViolation):
                C.validate_reserved_slot("preflight", bad)

    def test_card_invariants(self) -> None:
        card = S.new_card("job-x")
        bad = json.loads(json.dumps(card))
        bad["options"] = bad["options"][::-1]
        with self.assertRaises(C.ContractViolation):
            C.validate_tactile_card(bad)
        bad = json.loads(json.dumps(card))
        bad["uncertain"] = False
        with self.assertRaises(C.ContractViolation):
            C.validate_tactile_card(bad)
        bad = json.loads(json.dumps(card))
        bad["gates"][1]["reasons"] = []
        with self.assertRaises(C.ContractViolation):
            C.validate_tactile_card(bad)


def _assumption_ledger_file() -> Path | None:
    """Core mechanical-line AssumptionLedger (core/eval/assumption_ledger.py) in any PhotoCAD-Core* checkout."""
    env = os.environ.get("PHOTOCAD_MECH_CORE_DIR")
    cands = [Path(env)] if env else []
    cands += sorted(Path("E:/").glob("PhotoCAD-Core*"))
    for c in cands:
        f = c / "core" / "eval" / "assumption_ledger.py"
        if f.is_file():
            return f
    return None


def _literal_set(path: Path, name: str) -> set[str]:
    """Read a module-level `NAME = frozenset({...})` with ast: nothing is imported or executed, nothing is written."""
    tree = ast.parse(path.read_text(encoding="utf-8"))
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == name for t in node.targets):
            v = node.value
            if isinstance(v, ast.Call) and v.args:
                v = v.args[0]
            return set(ast.literal_eval(v))
    raise KeyError(name)


SAMPLE_ASSUMPTION = {  # shape of a Core AssumptionEntry; the values are an interface sample, not a real drawing
    "assumption_id": "A-0001", "category": "omitted_feature_default", "drawing_id": "DWG-SAMPLE-001",
    "target_feature": "chamfer.C1", "default_value": 0.5, "unit": "mm", "rationale": "未注倒角按 C0.5",
    "risk_level": "medium", "alternatives": ["C0.3", "C1.0"], "evidence_refs": ["sheet1:title_block"],
    "customer_question_zh": "未注倒角是否按 C0.5 处理？", "signoff_status": "pending_customer", "signoff_note": None,
}


class ConfirmationContractTests(unittest.TestCase):
    """photocad_studio.confirmation/1: one ConfirmationStatus for the tactile card, the 2D-sketch conflict and the
    mechanical AssumptionLedger entry."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.release = S.Release()

    def setUp(self) -> None:
        self.clock = Clock(1_800_000_000_000)
        self.patch = mock.patch.object(S, "now_ms", self.clock)
        self.patch.start()
        self.store = S.Store(self.release)

    def tearDown(self) -> None:
        self.patch.stop()

    def test_status_vocabulary(self) -> None:
        self.assertEqual(C.CONFIRMATION_STATUSES, ("pending_user", "confirmed", "overridden", "rejected"))
        self.assertEqual(set(C.ASSUMPTION_SIGNOFF_TO_STATUS.values()), set(C.CONFIRMATION_STATUSES))  # one-to-one
        self.assertEqual(len(C.STATUS_TO_ASSUMPTION_SIGNOFF), 4)

    def test_tactile_card_status_and_wire_unchanged(self) -> None:
        jid = self.store.create({})["job_id"]
        self.assertEqual(self.store.confirmations(jid)["count"], 0)  # before the gate: no card, no envelope
        self.clock.t += int(S.GATE_MS) + 1
        doc, now = self.store.get(jid)
        env = self.store.view(doc, now)["confirmation"]
        self.assertEqual((env["status"], env["chosen_option"], env["default_option"]), ("pending_user", None, "debossed"))
        self.assertFalse(env["blocking"])  # the pipeline keeps running on the safe default
        card = self.store.tactile_card(jid)
        self.assertEqual(tuple(card.keys()), C.CARD_KEYS)  # the /1 card gains no key
        res = self.store.confirm(jid, {"topology": "DEBOSSED"})
        self.assertEqual(res["confirmation"]["status"], "confirmed")
        self.assertEqual(res["audit_record"]["action"], C.STATUS_TO_AUDIT_ACTION["confirmed"])
        self.assertEqual(res["confirmation"]["receipt_ref"], res["receipt"]["receipt_id"])
        self.assertEqual(tuple(self.store.tactile_card(jid).keys()), C.CARD_KEYS)
        jid2 = self.store.create({})["job_id"]
        res2 = self.store.confirm(jid2, {"topology": "FLUSH_MOAT"})
        self.assertEqual(res2["confirmation"]["status"], "overridden")
        self.assertEqual(res2["audit_record"]["action"], C.STATUS_TO_AUDIT_ACTION["overridden"])
        self.assertEqual([c["status"] for c in self.store.confirmations(jid2)["confirmations"]], ["overridden"])

    def test_assumption_entries_map_one_to_one(self) -> None:
        for signoff, status in C.ASSUMPTION_SIGNOFF_TO_STATUS.items():
            env = C.confirmation_from_assumption(dict(SAMPLE_ASSUMPTION, signoff_status=signoff,
                                                      signoff_note="取 C1.0" if signoff == "confirmed_alternative" else None))
            self.assertEqual(env["status"], status)
            self.assertEqual(env["line"], "mechanical")
        with self.assertRaises(C.ContractViolation):
            C.confirmation_from_assumption(dict(SAMPLE_ASSUMPTION, signoff_status="approved"))

    def test_sketch_conflict_decisions(self) -> None:
        listed = self.store.sketch2d_conflicts()
        self.assertEqual(listed["export"]["state"], "blocked")
        self.assertEqual([c["status"] for c in listed["confirmations"]], ["pending_user"])
        self.assertTrue(listed["confirmations"][0]["blocking"])
        ok = self.store.sketch2d_resolve("X01", {"decision": "confirm"})
        self.assertEqual((ok["confirmation"]["status"], ok["confirmation"]["chosen_option"]), ("confirmed", "X01.1"))
        self.assertEqual(ok["export"]["state"], "provisional")
        self.assertTrue(ok["export"]["archived"])
        ov = self.store.sketch2d_resolve("X01", {"decision": "override", "option_id": "X01.2"})
        self.assertEqual((ov["confirmation"]["status"], ov["export"]["state"]), ("overridden", "resolve_pending"))
        rj = self.store.sketch2d_resolve("X01", {"decision": "reject"})
        self.assertEqual((rj["confirmation"]["status"], rj["export"]["state"], rj["audit_action"]), ("rejected", "blocked", "veto_blocked"))
        self.assertTrue(rj["confirmation"]["blocking"])
        for body, code in (({"decision": "approve"}, "invalid_decision"),
                           ({"decision": "override", "option_id": "X01.1"}, "invalid_option"),
                           ({"decision": "override", "option_id": "X09"}, "invalid_option"),
                           ({"decision": "confirm", "option_id": "X01.3"}, "not_recommended"),
                           ({"decision": "reject", "confirmed_by": "a b"}, "invalid_confirmed_by")):
            with self.assertRaises(S.ApiError) as cm:
                self.store.sketch2d_resolve("X01", body)
            self.assertEqual((cm.exception.status, cm.exception.code), (422, code))
        with self.assertRaises(S.ApiError) as cm:
            self.store.sketch2d_resolve("X99", {"decision": "reject"})
        self.assertEqual(cm.exception.status, 404)

    def test_validator_negatives(self) -> None:
        jid = self.store.create({})["job_id"]
        self.store.confirm(jid, {"topology": "EMBOSSED"})
        good = self.store.confirmations(jid)["confirmations"][0]
        C.validate_confirmation(good)
        for patch in ({"status": "approved"}, {"status": "confirmed"},  # embossed != safe default -> not "confirmed"
                      {"status": "pending_user"}, {"chosen_option": "raised"}, {"line": "mechanical"},
                      {"blocking": True}, {"options": []}, {"schema": "photocad_studio.confirmation/2"}):
            with self.assertRaises(C.ContractViolation, msg=str(patch)):
                C.validate_confirmation(dict(good, **patch))
        with self.assertRaises(C.ContractViolation):
            C.validate_confirmation(dict(good, extra=1))

    def test_bundle_carries_confirmation(self) -> None:
        jid = self.store.create({})["job_id"]
        self.store.confirm(jid, {"topology": "DEBOSSED"})
        z = zipfile.ZipFile(io.BytesIO(self.store.bundle(jid)))
        self.assertEqual(json.loads(z.read("studio/confirmation.json"))["status"], "confirmed")


@unittest.skipIf(_assumption_ledger_file() is None, "no PhotoCAD-Core checkout with core/eval/assumption_ledger.py")
class AssumptionLedgerCrossCheck(unittest.TestCase):
    def test_signoff_statuses_match_core(self) -> None:
        path = _assumption_ledger_file()
        assert path is not None
        self.assertEqual(_literal_set(path, "SIGNOFF_STATUSES"), set(C.ASSUMPTION_SIGNOFF_TO_STATUS))
        self.assertEqual(_literal_set(path, "RISK_LEVELS"), {"low", "medium", "high", "blocker"})


class HttpRoundTrip(unittest.TestCase):
    """The real handler on an ephemeral 127.0.0.1 port, closed again at the end of the class."""

    @classmethod
    def setUpClass(cls) -> None:
        S.Handler.store = S.Store(S.Release())
        S.Handler.quiet = True
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
        cls.httpd.daemon_threads = True
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, kwargs={"poll_interval": 0.1}, daemon=True)
        cls.thread.start()
        cls.base = f"http://127.0.0.1:{cls.httpd.server_address[1]}"

    @classmethod
    def tearDownClass(cls) -> None:
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.thread.join(5)

    def req(self, method: str, path: str, body: object | None = None) -> tuple[int, object]:
        data = None if body is None else json.dumps(body).encode()
        r = urllib.request.Request(self.base + path, data=data, method=method, headers={"Content-Type": "application/json"} if data else {})
        try:
            with urllib.request.urlopen(r, timeout=10) as resp:
                return resp.status, json.loads(resp.read() or b"null")
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"null")

    def test_endpoints(self) -> None:
        st, h = self.req("GET", "/api/health")
        self.assertEqual((st, h["version"], h["contracts"]["confirmation"]), (200, S.VERSION, C.CONFIRMATION_SCHEMA))
        st, sch = self.req("GET", "/api/confirmations/schema")
        self.assertEqual((st, sch["statuses"]), (200, list(C.CONFIRMATION_STATUSES)))
        st, job = self.req("POST", "/api/jobs", {"photos": []})
        self.assertEqual(st, 200)
        jid = job["job_id"]
        st, res = self.req("POST", f"/api/jobs/{jid}/confirm-polarity", {"topology": "DEBOSSED", "elapsed_ms": 900})
        self.assertEqual((st, res["confirmation"]["status"]), (200, "confirmed"))
        st, lst = self.req("GET", f"/api/jobs/{jid}/confirmations")
        self.assertEqual((st, lst["count"]), (200, 1))
        st, sk = self.req("GET", "/api/sketch2d/conflicts")
        self.assertEqual((st, sk["confirmations"][0]["status"]), (200, "pending_user"))
        st, rs = self.req("POST", "/api/sketch2d/conflicts/X01/resolve", {"decision": "override", "option_id": "X01.3"})
        self.assertEqual((st, rs["confirmation"]["status"]), (200, "overridden"))
        self.assertEqual(self.req("GET", "/api/sketch2d/conflicts/X01/resolve")[0], 405)
        self.assertEqual(self.req("POST", "/api/sketch2d/conflicts/X01/resolve", {"decision": "maybe"})[0], 422)
        self.assertEqual(self.req("GET", "/api/jobs/nope/confirmations")[0], 404)
        self.assertEqual(self.req("GET", "/api/confirmations")[0], 404)


@unittest.skipIf(_core_root() is None, "no PhotoCAD-Core checkout with contracts/tactile_confirmation.py")
class CoreCrossCheck(unittest.TestCase):
    """Parse Studio documents with PhotoCAD-Core's own contract classes (read-only import)."""

    @classmethod
    def setUpClass(cls) -> None:
        root = _core_root()
        assert root is not None
        sys.dont_write_bytecode = True
        sys.path.insert(0, str(root))
        try:
            cls.al = importlib.import_module("contracts.audit_ledger")
            cls.tc = importlib.import_module("contracts.tactile_confirmation")
            cls.ep = importlib.import_module("contracts.evidence_pack")
            cls.base = importlib.import_module("contracts._base")
        finally:
            sys.path.remove(str(root))
        cls.release = S.Release()

    def test_constants_match(self) -> None:
        self.assertEqual(C.AUDIT_LEDGER_SCHEMA_TAG, self.al.SCHEMA_TAG)
        self.assertEqual(C.AUDIT_ACTIONS, self.al.AUDIT_ACTIONS)
        self.assertEqual(C.AUDIT_ENTRY_KEYS, self.al.RECORD_KEYS)
        self.assertEqual(C.RESERVED_SLOT_NAMES, self.ep.RESERVED_SLOT_NAMES)
        self.assertEqual(C.SLOT_TAG_PATTERN.pattern, self.ep.SLOT_TAG_PATTERN.pattern)
        self.assertEqual(C.OPTION_KINDS, self.tc.OPTION_KINDS)
        self.assertEqual(C.OPTION_POLARITY, self.tc.OPTION_POLARITY)
        self.assertEqual(C.GATE_IDS, self.tc.GATE_IDS)
        self.assertEqual((C.TACTILE_SCHEMA_NAME, C.TACTILE_SCHEMA_VERSION), (self.tc.SCHEMA_NAME, self.tc.SCHEMA_VERSION))
        self.assertEqual(C.ID_PATTERN.pattern, self.base.ID_PATTERN.pattern)
        self.assertEqual(C.TOKEN_PATTERN.pattern, self.base.TOKEN_PATTERN.pattern)

    def test_core_parses_studio_documents(self) -> None:
        store = S.Store(self.release)
        jid = store.create({})["job_id"]
        open_card = S.new_card(jid)
        parsed = self.tc.TactileConfirmationCard.from_dict(open_card)
        self.assertTrue(parsed.uncertain)
        store.confirm(jid, {"topology": "DEBOSSED", "elapsed_ms": 1200})
        resolved = self.tc.TactileConfirmationCard.from_dict(store.tactile_card(jid))
        self.assertEqual(resolved.effective_choice, "debossed")
        # the ConfirmationStatus envelope reads the card without changing it: Core still parses the same document
        env = store.confirmations(jid)["confirmations"][0]
        self.assertEqual((env["status"], env["chosen_option"]), ("confirmed", resolved.effective_choice))
        receipt = self.tc.ConfirmationReceipt.from_dict(store.tactile_card(jid)["receipt"])
        self.assertEqual(parsed.apply_receipt(receipt), resolved)  # Core's own write-back gives the same card
        ledger = self.al.AuditLedger.from_dict(store.audit_ledger(jid)[0])
        self.assertEqual(len(ledger), 26)
        slots = store.evidence_slots(jid)["reserved_slots"]
        for name in C.RESERVED_SLOT_NAMES:
            self.assertIsNotNone(self.ep.validate_reserved_slot(name, slots[name]))


if __name__ == "__main__":
    unittest.main(verbosity=2)
