"""Fatiamento real com OrcaSlicer em linha de comando.

Estrutura de perfis (exporte do OrcaSlicer: Arquivo → Exportar → Exportar configurações):
  $PROFILES_DIR/<perfil_impressora>/machine.json
  $PROFILES_DIR/<perfil_impressora>/process_<rapida|padrao|fina>.json
  $PROFILES_DIR/<perfil_impressora>/filament_<PLA|PLA_SILK|PETG|ABS>.json
"""
from __future__ import annotations

import json
import os
import subprocess
import tempfile
from pathlib import Path

import trimesh

ORCA_BIN = os.environ.get("ORCA_BIN", "")
PROFILES_DIR = Path(os.environ.get("PROFILES_DIR", "/profiles"))
TIMEOUT_S = int(os.environ.get("ORCA_TIMEOUT_S", "600"))


def available(printer_profile: str | None) -> bool:
    return bool(ORCA_BIN) and Path(ORCA_BIN).exists() and bool(printer_profile) and (PROFILES_DIR / printer_profile / "machine.json").exists()


def slice_meshes(meshes: list[trimesh.Trimesh], printer_profile: str, material: str, quality: str, infill_pct: int, colors: int) -> dict:
    """Fatia e devolve {"grams_by_color", "hours", "sliced_3mf": bytes}. Lança RuntimeError se o Orca falhar."""
    prof = PROFILES_DIR / printer_profile
    process = prof / f"process_{quality}.json"
    filament = prof / f"filament_{material}.json"
    for p in (process, filament):
        if not p.exists():
            raise RuntimeError(f"perfil ausente: {p.name}")
    with tempfile.TemporaryDirectory() as tmp:
        tmpd = Path(tmp)
        scene = trimesh.Scene()
        for i, m in enumerate(meshes):
            scene.add_geometry(m, node_name=f"parte_{i + 1}")
        model = tmpd / "modelo.3mf"
        scene.export(model)
        out3mf = tmpd / "fatiado.3mf"
        # um filamento por cor (mesmo perfil); peças multicor precisam vir pintadas no 3MF
        filaments = ";".join([str(filament)] * max(1, colors))
        cmd = [
            ORCA_BIN, "--slice", "0", "--arrange", "1", "--orient", "1",
            "--load-settings", f"{prof / 'machine.json'};{process}",
            "--load-filaments", filaments,
            f"--sparse-infill-density={int(infill_pct)}%",
            "--export-statistics", "--export-3mf", str(out3mf), "--outputdir", str(tmpd), str(model),
        ]
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=TIMEOUT_S)
        stats_file = next(iter(sorted(tmpd.glob("plate_*.statistics.json"))), None)
        if r.returncode != 0 or not stats_file:
            raise RuntimeError(f"OrcaSlicer falhou ({r.returncode}): {(r.stderr or r.stdout)[-400:]}")
        return parse_statistics(json.loads(stats_file.read_text()), colors) | {"sliced_3mf": out3mf.read_bytes() if out3mf.exists() else None}


def parse_statistics(data: dict, colors: int) -> dict:
    s = data.get("summary", data)
    fil = s.get("filaments") or []
    grams = [round(float(f.get("weight", 0)), 1) for f in fil] or [round(float(s.get("weight", 0)), 1)]
    if colors > len(grams):
        grams += [0.0] * (colors - len(grams))
    hours = round(float(s.get("time", 0)) / 3600, 2)
    if hours <= 0 or sum(grams) <= 0:
        raise RuntimeError("estatísticas vazias")
    return {"grams_by_color": grams, "hours": hours}
