// Motor de preço — usado pelo servidor (fonte da verdade) e pelo navegador (só estimativa).
// Sem imports: roda igual no Deno (edge functions) e no Vite.
//
// Custo bruto = (material + máquina) × fator de dificuldade + mão de obra + embalagem
// Preço       = max(custo bruto × markup, piso) + extras
// O frete é somado à parte, no checkout.

export interface PricingSettings {
  version: number;
  markup: number; // 2.30 = custo + 130%
  waste_factor: number; // 1.10 = 10% de perda
  labor_minutes_per_job: number;
  labor_rate_per_hour: number; // R$/h
  packaging_cost: number; // R$ por pedido-item
  min_order_value: number; // piso por item
  video_price: number; // extra: vídeo da impressão
  urgency_pct: number; // extra: urgência, % sobre o preço da peça
  quantity_discounts: { min_qty: number; pct: number }[];
  markup_base: "full" | "material_only";
  quote_validity_days: number;
}

export interface MaterialPricing {
  code: string;
  price_per_kg: number; // R$/kg
  difficulty_factor: number; // PLA/PETG 1.00, ABS 1.30
  density_g_cm3: number;
}

export interface PrinterPricing {
  power_kw: number;
  energy_rate_kwh: number; // R$/kWh
  depreciation_per_hour: number; // R$/h
  maintenance_per_hour: number; // R$/h
  time_correction_factor: number; // calibração tempo previsto -> real
}

export interface PrintStats {
  grams_by_color: number[]; // gramas por cor (já com suporte e purga)
  hours: number; // horas previstas pelo fatiador (por unidade)
}

export interface QuoteOptions {
  quantity: number;
  video: boolean;
  urgent: boolean;
}

export interface QuoteBreakdown {
  material_cost: number;
  machine_cost: number;
  difficulty_factor: number;
  labor_cost: number;
  packaging_cost: number;
  unit_gross_cost: number;
  unit_price: number;
  quantity: number;
  quantity_discount_pct: number;
  subtotal: number;
  extras: { video: number; urgency: number };
  total: number;
  settings_version: number;
  real_hours: number;
}

export const DEFAULT_SETTINGS: PricingSettings = {
  version: 1,
  markup: 2.3,
  waste_factor: 1.1,
  labor_minutes_per_job: 10,
  labor_rate_per_hour: 30,
  packaging_cost: 3,
  min_order_value: 25,
  video_price: 15,
  urgency_pct: 30,
  quantity_discounts: [
    { min_qty: 5, pct: 5 },
    { min_qty: 10, pct: 10 },
    { min_qty: 25, pct: 15 },
  ],
  markup_base: "full",
  quote_validity_days: 7,
};

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function materialCost(stats: PrintStats, m: MaterialPricing, s: PricingSettings): number {
  const grams = stats.grams_by_color.reduce((a, b) => a + Math.max(0, b), 0);
  return grams * (m.price_per_kg / 1000) * s.waste_factor;
}

export function machineCost(hours: number, p: PrinterPricing): number {
  const perHour = p.power_kw * p.energy_rate_kwh + p.depreciation_per_hour + p.maintenance_per_hour;
  return hours * perHour;
}

export function quantityDiscountPct(qty: number, s: PricingSettings): number {
  let pct = 0;
  for (const d of s.quantity_discounts) if (qty >= d.min_qty) pct = Math.max(pct, d.pct);
  return pct;
}

export function computeQuote(
  stats: PrintStats,
  material: MaterialPricing,
  printer: PrinterPricing,
  settings: PricingSettings,
  options: QuoteOptions,
): QuoteBreakdown {
  if (!(options.quantity >= 1)) throw new Error("quantidade inválida");
  const realHours = stats.hours * (printer.time_correction_factor || 1);
  const mat = materialCost(stats, material, settings);
  const mach = machineCost(realHours, printer);
  const labor = (settings.labor_minutes_per_job / 60) * settings.labor_rate_per_hour;
  const pack = settings.packaging_cost;
  const factor = material.difficulty_factor || 1;

  const gross = (mat + mach) * factor + labor + pack;
  const base = settings.markup_base === "material_only" ? mat * factor : gross;
  const unit = Math.max(base * settings.markup, settings.min_order_value);

  const discount = quantityDiscountPct(options.quantity, settings);
  const subtotal = unit * options.quantity * (1 - discount / 100);
  const urgency = options.urgent ? subtotal * (settings.urgency_pct / 100) : 0;
  const video = options.video ? settings.video_price : 0;

  return {
    material_cost: round2(mat),
    machine_cost: round2(mach),
    difficulty_factor: factor,
    labor_cost: round2(labor),
    packaging_cost: round2(pack),
    unit_gross_cost: round2(gross),
    unit_price: round2(unit),
    quantity: options.quantity,
    quantity_discount_pct: discount,
    subtotal: round2(subtotal),
    extras: { video: round2(video), urgency: round2(urgency) },
    total: round2(subtotal + urgency + video),
    settings_version: settings.version,
    real_hours: round2(realHours),
  };
}

/** Faixa de estimativa mostrada antes do fatiamento real (±25%). */
export function estimateRange(total: number): { low: number; high: number } {
  return { low: round2(total * 0.8), high: round2(total * 1.25) };
}

/** Preço de créditos de IA: custo de API em R$ × markup, arredondado para cima. */
export function aiCreditCost(apiCostUsd: number, usdBrl: number, markup: number): number {
  return Math.max(1, Math.ceil(apiCostUsd * usdBrl * markup));
}
