// Assistente: (1) recomenda material/qualidade pelo uso da peça; (2) transforma descrição em briefing de modelagem.
import { serve, json, HttpError } from "../_shared/cors.ts";
import { requireUser } from "../_shared/supa.ts";
import { chatJson } from "../_shared/ai.ts";

serve(async (req) => {
  await requireUser(req);
  const { mode, text } = await req.json();
  const input = String(text ?? "").trim().slice(0, 3000);
  if (input.length < 5) throw new HttpError(400, "Escreva um pouco mais.");

  if (mode === "material") {
    const r = await chatJson<{ material: string; quality: string; infill_pct: number; reason: string }>(
      `Você orienta clientes de uma loja de impressão 3D FDM. Materiais disponíveis: PLA (rígido, uso interno, até ~55 °C), PLA_SILK (decorativo),
PETG (resistente a impacto, umidade e sol), ABS (resiste a ~90 °C, mais caro). Qualidades: rapida, padrao, fina. Responda JSON
{"material": código, "quality": código, "infill_pct": número entre 10 e 100, "reason": explicação curta em pt-BR}.`, input);
    return json(r ?? { material: "PLA", quality: "padrao", infill_pct: 15, reason: "Assistente indisponível: PLA padrão atende a maioria das peças decorativas." });
  }

  if (mode === "briefing") {
    const r = await chatJson<{ resumo: string; funcao: string; medidas: string; encaixes: string; material_sugerido: string; perguntas: string[] }>(
      `Você transforma pedidos de modelagem 3D em briefing estruturado para o projetista. Responda JSON em pt-BR:
{"resumo": 1 frase, "funcao": para que serve a peça, "medidas": medidas citadas ou "a definir", "encaixes": encaixes/tolerâncias ou "nenhum",
"material_sugerido": PLA/PETG/ABS, "perguntas": até 4 perguntas que faltam para orçar}.`, input);
    return json(r ?? { resumo: input.slice(0, 140), funcao: "a definir", medidas: "a definir", encaixes: "a definir", material_sugerido: "PLA", perguntas: [] });
  }
  throw new HttpError(400, "Modo inválido.");
});
