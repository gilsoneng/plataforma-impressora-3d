// Retorno do serviço de fatiamento (assinado com HMAC). Aplica a fórmula e fecha o orçamento.
import { serve, json, HttpError } from "../_shared/cors.ts";
import { admin, env } from "../_shared/supa.ts";
import { verify } from "../_shared/hmac.ts";
import { addDays, checkColors, loadCtx, price, productionDays, estimateStats } from "../_shared/quote-engine.ts";

serve(async (req) => {
  const raw = await req.text();
  const ok = await verify(env("SLICER_SHARED_SECRET"), req.headers.get("x-timestamp"), req.headers.get("x-signature"), raw);
  if (!ok) throw new HttpError(401, "assinatura inválida");
  const b = JSON.parse(raw) as {
    quote_id: string; ok: boolean; grams_by_color?: number[]; hours?: number; warnings?: string[]; error?: string;
    sliced_file_path?: string; stats?: { bbox_mm: number[]; volume_mm3: number; area_mm2: number };
  };
  const db = admin();
  const { data: q } = await db.from("quotes").select("*").eq("id", b.quote_id).maybeSingle();
  if (!q) throw new HttpError(404, "cotação não encontrada");
  if (q.status !== "fatiando") return json({ ignored: true });
  const ctx = await loadCtx(db);
  const { data: printer } = await db.from("printers").select("*").eq("id", q.printer_id).single();
  const warnings: string[] = [...(q.warnings ?? []), ...(b.warnings ?? [])];
  let grams = b.grams_by_color ?? [];
  let hours = Number(b.hours ?? 0);
  let source = "fatiador";
  if (!b.ok || !grams.length || !(hours > 0)) {
    if (!b.stats) {
      await db.from("quotes").update({ status: "erro", error: b.error ?? "Falha no fatiamento." }).eq("id", q.id);
      return json({ ok: true });
    }
    const est = estimateStats(ctx, { ...b.stats, triangles: 0, watertight_hint: true, bbox_mm: b.stats.bbox_mm as [number, number, number] }, q.options);
    grams = est.grams_by_color;
    hours = est.hours;
    source = "estimativa";
    warnings.push("Fatiamento falhou; preço por estimativa geométrica. A equipe confere antes de imprimir.");
  }
  const breakdown = price(ctx, printer, q.options, grams, hours);
  const colors = await checkColors(db, q.options);
  const backorder = colors.some((c) => c.state === "sob_encomenda");
  const days = await productionDays(db, ctx, breakdown.real_hours * q.options.quantity, backorder, q.options.urgent);
  const flags: string[] = [...(q.flags ?? [])];
  const tooLong = breakdown.real_hours * q.options.quantity > ctx.limits.max_quote_hours;
  if (tooLong) flags.push(`Impressão acima de ${ctx.limits.max_quote_hours} h`);
  const status = flags.length ? (tooLong ? "revisao" : "bloqueado") : "pronto";
  await db.from("quotes").update({
    status, source, grams_by_color: grams, hours, total: breakdown.total, settings_version: breakdown.settings_version,
    breakdown: { ...breakdown, production_days: days, bbox_mm: b.stats?.bbox_mm ?? q.breakdown?.bbox_mm },
    warnings, flags, sliced_file_path: b.sliced_file_path ?? null, expires_at: addDays(ctx.settings.quote_validity_days),
  }).eq("id", q.id);
  if (flags.length) await db.from("risk_reviews").insert({ quote_id: q.id, gate: tooLong ? 2 : 1, reasons: flags });
  return json({ ok: true });
});
