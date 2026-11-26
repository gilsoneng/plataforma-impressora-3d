import { describe, expect, it } from "vitest";
import { scoreRisk, DEFAULT_RISK, keywordScreen, namesMatch, type RiskInput } from "../supabase/functions/_shared/risk.ts";
import { balance, aiPrintRebate } from "../supabase/functions/_shared/credits.ts";

const base: RiskInput = {
  order_total: 120, total_print_hours: 6, billing_type: "PIX", account_age_days: 30, previous_paid_orders: 1,
  previous_chargebacks: 0, payer_name: "Maria Silva", profile_name: "Maria Silva", urgent: false,
  has_ai_model: false, has_flagged_content: false, failed_payment_attempts: 0, address_changed_after_payment: false,
};

describe("risco", () => {
  it("Pix dentro dos limites é liberado", () => expect(scoreRisk(base, DEFAULT_RISK).decision).toBe("liberado"));
  it("modelo de IA sempre vai para revisão", () => expect(scoreRisk({ ...base, has_ai_model: true }, DEFAULT_RISK).decision).toBe("em_revisao"));
  it("cartão, primeiro pedido, valor alto e nome diferente vai para revisão", () => {
    const r = scoreRisk({ ...base, billing_type: "CREDIT_CARD", previous_paid_orders: 0, order_total: 500, payer_name: "João Souza" }, DEFAULT_RISK);
    expect(r.decision).toBe("em_revisao");
    expect(r.reasons.length).toBeGreaterThanOrEqual(2);
  });
  it("contestação anterior é recusada", () => expect(scoreRisk({ ...base, previous_chargebacks: 1 }, DEFAULT_RISK).decision).toBe("recusado"));
  it("nomes com acento e abreviação batem", () => {
    expect(namesMatch("José da Silva", "jose silva")).toBe(true);
    expect(namesMatch("Ana Paula", "Carlos Lima")).toBe(false);
  });
  it("triagem por palavra-chave sem falso positivo em 'carma'", () => {
    expect(keywordScreen("Suporte para pistola Glock")).toContain("pistola");
    expect(keywordScreen("Vaso carma zen")).toEqual([]);
  });
});

describe("créditos", () => {
  it("saldo e desconto de impressão", () => {
    expect(balance([{ delta: 50 }, { delta: -6 }, { delta: 6 }, { delta: -8 }])).toBe(42);
    const t = new Date("2026-11-01T00:00:00Z");
    expect(aiPrintRebate(8, t, new Date("2026-11-05T00:00:00Z"))).toBe(4);
    expect(aiPrintRebate(8, t, new Date("2026-11-20T00:00:00Z"))).toBe(0);
  });
});
