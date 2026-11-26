import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { brl, dateBR } from "@/lib/format";
import { Card, Empty, PageTitle, Spinner, StatusBadge } from "@/components/ui";

export default function Orders() {
  const { user } = useAuth();
  const [orders, setOrders] = useState<any[] | null>(null);
  useEffect(() => {
    supabase.from("orders").select("id, number, kind, status, total, created_at").eq("user_id", user!.id).order("created_at", { ascending: false }).then(({ data }) => setOrders(data ?? []));
  }, [user]);
  return (
    <div className="container-page">
      <PageTitle title="Meus pedidos" />
      {!orders ? <Spinner /> : !orders.length ? <Empty>Você ainda não fez pedidos.</Empty> : (
        <Card className="divide-y divide-ink-100 p-0">
          {orders.map((o) => (
            <Link key={o.id} to={`/pedidos/${o.id}`} className="flex items-center gap-3 p-4 hover:bg-ink-100/50">
              <span className="w-20 font-medium">#{o.number}</span>
              <span className="flex-1 text-sm text-ink-500">{dateBR(o.created_at)} · {o.kind === "creditos" ? "Créditos de IA" : o.kind === "modelagem" ? "Modelagem" : "Impressão"}</span>
              <StatusBadge status={o.status} />
              <span className="w-24 text-right">{brl(o.total)}</span>
            </Link>
          ))}
        </Card>
      )}
    </div>
  );
}
