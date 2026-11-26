// Regras de cotação no servidor: carrega parâmetros, valida opções, escolhe impressora,
// calcula preço e prazo. Usado por quote-create, slicer-callback e checkout-create.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.4";
import { computeQuote, DEFAULT_SETTINGS, type PricingSettings, type QuoteBreakdown } from "./pricing.ts";
import { estimateFromStats, fitsBuildVolume, QUALITY_PRESETS, type MeshStats } from "./geometry.ts";
import { HttpError } from "./cors.ts";

export interface QuoteOptionsInput {
  material: string;
  quality: keyof typeof QUALITY_PRESETS;
  infill_pct: number;
  color_ids: string[];
  scale: number;
  quantity: number;
  video: boolean;
  urgent: boolean;
}

export interface Printer {
  id: string;
  name: string;
  build_x_mm: number;
  build_y_mm: number;
  build_z_mm: number;
  materials: string[];
  color_slots: number;
  power_kw: number;
  depreciation_per_hour: number;
  maintenance_per_hour: number;
  time_correction_factor: number;
  slicer_printer_profile: string | null;
  status: string;
}

export interface Material {
  code: string;
  name: string;
  price_per_kg: number;
  difficulty_factor: number;
  density_g_cm3: number;
  active: boolean;
}

export interface Ctx {
  settings: PricingSettings;
  materials: Map<string, Material>;
  printers: Printer[];
  energyRate: number;
  estimate: { infill_default: number; support_factor: number; overhead_h: number; purge_g_per_change: number; changes_per_mm: number };
  limits: { max_upload_mb: number; max_quote_hours: number };
}

export async function loadCtx(db: SupabaseClient): Promise<Ctx> {
  const [ps, mats, prs, sets] = await Promise.all([
    db.from("pricing_settings").select("data, version").eq("active", true).maybeSingle(),
    db.from("materials").select("*"),
    db.from("printers").select("*").eq("status", "ativa"),
    db.from("app_settings").select("key, value").in("key", ["energy", "estimate", "limits"]),
  ]);
  const s = new Map((sets.data ?? []).map((r: { key: string; value: unknown }) => [r.key, r.value as Record<string, number>]));
  return {
    settings: { ...DEFAULT_SETTINGS, ...(ps.data?.data ?? {}), version: ps.data?.version ?? 1 },
    materials: new Map((mats.data ?? []).map((m: Material) => [m.code, { ...m, price_per_kg: +m.price_per_kg, difficulty_factor: +m.difficulty_factor, density_g_cm3: +m.density_g_cm3 }])),
    printers: (prs.data ?? []) as Printer[],
    energyRate: Number(s.get("energy")?.rate_kwh ?? 1),
    estimate: { infill_default: 15, support_factor: 1.12, overhead_h: 0.15, purge_g_per_change: 0.8, changes_per_mm: 0.2, ...(s.get("estimate") ?? {}) },
    limits: { max_upload_mb: 100, max_quote_hours: 120, ...(s.get("limits") ?? {}) },
  };
}

export function validateOptions(raw: Partial<QuoteOptionsInput>, ctx: Ctx): QuoteOptionsInput {
  const material = String(raw.material ?? "PLA");
  const m = ctx.materials.get(material);
  if (!m || !m.active) throw new HttpError(400, "Material indisponível.");
  const quality = (raw.quality ?? "padrao") as QuoteOptionsInput["quality"];
  if (!QUALITY_PRESETS[quality]) throw new HttpError(400, "Qualidade inválida.");
  const infill = Math.round(Number(raw.infill_pct ?? ctx.estimate.infill_default));
  if (!(infill >= 5 && infill <= 100)) throw new HttpError(400, "Preenchimento deve ficar entre 5% e 100%.");
  const colors = Array.isArray(raw.color_ids) ? raw.color_ids.map(String).slice(0, 16) : [];
  if (colors.length < 1) throw new HttpError(400, "Escolha ao menos uma cor.");
  const scale = Number(raw.scale ?? 1);
  if (!(scale >= 0.05 && scale <= 20)) throw new HttpError(400, "Escala fora do limite.");
  const quantity = Math.round(Number(raw.quantity ?? 1));
  if (!(quantity >= 1 && quantity <= 500)) throw new HttpError(400, "Quantidade deve ficar entre 1 e 500.");
  return { material, quality, infill_pct: infill, color_ids: colors, scale, quantity, video: !!raw.video, urgent: !!raw.urgent };
}

export async function checkColors(db: SupabaseClient, opts: QuoteOptionsInput) {
  const { data } = await db.from("available_colors").select("id, material_code, name, state").in("id", opts.color_ids);
  const rows = (data ?? []) as { id: string; material_code: string; name: string; state: string }[];
  if (rows.length !== new Set(opts.color_ids).size) throw new HttpError(400, "Cor indisponível.");
  if (rows.some((r) => r.material_code !== opts.material)) throw new HttpError(400, "Cor não pertence ao material escolhido.");
  return rows;
}

export function scaleStats(s: MeshStats, scale: number): MeshStats {
  return {
    ...s,
    volume_mm3: s.volume_mm3 * scale ** 3,
    area_mm2: s.area_mm2 * scale ** 2,
    bbox_mm: s.bbox_mm.map((x) => x * scale) as [number, number, number],
  };
}

export function eligiblePrinters(ctx: Ctx, bbox: [number, number, number], material: string, colors: number): Printer[] {
  return ctx.printers.filter(
    (p) => p.materials.includes(material) && p.color_slots >= colors && fitsBuildVolume(bbox, [+p.build_x_mm, +p.build_y_mm, +p.build_z_mm]),
  );
}

export async function pickPrinter(db: SupabaseClient, list: Printer[]): Promise<Printer | null> {
  if (!list.length) return null;
  const { data } = await db.from("print_jobs").select("printer_id, hours_planned").in("status", ["na_fila", "imprimindo"]);
  const load = new Map<string, number>();
  for (const j of (data ?? []) as { printer_id: string; hours_planned: number }[]) {
    load.set(j.printer_id, (load.get(j.printer_id) ?? 0) + Number(j.hours_planned ?? 0));
  }
  return [...list].sort((a, b) => (load.get(a.id) ?? 0) - (load.get(b.id) ?? 0))[0];
}

export function estimateStats(ctx: Ctx, stats: MeshStats, opts: QuoteOptionsInput) {
  const m = ctx.materials.get(opts.material)!;
  const q = QUALITY_PRESETS[opts.quality];
  return estimateFromStats(stats, {
    density_g_cm3: m.density_g_cm3,
    infill_pct: opts.infill_pct,
    wall_mm: q.wall_mm,
    throughput_g_per_h: q.throughput_g_per_h,
    overhead_h: ctx.estimate.overhead_h,
    support_factor: ctx.estimate.support_factor,
    color_count: opts.color_ids.length,
    purge_g_per_change: ctx.estimate.purge_g_per_change,
    changes_per_layer_estimate: ctx.estimate.changes_per_mm,
  });
}

export function price(ctx: Ctx, printer: Printer, opts: QuoteOptionsInput, gramsByColor: number[], hours: number): QuoteBreakdown {
  const m = ctx.materials.get(opts.material)!;
  return computeQuote(
    { grams_by_color: gramsByColor, hours },
    m,
    {
      power_kw: +printer.power_kw,
      energy_rate_kwh: ctx.energyRate,
      depreciation_per_hour: +printer.depreciation_per_hour,
      maintenance_per_hour: +printer.maintenance_per_hour,
      time_correction_factor: +printer.time_correction_factor || 1,
    },
    ctx.settings,
    { quantity: opts.quantity, video: opts.video, urgent: opts.urgent },
  );
}

/** Prazo de produção em dias úteis: fila + peça + 1 dia de preparo (+3 se alguma cor é sob encomenda). */
export async function productionDays(db: SupabaseClient, ctx: Ctx, hoursTotal: number, backorder: boolean, urgent: boolean): Promise<number> {
  const { data } = await db.from("print_jobs").select("hours_planned").in("status", ["na_fila", "imprimindo"]);
  const queue = ((data ?? []) as { hours_planned: number }[]).reduce((a, j) => a + Number(j.hours_planned ?? 0), 0);
  const machines = Math.max(1, ctx.printers.length);
  const printDays = ((urgent ? 0 : queue / machines) + hoursTotal) / 16; // ~16 h úteis de impressão/dia
  return Math.ceil(printDays) + 1 + (backorder ? 3 : 0);
}

export function addDays(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}
