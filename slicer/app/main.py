"""Serviço de fatiamento da Plataforma Impressora 3D.

Rotas:
  POST /slice       — assinado (HMAC). Responde na hora com job_id e devolve o resultado no callback_url.
  POST /text-model  — assinado. Gera o 3MF de um nome/letreiro (uma peça por cor).
  POST /repair      — assinado. Recebe file_url e devolve STL reparado.
  GET  /health      — versão e se o OrcaSlicer está disponível.

Sem ORCA_BIN/perfis, /slice responde com estimativa geométrica (marcada como tal no callback).
"""
from __future__ import annotations

import io
import json
import logging
import os
import time
import uuid
from concurrent.futures import ThreadPoolExecutor

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, Response

from . import geometry, orca, text_model
from .security import sign, verify

VERSION = "0.1.0"
SECRET = os.environ.get("SLICER_SHARED_SECRET", "")
MAX_MB = int(os.environ.get("MAX_UPLOAD_MB", "100"))
SUPABASE_URL = os.environ.get("SUPABASE_URL", "")
SUPABASE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
ALLOWED_DOWNLOAD_PREFIX = os.environ.get("ALLOWED_DOWNLOAD_PREFIX", SUPABASE_URL)

log = logging.getLogger("fatiador")
logging.basicConfig(level=logging.INFO)
app = FastAPI(title="Fatiador", version=VERSION)
pool = ThreadPoolExecutor(max_workers=int(os.environ.get("WORKERS", "2")))


async def _verified_json(req: Request) -> dict:
    raw = (await req.body()).decode()
    if not verify(SECRET, req.headers.get("x-timestamp"), req.headers.get("x-signature"), raw):
        raise HTTPException(401, "assinatura inválida")
    return json.loads(raw)


def _download(url: str) -> bytes:
    if ALLOWED_DOWNLOAD_PREFIX and not url.startswith(ALLOWED_DOWNLOAD_PREFIX):
        raise ValueError("origem do arquivo não permitida")
    with httpx.stream("GET", url, timeout=60, follow_redirects=False) as r:
        r.raise_for_status()
        buf = io.BytesIO()
        for chunk in r.iter_bytes():
            buf.write(chunk)
            if buf.tell() > MAX_MB * 1024 * 1024:
                raise ValueError("arquivo grande demais")
    return buf.getvalue()


def _upload_sliced(quote_id: str, data: bytes | None) -> str | None:
    if not data or not SUPABASE_URL or not SUPABASE_KEY:
        return None
    path = f"fatiados/{quote_id}.3mf"
    r = httpx.post(f"{SUPABASE_URL}/storage/v1/object/models/{path}", content=data, timeout=60,
                   headers={"Authorization": f"Bearer {SUPABASE_KEY}", "apikey": SUPABASE_KEY, "x-upsert": "true", "Content-Type": "application/octet-stream"})
    return path if r.status_code < 300 else None


def _callback(url: str, payload: dict) -> None:
    body = json.dumps(payload)
    ts = str(int(time.time()))
    for attempt in range(3):
        try:
            r = httpx.post(url, content=body, timeout=30, headers={"Content-Type": "application/json", "x-timestamp": ts, "x-signature": sign(SECRET, ts, body)})
            if r.status_code < 500:
                return
        except httpx.HTTPError as e:
            log.warning("callback falhou (%s): %s", attempt + 1, e)
        time.sleep(2 ** attempt)


def run_slice(job: dict) -> dict:
    """Executa o trabalho e devolve o payload do callback (separado para testes)."""
    quote_id = job["quote_id"]
    warnings: list[str] = []
    scale = float(job.get("scale", 1))
    colors = int(job.get("colors", 1))
    try:
        if job.get("text_model"):
            t = job["text_model"]
            meshes = text_model.build(t["text"], float(t["letter_height_mm"]), float(t["letter_depth_mm"]), t.get("base", "placa"), float(t.get("base_depth_mm", 3)), t.get("font", "sans"))
            scale = 1
        else:
            mesh = geometry.load_mesh(_download(job["file_url"]), job.get("format", "stl"))
            mesh, w = geometry.repair(mesh)
            warnings += w
            meshes = [mesh]
        meshes = geometry.place_all_on_bed(meshes, scale)
        import trimesh
        whole = trimesh.util.concatenate(meshes)
        st = geometry.stats(whole)
        base = {"quote_id": quote_id, "stats": st.as_dict(), "warnings": warnings}
        if orca.available(job.get("printer_profile")):
            try:
                r = orca.slice_meshes(meshes, job["printer_profile"], job.get("material", "PLA"), job.get("quality", "padrao"), int(job.get("infill_pct", 15)), colors)
                return base | {"ok": True, "grams_by_color": r["grams_by_color"], "hours": r["hours"], "sliced_file_path": _upload_sliced(quote_id, r.get("sliced_3mf"))}
            except Exception as e:  # noqa: BLE001 — qualquer falha do Orca cai na estimativa
                log.exception("OrcaSlicer falhou")
                warnings.append(f"Fatiador falhou ({str(e)[:120]}); usando estimativa.")
        grams, hours = geometry.estimate(st, job.get("material", "PLA"), job.get("quality", "padrao"), float(job.get("infill_pct", 15)), colors)
        warnings.append("Preço por estimativa geométrica do serviço de fatiamento.")
        return base | {"ok": True, "grams_by_color": grams, "hours": hours}
    except Exception as e:  # noqa: BLE001
        log.exception("trabalho %s falhou", quote_id)
        return {"quote_id": quote_id, "ok": False, "error": f"Não foi possível processar o arquivo: {str(e)[:200]}", "warnings": warnings}


def _job(job: dict) -> None:
    _callback(job["callback_url"], run_slice(job))


@app.get("/health")
def health() -> dict:
    return {"ok": True, "version": VERSION, "orca": bool(orca.ORCA_BIN) and os.path.exists(orca.ORCA_BIN),
            "profiles": sorted(p.name for p in orca.PROFILES_DIR.iterdir()) if orca.PROFILES_DIR.exists() else []}


@app.post("/slice")
async def slice_(req: Request) -> JSONResponse:
    job = await _verified_json(req)
    if not job.get("quote_id") or not job.get("callback_url") or not (job.get("file_url") or job.get("text_model")):
        raise HTTPException(400, "campos obrigatórios: quote_id, callback_url e file_url ou text_model")
    job_id = str(uuid.uuid4())
    pool.submit(_job, job)
    return JSONResponse({"job_id": job_id}, status_code=202)


@app.post("/text-model")
async def text_model_(req: Request) -> Response:
    p = await _verified_json(req)
    try:
        meshes = text_model.build(p["text"], float(p["letter_height_mm"]), float(p["letter_depth_mm"]), p.get("base", "placa"), float(p.get("base_depth_mm", 3)), p.get("font", "sans"), bool(p.get("keyring_hole")))
    except (KeyError, ValueError) as e:
        raise HTTPException(400, str(e)) from e
    return Response(text_model.to_3mf(meshes), media_type="model/3mf", headers={"Content-Disposition": 'attachment; filename="nome.3mf"'})


@app.post("/repair")
async def repair_(req: Request) -> Response:
    p = await _verified_json(req)
    try:
        mesh = geometry.load_mesh(_download(p["file_url"]), p.get("format", "stl"))
    except (KeyError, ValueError, httpx.HTTPError) as e:
        raise HTTPException(400, str(e)) from e
    mesh, warnings = geometry.repair(mesh)
    mesh = geometry.place_on_bed(mesh, float(p.get("scale", 1)))
    return Response(mesh.export(file_type="stl"), media_type="model/stl", headers={"X-Warnings": "; ".join(warnings)[:500]})
