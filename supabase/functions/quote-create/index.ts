// Cria uma cotação. O navegador nunca envia preço: envia o modelo e as opções.
import { serve, json, HttpError } from "../_shared/cors.ts";
import { admin, requireUser } from "../_shared/supa.ts";
import { ensureStats, signedUrl, type ModelRow } from "../_shared/models.ts";
import { approxNameStats, type MeshStats, type NameParams } from "../_shared/geometry.ts";
import { keywordScreen } from "../_shared/risk.ts";
import { screenText } from "../_shared/ai.ts";
import { sign } from "../_shared/hmac.ts";
import {
  addDays, checkColors, eligiblePrinters, estimateStats, loadCtx, pickPrinter, price, productionDays, scaleStats, validateOptions,
  type QuoteOptionsInput,
} from "../_shared/quote-engine.ts";

serve(async (req) => {
  const user = await requireUser(req);
  const body = await req.json();
  const db = admin();
  const ctx = await loadCtx(db);
  const kind = String(body.kind ?? "arquivo") as "arquivo" | "catalogo" | "nome" | "ia";
  const flags: string[] = [];
  const warnings: string[] = [];

  // ---------- catálogo: números já fatiados na variante ----------
  if (kind === "catalogo") {
    const { data: v } = await db.from("catalog_variants").select("*, item:catalog_items(title, status, model_id)").eq("id", body.catalog_variant_id).maybeSingle();
    if (!v || !v.active || v.item?.status !== "publicado") throw new HttpError(404, "Item indisponível.");
    if (!v.hours || !(v.grams_by_color ?? []).length) throw new HttpError(409, "Item ainda sem preço calculado.");
    const opts = validateOptions({ ...body.options, material: v.material_code, quality: v.quality, infill_pct: v.infill_pct, scale: 1 }, ctx);
    if (opts.color_ids.length !== v.colors_count) throw new HttpError(400, `Este item usa ${v.colors_count} cor(es).`);
    const colors = await checkColors(db, opts);
    const stats = (await db.from("models").select("stats").eq("id", v.item.model_id).maybeSingle()).data?.stats as MeshStats | null;
    const bbox = stats ? scaleStats(stats, Number(v.scale)).bbox_mm : [1, 1, 1] as [number, number, number];
    const printer = await pickPrinter(db, eligiblePrinters(ctx, bbox, opts.material, opts.color_ids.length));
    if (!printer) throw new HttpError(409, "Nenhuma impressora disponível para este item agora.");
    const grams = (v.grams_by_color as number[]).map(Number);
    return json(await saveReady({ kind, user: user.id, model_id: v.item.model_id, variant: v.id, opts, printer, grams, hours: Number(v.hours), source: "fatiador", colors, flags, warnings, ctx, db, bbox }));
  }

  // ---------- nome 3D ----------
  if (kind === "nome") {
    const p = body.name_params as NameParams & { font?: string; style?: string };
    const text = String(p?.text ?? "").trim();
    if (!text || text.length > 40) throw new HttpError(400, "Texto deve ter de 1 a 40 caracteres.");
    const np: NameParams = {
      text,
      letter_height_mm: clamp(Number(p.letter_height_mm), 10, 200),
      letter_depth_mm: clamp(Number(p.letter_depth_mm), 2, 30),
      base: (["nenhuma", "placa", "contorno"].includes(p.base) ? p.base : "placa") as NameParams["base"],
      base_depth_mm: clamp(Number(p.base_depth_mm ?? 3), 1.2, 15),
    };
    const hits = keywordScreen(text);
    if (hits.length) flags.push(`Texto com termo sensível: ${hits.join(", ")}`);
    const opts = validateOptions({ ...body.options, scale: 1 }, ctx);
    const colors = await checkColors(db, opts);
    const stats = approxNameStats(np);
    const printer = await pickPrinter(db, eligiblePrinters(ctx, stats.bbox_mm, opts.material, opts.color_ids.length));
    if (!printer) throw new HttpError(409, "O letreiro não cabe nas impressoras ativas. Reduza a altura ou o texto.");
    const slicerUrl = Deno.env.get("SLICER_URL");
    if (slicerUrl) {
      return json(await sendToSlicer({ kind, user: user.id, model_id: null, opts: { ...opts, name_params: { ...np, font: p.font ?? "sans", style: p.style ?? "letras" } }, printer, flags, warnings, ctx, db, slicerUrl, payload: { text_model: { ...np, font: p.font ?? "sans" } }, fallbackStats: stats }));
    }
    const est = estimateStats(ctx, stats, opts);
    warnings.push("Preço por estimativa geométrica: o arquivo final é gerado na produção.");
    return json(await saveReady({ kind, user: user.id, model_id: null, opts: { ...opts, name_params: np } as any, printer, grams: est.grams_by_color, hours: est.hours, source: "estimativa", colors, flags, warnings, ctx, db, bbox: stats.bbox_mm }));
  }

  // ---------- arquivo enviado ou modelo de IA ----------
  const { data: m } = await db.from("models").select("*").eq("id", body.model_id).maybeSingle();
  if (!m || m.owner_id !== user.id) throw new HttpError(404, "Modelo não encontrado.");
  const model = await ensureStats(db, m as ModelRow, ctx.limits.max_upload_mb);
  const opts = validateOptions(body.options ?? {}, ctx);
  const colors = await checkColors(db, opts);
  const stats = scaleStats(model.stats!, opts.scale);

  // Portão 1 — conteúdo
  const text = `${model.file_name} ${String(body.note ?? "")}`;
  const hits = keywordScreen(text);
  if (hits.length) flags.push(`Termos sensíveis: ${hits.join(", ")}`);
  const ai = await screenText(text);
  if (ai && !ai.allowed) flags.push(`Triagem IA: ${ai.category} — ${ai.reason}`);
  if (kind === "ia" || model.source === "ia") warnings.push("Modelo gerado por IA: passa por revisão humana antes de imprimir.");

  // Portão 2 — imprimibilidade
  if (!model.stats!.watertight_hint) warnings.push("A malha tem aberturas; faremos reparo automático antes de imprimir.");
  const minDim = Math.min(...stats.bbox_mm);
  if (minDim < 1) warnings.push("Peça muito fina em uma das dimensões (menos de 1 mm).");
  const list = eligiblePrinters(ctx, stats.bbox_mm, opts.material, opts.color_ids.length);
  if (!list.length) {
    const biggest = Math.max(0, ...ctx.printers.map((p) => Math.max(+p.build_x_mm, +p.build_y_mm, +p.build_z_mm)));
    throw new HttpError(422, `A peça (${stats.bbox_mm.map((x) => Math.round(x)).join(" × ")} mm) não cabe em nenhuma impressora com ${opts.color_ids.length} cor(es) neste material. Maior dimensão aceita: ${biggest} mm. Reduza a escala ou divida a peça.`);
  }
  const printer = (await pickPrinter(db, list))!;
  const slicerUrl = Deno.env.get("SLICER_URL");
  if (slicerUrl) {
    const fileUrl = await signedUrl(db, "models", model.file_path, 3600);
    return json(await sendToSlicer({ kind, user: user.id, model_id: model.id, opts, printer, flags, warnings, ctx, db, slicerUrl, payload: { file_url: fileUrl, format: model.format }, fallbackStats: stats }));
  }
  const est = estimateStats(ctx, stats, opts);
  warnings.push("Preço por estimativa geométrica (serviço de fatiamento não configurado).");
  return json(await saveReady({ kind, user: user.id, model_id: model.id, opts, printer, grams: est.grams_by_color, hours: est.hours, source: "estimativa", colors, flags, warnings, ctx, db, bbox: stats.bbox_mm }));
});

function clamp(n: number, lo: number, hi: number) {
  if (!Number.isFinite(n)) throw new HttpError(400, "Medida inválida.");
  return Math.min(hi, Math.max(lo, n));
}

async function saveReady(a: {
  kind: string; user: string; model_id: string | null; variant?: string; opts: QuoteOptionsInput; printer: any; grams: number[]; hours: number;
  source: "fatiador" | "estimativa"; colors: { state: string }[]; flags: string[]; warnings: string[]; ctx: any; db: any; bbox: number[];
}) {
  const breakdown = price(a.ctx, a.printer, a.opts, a.grams, a.hours);
  const backorder = a.colors.some((c) => c.state === "sob_encomenda");
  if (backorder) a.warnings.push("Uma das cores é sob encomenda: prazo maior.");
  const days = await productionDays(a.db, a.ctx, breakdown.real_hours * a.opts.quantity, backorder, a.opts.urgent);
  const tooLong = breakdown.real_hours * a.opts.quantity > a.ctx.limits.max_quote_hours;
  if (tooLong) a.flags.push(`Impressão acima de ${a.ctx.limits.max_quote_hours} h`);
  const status = a.flags.length ? (tooLong ? "revisao" : "bloqueado") : "pronto";
  const { data, error } = await a.db.from("quotes").insert({
    user_id: a.user, model_id: a.model_id, catalog_variant_id: a.variant ?? null, kind: a.kind, options: a.opts, status, source: a.source,
    printer_id: a.printer.id, grams_by_color: a.grams, hours: a.hours, breakdown: { ...breakdown, production_days: days, bbox_mm: a.bbox },
    total: breakdown.total, warnings: a.warnings, flags: a.flags, settings_version: breakdown.settings_version,
    expires_at: addDays(a.ctx.settings.quote_validity_days),
  }).select().single();
  if (error) throw error;
  if (a.flags.length) await a.db.from("risk_reviews").insert({ quote_id: data.id, gate: tooLong ? 2 : 1, reasons: a.flags });
  return data;
}

async function sendToSlicer(a: {
  kind: string; user: string; model_id: string | null; opts: any; printer: any; flags: string[]; warnings: string[]; ctx: any; db: any;
  slicerUrl: string; payload: Record<string, unknown>; fallbackStats: MeshStats;
}) {
  const { data: q, error } = await a.db.from("quotes").insert({
    user_id: a.user, model_id: a.model_id, kind: a.kind, options: a.opts, status: "fatiando", printer_id: a.printer.id,
    warnings: a.warnings, flags: a.flags, expires_at: addDays(a.ctx.settings.quote_validity_days),
    breakdown: { bbox_mm: a.fallbackStats.bbox_mm },
  }).select().single();
  if (error) throw error;
  const body = JSON.stringify({
    quote_id: q.id,
    ...a.payload,
    printer_profile: a.printer.slicer_printer_profile,
    material: a.opts.material,
    quality: a.opts.quality,
    infill_pct: a.opts.infill_pct,
    colors: a.opts.color_ids.length,
    scale: a.opts.scale,
    callback_url: `${Deno.env.get("SUPABASE_URL")}/functions/v1/slicer-callback`,
  });
  const ts = String(Math.floor(Date.now() / 1000));
  try {
    const res = await fetch(`${a.slicerUrl.replace(/\/$/, "")}/slice`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-timestamp": ts, "x-signature": await sign(Deno.env.get("SLICER_SHARED_SECRET") ?? "", ts, body) },
      body,
    });
    if (!res.ok) throw new Error(`fatiador ${res.status}`);
    await a.db.from("quotes").update({ slicer_job_id: (await res.json()).job_id ?? null }).eq("id", q.id);
    return q;
  } catch (e) {
    console.warn("Fatiador indisponível, usando estimativa", e);
    const est = estimateStats(a.ctx, a.fallbackStats, a.opts);
    const colors = await checkColors(a.db, a.opts);
    await a.db.from("quotes").delete().eq("id", q.id);
    a.warnings.push("Serviço de fatiamento indisponível: preço por estimativa geométrica.");
    return await saveReady({ kind: a.kind, user: a.user, model_id: a.model_id, opts: a.opts, printer: a.printer, grams: est.grams_by_color, hours: est.hours, source: "estimativa", colors, flags: a.flags, warnings: a.warnings, ctx: a.ctx, db: a.db, bbox: a.fallbackStats.bbox_mm });
  }
}
