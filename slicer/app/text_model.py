"""Gera nomes/letreiros 3D: letras extrudadas + base opcional, um objeto por cor (3MF multicor)."""
from __future__ import annotations

import io

import numpy as np
import trimesh
from matplotlib.font_manager import FontProperties
from matplotlib.textpath import TextPath
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

FONTS = {"sans": "DejaVu Sans", "serif": "DejaVu Serif", "elegante": "DejaVu Serif"}


def _text_polygons(text: str, height_mm: float, font: str):
    fp = FontProperties(family=FONTS.get(font, "DejaVu Sans"), weight="bold")
    path = TextPath((0, 0), text, size=100, prop=fp)
    rings = [np.asarray(p) for p in path.to_polygons(closed_only=True) if len(p) >= 4]
    # anéis maiores primeiro; um anel contido em outro vira furo (ex.: o miolo do "o")
    rings.sort(key=lambda r: -abs(Polygon(r).area))
    shapes: list[Polygon] = []
    for r in rings:
        poly = Polygon(r).buffer(0)
        if poly.is_empty:
            continue
        for i, s in enumerate(shapes):
            if s.contains(poly):
                shapes[i] = s.difference(poly)
                break
        else:
            shapes.append(poly)
    merged = unary_union(shapes)
    minx, miny, maxx, maxy = merged.bounds
    k = height_mm / max(1e-6, (maxy - miny))
    from shapely import affinity
    merged = affinity.translate(merged, -minx, -miny)
    merged = affinity.scale(merged, k, k, origin=(0, 0))
    return merged


def _extrude(geom, depth: float, z0: float = 0.0) -> trimesh.Trimesh:
    polys = [geom] if geom.geom_type == "Polygon" else list(geom.geoms)
    parts = [trimesh.creation.extrude_polygon(p, depth) for p in polys if p.area > 0.01]
    m = trimesh.util.concatenate(parts)
    m.apply_translation([0, 0, z0])
    return m


def build(text: str, letter_height_mm: float, letter_depth_mm: float, base: str = "placa",
          base_depth_mm: float = 3.0, font: str = "sans", keyring_hole: bool = False) -> list[trimesh.Trimesh]:
    text = text.strip()
    if not text:
        raise ValueError("texto vazio")
    letters2d = _text_polygons(text, letter_height_mm, font)
    meshes: list[trimesh.Trimesh] = []
    z = 0.0
    if base in ("placa", "contorno"):
        pad = 6.0 if base == "placa" else 3.0
        if base == "placa":
            minx, miny, maxx, maxy = letters2d.bounds
            plate = box(minx - pad, miny - pad, maxx + pad, maxy + pad).buffer(-2).buffer(2)
        else:
            plate = letters2d.buffer(pad, join_style=1)
        if keyring_hole:
            minx, miny, maxx, maxy = plate.bounds
            from shapely.geometry import Point
            plate = plate.difference(Point(minx + 6, maxy - 6).buffer(2.5))
        meshes.append(_extrude(plate, base_depth_mm, 0.0))
        z = base_depth_mm
    meshes.append(_extrude(letters2d, letter_depth_mm, z))
    return meshes


def to_3mf(meshes: list[trimesh.Trimesh]) -> bytes:
    scene = trimesh.Scene()
    for i, m in enumerate(meshes):
        scene.add_geometry(m, node_name=f"cor_{i + 1}", geom_name=f"cor_{i + 1}")
    buf = io.BytesIO()
    scene.export(buf, file_type="3mf")
    return buf.getvalue()
