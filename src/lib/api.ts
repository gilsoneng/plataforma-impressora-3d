import { supabase } from "@/integrations/supabase/client";

/** Chama uma função de servidor e devolve o JSON, com a mensagem de erro em português. */
export async function call<T = any>(fn: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(fn, { body });
  if (error) {
    let msg = error.message;
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      try {
        const j = await ctx.json();
        if (j?.error) msg = j.error;
      } catch { /* resposta sem JSON */ }
    }
    throw new Error(msg);
  }
  return data as T;
}

export const signedUrl = async (bucket: string, path: string, seconds = 3600) => {
  if (/^https?:\/\//.test(path)) return path;
  const { data } = await supabase.storage.from(bucket).createSignedUrl(path, seconds);
  return data?.signedUrl ?? "";
};

export const galleryUrl = (path: string) =>
  /^https?:\/\//.test(path) ? path : supabase.storage.from("gallery").getPublicUrl(path).data.publicUrl;
