import { Navigate, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { useAuth } from "@/hooks/useAuth";
import { Spinner } from "./ui";

export function RequireAuth({ children, staff }: { children: ReactNode; staff?: boolean }) {
  const { user, loading, isStaff, roles } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="container-page"><Spinner label="Carregando…" /></div>;
  if (!user) return <Navigate to={`/entrar?voltar=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (staff && roles.length === 0) return <div className="container-page"><Spinner label="Verificando acesso…" /></div>;
  if (staff && !isStaff) return <div className="container-page py-10 text-center text-ink-500">Acesso restrito à equipe.</div>;
  return <>{children}</>;
}
