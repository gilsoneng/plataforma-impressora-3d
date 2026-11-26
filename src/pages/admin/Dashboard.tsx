import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { brl, num } from "@/lib/format";
import { Card, PageTitle, Spinner, StatusBadge } from "@/components/ui";

/** "Hoje": fila, revisões, carretéis no fim e os três números que dizem se o markup está sendo entregue. */
export default function Dashboard() {
  const [d, setD] = useState<any>(null);
  useEffect(() => {
    (async () => {
      const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
      const [rev, jobs, spools, printers, items, done, late] = await Promise.all([
        supabase.from("risk_reviews").select("id", { count: "exact", head: true }).eq("decision", "pendente"),
        supabase.from("print_jobs").select("printer_id, status, hours_planned").in("status", ["na_fila", "imprimindo"]),
        supabase.from("spools").select("grams_left, color:colors(name, material_code)").eq("active", true).lt("grams_left", 150),
        supabase.from("printers").select("id, name, status"),
        supabase.from("order_items").select("total, quantity, order:orders!inner(paid_at, status), quote:quotes(breakdown)").gte("order.paid_at", since),
        supabase.from("print_jobs").select("status, hours_planned, hours_real").in("status", ["pronto", "falhou"]).gte("finished_at", since),
        supabase.from("orders").select("id, number, status, created_at").in("status", ["na_fila", "imprimindo", "pos_processo", "qualidade"]).lt("paid_at", new Date(Date.now() - 5 * 86_400_000).toISOString()),
      ]);
      let revenue = 0, cost = 0;
      for (const it of (items.data ?? []) as any[]) {
        if (["cancelado", "recusado", "reembolsado"].includes(it.order?.status)) continue;
        revenue += Number(it.total);
        cost += Number(it.quote?.breakdown?.unit_gross_cost ?? 0) * Number(it.quantity);
      }
      const dj = (done.data ?? []) as any[];
      const failed = dj.filter((j) => j.status === "falhou").length;
      const withReal = dj.filter((j) => j.status === "pronto" && j.hours_real && j.hours_planned);
      const dev = withReal.length ? withReal.reduce((a, j) => a + (j.hours_real - j.hours_planned) / j.hours_planned, 0) / withReal.length : null;
      const queue = new Map<string, number>();
      for (const j of (jobs.data ?? []) as any[]) queue.set(j.printer_id ?? "sem", (queue.get(j.printer_id ?? "sem") ?? 0) + Number(j.hours_planned ?? 0));
      setD({ reviews: rev.count ?? 0, queue, printers: printers.data ?? [], spools: spools.data ?? [], late: late.data ?? [],
        margin: revenue ? (revenue - cost) / revenue : null, revenue, failRate: dj.length ? failed / dj.length : null, dev });
    })();
  }, []);
  if (!d) return <Spinner label="Carregando…" />;
  const pct = (x: number | null) => (x == null ? "—" : `${num(x * 100, 1)}%`);
  return (
    <div className="space-y-6">
      <PageTitle title="Hoje" />
      <div className="grid gap-4 sm:grid-cols-3">
        <Card><div className="text-sm text-ink-500">Margem real, 30 dias</div><div className="text-3xl font-semibold">{pct(d.margin)}</div><div className="text-xs text-ink-500">sobre {brl(d.revenue)} em peças · meta com ×2,30 ≈ 56%</div></Card>
        <Card><div className="text-sm text-ink-500">Taxa de falha de impressão</div><div className="text-3xl font-semibold">{pct(d.failRate)}</div></Card>
        <Card><div className="text-sm text-ink-500">Desvio tempo real × previsto</div><div className="text-3xl font-semibold">{d.dev == null ? "—" : `${d.dev > 0 ? "+" : ""}${pct(d.dev)}`}</div><div className="text-xs text-ink-500">ajuste a "correção de tempo" da impressora</div></Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card><div className="mb-2 font-medium">Revisões pendentes</div><Link to="/admin/revisao" className="text-3xl font-semibold text-brand-700">{d.reviews}</Link></Card>
        <Card>
          <div className="mb-2 font-medium">Fila por impressora</div>
          {d.printers.map((p: any) => <div key={p.id} className="flex justify-between text-sm"><span>{p.name} <StatusBadge status={p.status === "ativa" ? "pronto" : "cancelado"} /></span><span>{num(d.queue.get(p.id) ?? 0, 1)} h</span></div>)}
        </Card>
        <Card>
          <div className="mb-2 font-medium">Carretéis no fim (&lt; 150 g)</div>
          {d.spools.length === 0 ? <div className="text-sm text-ink-500">Nenhum.</div> : d.spools.map((s: any, i: number) => <div key={i} className="text-sm">{s.color?.material_code} {s.color?.name}: {num(s.grams_left)} g</div>)}
        </Card>
      </div>
      {d.late.length > 0 && (
        <Card><div className="mb-2 font-medium text-red-700">Pedidos pagos há mais de 5 dias ainda em produção</div>
          {d.late.map((o: any) => <div key={o.id} className="text-sm">#{o.number} <StatusBadge status={o.status} /></div>)}</Card>
      )}
    </div>
  );
}
