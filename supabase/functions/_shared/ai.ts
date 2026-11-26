// IA de texto via gateway do Lovable (LOVABLE_API_KEY é criada pelo Lovable no projeto).
// Sem chave, as funções devolvem null e o fluxo segue sem IA.
export async function chat(messages: { role: "system" | "user"; content: string }[], opts: { json?: boolean; model?: string } = {}): Promise<string | null> {
  const key = Deno.env.get("LOVABLE_API_KEY");
  if (!key) return null;
  const res = await fetch(Deno.env.get("AI_GATEWAY_URL") || "https://ai.gateway.lovable.dev/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: opts.model || Deno.env.get("AI_CHAT_MODEL") || "google/gemini-2.5-flash",
      messages,
      ...(opts.json ? { response_format: { type: "json_object" } } : {}),
    }),
  });
  if (!res.ok) {
    console.warn("IA indisponível", res.status, await res.text());
    return null;
  }
  const body = await res.json();
  return body?.choices?.[0]?.message?.content ?? null;
}

export async function chatJson<T>(system: string, user: string): Promise<T | null> {
  const out = await chat([{ role: "system", content: system }, { role: "user", content: user }], { json: true });
  if (!out) return null;
  try {
    return JSON.parse(out.replace(/^```(json)?|```$/g, "").trim()) as T;
  } catch {
    return null;
  }
}

export interface Screening { allowed: boolean; category: string; reason: string }

/** Portão 1 com IA: classifica nome de arquivo/descrição contra a política de conteúdo. */
export async function screenText(text: string): Promise<Screening | null> {
  return await chatJson<Screening>(
    `Você faz a triagem de pedidos de impressão 3D de uma loja brasileira. Política: recusar armas de fogo, suas partes,
acessórios e réplicas realistas; dispositivos para burlar fechaduras, lacres ou medidores; itens com marca registrada ou
personagem protegido; peças para uso médico. Responda só JSON: {"allowed": boolean, "category": string, "reason": string em pt-BR}.
Na dúvida, allowed=false (vai para revisão humana, não é recusa).`,
    text.slice(0, 2000),
  );
}
