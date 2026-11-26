import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { call, galleryUrl } from "@/lib/api";
import { brl, dateBR } from "@/lib/format";
import { formatOf } from "@/lib/loadModel";
import { Alert, Button, Card, Field, PageTitle, StatusBadge } from "@/components/ui";

const slugify = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

export default function GalleryAdmin() {
  const [items, setItems] = useState<any[]>([]);
  const [sel, setSel] = useState<any>(null);
  const [licenses, setLicenses] = useState<any[]>([]);
  const [materials, setMaterials] = useState<any[]>([]);
  const [reports, setReports] = useState<any[]>([]);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState<{ tone: "red" | "green" | "blue"; t: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [i, l, m, r] = await Promise.all([
      supabase.from("catalog_items").select("*, variants:catalog_variants(*)").order("created_at", { ascending: false }),
      supabase.from("licenses").select("*"), supabase.from("materials").select("code, name"),
      supabase.from("content_reports").select("*, item:catalog_items(title)").eq("status", "aberta"),
    ]);
    setItems(i.data ?? []); setLicenses(l.data ?? []); setMaterials(m.data ?? []); setReports(r.data ?? []);
    setSel((s: any) => (s ? (i.data ?? []).find((x: any) => x.id === s.id) ?? null : null));
  }, []);
  useEffect(() => { load(); }, [load]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setMsg(null);
    try { await fn(); setMsg({ tone: "green", t: ok }); await load(); } catch (e) { setMsg({ tone: "red", t: (e as Error).message }); }
    setBusy(false);
  };

  const importTv = () => run(async () => {
    const r = await call<any>("gallery-import", { mode: "search", query: q, limit: 20 });
    setMsg({ tone: "blue", t: `${r.imported} importado(s), ${r.skipped} ignorado(s) por licença.` });
  }, "Importação concluída");

  const newItem = () => run(async () => {
    const title = window.prompt("Título do item");
    if (!title) return;
    const { data, error } = await supabase.from("catalog_items").insert({ title, slug: `${slugify(title)}-${Date.now() % 100000}`, source: "proprio", license_code: "PROPRIO" }).select().single();
    if (error) throw error;
    setSel(data);
  }, "Item criado");

  const save = (patch: Record<string, unknown>) => run(async () => {
    const lic = licenses.find((l) => l.code === (patch.license_code ?? sel.license_code));
    if ((patch.status ?? sel.status) === "publicado") {
      if (!lic?.allows_commercial) throw new Error("A licença deste item não permite venda. Não é possível publicar.");
      if (!(patch.model_id ?? sel.model_id)) throw new Error("Envie o arquivo do modelo antes de publicar.");
    }
    const { error } = await supabase.from("catalog_items").update(patch).eq("id", sel.id);
    if (error) throw error;
  }, "Salvo");

  const uploadImage = (f?: File) => f && run(async () => {
    const path = `${sel.id}/${Date.now()}-${f.name}`;
    const up = await supabase.storage.from("gallery").upload(path, f);
    if (up.error) throw up.error;
    await supabase.from("catalog_items").update({ images: [...sel.images, path] }).eq("id", sel.id);
  }, "Imagem enviada");

  const uploadModel = (f?: File) => f && run(async () => {
    const fmt = formatOf(f.name);
    if (!fmt) throw new Error("Use STL, 3MF ou OBJ.");
    const path = `catalogo/${sel.id}/${f.name}`;
    const up = await supabase.storage.from("models").upload(path, f, { upsert: true });
    if (up.error) throw up.error;
    const { data: m, error } = await supabase.from("models").insert({ source: "catalogo", file_path: path, file_name: f.name, format: fmt, size_bytes: f.size, in_library: false }).select().single();
    if (error) throw error;
    await supabase.from("catalog_items").update({ model_id: m.id }).eq("id", sel.id);
  }, "Modelo enviado");

  const addVariant = () => run(async () => {
    const { error } = await supabase.from("catalog_variants").insert({ item_id: sel.id, label: "Padrão", material_code: materials[0]?.code ?? "PLA", sort: sel.variants.length });
    if (error) throw error;
  }, "Variante criada");
  const saveVariant = (v: any, patch: Record<string, unknown>) => supabase.from("catalog_variants").update(patch).eq("id", v.id).then(load);

  return (
    <div className="space-y-4">
      <PageTitle title="Galeria" subtitle="Importe só o que tem licença comercial. Item importado entra como rascunho; publique depois de fatiar e conferir." />
      {msg && <Alert tone={msg.tone}>{msg.t}</Alert>}
      {reports.length > 0 && <Alert tone="red">{reports.length} denúncia(s) aberta(s): {reports.map((r) => `"${r.item?.title}" (${r.reporter_email}: ${r.reason})`).join("; ")}. Despublique o item enquanto apura.</Alert>}
      <Card className="flex flex-wrap gap-2">
        <input className="input max-w-xs" placeholder="Buscar no Thingiverse (ex.: cable organizer)" value={q} onChange={(e) => setQ(e.target.value)} />
        <Button variant="secondary" onClick={importTv} loading={busy} disabled={!q}>Importar com filtro de licença</Button>
        <Button variant="secondary" onClick={() => run(() => call("gallery-import", { mode: "recheck" }), "Licenças revalidadas")}>Revalidar licenças</Button>
        <Button variant="secondary" onClick={() => run(() => call("admin-action", { action: "price_variants" }), "Preços recalculados")}>Recalcular preços</Button>
        <Button onClick={newItem}>Novo item próprio</Button>
      </Card>
      <div className="grid gap-4 xl:grid-cols-[1fr_1.3fr]">
        <Card className="max-h-[70vh] divide-y divide-ink-100 overflow-y-auto p-0">
          {items.map((i) => (
            <button key={i.id} onClick={() => setSel(i)} className={`flex w-full items-center gap-3 p-3 text-left text-sm hover:bg-ink-100/50 ${sel?.id === i.id ? "bg-brand-50" : ""}`}>
              <div className="h-10 w-10 shrink-0 overflow-hidden rounded bg-ink-100">{i.images[0] && <img src={galleryUrl(i.images[0])} alt="" className="h-full w-full object-cover" />}</div>
              <span className="flex-1 truncate">{i.title}<span className="block text-xs text-ink-500">{i.source} · {i.license_code}</span></span>
              <StatusBadge status={i.status === "publicado" ? "pronto" : i.status === "rascunho" ? "fila" : "cancelado"} />
            </button>
          ))}
        </Card>
        {sel && (
          <Card className="space-y-3">
            <Field label="Título"><input className="input" defaultValue={sel.title} key={`t${sel.id}`} onBlur={(e) => e.target.value !== sel.title && save({ title: e.target.value })} /></Field>
            <Field label="Descrição"><textarea className="input" rows={3} defaultValue={sel.description ?? ""} key={`d${sel.id}`} onBlur={(e) => save({ description: e.target.value })} /></Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Categoria"><input className="input" defaultValue={sel.category ?? ""} key={`c${sel.id}`} onBlur={(e) => save({ category: e.target.value || null })} /></Field>
              <Field label="Licença"><select className="input" value={sel.license_code ?? ""} onChange={(e) => save({ license_code: e.target.value })}>{licenses.map((l) => <option key={l.code} value={l.code}>{l.code}{l.allows_commercial ? "" : " (não comercial)"}</option>)}</select></Field>
              <Field label="Status"><select className="input" value={sel.status} onChange={(e) => save({ status: e.target.value })}><option value="rascunho">Rascunho</option><option value="publicado">Publicado</option><option value="despublicado">Despublicado</option></select></Field>
            </div>
            <div className="text-sm text-ink-500">Autor: {sel.author_name ?? "—"} · Origem: {sel.source_url ? <a href={sel.source_url} target="_blank" rel="noreferrer" className="text-brand-700">link</a> : "—"} · Licença conferida em {dateBR(sel.last_license_check)}</div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sel.featured} onChange={(e) => save({ featured: e.target.checked })} /> Destaque</label>
            <div className="flex flex-wrap gap-2">
              {sel.images.map((p: string) => <img key={p} src={galleryUrl(p)} alt="" className="h-16 w-16 rounded object-cover" />)}
              <label className="grid h-16 w-16 cursor-pointer place-items-center rounded border border-dashed border-ink-300 text-xs text-ink-500">+ foto<input type="file" accept="image/*" className="hidden" onChange={(e) => uploadImage(e.target.files?.[0])} /></label>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span>Arquivo: {sel.model_id ? "enviado" : "nenhum"}</span>
              <label className="cursor-pointer rounded-lg border border-ink-300 px-3 py-1.5">Enviar STL/3MF<input type="file" accept=".stl,.3mf,.obj" className="hidden" onChange={(e) => uploadModel(e.target.files?.[0])} /></label>
              {sel.source === "thingiverse" && <Button variant="secondary" onClick={() => run(() => call("gallery-import", { mode: "fetch_file", item_id: sel.id }), "Arquivo baixado do Thingiverse")}>Baixar do Thingiverse</Button>}
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between"><span className="font-medium">Variantes</span><Button variant="secondary" onClick={addVariant}>Adicionar variante</Button></div>
              {sel.variants.sort((a: any, b: any) => a.sort - b.sort).map((v: any) => (
                <div key={v.id} className="grid grid-cols-2 gap-2 rounded-xl border border-ink-100 p-3 text-sm md:grid-cols-4">
                  <Field label="Rótulo"><input className="input" defaultValue={v.label} onBlur={(e) => saveVariant(v, { label: e.target.value })} /></Field>
                  <Field label="Escala"><input className="input" type="number" step={0.05} defaultValue={v.scale} onBlur={(e) => saveVariant(v, { scale: +e.target.value })} /></Field>
                  <Field label="Material"><select className="input" defaultValue={v.material_code} onChange={(e) => saveVariant(v, { material_code: e.target.value })}>{materials.map((m) => <option key={m.code} value={m.code}>{m.name}</option>)}</select></Field>
                  <Field label="Nº de cores"><input className="input" type="number" min={1} max={16} defaultValue={v.colors_count} onBlur={(e) => saveVariant(v, { colors_count: +e.target.value })} /></Field>
                  <Field label="Gramas por cor (vírgula)"><input className="input" defaultValue={(v.grams_by_color ?? []).join(",")} key={`g${v.id}${v.hours}`} onBlur={(e) => saveVariant(v, { grams_by_color: e.target.value.split(",").map(Number).filter((x) => x > 0) })} /></Field>
                  <Field label="Horas"><input className="input" type="number" step={0.05} defaultValue={v.hours ?? ""} key={`h${v.id}${v.hours}`} onBlur={(e) => saveVariant(v, { hours: e.target.value ? +e.target.value : null })} /></Field>
                  <Field label="Preço exibido"><div className="py-2 font-medium">{v.price ? brl(v.price) : "—"}</div></Field>
                  <div className="flex items-end gap-1">
                    <Button variant="secondary" onClick={() => run(() => call("admin-action", { action: "estimate_variant", variant_id: v.id }), "Gramas e horas estimados")}>Estimar</Button>
                    <Button variant="secondary" onClick={() => run(() => call("admin-action", { action: "price_variants", item_id: sel.id }), "Preço calculado")}>Precificar</Button>
                  </div>
                </div>
              ))}
              <p className="text-xs text-ink-500">Melhor: fatie no OrcaSlicer/Creality Print e digite gramas e horas reais. "Estimar" usa a geometria.</p>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
