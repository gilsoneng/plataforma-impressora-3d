// Galeria: importa do Thingiverse SÓ modelos com licença que permite venda, como rascunho.
// Modos: "search" (importar), "fetch_file" (baixar o STL de um item), "recheck" (revalidar licenças publicadas).
// Chamável pela equipe (login) ou por tarefa agendada com o cabeçalho x-cron-secret.
import { serve, json, HttpError } from "../_shared/cors.ts";
import { admin, requireStaff } from "../_shared/supa.ts";
import { mapLicense } from "../_shared/licenses.ts";

const API = "https://api.thingiverse.com";
const token = () => Deno.env.get("THINGIVERSE_TOKEN") || "";

async function tv<T>(path: string): Promise<T> {
  if (!token()) throw new HttpError(500, "Configure THINGIVERSE_TOKEN (token de app do Thingiverse).");
  const sep = path.includes("?") ? "&" : "?";
  const r = await fetch(`${API}${path}${sep}access_token=${token()}`);
  if (!r.ok) throw new HttpError(502, `Thingiverse ${r.status}`);
  return (await r.json()) as T;
}

const slugify = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

serve(async (req) => {
  const cron = req.headers.get("x-cron-secret");
  const isCron = !!cron && cron === Deno.env.get("CRON_SECRET");
  if (!isCron) await requireStaff(req);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  const { data: lic } = await db.from("licenses").select("code, allows_commercial");
  const allowed = new Set((lic ?? []).filter((l: any) => l.allows_commercial).map((l: any) => l.code));

  if ((b.mode ?? "search") === "search") {
    const q = String(b.query ?? "").trim();
    if (!q) throw new HttpError(400, "Informe o termo de busca.");
    const per = Math.min(30, Number(b.limit ?? 20));
    const res = await tv<any>(`/search/${encodeURIComponent(q)}?type=things&per_page=${per}&sort=popular`);
    const hits: any[] = Array.isArray(res) ? res : res.hits ?? [];
    let imported = 0, skipped = 0;
    const report: { id: number; name: string; license: string; result: string }[] = [];
    for (const h of hits) {
      const thing = await tv<any>(`/things/${h.id}`);
      const code = mapLicense(thing.license);
      if (!allowed.has(code)) { skipped++; report.push({ id: h.id, name: thing.name, license: code, result: "ignorado (licença não comercial)" }); continue; }
      const { error } = await db.from("catalog_items").insert({
        slug: `${slugify(thing.name)}-${thing.id}`, title: thing.name, description: (thing.description ?? "").slice(0, 2000),
        category: b.category ?? null, tags: (thing.tags ?? []).map((t: any) => t.name ?? t).slice(0, 10),
        images: thing.default_image?.sizes ? [thing.default_image.sizes.find((s: any) => s.type === "display" && s.size === "large")?.url ?? thing.thumbnail] : [thing.thumbnail].filter(Boolean),
        license_code: code, author_name: thing.creator?.name ?? null, source: "thingiverse", source_url: thing.public_url,
        external_id: String(thing.id), status: "rascunho", last_license_check: new Date().toISOString(),
      });
      if (error?.code === "23505") { report.push({ id: h.id, name: thing.name, license: code, result: "já importado" }); continue; }
      if (error) throw error;
      imported++;
      report.push({ id: h.id, name: thing.name, license: code, result: "importado como rascunho" });
    }
    return json({ imported, skipped, report });
  }

  if (b.mode === "fetch_file") {
    const { data: item } = await db.from("catalog_items").select("*").eq("id", b.item_id).single();
    if (item.source !== "thingiverse") throw new HttpError(400, "Item não é do Thingiverse.");
    const files = await tv<any[]>(`/things/${item.external_id}/files`);
    const f = files.find((x) => /\.(stl|3mf|obj)$/i.test(x.name));
    if (!f) throw new HttpError(404, "Nenhum STL/3MF/OBJ no item.");
    const sep = f.download_url.includes("?") ? "&" : "?";
    const dl = await fetch(`${f.download_url}${sep}access_token=${token()}`);
    if (!dl.ok) throw new HttpError(502, "Falha ao baixar o arquivo.");
    const ext = f.name.split(".").pop()!.toLowerCase();
    const path = `catalogo/${item.id}/${f.name}`;
    const buf = await dl.arrayBuffer();
    const up = await db.storage.from("models").upload(path, buf, { upsert: true, contentType: "application/octet-stream" });
    if (up.error) throw up.error;
    const { data: m } = await db.from("models").insert({ owner_id: null, source: "catalogo", file_path: path, file_name: f.name, format: ext, size_bytes: buf.byteLength, in_library: false }).select().single();
    await db.from("catalog_items").update({ model_id: m.id }).eq("id", item.id);
    return json({ model_id: m.id, file: f.name });
  }

  if (b.mode === "recheck") {
    const { data: items } = await db.from("catalog_items").select("id, external_id, license_code").eq("source", "thingiverse").eq("status", "publicado");
    let unpublished = 0;
    for (const it of (items ?? []) as any[]) {
      try {
        const thing = await tv<any>(`/things/${it.external_id}`);
        const code = mapLicense(thing.license);
        const patch: Record<string, unknown> = { last_license_check: new Date().toISOString(), license_code: code };
        if (!allowed.has(code)) { patch.status = "despublicado"; unpublished++; }
        await db.from("catalog_items").update(patch).eq("id", it.id);
      } catch {
        await db.from("catalog_items").update({ status: "despublicado", last_license_check: new Date().toISOString() }).eq("id", it.id);
        unpublished++;
      }
    }
    return json({ checked: (items ?? []).length, unpublished });
  }
  throw new HttpError(400, "Modo inválido.");
});
