"""Tests for the DWG → SolidWorks mode (backend/dwg_mode.py) and its /api/dwg/* routes.

Run from E:\\PhotoCAD-Studio:   py -3 -B -m unittest discover -s backend -v

Optional cross-check: when a PhotoCAD-Core checkout with contracts/human_confirmation.py is found
(PHOTOCAD_CORE_DIR, else E:\\PhotoCAD-Core), every record the Studio emits is parsed with Core's own
HumanConfirmation class. The checkout is only read (bytecode writing off); without it those tests are skipped.
"""
from __future__ import annotations

import importlib
import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import contracts_mirror as C  # noqa: E402
import dwg_mode as D  # noqa: E402
import server as S  # noqa: E402

CID = "hc.tlj300-01-01.ASM-0005"  # 6-Ø13 labelled, Ø14 drawn
CID_TOL = "hc.tlj300-01-01.ASM-0017"  # three conflicting tolerances on 14 mm
CID_MAT = "hc.tlj300-01-03.ASM-0040"  # title-block material conflict


def _core_root() -> Path | None:
    for c in (os.environ.get("PHOTOCAD_CORE_DIR"), r"E:\PhotoCAD-Core"):
        if c and (Path(c) / "contracts" / "human_confirmation.py").is_file():
            return Path(c)
    return None


class Tick:
    def __init__(self) -> None:
        self.n = 0

    def __call__(self) -> str:
        self.n += 1
        return f"2026-12-12T08:00:{self.n:02d}Z"


@unittest.skipUnless(D.DwgPack(S.DEMO, None).available, "public/demo/dwg_pack1 not built")
class DwgPackTests(unittest.TestCase):
    def setUp(self) -> None:
        self.pack = D.DwgPack(S.DEMO, None, clock=Tick())

    def test_counts_match_the_audit(self) -> None:
        t = self.pack.dashboard["totals"]
        self.assertEqual((t["packs"], t["drawings"], t["findings"], t["assumptions"], t["high_risk_assumptions"], t["crc_anomalies"]),
                         (3, 35, 141, 115, 57, 2))
        self.assertEqual(len(self.pack.items), 115)
        self.assertEqual(self.pack.list({"risk": ["high"]})["count"], 57)
        self.assertEqual(self.pack.counts(), {"pending_user": 115, "confirmed": 0, "overridden": 0, "rejected": 0})
        self.assertEqual(self.pack.findings({})["count"], 141)

    def test_pending_records_are_valid_and_unbound(self) -> None:
        for row in self.pack.list({})["items"]:
            D.validate_human_confirmation(row["record"])
            C.validate_confirmation(row["envelope"])
            self.assertEqual(row["record"]["status"], "pending_user")
            self.assertIsNone(row["record"]["binding"])
            self.assertEqual(row["assumption"]["signoff_status"], "pending_customer")
        ids = [r["envelope"]["confirmation_id"] for r in self.pack.list({})["items"]]
        self.assertEqual(len(ids), len(set(ids)))  # envelope ids are pack-unique

    def test_options_for_the_featured_cases(self) -> None:
        o = {x["kind"]: x for x in self.pack.get(CID)["options"]}
        self.assertEqual(o["as_labeled"]["value"], 13.0)
        self.assertEqual(o["drawn_geometry"]["value"], 14.0)
        self.assertIn("修订", self.pack.get(CID)["rework_note"])  # "revise the drawing" is the reject path
        tol = self.pack.get(CID_TOL)["options"]
        self.assertEqual([x["value"] for x in tol[1:]], ["统一采用公差 +0.03/0", "统一采用公差 +0.043/0"])
        self.assertTrue(self.pack.get(CID_MAT)["options"][1]["label_zh"].startswith("改用材料 45"))

    def test_confirm_binds_and_audits(self) -> None:
        it = self.pack.get(CID)
        r = self.pack.decide({"confirmation_id": CID, "decision": "confirm", "binding": it["expected_binding"], "decided_by": "qa.lead"})
        rec = r["record"]
        D.validate_human_confirmation(rec)
        self.assertEqual((rec["status"], rec["decided_by"], rec["timestamp"]), ("confirmed", "qa.lead", "2026-12-12T08:00:01Z"))
        self.assertEqual(rec["binding"], it["expected_binding"])
        self.assertEqual(r["envelope"]["status"], "confirmed")
        self.assertEqual(r["item"]["assumption"]["signoff_status"], "confirmed_default")
        self.assertEqual(r["audit_record"]["action"], "preserve")
        self.assertEqual(self.pack.audit_ledger()["entry_count"], 1)
        self.assertEqual(r["counts_all"]["confirmed"], 1)

    def test_override_drawn_geometry_and_custom(self) -> None:
        it = self.pack.get(CID)
        alt = next(o for o in it["options"] if o["kind"] == "drawn_geometry")
        r = self.pack.decide({"confirmation_id": CID, "decision": "override", "resolution": {"option_id": alt["option_id"]}})
        self.assertEqual(r["record"]["status"], "overridden")
        self.assertEqual(r["item"]["resolution"]["value"], 14.0)
        self.assertEqual(r["item"]["assumption"]["signoff_status"], "confirmed_alternative")
        self.assertEqual(r["envelope"]["chosen_option"], "alternative")
        r2 = self.pack.decide({"confirmation_id": CID_TOL, "decision": "override", "resolution": {"kind": "custom", "value": "+0.035/0"}})
        self.assertEqual(r2["item"]["resolution"]["value"], "+0.035/0")
        self.assertEqual(r2["audit_record"]["action"], "override")
        with self.assertRaises(D.InvalidRequest):  # a custom value equal to the default is a confirm, not an override
            self.pack.decide({"confirmation_id": "hc.tlj300-01-01.ASM-0007", "decision": "override",
                              "resolution": {"kind": "custom", "value": self.pack.get("hc.tlj300-01-01.ASM-0007")["assumption"]["default_value"]}})

    def test_reject_is_rework(self) -> None:
        r = self.pack.decide({"confirmation_id": CID, "decision": "reject"})
        self.assertEqual(r["record"]["status"], "rejected")
        self.assertEqual(r["item"]["assumption"]["signoff_status"], "rejected_rework")
        self.assertEqual(r["audit_record"]["action"], "veto_blocked")
        self.assertTrue(r["envelope"]["blocking"])

    def test_decided_never_moves_again(self) -> None:
        self.pack.decide({"confirmation_id": CID, "decision": "confirm"})
        again = self.pack.decide({"confirmation_id": CID, "decision": "confirm"})
        self.assertTrue(again["idempotent"])
        self.assertIsNone(again["audit_record"])
        with self.assertRaises(D.TransitionError):
            self.pack.decide({"confirmation_id": CID, "decision": "reject"})
        with self.assertRaises(D.TransitionError):
            D.check_transition("confirmed", "overridden")
        self.assertEqual(self.pack.audit_ledger()["entry_count"], 1)

    def test_binding_mismatch_refused(self) -> None:
        b = dict(self.pack.get(CID)["expected_binding"], audit_hash="0" * 64)
        with self.assertRaises(D.BindingMismatch):
            self.pack.decide({"confirmation_id": CID, "decision": "confirm", "binding": b})
        self.assertEqual(self.pack.counts()["confirmed"], 0)

    def test_bad_requests(self) -> None:
        for body in ({"confirmation_id": CID, "decision": "maybe"}, {"confirmation_id": CID, "decision": "override"},
                     {"confirmation_id": CID, "decision": "confirm", "decided_by": "no spaces"},
                     {"confirmation_id": CID, "decision": "override", "resolution": {"option_id": "default"}}):
            with self.assertRaises(D.InvalidRequest):
                self.pack.decide(body)
        with self.assertRaises(KeyError):
            self.pack.decide({"confirmation_id": "hc.nope", "decision": "confirm"})

    def test_state_file_round_trip_and_reset(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            sf = Path(td) / "state.json"
            a = D.DwgPack(S.DEMO, sf)
            a.decide({"confirmation_id": CID, "decision": "confirm"})
            b = D.DwgPack(S.DEMO, sf)
            self.assertEqual(b.get(CID)["record"]["status"], "confirmed")
            self.assertEqual(b.audit_ledger()["entry_count"], 1)
            b.reset()
            self.assertEqual(D.DwgPack(S.DEMO, sf).counts()["pending_user"], 115)

    def test_parts_and_closed_loop(self) -> None:
        parts = self.pack.parts()["parts"]
        self.assertEqual(len(parts), 9)
        for p in parts:
            self.assertEqual((p["delivery"]["version_code"], p["delivery"]["errors"], p["delivery"]["warnings"]), (17000, 0, 0))
            self.assertTrue(p["reopen"]["ok"])
            self.assertTrue((S.DEMO.parent / p["model"]["glb"]["path"].lstrip("/")).is_file()
                            or (S.DEMO / p["model"]["glb"]["path"].removeprefix("/demo/")).is_file())
        lights = {p["part_id"]: p["light"] for p in parts}
        self.assertEqual(lights["TLJ300-01-01-04"], "pass+ASM")
        self.assertEqual(sum(1 for v in lights.values() if v == "pass"), 8)
        p04 = next(c for c in self.pack.closed_loop["parts"] if c["part_id"] == "TLJ300-01-01-04")
        asm = [b for b in p04["overlay_annotations"]["boxes"] if b["assumption_ids"] == ["ASM-0005"]]
        self.assertEqual(len(asm), 6)


@unittest.skipUnless(D.DwgPack(S.DEMO, None).available, "public/demo/dwg_pack1 not built")
class DwgHttpTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        S.Handler.store = S.Store(S.Release())
        S.Handler.dwg = D.DwgPack(S.DEMO, None)
        S.Handler.quiet = True
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
        cls.base = f"http://127.0.0.1:{cls.httpd.server_address[1]}"
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def req(self, method: str, path: str, body: object | None = None) -> tuple[int, dict]:
        data = None if body is None else json.dumps(body).encode()
        r = urllib.request.Request(self.base + path, data=data, method=method, headers={"Content-Type": "application/json"} if data else {})
        try:
            with urllib.request.urlopen(r, timeout=10) as resp:
                return resp.status, json.loads(resp.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())

    def test_read_endpoints(self) -> None:
        for path in ("/api/dwg/summary", "/api/dwg/audit", "/api/dwg/audit/findings?class=DIM_GEOM_MISMATCH", "/api/dwg/parts",
                     "/api/dwg/closed-loop", "/api/dwg/confirmations?risk=high", f"/api/dwg/confirmations/{CID}", "/api/dwg/audit-ledger"):
            st, js = self.req("GET", path)
            self.assertEqual(st, 200, path)
        self.assertEqual(self.req("GET", "/api/dwg/audit/findings?class=DIM_GEOM_MISMATCH")[1]["count"], 47)
        self.assertEqual(self.req("GET", "/api/dwg/confirmations?risk=high")[1]["count"], 57)
        self.assertTrue(self.req("GET", "/api/health")[1]["dwg_mode"]["available"])

    def test_decide_flow_and_errors(self) -> None:
        self.req("POST", "/api/dwg/confirmations/reset", {})
        st, js = self.req("POST", "/api/dwg/confirmations", {"confirmation_id": CID, "decision": "confirm"})
        self.assertEqual((st, js["record"]["status"]), (200, "confirmed"))
        st, js = self.req("POST", f"/api/dwg/confirmations/{CID}", {"decision": "reject"})
        self.assertEqual((st, js["error"]), (409, "confirmation_already_decided"))
        st, js = self.req("POST", "/api/dwg/confirmations", {"confirmation_id": CID_TOL, "decision": "confirm",
                                                             "binding": {"dimension_ledger_head_hash": "1" * 64, "audit_hash": "2" * 64}})
        self.assertEqual((st, js["error"]), (409, "binding_mismatch"))
        self.assertEqual(self.req("POST", "/api/dwg/confirmations", {"confirmation_id": CID_TOL, "decision": "x"})[0], 422)
        self.assertEqual(self.req("POST", "/api/dwg/confirmations", {"confirmation_id": "hc.none", "decision": "confirm"})[0], 404)
        self.assertEqual(self.req("GET", "/api/dwg/nothing")[0], 404)
        self.assertEqual(self.req("POST", "/api/dwg/parts", {})[0], 405)
        st, js = self.req("POST", "/api/dwg/confirmations/reset", {})
        self.assertEqual((st, js["counts_all"]["pending_user"]), (200, 115))


@unittest.skipIf(_core_root() is None, "no PhotoCAD-Core checkout with contracts/human_confirmation.py")
class CoreHumanConfirmationCrossCheck(unittest.TestCase):
    """Parse Studio records with PhotoCAD-Core's own HumanConfirmation (read-only import)."""

    @classmethod
    def setUpClass(cls) -> None:
        root = _core_root()
        assert root is not None
        sys.dont_write_bytecode = True
        sys.path.insert(0, str(root))
        try:
            cls.hc = importlib.import_module("contracts.human_confirmation")
        finally:
            sys.path.remove(str(root))

    def test_constants_match(self) -> None:
        hc = self.hc
        self.assertEqual((hc.SCHEMA_NAME, hc.SCHEMA_VERSION), (D.HC_SCHEMA_NAME, D.HC_SCHEMA_VERSION))
        self.assertEqual(set(hc.STATUS_VALUES), set(D.STATUS_VALUES))
        self.assertEqual(set(hc.DECIDED_STATUSES), set(D.DECIDED_STATUSES))
        self.assertEqual({k: set(v) for k, v in hc.ALLOWED_TRANSITIONS.items()}, {k: set(v) for k, v in D.ALLOWED_TRANSITIONS.items()})
        self.assertEqual(tuple(hc.HumanConfirmation._KEYS), D.HC_KEYS)
        self.assertEqual(tuple(hc.ConfirmationBinding._KEYS), D.BINDING_KEYS)
        self.assertEqual(hc.HASH_PATTERN.pattern, D.HASH_PATTERN.pattern)

    @unittest.skipUnless(D.DwgPack(S.DEMO, None).available, "public/demo/dwg_pack1 not built")
    def test_records_parse_with_core(self) -> None:
        pack = D.DwgPack(S.DEMO, None, clock=Tick())
        for row in pack.list({})["items"][:5]:
            self.hc.HumanConfirmation.from_dict(row["record"])
        recs = [pack.decide({"confirmation_id": CID, "decision": "confirm"})["record"],
                pack.decide({"confirmation_id": CID_TOL, "decision": "override", "resolution": {"kind": "custom", "value": "+0.035/0"}})["record"],
                pack.decide({"confirmation_id": CID_MAT, "decision": "reject"})["record"]]
        for rec in recs:
            core = self.hc.HumanConfirmation.from_dict(rec)
            self.assertEqual(core.to_dict(), rec)
            b = pack.items[rec["confirmation_id"]]["binding"]
            self.hc.verify_binding(core.binding, dimension_ledger_head_hash=b["dimension_ledger_head_hash"], audit_hash=b["audit_hash"])
            with self.assertRaises(self.hc.ConfirmationTransitionError):  # Core agrees: decided never moves again
                core.decide("rejected" if rec["status"] != "rejected" else "confirmed", decided_by="x", timestamp=rec["timestamp"], binding=core.binding)


if __name__ == "__main__":
    unittest.main()
