import { computeQuote, estimateRange, type PricingSettings } from "@shared/pricing.ts";
import { estimateFromStats, fitsBuildVolume, QUALITY_PRESETS, type MeshStats } from "@shared/geometry.ts";
import type { Material, Printer } from "@/hooks/useStore";

export interface Opts { material: string; quality: keyof typeof QUALITY_PRESETS; infill_pct: number; color_ids: string[]; scale: number; quantity: number; video: boolean; urgent: boolean }

export const defaultOpts = (material = "PLA"): Opts => ({ material, quality: "padrao", infill_pct: 15, color_ids: [], scale: 1, quantity: 1, video: false, urgent: false });

export function scaled(s: MeshStats, k: number): MeshStats {
  return { ...s, volume_mm3: s.volume_mm3 * k ** 3, area_mm2: s.area_mm2 * k ** 2, bbox_mm: s.bbox_mm.map((x) => x * k) as [number, number, number] };
}

/** Estimativa no navegador (faixa). O preço que vale é o do servidor. */
export function browserEstimate(stats: MeshStats, o: Opts, materials: Material[], printers: Printer[], settings: PricingSettings, energyRate = 1) {
  const m = materials.find((x) => x.code === o.material);
  if (!m) return null;
  const s = scaled(stats, o.scale);
  const colors = Math.max(1, o.color_ids.length);
  const pr = printers.find((p) => p.materials.includes(o.material) && p.color_slots >= colors && fitsBuildVolume(s.bbox_mm, [+p.build_x_mm, +p.build_y_mm, +p.build_z_mm]));
  if (!pr) return { fits: false as const, bbox: s.bbox_mm };
  const q = QUALITY_PRESETS[o.quality];
  const est = estimateFromStats(s, {
    density_g_cm3: +m.density_g_cm3, infill_pct: o.infill_pct, wall_mm: q.wall_mm, throughput_g_per_h: q.throughput_g_per_h,
    overhead_h: 0.15, support_factor: 1.12, color_count: colors, purge_g_per_change: 0.8, changes_per_layer_estimate: 0.2,
  });
  const b = computeQuote(est, { ...m, price_per_kg: +m.price_per_kg, difficulty_factor: +m.difficulty_factor },
    { power_kw: +pr.power_kw, energy_rate_kwh: energyRate, depreciation_per_hour: +pr.depreciation_per_hour, maintenance_per_hour: +pr.maintenance_per_hour, time_correction_factor: +pr.time_correction_factor || 1 },
    settings, { quantity: o.quantity, video: o.video, urgent: o.urgent });
  return { fits: true as const, bbox: s.bbox_mm, grams: est.grams_by_color.reduce((a, g) => a + g, 0), hours: b.real_hours, range: estimateRange(b.total), printer: pr.name };
}
