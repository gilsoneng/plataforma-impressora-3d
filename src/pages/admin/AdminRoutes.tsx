import { NavLink, Route, Routes } from "react-router-dom";
import { LayoutDashboard, ClipboardCheck, Package, Printer, Database, BadgeDollarSign, Images, PenTool, Sparkles, Settings } from "lucide-react";
import Dashboard from "./Dashboard";
import OrdersAdmin from "./OrdersAdmin";
import Review from "./Review";
import Production from "./Production";
import Registry from "./Registry";
import Pricing from "./Pricing";
import GalleryAdmin from "./GalleryAdmin";
import ModelingAdmin from "./ModelingAdmin";
import AiAdmin from "./AiAdmin";
import SettingsPage from "./SettingsPage";

const NAV = [
  ["", "Hoje", LayoutDashboard], ["pedidos", "Pedidos", Package], ["revisao", "Revisão", ClipboardCheck], ["producao", "Produção", Printer],
  ["cadastros", "Impressoras e materiais", Database], ["precificacao", "Precificação", BadgeDollarSign], ["galeria", "Galeria", Images],
  ["modelagem", "Modelagem", PenTool], ["ia", "IA e créditos", Sparkles], ["configuracoes", "Configurações", Settings],
] as const;

export default function AdminRoutes() {
  return (
    <div className="container-page grid gap-6 lg:grid-cols-[220px_1fr]">
      <aside className="flex gap-1 overflow-x-auto lg:flex-col">
        {NAV.map(([to, label, I]) => (
          <NavLink key={to} end={to === ""} to={`/admin/${to}`} className={({ isActive }) => `flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm ${isActive ? "bg-ink-900 text-white" : "text-ink-700 hover:bg-ink-100"}`}>
            <I className="h-4 w-4" />{label}
          </NavLink>
        ))}
      </aside>
      <section className="min-w-0">
        <Routes>
          <Route index element={<Dashboard />} />
          <Route path="pedidos" element={<OrdersAdmin />} />
          <Route path="revisao" element={<Review />} />
          <Route path="producao" element={<Production />} />
          <Route path="cadastros" element={<Registry />} />
          <Route path="precificacao" element={<Pricing />} />
          <Route path="galeria" element={<GalleryAdmin />} />
          <Route path="modelagem" element={<ModelingAdmin />} />
          <Route path="ia" element={<AiAdmin />} />
          <Route path="configuracoes" element={<SettingsPage />} />
        </Routes>
      </section>
    </div>
  );
}
