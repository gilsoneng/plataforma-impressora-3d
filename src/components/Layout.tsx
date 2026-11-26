import { Link, NavLink, Outlet } from "react-router-dom";
import { ShoppingCart, User, Shield, Box } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useCart } from "@/lib/cart";
import { supabaseConfigured } from "@/integrations/supabase/client";

const NAV = [
  ["/enviar", "Enviar arquivo"],
  ["/galeria", "Galeria"],
  ["/nomes", "Nomes 3D"],
  ["/ia", "Crie com IA"],
  ["/modelagem", "Modelagem"],
] as const;

export default function Layout() {
  const { user, isStaff } = useAuth();
  const { ids } = useCart();
  return (
    <div className="flex min-h-screen flex-col">
      {!supabaseConfigured && (
        <div className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">
          Backend não conectado: defina VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY (no Lovable, ative o Cloud).
        </div>
      )}
      <header className="sticky top-0 z-30 border-b border-ink-100 bg-white/90 backdrop-blur">
        <div className="container-page flex h-16 items-center gap-6">
          <Link to="/" className="flex items-center gap-2 font-semibold">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-600 text-white"><Box className="h-4 w-4" /></span>
            Imprime3D
          </Link>
          <nav className="hidden flex-1 gap-1 md:flex">
            {NAV.map(([to, label]) => (
              <NavLink key={to} to={to} className={({ isActive }) => `rounded-lg px-3 py-2 text-sm ${isActive ? "bg-ink-100 font-medium" : "text-ink-700 hover:bg-ink-100"}`}>{label}</NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            {isStaff && <Link to="/admin" className="rounded-lg p-2 text-ink-700 hover:bg-ink-100" title="Painel"><Shield className="h-5 w-5" /></Link>}
            <Link to="/carrinho" className="relative rounded-lg p-2 text-ink-700 hover:bg-ink-100" title="Carrinho">
              <ShoppingCart className="h-5 w-5" />
              {ids.length > 0 && <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-brand-600 px-1 text-[11px] font-semibold text-white">{ids.length}</span>}
            </Link>
            <Link to={user ? "/conta" : "/entrar"} className="rounded-lg p-2 text-ink-700 hover:bg-ink-100" title={user ? "Minha conta" : "Entrar"}><User className="h-5 w-5" /></Link>
          </div>
        </div>
        <nav className="container-page flex gap-1 overflow-x-auto pb-2 md:hidden">
          {NAV.map(([to, label]) => (
            <NavLink key={to} to={to} className={({ isActive }) => `whitespace-nowrap rounded-full px-3 py-1 text-sm ${isActive ? "bg-ink-900 text-white" : "bg-ink-100 text-ink-700"}`}>{label}</NavLink>
          ))}
        </nav>
      </header>
      <main className="flex-1 py-8"><Outlet /></main>
      <footer className="border-t border-ink-100 py-8 text-sm text-ink-500">
        <div className="container-page flex flex-wrap justify-between gap-4">
          <span>© {new Date().getFullYear()} Imprime3D — impressão 3D sob demanda, envio para todo o Brasil.</span>
          <div className="flex flex-wrap gap-4">
            <Link to="/politicas/termos">Termos</Link>
            <Link to="/politicas/privacidade">Privacidade</Link>
            <Link to="/politicas/trocas">Trocas e reembolso</Link>
            <Link to="/politicas/conteudo">Conteúdo proibido</Link>
            <Link to="/politicas/creditos">Créditos de IA</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
