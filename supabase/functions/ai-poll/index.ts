// Consulta gerações pendentes. Chamado pela tela do cliente (só as dele) ou por tarefa agendada (todas).
import { serve, json } from "../_shared/cors.ts";
import { admin, requireUser } from "../_shared/supa.ts";
import { getTask } from "../_shared/meshy.ts";

serve(async (req) => {
  const db = admin();
  const cron = req.headers.get("x-cron-secret");
  let q = db.from("ai_generations").select("*").eq("status", "gerando").limit(25);
  if (!(cron && cron === Deno.env.get("CRON_SECRET"))) {
    const user = await requireUser(req);
    q = q.eq("user_id", user.id);
  }
  const { data } = await q;
  const out: { id: string; status: string; progress: number }[] = [];
  for (const g of (data ?? []) as any[]) {
    try {
      const t = await getTask(g.mode, g.provider_task_id);
      if (t.status === "SUCCEEDED") {
        const url = t.model_urls?.stl ?? t.model_urls?.obj;
        if (!url) throw new Error("Provedor não devolveu STL nem OBJ");
        const fmt = t.model_urls?.stl ? "stl" : "obj";
        const buf = await (await fetch(url)).arrayBuffer();
        const path = `${g.user_id}/ia/${g.id}.${fmt}`;
        const up = await db.storage.from("models").upload(path, buf, { upsert: true, contentType: "application/octet-stream" });
        if (up.error) throw up.error;
        const { data: m } = await db.from("models").insert({
          owner_id: g.user_id, source: "ia", file_path: path, file_name: `ia-${g.id.slice(0, 8)}.${fmt}`, format: fmt, size_bytes: buf.byteLength,
        }).select().single();
        await db.from("ai_generations").update({ status: "pronto", progress: 100, model_id: m.id, thumbnail_url: t.thumbnail_url ?? null, preview_url: t.model_urls?.glb ?? null, finished_at: new Date().toISOString() }).eq("id", g.id);
        out.push({ id: g.id, status: "pronto", progress: 100 });
      } else if (["FAILED", "CANCELED", "EXPIRED"].includes(t.status)) {
        await db.from("ai_generations").update({ status: "falhou", error: t.task_error?.message ?? t.status, finished_at: new Date().toISOString() }).eq("id", g.id);
        await db.from("credit_ledger").insert({ user_id: g.user_id, delta: g.credits, reason: "estorno", ref_type: "ai_generation", ref_id: g.id });
        out.push({ id: g.id, status: "falhou", progress: t.progress });
      } else {
        await db.from("ai_generations").update({ progress: t.progress ?? 0 }).eq("id", g.id);
        out.push({ id: g.id, status: "gerando", progress: t.progress ?? 0 });
      }
    } catch (e) {
      console.error("ai-poll", g.id, e);
    }
  }
  return json({ updated: out });
});
