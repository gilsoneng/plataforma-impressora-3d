import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2.45.4";
import { HttpError } from "./cors.ts";

export function env(name: string, required = true): string {
  const v = Deno.env.get(name) ?? "";
  if (required && !v) throw new HttpError(500, `Configuração ausente: ${name}`);
  return v;
}

/** Cliente com service role: ignora RLS. Use só no servidor. */
export function admin(): SupabaseClient {
  return createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
}

export async function requireUser(req: Request): Promise<User> {
  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token) throw new HttpError(401, "Faça login para continuar.");
  const { data, error } = await admin().auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, "Sessão expirada. Entre novamente.");
  return data.user;
}

export async function optionalUser(req: Request): Promise<User | null> {
  try {
    return await requireUser(req);
  } catch {
    return null;
  }
}

export async function isStaff(userId: string): Promise<boolean> {
  const { data } = await admin().rpc("is_staff", { _user_id: userId });
  return data === true;
}

export async function requireStaff(req: Request): Promise<User> {
  const u = await requireUser(req);
  if (!(await isStaff(u.id))) throw new HttpError(403, "Acesso restrito à equipe.");
  return u;
}

export async function audit(actor: string | null, action: string, entity: string, entityId: string | null, data?: unknown) {
  await admin().from("audit_log").insert({ actor_id: actor, action, entity, entity_id: entityId, data: data ?? null });
}

export async function setting<T>(key: string, fallback: T): Promise<T> {
  const { data } = await admin().from("app_settings").select("value").eq("key", key).maybeSingle();
  return { ...(fallback as object), ...((data?.value as object) ?? {}) } as T;
}
