"""Offline, CPU-only: tessellate the delivered v0.3 STEP into a GLB (+ binary STL) for the Three.js viewer.

* Reads the STEP copy already inside public/demo/deliver/ (never the source archive).
* OCP BRepMesh at a fine chordal deflection; per-B-rep-face vertex sets with surface normals,
  so planar walls stay exactly flat and the in-browser draft heatmap reads true angles.
* B-rep edges are exported as a separate LINES primitive (sharp edges + tangent edges as two meshes).
* Axis convention: STEP (X width, Y length, Z thickness, part back face on Z = 0) is written to glTF
  Y-up as (x, z, -y) and centred on the bounding-box centre. The offset is recorded in model_meta.json.

    python -B -I tools/convert_step_to_glb.py [--deflection 0.003]
    python -B -I tools/convert_step_to_glb.py --sample v24      (v0.5: V24 straight_rounded_tab, public/demo/v24/)

--sample v24 reads the byte-identical copy public/demo/v24/v24_straight_tab.stp (made by prepare_v05_assets.py) and
writes public/demo/v24/v24_straight_tab.glb + v24_meta.json with the same tessellation and axis convention.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import struct
import sys
import time
from pathlib import Path

import numpy as np
from OCP.BRep import BRep_Tool
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepGProp import BRepGProp
from OCP.BRepLib import BRepLib_ToolTriangulatedShape
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.Bnd import Bnd_Box
from OCP.GProp import GProp_GProps
from OCP.IFSelect import IFSelect_RetDone
from OCP.STEPControl import STEPControl_Reader
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE, TopAbs_REVERSED, TopAbs_SOLID
from OCP.TopExp import TopExp, TopExp_Explorer
from OCP.TopLoc import TopLoc_Location
from OCP.TopTools import TopTools_IndexedDataMapOfShapeListOfShape
from OCP.TopoDS import TopoDS

STUDIO = Path(__file__).resolve().parents[1]
STEP = STUDIO / "public" / "demo" / "deliver" / "ykk_u50_v2-creo12_4.stp"
OUT_DIR = STUDIO / "public" / "demo" / "model"
# v0.5 second shape family: (STEP copy, output dir, GLB name, meta name, glTF names, served prefix)
SAMPLES = {
    "u50": (STEP, OUT_DIR, "u50_v03.glb", "model_meta.json", ("u50", "ykk_u50_v2-creo12_4", "u50_v03"), "/demo/model"),
    "v24": (STUDIO / "public" / "demo" / "v24" / "v24_straight_tab.stp", STUDIO / "public" / "demo" / "v24",
            "v24_straight_tab.glb", "v24_meta.json", ("v24", "v24_straight_tab", "v24_straight_tab"), "/demo/v24"),
}


def to_gl(p: np.ndarray) -> np.ndarray:
    """STEP (x, y, z) -> glTF Y-up (x, z, -y)."""
    return np.stack([p[:, 0], p[:, 2], -p[:, 1]], axis=1)


def tessellate(shape, deflection: float, angular: float):
    BRepMesh_IncrementalMesh(shape, deflection, False, angular, True)
    positions, normals, indices, face_ids = [], [], [], []
    base = 0
    exp = TopExp_Explorer(shape, TopAbs_FACE)
    fid = 0
    face_list = []
    while exp.More():
        face = TopoDS.Face_s(exp.Current())
        loc = TopLoc_Location()
        tri = BRep_Tool.Triangulation_s(face, loc)
        if tri is None:
            exp.Next()
            continue
        if not tri.HasNormals():
            BRepLib_ToolTriangulatedShape.ComputeNormals_s(face, tri)
        trsf = loc.Transformation()
        n = tri.NbNodes()
        pts = np.empty((n, 3))
        nrm = np.empty((n, 3))
        for i in range(1, n + 1):
            p = tri.Node(i).Transformed(trsf)
            pts[i - 1] = (p.X(), p.Y(), p.Z())
            d = tri.Normal(i)
            nrm[i - 1] = (d.X(), d.Y(), d.Z())
        # rotate normals by the location (rigid)
        r = trsf.VectorialPart()
        R = np.array([[r.Value(a, b) for b in (1, 2, 3)] for a in (1, 2, 3)])
        nrm = nrm @ R.T
        reversed_ = face.Orientation() == TopAbs_REVERSED
        if reversed_:
            nrm = -nrm
        tris = np.empty((tri.NbTriangles(), 3), dtype=np.int64)
        for k in range(1, tri.NbTriangles() + 1):
            a, b, c = tri.Triangle(k).Get()
            tris[k - 1] = (a - 1, c - 1, b - 1) if reversed_ else (a - 1, b - 1, c - 1)
        positions.append(pts)
        normals.append(nrm)
        indices.append(tris + base)
        face_ids.append(np.full(n, fid, dtype=np.float32))
        face_list.append((face, tri, loc, base))
        base += n
        fid += 1
        exp.Next()
    P = np.concatenate(positions)
    N = np.concatenate(normals)
    N /= np.linalg.norm(N, axis=1, keepdims=True).clip(1e-12)
    I = np.concatenate(indices).astype(np.uint32)
    return P, N, I, np.concatenate(face_ids), face_list


def extract_edges(shape, face_list):
    """Polylines of every B-rep edge from the mesh; split into sharp (> 20 deg) and tangent edges."""
    emap = TopTools_IndexedDataMapOfShapeListOfShape()
    TopExp.MapShapesAndAncestors_s(shape, TopAbs_EDGE, TopAbs_FACE, emap)
    face_lookup = []
    for face, tri, loc, base in face_list:
        face_lookup.append((face, tri, loc))
    sharp, smooth = [], []
    for ei in range(1, emap.Extent() + 1):
        edge = TopoDS.Edge_s(emap.FindKey(ei))
        if BRep_Tool.Degenerated_s(edge):
            continue
        faces = list(emap.FindFromIndex(ei))
        polys = []
        for f in faces[:2]:
            fface = TopoDS.Face_s(f)
            for face, tri, loc in face_lookup:
                if face.IsSame(fface):
                    poly = BRep_Tool.PolygonOnTriangulation_s(edge, tri, loc)
                    if poly is not None:
                        trsf = loc.Transformation()
                        nodes = poly.Nodes()
                        pts, nrm = [], []
                        for j in range(nodes.Lower(), nodes.Upper() + 1):
                            k = nodes.Value(j)
                            p = tri.Node(k).Transformed(trsf)
                            pts.append((p.X(), p.Y(), p.Z()))
                            d = tri.Normal(k) if tri.HasNormals() else None
                            nrm.append((d.X(), d.Y(), d.Z()) if d is not None else (0, 0, 0))
                        nn = np.array(nrm)
                        if face.Orientation() == TopAbs_REVERSED:
                            nn = -nn
                        polys.append((np.array(pts), nn))
                    break
        if not polys:
            continue
        pts = polys[0][0]
        if len(pts) < 2:
            continue
        is_sharp = True
        if len(polys) == 2 and len(polys[1][1]) == len(polys[0][1]):
            n0, n1 = polys[0][1], polys[1][1]
            # the two polygons may run in opposite directions; compare at the midpoint by nearest node
            mid = len(pts) // 2
            j = int(np.argmin(np.linalg.norm(polys[1][0] - pts[mid], axis=1)))
            c = float(np.dot(n0[mid], n1[j]) / max(np.linalg.norm(n0[mid]) * np.linalg.norm(n1[j]), 1e-12))
            is_sharp = math.degrees(math.acos(max(-1.0, min(1.0, c)))) > 20.0
        segs = np.stack([pts[:-1], pts[1:]], axis=1).reshape(-1, 3)
        (sharp if is_sharp else smooth).append(segs)
    S = np.concatenate(sharp) if sharp else np.zeros((0, 3))
    T = np.concatenate(smooth) if smooth else np.zeros((0, 3))
    return S, T


def pad4(b: bytes, fill: bytes = b"\x00") -> bytes:
    return b + fill * ((4 - len(b) % 4) % 4)


def write_glb(path: Path, P, N, I, S, T, prefix: str = "u50", scene_name: str = "ykk_u50_v2-creo12_4",
              root_name: str = "u50_v03") -> None:
    buf = bytearray()
    views, accessors = [], []

    def add(arr: np.ndarray, target: int | None, comp: int, typ: str, minmax: bool = False) -> int:
        nonlocal buf
        data = arr.tobytes()
        off = len(buf)
        buf += pad4(data)
        v = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
        if target:
            v["target"] = target
        views.append(v)
        acc = {"bufferView": len(views) - 1, "componentType": comp, "count": int(arr.shape[0]), "type": typ}
        if minmax:
            acc["min"] = [float(x) for x in arr.min(axis=0)]
            acc["max"] = [float(x) for x in arr.max(axis=0)]
        accessors.append(acc)
        return len(accessors) - 1

    a_pos = add(P.astype(np.float32), 34962, 5126, "VEC3", True)
    a_nrm = add(N.astype(np.float32), 34962, 5126, "VEC3")
    a_idx = add(I.reshape(-1).astype(np.uint32), 34963, 5125, "SCALAR")
    a_sharp = add(S.astype(np.float32), 34962, 5126, "VEC3", True)
    a_tan = add(T.astype(np.float32), 34962, 5126, "VEC3", True) if len(T) else None
    meshes = [
        {"name": f"{prefix}_solid", "primitives": [{"attributes": {"POSITION": a_pos, "NORMAL": a_nrm}, "indices": a_idx, "mode": 4, "material": 0}]},
        {"name": f"{prefix}_edges_sharp", "primitives": [{"attributes": {"POSITION": a_sharp}, "mode": 1, "material": 1}]},
    ]
    nodes = [{"name": f"{prefix}_solid", "mesh": 0}, {"name": f"{prefix}_edges_sharp", "mesh": 1}]
    if a_tan is not None:
        meshes.append({"name": f"{prefix}_edges_tangent", "primitives": [{"attributes": {"POSITION": a_tan}, "mode": 1, "material": 1}]})
        nodes.append({"name": f"{prefix}_edges_tangent", "mesh": 2})
    gltf = {
        "asset": {"version": "2.0", "generator": "PhotoCAD Studio convert_step_to_glb.py (OCP BRepMesh)"},
        "scene": 0,
        "scenes": [{"name": scene_name, "nodes": [len(nodes)]}],
        "nodes": nodes + [{"name": root_name, "children": list(range(len(nodes)))}],
        "meshes": meshes,
        "materials": [
            {"name": "zinc_alloy", "pbrMetallicRoughness": {"baseColorFactor": [0.8, 0.81, 0.83, 1.0], "metallicFactor": 1.0, "roughnessFactor": 0.32}},
            {"name": "edge_ink", "pbrMetallicRoughness": {"baseColorFactor": [0.05, 0.06, 0.07, 1.0], "metallicFactor": 0.0, "roughnessFactor": 1.0}},
        ],
        "accessors": accessors,
        "bufferViews": views,
        "buffers": [{"byteLength": len(buf)}],
    }
    js = pad4(json.dumps(gltf, separators=(",", ":")).encode("utf-8"), b" ")
    total = 12 + 8 + len(js) + 8 + len(buf)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
        f.write(struct.pack("<II", len(buf), 0x004E4942) + bytes(buf))


def write_stl(path: Path, P_step: np.ndarray, I: np.ndarray) -> None:
    tri = P_step[I.reshape(-1, 3)]
    n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    n /= np.linalg.norm(n, axis=1, keepdims=True).clip(1e-12)
    rec = np.zeros(len(tri), dtype=[("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")])
    rec["n"], rec["v"] = n, tri
    with open(path, "wb") as f:
        hdr = b"PhotoCAD Studio | ykk_u50_v2-creo12_4 v0.3 | units mm | STEP frame"
        f.write(hdr.ljust(80, b" "))
        f.write(struct.pack("<I", len(tri)))
        f.write(rec.tobytes())


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--deflection", type=float, default=0.003, help="linear chordal deflection, mm")
    ap.add_argument("--angular", type=float, default=0.12, help="angular deflection, rad")
    ap.add_argument("--sample", choices=sorted(SAMPLES), default="u50", help="which STEP copy to convert (default u50)")
    args = ap.parse_args()
    if args.sample != "u50":
        return convert_sample(args)
    t0 = time.time()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    if not str(OUT_DIR.resolve()).lower().startswith(str(STUDIO.resolve()).lower()):
        raise SystemExit("refusing to write outside the studio tree")

    rd = STEPControl_Reader()
    if rd.ReadFile(str(STEP)) != IFSelect_RetDone:
        raise SystemExit(f"cannot read {STEP}")
    rd.TransferRoots()
    shape = rd.OneShape()

    n_solids = 0
    ex = TopExp_Explorer(shape, TopAbs_SOLID)
    while ex.More():
        n_solids += 1
        ex.Next()
    props = GProp_GProps()
    BRepGProp.VolumeProperties_s(shape, props)
    vol = props.Mass()
    sprops = GProp_GProps()
    BRepGProp.SurfaceProperties_s(shape, sprops)
    area = sprops.Mass()
    bb = Bnd_Box()
    BRepBndLib.AddOptimal_s(shape, bb, False, False)
    xmin, ymin, zmin, xmax, ymax, zmax = bb.Get()

    P, N, I, F, face_list = tessellate(shape, args.deflection, args.angular)
    S, T = extract_edges(shape, face_list)

    centre = np.array([(xmin + xmax) / 2, (ymin + ymax) / 2, (zmin + zmax) / 2])
    Pg = to_gl(P - centre)
    Ng = to_gl(N)
    Sg = to_gl(S - centre) if len(S) else S
    Tg = to_gl(T - centre) if len(T) else T

    glb = OUT_DIR / "u50_v03.glb"
    write_glb(glb, Pg, Ng, I.reshape(-1, 3), Sg, Tg)
    stl = OUT_DIR / "ykk_u50_v2-creo12_4.stl"
    write_stl(stl, P, I)

    step_sha = hashlib.sha256(STEP.read_bytes()).hexdigest()
    meta = {
        "schema": "photocad_studio.model_meta/1",
        "source_step": "/demo/deliver/ykk_u50_v2-creo12_4.stp",
        "source_step_sha256": step_sha,
        "tessellator": "OCP BRepMesh_IncrementalMesh",
        "linear_deflection_mm": args.deflection,
        "angular_deflection_rad": args.angular,
        "solids": n_solids,
        "brep_faces": len(face_list),
        "triangles": int(I.size // 3),
        "vertices": int(len(P)),
        "edge_segments_sharp": int(len(S) // 2),
        "edge_segments_tangent": int(len(T) // 2),
        "bbox_step_mm": [round(v, 5) for v in (xmin, ymin, zmin, xmax, ymax, zmax)],
        "size_mm": {"width_x": round(xmax - xmin, 4), "length_y": round(ymax - ymin, 4), "thickness_z": round(zmax - zmin, 4)},
        "volume_mm3": round(vol, 4),
        "surface_area_mm2": round(area, 4),
        "gl_axes": "glTF (x, y, z) = STEP (x, z, -y) - centre; units mm",
        "centre_step_mm": [round(float(c), 5) for c in centre],
        "files": {
            "glb": {"path": "/demo/model/u50_v03.glb", "bytes": glb.stat().st_size, "sha256": hashlib.sha256(glb.read_bytes()).hexdigest()},
            "stl": {"path": "/demo/model/ykk_u50_v2-creo12_4.stl", "bytes": stl.stat().st_size, "sha256": hashlib.sha256(stl.read_bytes()).hexdigest()},
        },
        "elapsed_s": round(time.time() - t0, 2),
    }
    (OUT_DIR / "model_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(json.dumps(meta, indent=2))
    return 0


def convert_sample(args) -> int:
    """Non-U50 samples: GLB + meta only (no STL), same tessellation, edges and axis convention."""
    step, out_dir, glb_name, meta_name, (prefix, scene, root), served = SAMPLES[args.sample]
    t0 = time.time()
    if not str(out_dir.resolve()).lower().startswith(str(STUDIO.resolve()).lower()):
        raise SystemExit("refusing to write outside the studio tree")
    if not step.is_file():
        raise SystemExit(f"{step} missing: run tools/prepare_v05_assets.py first")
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
    P, N, I, _F, faces = tessellate(shape, args.deflection, args.angular)
    S, T = extract_edges(shape, faces)
    centre = np.array([(xmin + xmax) / 2, (ymin + ymax) / 2, (zmin + zmax) / 2])
    glb = out_dir / glb_name
    write_glb(glb, to_gl(P - centre), to_gl(N), I.reshape(-1, 3), to_gl(S - centre) if len(S) else S,
              to_gl(T - centre) if len(T) else T, prefix=prefix, scene_name=scene, root_name=root)
    meta = {
        "schema": "photocad_studio.model_meta/1", "key": args.sample,
        "source_step": f"{served}/{step.name}", "source_step_sha256": hashlib.sha256(step.read_bytes()).hexdigest(),
        "tessellator": "OCP BRepMesh_IncrementalMesh (CPU)", "linear_deflection_mm": args.deflection, "angular_deflection_rad": args.angular,
        "solids": n_solids, "brep_faces": len(faces), "triangles": int(I.size // 3), "vertices": int(len(P)),
        "edge_segments_sharp": int(len(S) // 2), "edge_segments_tangent": int(len(T) // 2),
        "bbox_step_mm": [round(v, 5) for v in (xmin, ymin, zmin, xmax, ymax, zmax)],
        "size_mm": {"x": round(xmax - xmin, 4), "y": round(ymax - ymin, 4), "z": round(zmax - zmin, 4)},
        "volume_mm3": round(vp.Mass(), 4), "surface_area_mm2": round(sp.Mass(), 4),
        "gl_axes": "glTF (x, y, z) = STEP (x, z, -y) - centre; units mm",
        "centre_step_mm": [round(float(c), 5) for c in centre],
        "files": {"glb": {"path": f"{served}/{glb_name}", "bytes": glb.stat().st_size, "sha256": hashlib.sha256(glb.read_bytes()).hexdigest()}},
        "elapsed_s": round(time.time() - t0, 2),
    }
    (out_dir / meta_name).write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(json.dumps(meta, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
