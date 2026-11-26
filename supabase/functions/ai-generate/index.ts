// Gera um modelo 3D a partir de texto ou foto, cobrando créditos (débito no início, estorno se falhar).
import { serve, json, HttpError } from "../_shared/cors.ts";
import { admin, requireUser, setting } from "../_shared/supa.ts";
import { AI_ACTIONS } from "../_shared/credits.ts";
import { keywordScreen } from "../_shared/risk.ts";
import { chat, screenText } from "../_shared/ai.ts";
import { meshyConfigured, startImage, startText } from "../_shared/meshy.ts";
import { signedUrl } from "../_shared/models.ts";

serve(async (req) => {
  const user = await requireUser(req);
  const b = await req.json();
  const db = admin();
  const action = AI_ACTIONS.find((a) => a.code === b.action) ?? AI_ACTIONS[0];
  const mode = b.mode === "imagem" ? "imagem" : "texto";
  const prompt = String(b.prompt ?? "").trim().slice(0, 600);
  if (mode === "texto" && prompt.length < 5) throw new HttpError(400, "Descreva a peça com mais detalhes.");
  if (mode === "imagem" && !String(b.image_path ?? "").startsWith(`${user.id}/`)) throw new HttpError(400, "Envie uma imagem.");
  if (!meshyConfigured()) throw new HttpError(503, "Criação com IA ainda não está disponível (provedor 3D não configurado).");

  // limite por hora
  const cfg = await setting<{ max_generations_per_hour: number }>("ai", { max_generations_per_hour: 6 });
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await db.from("ai_generations").select("id", { count: "exact", head: true }).eq("user_id", user.id).gte("created_at", since);
  if ((count ?? 0) >= cfg.max_generations_per_hour) throw new HttpError(429, "Limite de gerações por hora atingido. Tente mais tarde.");

  // saldo
  const { data: bal } = await db.from("credit_balances").select("balance").eq("user_id", user.id).maybeSingle();
  if ((bal?.balance ?? 0) < action.credits) throw new HttpError(402, `Saldo insuficiente: esta geração custa ${action.credits} créditos.`);

  // moderação (portão 1)
  if (mode === "texto") {
    const hits = keywordScreen(prompt);
    const ai = await screenText(prompt);
    if (hits.length || (ai && !ai.allowed)) {
      throw new HttpError(422, `Não podemos gerar esse modelo: ${ai?.reason ?? "conteúdo fora da nossa política"}.`);
    }
  }

  // prompt reescrito para peça imprimível
  const refined = mode === "texto"
    ? (await chat([
        { role: "system", content: "Reescreva o pedido do cliente como prompt em inglês para um gerador texto-para-3D, visando uma peça imprimível em FDM: objeto único, sólido, base plana, sem partes soltas ou muito finas, sem texto pequeno. Responda só o prompt, até 60 palavras." },
        { role: "user", content: prompt },
      ])) ?? prompt
    : null;

  const { data: gen, error } = await db.from("ai_generations").insert({
    user_id: user.id, mode, prompt: prompt || null, refined_prompt: refined, image_path: b.image_path ?? null,
    action: action.code, credits: action.credits, status: "fila",
  }).select().single();
  if (error) throw error;
  await db.from("credit_ledger").insert({ user_id: user.id, delta: -action.credits, reason: "geracao", ref_type: "ai_generation", ref_id: gen.id });

  try {
    const taskId = mode === "texto"
      ? await startText(refined!.trim(), "preview")
      : await startImage(await signedUrl(db, "models", b.image_path, 3600));
    await db.from("ai_generations").update({ provider_task_id: taskId, status: "gerando" }).eq("id", gen.id);
    return json({ ...gen, provider_task_id: taskId, status: "gerando" });
  } catch (e) {
    await db.from("ai_generations").update({ status: "falhou", error: (e as Error).message, finished_at: new Date().toISOString() }).eq("id", gen.id);
    await db.from("credit_ledger").insert({ user_id: user.id, delta: action.credits, reason: "estorno", ref_type: "ai_generation", ref_id: gen.id });
    throw new HttpError(502, "O provedor de IA falhou. Seus créditos foram devolvidos.");
  }
});
