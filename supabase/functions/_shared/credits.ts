// Créditos de IA — tabela de ações e pacotes. Sem imports.

export interface AiAction {
  code: "previa" | "detalhada" | "detalhada_textura";
  label: string;
  provider_task: "preview" | "refine";
  api_cost_usd: number; // custo de API estimado
  credits: number; // créditos cobrados do cliente
}

/** 1 crédito = R$ 1,00. Créditos = ceil(custo API em R$ × 2,30). Câmbio de referência R$ 5,50. */
export const AI_ACTIONS: AiAction[] = [
  { code: "previa", label: "Geração rápida (prévia)", provider_task: "preview", api_cost_usd: 0.1, credits: 2 },
  { code: "detalhada", label: "Geração detalhada", provider_task: "preview", api_cost_usd: 0.4, credits: 6 },
  { code: "detalhada_textura", label: "Detalhada com textura (só prévia visual)", provider_task: "refine", api_cost_usd: 0.6, credits: 8 },
];

export interface CreditPack {
  code: string;
  credits: number;
  bonus: number;
  price: number; // R$
}

export const CREDIT_PACKS: CreditPack[] = [
  { code: "p20", credits: 20, bonus: 0, price: 20 },
  { code: "p50", credits: 50, bonus: 5, price: 50 },
  { code: "p120", credits: 120, bonus: 20, price: 120 },
];

export interface LedgerRow {
  delta: number;
}

export function balance(rows: LedgerRow[]): number {
  return rows.reduce((a, r) => a + r.delta, 0);
}

/** Metade dos créditos gastos num modelo volta como desconto (R$) se ele for impresso em até 7 dias. */
export function aiPrintRebate(creditsSpent: number, generatedAt: Date, now: Date): number {
  const days = (now.getTime() - generatedAt.getTime()) / 86_400_000;
  return days <= 7 ? Math.floor(creditsSpent / 2) : 0;
}
