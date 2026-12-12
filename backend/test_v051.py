"""v0.5.1 tests: metal_aoi_defect v1.1 registry/card, the v1.1 pre-computed batch, and the read-only demo copies of
Creo 12.4 live drawings, the YKK three-layer release bundle and the T1 cold-start acceptance.

Run from E:\\PhotoCAD-Studio:   py -3 -B -m unittest discover -s backend -v

The registry test needs E:\\PhotoCAD-SynthLab (skipped otherwise); the source re-hash tests read the read-only source
folders when present (skipped otherwise). Nothing here writes outside the system temp folder and no GPU is used.
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
import threading
import unittest
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.dont_write_bytecode = True
os.environ["CUDA_VISIBLE_DEVICES"] = ""
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import aoi as A  # noqa: E402
import server as S  # noqa: E402
import v05 as V5  # noqa: E402

ROOT = HERE.parent
DEMO = ROOT / "public" / "demo"


def _json(p: Path) -> dict:
    return json.loads(p.read_text(encoding="utf-8"))


def _sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def _url_path(url: str) -> Path:
    assert url.startswith("/demo/"), url
    return DEMO / url[len("/demo/"):]


def _registry_present() -> bool:
    return (A.synth_root() / "model_registry" / A.MODEL_ID / "v1.1" / "model.onnx").is_file()


# ------------------------------------------------------------------------------------------------- version
class VersionTests(unittest.TestCase):
    def test_version_strings(self) -> None:
        self.assertEqual(S.VERSION, "0.5.1")
        self.assertEqual(_json(ROOT / "package.json")["version"], "0.5.1")
        self.assertEqual(_json(DEMO / "data" / "asset_index_v051.json")["version"], "0.5.1")


# ------------------------------------------------------------------------------------------------- AOI v1.1
class AoiV11CardTests(unittest.TestCase):
    """The card copy in public/demo is read by the same summary code the API uses (no SynthLab needed)."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.card = _json(DEMO / "aoi" / "cards" / "metal_aoi_defect_v1.1.json")
        cls.s = A._card_summary(cls.card)
        cls.s10 = A._card_summary(_json(DEMO / "aoi" / "cards" / "metal_aoi_defect_v1.0.json"))

    def test_layouts(self) -> None:
        self.assertEqual((self.s["layout"], self.s10["layout"]), ("v1.1", "v1.0"))
        self.assertTrue(self.s["supersedes"].startswith("v1.0"))  # the UI keys "superseded by" on this prefix

    def test_headline_on_v1_sets(self) -> None:
        s = self.s
        self.assertEqual(s["mIoU_defect4"], 0.8147)
        self.assertEqual(s["good_part_fpr"]["@25px"], 0.04)
        self.assertEqual(s["good_part_fpr"]["n_images"], 100)
        # same validation sets as the v1.0 headline -> directly comparable
        self.assertEqual(self.s10["mIoU_defect4"], 0.8161)
        self.assertEqual(self.s10["good_part_fpr"]["@25px"], 0.06)
        self.assertEqual(s["compare_v10"]["v1_val_good_fpr"]["@25px"], 0.06)

    def test_gate3_real_false_alarms(self) -> None:
        g = self.s["gate3_real"]["components_ge25px"]
        self.assertEqual((g["v1.0"], g["v1.1"]), (64, 17))
        self.assertAlmostEqual(g["reduction_pct"], 73.4, places=1)
        self.assertAlmostEqual(100 * (1 - g["v1.1"] / g["v1.0"]), g["reduction_pct"], places=1)

    def test_hard_negative_groups(self) -> None:
        hn = self.s["v11"]["hard_negatives"]
        self.assertIn("all distractors", hn)
        row = hn["all distractors"]["val_good"]
        self.assertLess(row["v1.1"]["image_false_alarm_rate"], row["v1.0"]["image_false_alarm_rate"])

    def test_registry_index_copy(self) -> None:
        ix = _json(DEMO / "aoi" / "registry_index.json")
        self.assertIn("v1.1", json.dumps(ix))


class AoiV11RegistryTests(unittest.TestCase):
    def test_v11_auto_selected(self) -> None:
        if not _registry_present():
            self.skipTest("SynthLab metal_aoi_defect v1.1 not present")
        reg = A.Registry(A.ShaCache(ROOT / ".cache" / "aoi_sha256.json")).scan(start_hash=False)
        states = {v["version"]: v["state"] for v in reg["versions"]}
        self.assertEqual(states.get("v1.0"), "ready")
        v11 = next(v for v in reg["versions"] if v["version"] == "v1.1")
        if v11["state"] != "ready":  # first run on a machine: the SHA-256 is still being computed in the background
            self.skipTest(f"v1.1 state {v11['state']}")
        self.assertEqual(reg["active_version"], "v1.1")
        self.assertEqual(v11["summary"]["gate3_real"]["components_ge25px"]["v1.1"], 17)
        self.assertNotIn("_abs", json.dumps(A.strip_private(reg)))


class AoiPrecomputedTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.new = _json(DEMO / "aoi" / "precomputed" / "index.json")
        cls.old = _json(DEMO / "aoi" / "precomputed_v1.0" / "index.json")

    def test_models_and_engine(self) -> None:
        self.assertEqual((self.new["model"]["version"], self.old["model"]["version"]), ("v1.1", "v1.0"))
        self.assertTrue(self.new["model"]["sha256_verified"])
        self.assertEqual(self.new["engine"]["providers"], ["CPUExecutionProvider"])
        self.assertEqual([x["id"] for x in self.new["samples"]], [x["id"] for x in self.old["samples"]])

    def test_files_present(self) -> None:
        for smp in self.new["samples"]:
            self.assertTrue((DEMO / "aoi" / "precomputed" / f"{smp['id']}.json").is_file(), smp["id"])

    def test_real_presets_fewer_components(self) -> None:
        real = lambda ix: sum(x["components"] for x in ix["samples"] if x["id"].startswith("real_"))  # noqa: E731
        self.assertLess(real(self.new), real(self.old))
        for x in self.new["samples"]:
            if x.get("gt_verdict"):
                self.assertEqual(x["verdict"] == "pass", x["gt_verdict"] == "pass", x["id"])


# ------------------------------------------------------------------------------------------------- asset copies
class AssetIndexV051Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.ix = _json(DEMO / "data" / "asset_index_v051.json")

    def test_complete(self) -> None:
        self.assertEqual(self.ix["missing"], [])
        self.assertEqual(self.ix["summary"]["sha256_recheck_bad"], [])
        groups = {c["group"] for c in self.ix["copies"]}
        self.assertEqual(groups, {"aoi_v11", "creo_live", "ykk_bundle", "coldstart_e2e"})

    def test_copies_match_index(self) -> None:
        for c in self.ix["copies"] + self.ix["derived"]:
            p = _url_path(c["target"])
            self.assertTrue(p.is_file(), c["target"])
            self.assertEqual(_sha(p), c["sha256"], c["target"])

    def test_copies_match_readonly_sources(self) -> None:
        checked = 0
        for c in self.ix["copies"]:
            src = Path(c["source"])
            if not src.is_file():
                continue
            self.assertEqual(_sha(src), c["source_sha256"], c["source"])
            self.assertEqual(c["source_sha256"], c["sha256"], c["target"])
            checked += 1
        if not checked:
            self.skipTest("read-only source folders not present")


class CreoLiveTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.doc = _json(DEMO / "creo_live" / "creo_live_summary.json")

    def test_two_sheets_all_dims(self) -> None:
        self.assertEqual([s["key"] for s in self.doc["sheets"]], ["gb", "jis"])
        for s in self.doc["sheets"]:
            self.assertTrue(s["ok"], s["key"])
            ms = s["must_show"]
            self.assertEqual((ms["hits"], ms["total"]), (11, 11), s["key"])
            texts = {d["text"]: d for d in ms["dims"]}
            for k in ("4.03", "5.03"):
                self.assertIn(k, texts, s["key"])
                self.assertTrue(texts[k]["hit"] and texts[k]["pdf_hit"], (s["key"], k))

    def test_step_recheck_sub_nm(self) -> None:
        for s in self.doc["sheets"]:
            g = s["geometry_check"]
            self.assertTrue(g["valid_single_solid"], s["key"])
            self.assertLess(g["max_error_nm"], 1.0, s["key"])
            self.assertAlmostEqual(g["max_error_mm"] * 1e6, g["max_error_nm"], places=3)

    def test_files_match_receipts(self) -> None:
        for s in self.doc["sheets"]:
            for kind in ("pdf", "png"):
                f = s["files"][kind]
                self.assertTrue(f["receipt_sha256_match"], (s["key"], kind))
                self.assertEqual(f["copy_sha256"], f["receipt_sha256"])
                self.assertEqual(_sha(_url_path(f["url"])), f["copy_sha256"], f["url"])
        self.assertTrue(_url_path("/demo/creo_live/u50_creo_live_gb_vs_jis.png").is_file())


class YkkBundleTests(unittest.TestCase):
    def test_verify_report(self) -> None:
        vr = _json(DEMO / "ykk_bundle" / "verify_report.json")
        self.assertTrue(vr["ok"])
        self.assertEqual(len(vr["checks"]), 10)
        self.assertTrue(all(c["ok"] for c in vr["checks"]), [c["name"] for c in vr["checks"] if not c["ok"]])
        names = {c["name"]: c for c in vr["checks"]}
        pyc = next(c for c in vr["checks"] if "plaintext_sources" in c)
        self.assertEqual((pyc["pyc"], pyc["plaintext_sources"], pyc["bad_pyc"]), (179, [], []))
        self.assertEqual(len(names), 10)
        self.assertEqual(vr["manifest"]["files"], {"01_closed_base": 228, "02_customer_open_source": 27, "03_third_party_notices": 2})
        self.assertEqual(vr["manifest"]["base_mode"], "bytecode")

    def test_isolated_run_byte_identical(self) -> None:
        c = _json(DEMO / "ykk_bundle" / "comparison.json")
        self.assertEqual((c["base_sources"], c["base_pyc"], c["ops"], c["refusals"], c["ops_key_diffs"]), (0, 179, 43, 0, 0))
        self.assertTrue(c["byte_equal"] and c["complete_json_equal"])
        self.assertEqual(c["source_sha256"], c["isolated_sha256"])


class ColdStartTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.a = _json(DEMO / "coldstart_e2e" / "acceptance.json")

    def test_v24_two_stage_loop(self) -> None:
        v = self.a["v24"]
        p, fx = v["pending"], v["fixture_only"]
        self.assertEqual(p["receipt"]["status"], "pending_user")
        self.assertIsNone(p["length_mm"])
        self.assertIn("head", p["occluded_ends"])
        self.assertIn(fx["receipt"]["status"], ("confirmed", "overridden"))
        self.assertIsNotNone(fx["length_mm"])
        # the decision binds the same ledger / audit state as the pending receipt
        self.assertEqual(p["receipt"]["binding"], fx["receipt"]["binding"])
        w = v["watertight"]
        self.assertTrue(w["watertight"] and w["brep_valid"] and w["shells_closed"])
        self.assertEqual((w["solids"], w["free_edges"], w["failed"]), (1, 0, []))
        self.assertLess(w["step_roundtrip"]["volume_rel_diff"], 1e-6)

    def test_unseen_parts(self) -> None:
        for k in ("rectangle", "taper"):
            u = self.a[k]
            self.assertTrue(u["watertight"], k)
            self.assertLess(u["rms_mm"], 0.01, k)
            self.assertLess(max(abs(e) for e in u["errors_mm"].values()), 0.05, k)
        st = self.a["star"]
        self.assertEqual(st["error_code"], "OUTLINE_FAMILY_MISMATCH")
        self.assertGreater(st["best_rms_mm"], 0.25)

    def test_u50_two_routes(self) -> None:
        u = self.a["u50"]
        for k in ("u50_sam3", "u50_v2_final"):
            self.assertTrue(u[k]["watertight"]["watertight"], k)
            self.assertEqual(u[k]["watertight"]["free_edges"], 0, k)

    def test_figures_present(self) -> None:
        for n in ("u50_coldstart_sam3_vs_v2", "v24_coldstart_e2e_confirmed", "unseen_3parts_e2e_proof"):
            self.assertTrue((DEMO / "coldstart_e2e" / f"{n}.png").is_file(), n)
            self.assertTrue((DEMO / "coldstart_e2e" / "web" / f"{n}_thumb.jpg").is_file(), n)


# ------------------------------------------------------------------------------------------------- HTTP
class V051Http(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        S.Handler.store = S.Store(S.Release())
        S.Handler.v05 = V5.V05(ROOT, DEMO, ROOT / "dist")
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

    def get(self, path: str) -> tuple[int, dict]:
        with urllib.request.urlopen(self.base + path, timeout=60) as r:
            return r.status, json.loads(r.read())

    def test_health_version(self) -> None:
        st, h = self.get("/api/health")
        self.assertEqual((st, h["version"]), (200, "0.5.1"))

    def test_models_cpu_and_v11(self) -> None:
        st, m = self.get("/api/aoi/models")
        self.assertEqual(st, 200)
        self.assertEqual(m["engine"]["providers"], ["CPUExecutionProvider"])
        self.assertNotIn("_abs", json.dumps(m))
        if m["precomputed"]:
            self.assertEqual(m["precomputed"]["model"]["version"], "v1.1")
        if _registry_present() and any(v["version"] == "v1.1" and v["state"] == "ready" for v in m["versions"]):
            self.assertEqual(m["active_version"], "v1.1")


if __name__ == "__main__":
    unittest.main()
