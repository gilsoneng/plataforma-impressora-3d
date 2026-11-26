import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { UploadCloud, Wand2 } from "lucide-react";
import ModelViewer from "@/components/ModelViewer";
import OptionsPanel from "@/components/OptionsPanel";
import QuoteView from "@/components/QuoteView";
import { Alert, Button, Card, PageTitle, Spinner } from "@/components/ui";
import { useStore } from "@/hooks/useStore";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { call } from "@/lib/api";
import { browserEstimate, defaultOpts, type Opts } from "@/lib/estimate";
import { formatOf, readModel, sha256, type ModelFormat } from "@/lib/loadModel";
import { brl, hoursLabel, num } from "@/lib/format";
import type { MeshStats } from "@shared/geometry.ts";

const MAX_MB = 100;

export default function Upload() {
  const store = useStore();
  const { user } = useAuth();
  const [sp] = useSearchParams();
  const [file, setFile] = useState<{ name: string; buf: ArrayBuffer; format: ModelFormat } | null>(null);
  const [existingModel, setExistingModel] = useState<{ id: string; file_name: string; source: string } | null>(null);
  const [tri, setTri] = useState<Float32Array | null>(null);
  const [stats, setStats] = useState<MeshStats | null>(null);
  const [opts, setOpts] = useState<Opts>(defaultOpts());
  const [rights, setRights] = useState(false);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [quoteId, setQuoteId] = useState<string | null>(null);
  const [advice, setAdvice] = useState<string | null>(null);
  const [usage, setUsage] = useState("");

  // cor padrão quando os cadastros chegam
  useEffect(() => {
    if (!opts.color_ids.length && store.colors.length) {
      const first = store.colors.find((c) => c.material_code === opts.material && c.state !== "sob_encomenda") ?? store.colors.find((c) => c.material_code === opts.material);
      if (first) setOpts((o) => ({ ...o, color_ids: [first.id] }));
    }
  }, [store.colors, opts.material, opts.color_ids.length]);

  const load = useCallback(async (name: string, buf: ArrayBuffer, format: ModelFormat) => {
    setErr(null); setQuoteId(null);
    try {
      const r = await readModel(buf, format);
      setFile({ name, buf, format });
      setTri(r.tri);
      setStats(r.stats);
    } catch (e) {
      setErr(`Não consegui ler o arquivo: ${(e as Error).message}`);
    }
  }, []);

  // ?modelo=ID — modelo já salvo (biblioteca ou gerado por IA)
  useEffect(() => {
    const id = sp.get("modelo");
    if (!id || !user) return;
    (async () => {
      const { data: m } = await supabase.from("models").select("*").eq("id", id).maybeSingle();
      if (!m) return setErr("Modelo não encontrado na sua biblioteca.");
      const { data: blob } = await supabase.storage.from("models").download(m.file_path);
      if (!blob) return setErr("Não consegui baixar o modelo.");
      setExistingModel(m);
      setRights(true);
      await load(m.file_name, await blob.arrayBuffer(), m.format);
    })();
  }, [sp, user, load]);

  const onFiles = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    const fmt = formatOf(f.name);
    if (!fmt) return setErr("Formatos aceitos: STL, 3MF e OBJ.");
    if (f.size > MAX_MB * 1024 * 1024) return setErr(`Arquivo acima de ${MAX_MB} MB.`);
    setExistingModel(null);
    await load(f.name, await f.arrayBuffer(), fmt);
  };

  const est = useMemo(() => (stats ? browserEstimate(stats, opts, store.materials, store.printers, store.settings) : null), [stats, opts, store]);
  const build = useMemo(() => {
    const p = store.printers.find((x) => x.materials.includes(opts.material));
    return p ? ([+p.build_x_mm, +p.build_y_mm, +p.build_z_mm] as [number, number, number]) : null;
  }, [store.printers, opts.material]);
  const colorHex = opts.color_ids.map((id) => store.colors.find((c) => c.id === id)?.hex ?? "#2563eb");

  const quote = async () => {
    if (!file || !user) return;
    setBusy(true); setErr(null);
    try {
      let modelId = existingModel?.id;
      if (!modelId) {
        const hash = await sha256(file.buf);
        const path = `${user.id}/${hash}.${file.format}`;
        // mesmo conteúdo = mesmo caminho; se já existe, reaproveita (o cliente não tem permissão de sobrescrever)
        const up = await supabase.storage.from("models").upload(path, file.buf, { upsert: false, contentType: "application/octet-stream" });
        if (up.error && !/exist|duplicate/i.test(up.error.message)) throw up.error;
        const { data: m, error } = await supabase.from("models").insert({
          owner_id: user.id, source: "upload", file_path: path, file_name: file.name, format: file.format,
          size_bytes: file.buf.byteLength, rights_declared_at: new Date().toISOString(),
        }).select().single();
        if (error) throw error;
        modelId = m.id;
        setExistingModel(m);
      }
      const q = await call<{ id: string }>("quote-create", { kind: existingModel?.source === "ia" ? "ia" : "arquivo", model_id: modelId, options: opts, note });
      setQuoteId(q.id);
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  };

  const ask = async () => {
    try {
      const r = await call<{ material: string; quality: Opts["quality"]; infill_pct: number; reason: string }>("ai-assist", { mode: "material", text: usage });
      setAdvice(r.reason);
      if (store.materials.some((m) => m.code === r.material)) setOpts((o) => ({ ...o, material: r.material, quality: r.quality ?? o.quality, infill_pct: r.infill_pct ?? o.infill_pct, color_ids: [] }));
    } catch (e) { setAdvice((e as Error).message); }
  };

  return (
    <div className="container-page">
      <PageTitle title="Envie seu arquivo" subtitle="Veja a peça em 3D, ajuste e receba o preço. STL, 3MF ou OBJ até 100 MB." />
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-4">
          {!tri ? (
            <label onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onFiles(e.dataTransfer.files); }}
              className="flex h-80 cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-ink-300 bg-ink-100/40 text-ink-500 hover:border-brand-500">
              <UploadCloud className="h-10 w-10" />
              <span className="font-medium text-ink-700">Arraste o arquivo aqui ou clique para escolher</span>
              <span className="text-sm">O arquivo é lido no seu navegador; só sobe quando você pedir o preço fechado.</span>
              <input type="file" accept=".stl,.3mf,.obj" className="hidden" onChange={(e) => onFiles(e.target.files)} />
            </label>
          ) : (
            <Card className="space-y-3 p-3">
              <ModelViewer triangles={tri} colors={colorHex} build={build} className="h-[26rem]" />
              <div className="flex flex-wrap items-center justify-between gap-2 px-2 text-sm">
                <span className="font-medium">{file?.name}</span>
                <span className="text-ink-500">
                  {stats && `${stats.bbox_mm.map((x) => num(x * opts.scale, 1)).join(" × ")} mm · ${num((stats.volume_mm3 * opts.scale ** 3) / 1000, 1)} cm³`}
                </span>
                <label className="cursor-pointer text-brand-700">Trocar arquivo<input type="file" accept=".stl,.3mf,.obj" className="hidden" onChange={(e) => onFiles(e.target.files)} /></label>
              </div>
              {stats && !stats.watertight_hint && <Alert>A malha tem aberturas. Fazemos reparo automático, mas confira o modelo se puder.</Alert>}
            </Card>
          )}
          {err && <Alert tone="red">{err}</Alert>}
          <Card className="space-y-2">
            <div className="flex items-center gap-2 font-medium"><Wand2 className="h-4 w-4 text-brand-600" /> Não sabe qual material escolher?</div>
            <div className="flex gap-2">
              <input className="input" placeholder="Ex.: suporte de vaso que fica no sol" value={usage} onChange={(e) => setUsage(e.target.value)} />
              <Button variant="secondary" onClick={ask} disabled={usage.length < 5 || !user}>Recomendar</Button>
            </div>
            {!user && <p className="text-xs text-ink-500">Entre para usar o assistente.</p>}
            {advice && <p className="text-sm text-ink-700">{advice}</p>}
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            {store.loading ? <Spinner label="Carregando materiais…" /> : (
              <OptionsPanel opts={opts} onChange={(o) => { setOpts(o); setQuoteId(null); }} materials={store.materials} colors={store.colors} maxColors={store.maxSlots} />
            )}
          </Card>
          {est && (
            <Card>
              {est.fits ? (
                <>
                  <div className="text-sm text-ink-500">Estimativa instantânea</div>
                  <div className="text-2xl font-semibold">{brl(est.range.low)} a {brl(est.range.high)}</div>
                  <div className="text-sm text-ink-500">≈ {num(est.grams)} g · {hoursLabel(est.hours)} por unidade</div>
                </>
              ) : (
                <Alert tone="red">A peça ({est.bbox.map((x) => Math.round(x)).join(" × ")} mm) não cabe em nenhuma impressora com essas opções. Reduza a escala ou o número de cores.</Alert>
              )}
            </Card>
          )}
          {tri && !quoteId && (
            <Card className="space-y-3">
              <textarea className="input" rows={2} placeholder="Observação para a equipe (opcional)" value={note} onChange={(e) => setNote(e.target.value)} />
              {!existingModel && (
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={rights} onChange={(e) => setRights(e.target.checked)} />
                  <span>Declaro que tenho direito de reproduzir este arquivo e assumo a responsabilidade por ele (<Link to="/politicas/conteudo" className="text-brand-700">política de conteúdo</Link>).</span>
                </label>
              )}
              {user ? (
                <Button className="w-full" onClick={quote} loading={busy} disabled={!rights || !opts.color_ids.length || (est ? !est.fits : false)}>Ver preço fechado</Button>
              ) : (
                <Link to="/entrar?voltar=/enviar" className="block rounded-lg bg-brand-600 px-4 py-2 text-center text-sm font-medium text-white">Entre para ver o preço fechado</Link>
              )}
            </Card>
          )}
          {quoteId && <QuoteView quoteId={quoteId} />}
        </div>
      </div>
    </div>
  );
}
