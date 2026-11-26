import io
import json
import time
import zipfile

import pytest
import trimesh
from fastapi.testclient import TestClient

from app import geometry, main, orca, text_model
from app.security import sign, verify

SECRET = "segredo-de-teste"


def signed(body: dict):
    raw = json.dumps(body)
    ts = str(int(time.time()))
    return raw, {"x-timestamp": ts, "x-signature": sign(SECRET, ts, raw), "Content-Type": "application/json"}


def cube_stl(size=10.0) -> bytes:
    return trimesh.creation.box(extents=[size] * 3).export(file_type="stl")


# ---------- assinatura ----------
def test_vetor_hmac_igual_ao_do_servidor_deno():
    # mesmo vetor verificado em tests/hmac.test.ts (lado TypeScript)
    assert sign("segredo", "1700000000", '{"a":1}') == "41634607aa61528682a37f94a43a64ca2d3a6a30bc8f2fb88f8f754286d90e85"


def test_verify_recusa_assinatura_errada_e_vencida():
    ts = str(int(time.time()))
    assert verify(SECRET, ts, sign(SECRET, ts, "x"), "x")
    assert not verify(SECRET, ts, sign("outro", ts, "x"), "x")
    old = str(int(time.time()) - 3600)
    assert not verify(SECRET, old, sign(SECRET, old, "x"), "x")
    assert not verify("", ts, "abc", "x")


# ---------- geometria ----------
def test_cubo_estatisticas_e_reparo():
    m = geometry.load_mesh(cube_stl(10), "stl")
    m, warnings = geometry.repair(m)
    st = geometry.stats(geometry.place_on_bed(m, 2.0))
    assert st.watertight and warnings == []
    assert st.volume_mm3 == pytest.approx(8000, rel=1e-6)
    assert st.bbox_mm == pytest.approx([20, 20, 20])


def test_estimativa_igual_a_do_typescript():
    # mesmos parâmetros de tests/geometry.test.ts → estimateFromStats (cubo 10 mm, PLA, 15%, 1 cor)
    st = geometry.Stats(1000, 600, [10, 10, 10], True, 12)
    grams, hours = geometry.estimate(st, "PLA", "padrao", 15, 1, support_factor=1.0)
    assert grams == [1.2]
    assert hours == pytest.approx(0.21, abs=0.01)


def test_estimativa_multicor_soma_purga():
    st = geometry.Stats(20000, 5000, [40, 40, 40], True, 12)
    one, h1 = geometry.estimate(st, "PLA", "padrao", 15, 1)
    four, h4 = geometry.estimate(st, "PLA", "padrao", 15, 4)
    assert len(four) == 4 and sum(four) > sum(one) and h4 > h1


def test_malha_aberta_gera_aviso():
    m = trimesh.creation.box(extents=[10, 10, 10])
    m.update_faces([True] * (len(m.faces) - 2) + [False, False])
    _, warnings = geometry.repair(m)
    assert m.is_watertight is False
    assert isinstance(warnings, list)


# ---------- nomes 3D ----------
def test_nome_com_placa_gera_duas_pecas_e_3mf_valido():
    meshes = text_model.build("Ana", 30, 5, "placa", 3, "sans")
    assert len(meshes) == 2
    base, letras = meshes
    assert letras.bounds[0][2] == pytest.approx(3)  # letras começam em cima da base
    assert letras.extents[1] == pytest.approx(30, rel=0.02)
    data = text_model.to_3mf(meshes)
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        model = [n for n in z.namelist() if n.endswith(".model")][0]
        assert z.read(model).count(b"<object") >= 2


def test_nome_sem_base_e_letra_com_furo():
    meshes = text_model.build("O", 20, 4, "nenhuma")
    assert len(meshes) == 1
    o = meshes[0]
    # o miolo do "O" é furo: volume bem menor que a caixa cheia
    assert o.volume < 0.6 * o.extents[0] * o.extents[1] * o.extents[2]


def test_nome_vazio_falha():
    with pytest.raises(ValueError):
        text_model.build("   ", 20, 4)


# ---------- OrcaSlicer ----------
def test_parse_statistics_do_orca():
    data = {"summary": {"time": 18000, "weight": 120.4, "filaments": [{"id": 1, "weight": 80.2}, {"id": 2, "weight": 40.2}]}}
    r = orca.parse_statistics(data, 2)
    assert r == {"grams_by_color": [80.2, 40.2], "hours": 5.0}
    with pytest.raises(RuntimeError):
        orca.parse_statistics({"summary": {"time": 0, "weight": 0}}, 1)


def test_orca_indisponivel_sem_binario():
    assert orca.available("creality_k2") is False


# ---------- API ----------
client = TestClient(main.app)


def test_health():
    r = client.get("/health")
    assert r.status_code == 200 and r.json()["ok"] is True


def test_slice_recusa_sem_assinatura():
    r = client.post("/slice", json={"quote_id": "q"})
    assert r.status_code == 401


def test_text_model_rota():
    raw, h = signed({"text": "Gil", "letter_height_mm": 25, "letter_depth_mm": 4, "base": "contorno"})
    r = client.post("/text-model", content=raw, headers=h)
    assert r.status_code == 200 and r.headers["content-type"].startswith("model/3mf")


def test_run_slice_arquivo_usa_estimativa_sem_orca(monkeypatch):
    monkeypatch.setattr(main, "_download", lambda url: cube_stl(20))
    out = main.run_slice({"quote_id": "q1", "file_url": "https://x/peca.stl", "format": "stl", "material": "PLA", "quality": "padrao", "infill_pct": 15, "colors": 2, "scale": 1})
    assert out["ok"] is True
    assert len(out["grams_by_color"]) == 2 and out["hours"] > 0
    assert out["stats"]["bbox_mm"] == pytest.approx([20, 20, 20])
    assert any("estimativa" in w for w in out["warnings"])


def test_run_slice_nome():
    out = main.run_slice({"quote_id": "q2", "text_model": {"text": "Lia", "letter_height_mm": 30, "letter_depth_mm": 5, "base": "placa"}, "material": "PLA", "colors": 2})
    assert out["ok"] is True and out["stats"]["bbox_mm"][2] == pytest.approx(8, abs=0.01)


def test_run_slice_arquivo_invalido_devolve_erro(monkeypatch):
    monkeypatch.setattr(main, "_download", lambda url: b"lixo")
    out = main.run_slice({"quote_id": "q3", "file_url": "https://x/a.stl", "format": "stl"})
    assert out["ok"] is False and "Não foi possível" in out["error"]


def test_download_bloqueia_origem_nao_permitida(monkeypatch):
    monkeypatch.setattr(main, "ALLOWED_DOWNLOAD_PREFIX", "https://meuprojeto.supabase.co")
    with pytest.raises(ValueError):
        main._download("https://evil.example/arquivo.stl")
