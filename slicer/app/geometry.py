"""Análise e preparo de malhas: leitura, reparo, escala, estatísticas e estimativa.

A estimativa replica supabase/functions/_shared/geometry.ts (estimateFromStats) para que
o preço de contingência seja o mesmo no servidor e no serviço.
"""
from __future__ import annotations

import io
from dataclasses import dataclass

import numpy as np
import trimesh

QUALITY = {
    "rapida": {"throughput_g_per_h": 30.0, "wall_mm": 1.2, "layer_mm": 0.28},
    "padrao": {"throughput_g_per_h": 20.0, "wall_mm": 1.6, "layer_mm": 0.20},
    "fina": {"throughput_g_per_h": 11.0, "wall_mm": 1.6, "layer_mm": 0.12},
}
DENSITY = {"PLA": 1.24, "PLA_SILK": 1.24, "PETG": 1.27, "ABS": 1.04}


@dataclass
class Stats:
    volume_mm3: float
    area_mm2: float
    bbox_mm: list[float]
    watertight: bool
    triangles: int

    def as_dict(self) -> dict:
        return {"volume_mm3": self.volume_mm3, "area_mm2": self.area_mm2, "bbox_mm": self.bbox_mm,
                "watertight_hint": self.watertight, "triangles": self.triangles}


def load_mesh(data: bytes, fmt: str) -> trimesh.Trimesh:
    obj = trimesh.load(io.BytesIO(data), file_type=fmt, force="mesh", process=True)
    if isinstance(obj, trimesh.Scene):
        obj = obj.dump(concatenate=True)
    if not isinstance(obj, trimesh.Trimesh) or len(obj.faces) == 0:
        raise ValueError("arquivo sem malha")
    return obj


def repair(mesh: trimesh.Trimesh) -> tuple[trimesh.Trimesh, list[str]]:
    """Reparo leve: funde vértices, remove faces degeneradas, corrige normais e fecha buracos simples."""
    warnings: list[str] = []
    m = mesh.copy()
    m.merge_vertices()
    m.update_faces(m.nondegenerate_faces())
    m.update_faces(m.unique_faces())
    m.remove_unreferenced_vertices()
    trimesh.repair.fix_normals(m)
    if not m.is_watertight:
        trimesh.repair.fill_holes(m)
        if not m.is_watertight:
            warnings.append("Malha continua com aberturas após o reparo automático; a equipe confere.")
    if m.volume < 0:
        m.invert()
    return m, warnings


def place_on_bed(m: trimesh.Trimesh, scale: float) -> trimesh.Trimesh:
    return place_all_on_bed([m], scale)[0]


def place_all_on_bed(meshes: list[trimesh.Trimesh], scale: float) -> list[trimesh.Trimesh]:
    """Escala e centraliza as peças juntas (mantém a base embaixo das letras, por exemplo)."""
    out = [m.copy() for m in meshes]
    if scale != 1:
        for m in out:
            m.apply_scale(scale)
    lo = np.min([m.bounds[0] for m in out], axis=0)
    hi = np.max([m.bounds[1] for m in out], axis=0)
    center = (lo + hi) / 2
    for m in out:
        m.apply_translation([-center[0], -center[1], -lo[2]])
    return out


def stats(m: trimesh.Trimesh) -> Stats:
    ext = m.extents
    return Stats(float(abs(m.volume)), float(m.area), [float(x) for x in ext], bool(m.is_watertight), int(len(m.faces)))


def estimate(s: Stats, material: str, quality: str, infill_pct: float, colors: int,
             support_factor: float = 1.12, overhead_h: float = 0.15, purge_g: float = 0.8, changes_per_mm: float = 0.2) -> tuple[list[float], float]:
    q = QUALITY.get(quality, QUALITY["padrao"])
    density = DENSITY.get(material, 1.24)
    vol = s.volume_mm3 / 1000
    shell = min(vol, s.area_mm2 * q["wall_mm"] / 1000)
    core = max(0.0, vol - shell)
    part_g = (shell + core * infill_pct / 100) * support_factor * density
    colors = max(1, int(colors))
    changes = int(np.ceil(s.bbox_mm[2] * changes_per_mm)) * (colors - 1) if colors > 1 else 0
    purge = changes * purge_g
    per = part_g / colors
    grams = [round(per + (purge if i == 0 else 0), 1) for i in range(colors)]
    hours = overhead_h + (part_g + purge) / q["throughput_g_per_h"] + changes * 50 / 3600
    return grams, round(hours, 2)
