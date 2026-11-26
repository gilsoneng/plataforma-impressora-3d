import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import { RequireAuth } from "./components/RequireAuth";
import { Spinner } from "./components/ui";
import Home from "./pages/Home";
import AuthPage from "./pages/Auth";
import Policies from "./pages/Policies";

const Upload = lazy(() => import("./pages/Upload"));
const Gallery = lazy(() => import("./pages/Gallery"));
const GalleryItem = lazy(() => import("./pages/GalleryItem"));
const Names = lazy(() => import("./pages/Names"));
const AICreate = lazy(() => import("./pages/AICreate"));
const Modeling = lazy(() => import("./pages/Modeling"));
const Cart = lazy(() => import("./pages/Cart"));
const Orders = lazy(() => import("./pages/Orders"));
const OrderDetail = lazy(() => import("./pages/OrderDetail"));
const Account = lazy(() => import("./pages/Account"));
const AdminRoutes = lazy(() => import("./pages/admin/AdminRoutes"));

export default function App() {
  return (
    <Suspense fallback={<div className="container-page py-10"><Spinner label="Carregando…" /></div>}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="entrar" element={<AuthPage />} />
          <Route path="enviar" element={<Upload />} />
          <Route path="galeria" element={<Gallery />} />
          <Route path="galeria/:slug" element={<GalleryItem />} />
          <Route path="nomes" element={<Names />} />
          <Route path="ia" element={<AICreate />} />
          <Route path="modelagem" element={<Modeling />} />
          <Route path="carrinho" element={<Cart />} />
          <Route path="pedidos" element={<RequireAuth><Orders /></RequireAuth>} />
          <Route path="pedidos/:id" element={<RequireAuth><OrderDetail /></RequireAuth>} />
          <Route path="conta" element={<RequireAuth><Account /></RequireAuth>} />
          <Route path="politicas/:slug" element={<Policies />} />
          <Route path="admin/*" element={<RequireAuth staff><AdminRoutes /></RequireAuth>} />
          <Route path="*" element={<div className="container-page py-16 text-center text-ink-500">Página não encontrada.</div>} />
        </Route>
      </Routes>
    </Suspense>
  );
}
