// Portão 4 — pontuação de risco do pedido pago. Sem imports (Deno + navegador + testes).

export interface RiskSettings {
  auto_release_max_value: number; // R$ — acima disso, revisão (cartão)
  auto_release_max_hours: number; // horas de impressão totais
  always_review_value: number; // R$ — acima disso, sempre revisão (qualquer meio)
  always_review_hours: number;
  new_account_days: number;
  review_score_threshold: number; // pontuação >= isto vai para revisão
  reject_score_threshold: number; // pontuação >= isto é recusado automaticamente
}

export const DEFAULT_RISK: RiskSettings = {
  auto_release_max_value: 300,
  auto_release_max_hours: 24,
  always_review_value: 1500,
  always_review_hours: 72,
  new_account_days: 7,
  review_score_threshold: 40,
  reject_score_threshold: 100,
};

export interface RiskInput {
  order_total: number;
  total_print_hours: number;
  billing_type: "PIX" | "CREDIT_CARD" | "BOLETO" | "UNDEFINED";
  account_age_days: number;
  previous_paid_orders: number;
  previous_chargebacks: number;
  payer_name?: string | null;
  profile_name?: string | null;
  urgent: boolean;
  has_ai_model: boolean;
  has_flagged_content: boolean;
  failed_payment_attempts: number;
  address_changed_after_payment: boolean;
}

export interface RiskResult {
  score: number;
  decision: "liberado" | "em_revisao" | "recusado";
  reasons: string[];
}

const norm = (s?: string | null) =>
  (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

export function namesMatch(a?: string | null, b?: string | null): boolean {
  const x = norm(a).split(" ").filter(Boolean);
  const y = norm(b).split(" ").filter(Boolean);
  if (!x.length || !y.length) return true; // sem dado não penaliza
  return x[0] === y[0] || x.some((t) => t.length > 2 && y.includes(t));
}

export function scoreRisk(i: RiskInput, s: RiskSettings): RiskResult {
  const reasons: string[] = [];
  let score = 0;
  let forceReview = false;

  if (i.previous_chargebacks > 0) {
    score += 100;
    reasons.push("Cliente com contestação anterior");
  }
  if (i.has_flagged_content) {
    forceReview = true;
    reasons.push("Item sinalizado na triagem de conteúdo");
  }
  if (i.has_ai_model) {
    forceReview = true;
    reasons.push("Modelo gerado por IA (revisão obrigatória)");
  }
  if (i.order_total >= s.always_review_value) {
    forceReview = true;
    reasons.push(`Pedido acima de R$ ${s.always_review_value}`);
  }
  if (i.total_print_hours >= s.always_review_hours) {
    forceReview = true;
    reasons.push(`Impressão acima de ${s.always_review_hours} h`);
  }
  const card = i.billing_type === "CREDIT_CARD";
  if (card && i.previous_paid_orders === 0 && i.order_total > s.auto_release_max_value) {
    score += 30;
    reasons.push("Primeiro pedido no cartão acima do limite");
  }
  if (card && !namesMatch(i.payer_name, i.profile_name)) {
    score += 25;
    reasons.push("Nome do pagador diferente do cadastro");
  }
  if (i.failed_payment_attempts >= 2) {
    score += 20 + 5 * Math.min(i.failed_payment_attempts - 2, 4);
    reasons.push(`${i.failed_payment_attempts} tentativas de pagamento recusadas`);
  }
  if (i.address_changed_after_payment) {
    score += 30;
    reasons.push("Endereço alterado depois do pagamento");
  }
  if (i.account_age_days < s.new_account_days && i.urgent && i.order_total > s.auto_release_max_value) {
    score += 25;
    reasons.push("Conta nova com urgência e valor alto");
  }
  if (i.total_print_hours > s.auto_release_max_hours) {
    score += 15;
    reasons.push(`Mais de ${s.auto_release_max_hours} h de impressão`);
  }
  if (i.billing_type === "PIX" && i.previous_chargebacks === 0) score = Math.max(0, score - 15);

  let decision: RiskResult["decision"] = "liberado";
  if (score >= s.reject_score_threshold) decision = "recusado";
  else if (forceReview || score >= s.review_score_threshold) decision = "em_revisao";
  return { score, decision, reasons };
}

/** Portão 1 — triagem por palavras-chave (a IA complementa no servidor). */
export const DEFAULT_BLOCKLIST = [
  "arma", "pistola", "revolver", "revólver", "fuzil", "rifle", "glock", "ar-15", "ar15", "ak-47", "ak47",
  "carregador de arma", "silenciador", "supressor", "receiver", "lower receiver", "gatilho", "cano de arma",
  "munição", "municao", "ghost gun", "fgc-9", "fgc9", "liberator", "soco inglês", "soco ingles",
  "chave mestra", "bumping", "gazua", "lacre", "medidor de energia", "hidrômetro", "hidrometro",
  "distintivo policial", "logo nike", "logo adidas", "pokemon", "pokémon", "disney", "marvel",
];

export function keywordScreen(text: string, list: string[] = DEFAULT_BLOCKLIST): string[] {
  const t = norm(text);
  return list.filter((k) => {
    const kk = norm(k);
    return new RegExp(`(^|[^a-z0-9])${kk.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(t);
  });
}
