import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

interface Auth { user: User | null; session: Session | null; roles: string[]; isStaff: boolean; isAdmin: boolean; loading: boolean; signOut: () => Promise<void> }
const Ctx = createContext<Auth>({ user: null, session: null, roles: [], isStaff: false, isAdmin: false, loading: true, signOut: async () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session?.user) { setRoles([]); return; }
    // adiado para não chamar o banco dentro do callback de autenticação
    const t = setTimeout(async () => {
      const { data } = await supabase.from("user_roles").select("role").eq("user_id", session.user.id);
      setRoles((data ?? []).map((r: { role: string }) => r.role));
    }, 0);
    return () => clearTimeout(t);
  }, [session?.user?.id]);

  const value: Auth = {
    user: session?.user ?? null,
    session,
    roles,
    isStaff: roles.includes("admin") || roles.includes("operador"),
    isAdmin: roles.includes("admin"),
    loading,
    signOut: async () => { await supabase.auth.signOut(); },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
