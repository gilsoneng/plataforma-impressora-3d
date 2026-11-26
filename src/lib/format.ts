export const brl = (n: number | string | null | undefined) =>
  Number(n ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export const num = (n: number | string | null | undefined, d = 0) =>
  Number(n ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: d, minimumFractionDigits: d });

export const dateBR = (s: string | null | undefined, withTime = false) =>
  s ? new Date(s).toLocaleString("pt-BR", withTime ? { dateStyle: "short", timeStyle: "short" } : { dateStyle: "short" }) : "—";

export const hoursLabel = (h: number | string | null | undefined) => {
  const v = Number(h ?? 0);
  const hh = Math.floor(v);
  const mm = Math.round((v - hh) * 60);
  return hh ? `${hh} h${mm ? ` ${mm} min` : ""}` : `${mm} min`;
};

export const STATUS_LABEL: Record<string, string> = {
  aguardando_pagamento: "Aguardando pagamento", pago: "Pago", em_revisao: "Em revisão", liberado: "Liberado",
  na_fila: "Na fila", imprimindo: "Imprimindo", pos_processo: "Acabamento", qualidade: "Qualidade", embalado: "Embalado",
  enviado: "Enviado", entregue: "Entregue", cancelado: "Cancelado", recusado: "Recusado", reembolsado: "Reembolsado",
  reimpressao: "Reimpressão", pronto: "Pronto", falhou: "Falhou", fatiando: "Calculando", erro: "Erro", bloqueado: "Em revisão",
  revisao: "Em revisão", expirado: "Vencido", usado: "No pedido", fila: "Na fila", gerando: "Gerando",
};

export const STATUS_TONE: Record<string, "neutral" | "blue" | "green" | "amber" | "red"> = {
  aguardando_pagamento: "amber", pago: "blue", em_revisao: "amber", liberado: "blue", na_fila: "blue", imprimindo: "blue",
  pos_processo: "blue", qualidade: "blue", embalado: "blue", enviado: "green", entregue: "green", cancelado: "neutral",
  recusado: "red", reembolsado: "neutral", reimpressao: "amber", pronto: "green", falhou: "red", fatiando: "blue", erro: "red",
  bloqueado: "amber", revisao: "amber", expirado: "neutral", usado: "neutral", gerando: "blue", fila: "blue",
};
