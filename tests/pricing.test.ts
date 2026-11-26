import { describe, expect, it } from "vitest";
import { computeQuote, DEFAULT_SETTINGS, aiCreditCost, estimateRange } from "../supabase/functions/_shared/pricing.ts";

const printer = { power_kw: 0.2, energy_rate_kwh: 1, depreciation_per_hour: 2, maintenance_per_hour: 0.5, time_correction_factor: 1 };
const pla = { code: "PLA", price_per_kg: 115, difficulty_factor: 1, density_g_cm3: 1.24 };
const abs = { code: "ABS", price_per_kg: 115, difficulty_factor: 1.3, density_g_cm3: 1.04 };
const one = { quantity: 1, video: false, urgent: false };

describe("computeQuote", () => {
  it("reproduz o exemplo do plano em PLA (R$ 84,36)", () => {
    const q = computeQuote({ grams_by_color: [120], hours: 5 }, pla, printer, DEFAULT_SETTINGS, one);
    expect(q.material_cost).toBe(15.18);
    expect(q.machine_cost).toBe(13.5);
    expect(q.unit_gross_cost).toBe(36.68);
    expect(q.unit_price).toBe(84.36);
    expect(q.total).toBe(84.36);
  });

  it("aplica o fator de dificuldade do ABS (R$ 104,15)", () => {
    const q = computeQuote({ grams_by_color: [120], hours: 5 }, abs, printer, DEFAULT_SETTINGS, one);
    expect(q.unit_gross_cost).toBe(45.28);
    expect(q.unit_price).toBe(104.15);
  });

  it("respeita o piso por item", () => {
    const q = computeQuote({ grams_by_color: [2], hours: 0.1 }, pla, printer, DEFAULT_SETTINGS, one);
    expect(q.unit_price).toBe(DEFAULT_SETTINGS.min_order_value);
  });

  it("soma gramas de várias cores, desconto por quantidade e extras", () => {
    const q = computeQuote({ grams_by_color: [60, 40, 20], hours: 5 }, pla, printer, DEFAULT_SETTINGS, { quantity: 10, video: true, urgent: true });
    expect(q.quantity_discount_pct).toBe(10);
    expect(q.subtotal).toBeCloseTo(84.36 * 10 * 0.9, 1);
    expect(q.extras.video).toBe(15);
    expect(q.extras.urgency).toBeCloseTo(q.subtotal * 0.3, 1);
    expect(q.total).toBeCloseTo(q.subtotal + q.extras.urgency + 15, 2);
  });

  it("aplica a correção de tempo da impressora", () => {
    const q = computeQuote({ grams_by_color: [120], hours: 5 }, pla, { ...printer, time_correction_factor: 1.2 }, DEFAULT_SETTINGS, one);
    expect(q.real_hours).toBe(6);
    expect(q.machine_cost).toBe(16.2);
  });

  it("markup só sobre material quando configurado", () => {
    const q = computeQuote({ grams_by_color: [120], hours: 5 }, pla, printer, { ...DEFAULT_SETTINGS, markup_base: "material_only", min_order_value: 0 }, one);
    expect(q.unit_price).toBe(34.91);
  });

  it("recusa quantidade inválida", () => {
    expect(() => computeQuote({ grams_by_color: [1], hours: 1 }, pla, printer, DEFAULT_SETTINGS, { ...one, quantity: 0 })).toThrow();
  });
});

describe("auxiliares", () => {
  it("faixa de estimativa", () => expect(estimateRange(100)).toEqual({ low: 80, high: 125 }));
  it("créditos de IA conferem com a tabela do plano", () => {
    expect(aiCreditCost(0.1, 5.5, 2.3)).toBe(2);
    expect(aiCreditCost(0.4, 5.5, 2.3)).toBe(6);
    expect(aiCreditCost(0.6, 5.5, 2.3)).toBe(8);
  });
});
