"""Offline, CPU-only: tessellate the three anti-slip micro-texture STEP samples into lightweight GLBs for Step 3.

* Reads the byte-identical copies already inside public/demo/patterns/ (never the source cache).
* Same tessellation / edge extraction / glTF axis convention as convert_step_to_glb.py:
  STEP (x, y, z) -> glTF Y-up (x, z, -y), centred on the bounding-box centre; pull direction +Z stays world +Y,
  so the in-browser draft heat map reads true flank angles.
* Writes public/demo/patterns/<key>.glb and public/demo/patterns/patterns_meta.json (bbox, centre, B-rep and mesh
  counts, volume / area read back from the STEP, file hashes).

    <python with OCP + numpy> -B -I tools/convert_patterns_to_glb.py [--deflection 0.006] [--angular 0.2]
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
import time
from pathlib import Path

import numpy as np
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepGProp import BRepGProp
from OCP.Bnd import Bnd_Box
from OCP.GProp import GProp_GProps
from OCP.IFSelect import IFSelect_RetDone
from OCP.STEPControl import STEPControl_Reader
from OCP.TopAbs import TopAbs_SOLID
from OCP.TopExp import TopExp_Explorer

sys.path.insert(0, str(Path(__file__).resolve().parent))
from convert_step_to_glb import extract_edges, tessellate, to_gl, write_glb  # noqa: E402

STUDIO = Path(__file__).resolve().parents[1]
DIR = STUDIO / "public" / "demo" / "patterns"
KEYS = ("diamond_knurl", "hex_dots", "arc_ribs")
# 242 spherical caps (R 0.52 mm) dominate the hex-dot mesh: a coarser chord keeps its GLB light, still < 1 % of the cap height
OVERRIDES = {"hex_dots": (0.012, 0.3)}


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def convert(key: str, deflection: float, angular: float) -> dict:
    t0 = time.time()
    step = DIR / f"anti_slip_{key}.stp"
    rd = STEPControl_Reader()
    if rd.ReadFile(str(step)) != IFSelect_RetDone:
        raise SystemExit(f"cannot read {step}")
    rd.TransferRoots()
    shape = rd.OneShape()
    n_solids, ex = 0, TopExp_Explorer(shape, TopAbs_SOLID)
    while ex.More():
        n_solids += 1
        ex.Next()
    vp, sp = GProp_GProps(), GProp_GProps()
    BRepGProp.VolumeProperties_s(shape, vp)
    BRepGProp.SurfaceProperties_s(shape, sp)
    bb = Bnd_Box()
    BRepBndLib.AddOptimal_s(shape, bb, False, False)
    xmin, ymin, zmin, xmax, ymax, zmax = bb.Get()

    P, N, I, _F, faces = tessellate(shape, deflection, angular)
    S, T = extract_edges(shape, faces)
    centre = np.array([(xmin + xmax) / 2, (ymin + ymax) / 2, (zmin + zmax) / 2])
    glb = DIR / f"{key}.glb"
    write_glb(glb, to_gl(P - centre), to_gl(N), I.reshape(-1, 3),
              to_gl(S - centre) if len(S) else S, to_gl(T - centre) if len(T) else T,
              prefix=key, scene_name=f"anti_slip_{key}", root_name=key)
    return {
        "key": key,
        "source_step": f"/demo/patterns/anti_slip_{key}.stp",
        "source_step_sha256": sha(step),
        "solids": n_solids,
        "brep_faces": len(faces),
        "triangles": int(I.size // 3),
        "vertices": int(len(P)),
        "edge_segments_sharp": int(len(S) // 2),
        "edge_segments_tangent": int(len(T) // 2),
        "bbox_step_mm": [round(v, 5) for v in (xmin, ymin, zmin, xmax, ymax, zmax)],
        "size_mm": {"x": round(xmax - xmin, 4), "y": round(ymax - ymin, 4), "z": round(zmax - zmin, 4)},
        "centre_step_mm": [round(float(c), 5) for c in centre],
        "volume_mm3": round(vp.Mass(), 4),
        "surface_area_mm2": round(sp.Mass(), 4),
        "glb": {"path": f"/demo/patterns/{key}.glb", "bytes": glb.stat().st_size, "sha256": sha(glb)},
        "elapsed_s": round(time.time() - t0, 2),
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--deflection", type=float, default=0.006, help="linear chordal deflection, mm")
    ap.add_argument("--angular", type=float, default=0.2, help="angular deflection, rad")
    args = ap.parse_args()
    if not str(DIR.resolve()).lower().startswith(str(STUDIO.resolve()).lower()):
        raise SystemExit("refusing to write outside the studio tree")
    samples = []
    for key in KEYS:
        lin, ang = OVERRIDES.get(key, (args.deflection, args.angular))
        m = convert(key, lin, ang)
        m["linear_deflection_mm"], m["angular_deflection_rad"] = lin, ang
        print(f"{key}: {m['triangles']:,} tris · {m['brep_faces']} faces · {m['glb']['bytes'] / 1e6:.2f} MB · {m['elapsed_s']} s", flush=True)
        samples.append(m)
    meta = {
        "schema": "photocad_studio.pattern_meshes/1",
        "tessellator": "OCP BRepMesh_IncrementalMesh (CPU)",
        "default_linear_deflection_mm": args.deflection,
        "default_angular_deflection_rad": args.angular,
        "gl_axes": "glTF (x, y, z) = STEP (x, z, -y) - centre; units mm; pull direction +Z",
        "samples": samples,
    }
    (DIR / "patterns_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
