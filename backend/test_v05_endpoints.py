"""v0.5 tests: AOI registry / CPU engine, drawing-standard summary, live 2D re-solve, and their HTTP endpoints.

Run from E:\\PhotoCAD-Studio:   py -3 -B -m unittest discover -s backend -v

The live AOI inference test needs onnxruntime (CPU build) and the SynthLab registry; it is skipped otherwise. The
Core sketch tests need an importable E:\\PhotoCAD-Core; they are skipped otherwise (the local solver is always tested).
Nothing here writes outside E:\\PhotoCAD-Studio\\.cache or the system temp folder, and no GPU is used.
"""
from __future__ import annotations

import base64
import hashlib
import io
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
from unittest import mock

sys.dont_write_bytecode = True
os.environ["CUDA_VISIBLE_DEVICES"] = ""
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import aoi as A  # noqa: E402
import server as S  # noqa: E402
import sketch_live as K  # noqa: E402
import standards as STD  # noqa: E402
import v05 as V5  # noqa: E402

ROOT = HERE.parent
DEMO = ROOT / "public" / "demo"


def _ort_available() -> bool:
    try:
        import numpy  # noqa: F401
        import onnxruntime  # noqa: F401
        import PIL  # noqa: F401
        return True
    except ImportError:
        return False


def _model_present() -> bool:
    return any((A.synth_root() / "model_registry" / A.MODEL_ID).glob("v*/model.onnx"))


def _core_importable() -> bool:
    return (K.CORE_ROOT / "bricks" / "input_sketch_2d" / "pipeline.py").is_file()


# ------------------------------------------------------------------------------------------------- standards
class StandardsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.doc = STD.build_summary(DEMO)

    def sheet(self, part: str, std: str) -> dict:
        p = next(x for x in self.doc["parts"] if x["part"] == part)
        return next(s for s in p["sheets"] if s["standard"] == std)

    def test_totals(self) -> None:
        self.assertEqual(self.doc["schema"], STD.SCHEMA)
        self.assertEqual(self.doc["totals"]["sheets"], 6)
        self.assertEqual(self.doc["totals"]["compliant"], 6)
        self.assertEqual(self.doc["totals"]["hard_violations"], 0)

    def test_standard_specific_values(self) -> None:
        gb, jis, asme = (self.sheet("u50", s) for s in STD.STANDARDS)
        self.assertEqual((gb["projection"], jis["projection"], asme["projection"]), ("first_angle", "third_angle", "third_angle"))
        self.assertEqual(gb["margins_lbrt"][0], 25.0)  # GB/T 14689 binding margin on the left
        self.assertTrue(gb["binding_margin"])
        self.assertFalse(jis["binding_margin"])
        self.assertEqual((gb["general_tolerance"], jis["general_tolerance"]), ("GB/T 1804-m", "JIS B 0405-m"))
        self.assertEqual((gb["language"], jis["language"], asme["language"]), ("zh", "ja", "en"))
        for s in (gb, jis, asme):
            self.assertTrue(s["compliance"]["compliant"])
            self.assertEqual(sum(s["hard"].values()), 0)
            self.assertTrue((DEMO / s["svg"].removeprefix("/demo/")).is_file(), s["svg"])

    def test_static_copy_matches_api(self) -> None:
        static = json.loads((DEMO / "drawing_std" / "standards_summary.json").read_text(encoding="utf-8"))
        self.assertEqual(static, json.loads(json.dumps(self.doc)))


# ------------------------------------------------------------------------------------------------- AOI registry
def _fake_card(version: str, onnx_rel: str, sha: str, size: int) -> dict:
    return {"model_id": A.MODEL_ID, "version": version, "status": "candidate", "task": "semantic_segmentation",
            "classes": [{"id": i, "name": n} for i, n in enumerate(A.CLASSES)],
            "metrics": {"gate2_val": {"mIoU_defect4": 0.5, "per_class_iou": {}}},
            "weights": [{"format": "onnx", "role": "inference", "path": onnx_rel, "bytes": size, "sha256": sha}]}


class AoiRegistryTests(unittest.TestCase):
    def test_real_registry_card(self) -> None:
        if not _model_present():
            self.skipTest("SynthLab metal_aoi_defect registry not present")
        reg = A.Registry(A.ShaCache(ROOT / ".cache" / "aoi_sha256.json")).scan(start_hash=False)
        v10 = next(v for v in reg["versions"] if v["version"] == "v1.0")
        self.assertEqual(v10["summary"]["mIoU_defect4"], 0.8161)
        self.assertEqual(v10["summary"]["good_part_fpr"]["@25px"], 0.06)
        self.assertEqual([c["name"] for c in v10["classes"]], list(A.CLASSES))
        self.assertNotIn("_abs", json.dumps(A.strip_private(reg)))

    def test_version_selection_and_sha_states(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            mdir = root / "model_registry" / A.MODEL_ID
            good = b"onnx-bytes-v1.0"
            bad = b"onnx-bytes-v1.2"
            for v, payload, claimed in (("v1.0", good, hashlib.sha256(good).hexdigest()),
                                        ("v1.2", bad, "0" * 64)):
                (mdir / v).mkdir(parents=True)
                (mdir / v / "model.onnx").write_bytes(payload)
                (mdir / v / "model_card.json").write_text(json.dumps(_fake_card(v, f"model_registry/{A.MODEL_ID}/{v}/model.onnx", claimed, len(payload))))
            (mdir / "v1.1").mkdir()  # still training: no card yet
            with mock.patch.dict(os.environ, {"PHOTOCAD_SYNTHLAB": str(root)}):
                sha = A.ShaCache(root / "sha.json")
                for v in ("v1.0", "v1.2"):
                    sha.compute_now(mdir / v / "model.onnx")
                reg = A.Registry(sha).scan(start_hash=False)
        states = {v["version"]: v["state"] for v in reg["versions"]}
        self.assertEqual(states, {"v1.0": "ready", "v1.1": "incomplete", "v1.2": "sha256_mismatch"})
        self.assertEqual(reg["active_version"], "v1.0")  # newest *verified* version, never the mismatching one

    def test_sha_cache_pending_then_verified(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            p = Path(td) / "w.bin"
            p.write_bytes(b"x" * 1000)
            c = A.ShaCache(Path(td) / "c.json")
            first = c.get(p, start=False)
            self.assertIsNone(first)
            self.assertEqual(c.compute_now(p), hashlib.sha256(b"x" * 1000).hexdigest())
            self.assertEqual(A.ShaCache(Path(td) / "c.json").get(p, start=False), hashlib.sha256(b"x" * 1000).hexdigest())


@unittest.skipUnless(_ort_available() and _model_present(), "onnxruntime (CPU) or the SynthLab AOI model is not available")
class AoiEngineLive(unittest.TestCase):
    """One real CPU inference on a synthetic val image with ground truth (~8 s)."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.svc = V5.V05(ROOT, DEMO, ROOT / "dist")
        cls.res = cls.svc.aoi_inspect({"sample_id": "syn_stain_82"})

    def test_cpu_only(self) -> None:
        r = self.res
        self.assertEqual(r["mode"], "live_cpu")
        self.assertEqual(r["engine"]["providers"], ["CPUExecutionProvider"])
        self.assertEqual(os.environ.get("CUDA_VISIBLE_DEVICES"), "")
        sess = next(iter(self.svc.engine.sessions.values()))
        self.assertEqual(sess.get_providers(), ["CPUExecutionProvider"])

    def test_result_shape_and_ground_truth(self) -> None:
        r = self.res
        self.assertEqual(r["schema"], A.SCHEMA)
        self.assertTrue(r["model"]["sha256_verified"])
        self.assertEqual(set(r["masks"]["heat_png"]), set(A.DEFECTS))
        self.assertTrue(r["masks"]["label_png"].startswith("data:image/png;base64,"))
        self.assertEqual(r["verdict"]["state"], "review")
        self.assertEqual(r["ground_truth"]["gt_verdict"], "review")
        self.assertGreater(r["ground_truth"]["defect_any"]["iou"], 0.5)
        self.assertEqual(sum(r["class_pixels"].values()), r["image"]["processed_width"] * r["image"]["processed_height"])
        for k in ("decode", "preprocess", "inference", "postprocess", "total"):
            self.assertIsInstance(r["timing_ms"][k], float)

    def test_upload_round_trip(self) -> None:
        from PIL import Image

        buf = io.BytesIO()
        Image.new("RGB", (320, 200), (128, 128, 128)).save(buf, "PNG")
        url = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
        r = self.svc.aoi_inspect({"image": url, "name": "grey.png"})
        self.assertEqual((r["source"]["kind"], r["image"]["width"], r["image"]["height"]), ("upload", 320, 200))
        self.assertNotIn("ground_truth", r)


class AoiFallbackTests(unittest.TestCase):
    def setUp(self) -> None:
        self.svc = V5.V05(ROOT, DEMO, ROOT / "dist")
        self.svc.engine._probe = {"available": False, "reason": "missing Python packages: onnxruntime", "device": "cpu",
                                  "providers": ["CPUExecutionProvider"], "threads": 1}

    def test_sample_falls_back_to_labelled_precomputed(self) -> None:
        if not (DEMO / "aoi" / "precomputed" / "syn_dent_51.json").is_file():
            self.skipTest("pre-computed AOI results not generated (tools/precompute_aoi.py)")
        r = self.svc.aoi_inspect({"sample_id": "syn_dent_51"})
        self.assertEqual(r["mode"], "precomputed")
        self.assertIn("onnxruntime", r["precomputed_reason"])
        self.assertEqual(r["engine"]["providers"], ["CPUExecutionProvider"])  # produced by the real CPU engine

    def test_upload_is_refused_not_faked(self) -> None:
        with self.assertRaises(V5.V05Error) as cm:
            self.svc.aoi_inspect({"image": "data:image/png;base64,iVBORw0KGgo=", "name": "x.png"})
        self.assertEqual((cm.exception.status, cm.exception.code), (503, "aoi_engine_unavailable"))

    def test_input_validation(self) -> None:
        for body, code in (([], 400), ({"sample_id": "../x"}, 400), ({"sample_id": "nope"}, 404), ({"image": "http://x"}, 400),
                           ({"image": "data:image/png;base64,@@@"}, 400), ({"sample_id": "syn_dent_51", "mode": "fake"}, 400)):
            with self.subTest(body=body), self.assertRaises(V5.V05Error) as cm:
                self.svc.aoi_inspect(body)
            self.assertEqual(cm.exception.status, code)


# ------------------------------------------------------------------------------------------------- 2D live solve
class SketchLiveTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.solver = K.LiveSolver(ROOT / ".cache" / "sketch2d_live")

    def test_local_consistent(self) -> None:
        r = self.solver.solve({"engine": "local", "length": 72, "width": 44, "hole_d": 9, "pitch": 36, "corner_r": 5})
        self.assertEqual((r["engine"]["name"], r["status"], r["residual"], r["dof_final"]), ("local_deterministic", "solved", 0.0, 0))
        for row in r["table"]:
            self.assertAlmostEqual(row["delta"], 0.0, places=9, msg=row["key"])

    def test_local_conflict_least_squares(self) -> None:
        r = self.solver.solve({"engine": "local", "inject_conflict": True})
        self.assertEqual(r["status"], "conflict")
        c = r["conflicts"][0]
        self.assertAlmostEqual(c["max_residual"], K.CONFLICT_OFFSET / 4)
        self.assertEqual(c["alternatives"][0]["drop_constraint"], "k_margin_right")  # the injected label is blamed
        self.assertAlmostEqual(c["alternatives"][0]["implied_value"], 15.0)

    @unittest.skipUnless(_core_importable(), "PhotoCAD-Core not present")
    def test_core_consistent(self) -> None:
        r = self.solver.solve({"length": 80, "width": 36, "hole_d": 7, "pitch": 44, "corner_r": 4})
        self.assertEqual(r["engine"]["name"], "photocad_core")
        self.assertEqual(r["status"], "solved")
        self.assertLess(r["residual"], 1e-9)
        self.assertLess(r["truth_error"]["max_err"], 1e-6)
        for row in r["table"]:
            self.assertLess(abs(row["delta"]), 1e-6, row["key"])
        self.assertTrue(Path(r["dxf"]["path"]).resolve().is_relative_to((ROOT / ".cache").resolve()))

    @unittest.skipUnless(_core_importable(), "PhotoCAD-Core not present")
    def test_core_conflict(self) -> None:
        r = self.solver.solve({"inject_conflict": True})
        self.assertEqual((r["engine"]["name"], r["status"]), ("photocad_core", "conflict"))
        alt = r["conflicts"][0]["alternatives"][0]
        self.assertEqual(alt["label"], "20")
        self.assertAlmostEqual(alt["implied_value"], 15.0, places=6)

    def test_validation(self) -> None:
        for body, field in (({"pitch": 5}, "pitch"), ({"corner_r": 30}, "corner_r"), ({"length": "x"}, "length"),
                            ({"length": 1e9}, "length"), ({"hole_d": 39, "pitch": 41, "length": 200}, "hole_d"),
                            ({"engine": "gpu"}, "engine")):
            with self.subTest(body=body), self.assertRaises(K.ParamError) as cm:
                self.solver.solve(body)
            self.assertEqual(cm.exception.field, field)


# ------------------------------------------------------------------------------------------------- HTTP
class V05Http(unittest.TestCase):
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

    def req(self, method: str, path: str, body: object | None = None) -> tuple[int, object]:
        data = None if body is None else json.dumps(body).encode()
        r = urllib.request.Request(self.base + path, data=data, method=method, headers={"Content-Type": "application/json"} if data else {})
        try:
            with urllib.request.urlopen(r, timeout=60) as resp:
                return resp.status, json.loads(resp.read() or b"null")
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"null")

    def test_health_and_routes(self) -> None:
        st, h = self.req("GET", "/api/health")
        self.assertEqual((st, h["version"]), (200, "0.5.0"))
        self.assertIn("aoi", h["v05"])
        st, m = self.req("GET", "/api/aoi/models")
        self.assertEqual((st, m["model_id"]), (200, A.MODEL_ID))
        self.assertEqual(m["engine"]["providers"], ["CPUExecutionProvider"])
        self.assertNotIn("_abs", json.dumps(m))
        st, s = self.req("GET", "/api/aoi/samples")
        self.assertEqual((st, len(s["samples"])), (200, 10))
        st, d = self.req("GET", "/api/drawing-std/standards")
        self.assertEqual((st, d["totals"]["sheets"]), (200, 6))
        st, a = self.req("GET", "/api/assets/v05/status")
        self.assertEqual((st, a["indexed"]), (200, True))
        st, k = self.req("GET", "/api/sketch2d/live")
        self.assertEqual((st, k["defaults"]["length"]), (200, 60.0))

    def test_methods_and_errors(self) -> None:
        self.assertEqual(self.req("GET", "/api/aoi/inspect")[0], 405)
        self.assertEqual(self.req("POST", "/api/aoi/models")[0], 405)
        self.assertEqual(self.req("GET", "/api/sketch2d/solve")[0], 405)
        self.assertEqual(self.req("GET", "/api/assets/v05/refresh")[0], 405)
        self.assertEqual(self.req("GET", "/api/aoi/nope")[0], 404)
        self.assertEqual(self.req("POST", "/api/aoi/inspect", {"sample_id": "nope"})[0], 404)
        self.assertEqual(self.req("POST", "/api/aoi/inspect", {"image": "not-a-data-url"})[0], 400)
        st, e = self.req("POST", "/api/sketch2d/solve", {"pitch": 5})
        self.assertEqual((st, e["error"], e["field"]), (422, "infeasible_parameters", "pitch"))

    def test_sketch_solve_round_trip(self) -> None:
        st, r = self.req("POST", "/api/sketch2d/solve", {"engine": "local", "length": 90, "pitch": 50})
        self.assertEqual((st, r["schema"], r["status"]), (200, K.SCHEMA, "solved"))
        self.assertEqual(next(x for x in r["table"] if x["key"] == "length")["solved"], 90.0)

    def test_inspect_precomputed_over_http(self) -> None:
        if not (DEMO / "aoi" / "precomputed" / "syn_burr_130.json").is_file():
            self.skipTest("pre-computed AOI results not generated")
        st, r = self.req("POST", "/api/aoi/inspect", {"sample_id": "syn_burr_130", "mode": "precomputed"})
        self.assertEqual((st, r["mode"], r["verdict"]["state"]), (200, "precomputed", "review"))
        self.assertTrue(r["masks"]["label_png"].startswith("/demo/aoi/precomputed/"))


if __name__ == "__main__":
    unittest.main()
