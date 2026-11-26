import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { call } from "@/lib/api";
import { brl, dateBR, STATUS_LABEL } from "@/lib/format";
import { Alert, Button, Card, PageTitle, StatusBadge } from "@/components/ui";

const GROUPS = {
  "A pagar": ["aguardando_pagamento"], "Revisão": ["pago", "em_revisao"], "Produção": ["liberado", "na_fila", "imprimindo", "pos_processo", "qualidade", "reimpressao"],
  "Expedição": ["embalado"], "Enviados": ["enviado", "entregue"], "Encerrados": ["cancelado", "recusado", "reembolsado"],
} as const;

export default function OrdersAdmin() {
  const [group, setGroup] = useState<keyof typeof GROUPS>("Produção");
  const [orders, setOrders] = useState<any[]>([]);
  const [sel, setSel] = useState<any>(null);
  const [tracking, setTracking] = useState("");
  const [msg, setMsg] = useState<{ tone: "red" | "green"; t: string } | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from("orders").select("*, items:order_items(*), events:job_events(to_status, created_at, print_job_id)").in("status", GROUPS[group] as unknown as string[]).order("created_at", { ascending: false }).limit(100);
    setOrders(data ?? []);
    if (sel) setSel((data ?? []).find((o: any) => o.id === sel.id) ?? null);
  }, [group]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    setMsg(null);
    try {
      const r = await call<any>("admin-action", { action, order_id: sel.id, ...extra });
      setMsg({ tone: "green", t: r?.labelUrl ? "Etiqueta gerada." : "Feito." });
      if (r?.labelUrl) window.open(r.labelUrl, "_blank");
      load();
    } catch (e) { setMsg({ tone: "red", t: (e as Error).message }); }
  };

  return (
    <div>
      <PageTitle title="Pedidos" />
      <div className="mb-4 flex flex-wrap gap-1">{(Object.keys(GROUPS) as (keyof typeof GROUPS)[]).map((g) => <button key={g} onClick={() => { setGroup(g); setSel(null); }} className={`rounded-full px-3 py-1.5 text-sm ${group === g ? "bg-ink-900 text-white" : "bg-ink-100"}`}>{g}</button>)}</div>
      <div className="grid gap-4 xl:grid-cols-[1fr_1.1fr]">
        <Card className="divide-y divide-ink-100 p-0">
          {orders.length === 0 && <div className="p-4 text-sm text-ink-500">Nenhum pedido.</div>}
          {orders.map((o) => (
            <button key={o.id} onClick={() => setSel(o)} className={`flex w-full items-center gap-3 p-3 text-left text-sm hover:bg-ink-100/50 ${sel?.id === o.id ? "bg-brand-50" : ""}`}>
              <span className="w-16 font-medium">#{o.number}</span>
              <span className="flex-1 text-ink-500">{dateBR(o.created_at, true)} · {o.kind}</span>
              <StatusBadge status={o.status} />
              <span className="w-20 text-right">{brl(o.total)}</span>
            </button>
          ))}
        </Card>
        {sel && (
          <Card className="space-y-3">
            <div className="flex items-center justify-between"><span className="text-lg font-semibold">Pedido #{sel.number}</span><StatusBadge status={sel.status} /></div>
            {msg && <Alert tone={msg.tone}>{msg.t}</Alert>}
            <div className="text-sm">{sel.items.map((i: any) => <div key={i.id} className="flex justify-between"><span>{i.description} × {i.quantity}</span><span>{brl(i.total)}</span></div>)}</div>
            <div className="text-sm text-ink-500">Frete {brl(sel.shipping_cost)} ({sel.shipping_service?.company} {sel.shipping_service?.name}, caixa {sel.shipping_service?.package?.box}) · Total <b>{brl(sel.total)}</b> · {sel.billing_type}</div>
            {sel.address && <div className="text-sm">{sel.address.recipient} — {sel.address.street}, {sel.address.number} {sel.address.complement}, {sel.address.district}, {sel.address.city}/{sel.address.state} {sel.address.postal_code}</div>}
            {sel.risk && <div className="text-sm">Risco: {sel.risk.score} ({sel.risk.decision}) {sel.risk.reasons?.join("; ")}</div>}
            {sel.notes && <pre className="whitespace-pre-wrap rounded bg-ink-100 p-2 text-xs">{sel.notes}</pre>}
            <div className="flex flex-wrap gap-2">
              {sel.status === "aguardando_pagamento" && sel.gateway_payment_id?.startsWith("fake_") && <Button onClick={() => act("simulate_payment")}>Simular pagamento (teste)</Button>}
              {["pago", "em_revisao"].includes(sel.status) && <Button onClick={() => act("approve_order")}>Liberar para produção</Button>}
              {["pos_processo", "qualidade"].includes(sel.status) && <Button onClick={() => act("set_order_status", { status: "embalado" })}>Marcar como embalado</Button>}
              {sel.status === "embalado" && sel.shipping_service?.source === "melhorenvio" && <Button onClick={() => act("buy_label")}>Comprar etiqueta</Button>}
              {sel.label_url && <a href={sel.label_url} target="_blank" rel="noreferrer" className="rounded-lg border border-ink-300 px-3 py-2 text-sm">Imprimir etiqueta</a>}
              {sel.paid_at && !["reembolsado"].includes(sel.status) && <Button variant="danger" onClick={() => { const n = window.prompt("Motivo do reembolso total"); if (n) act("refund_order", { note: n }); }}>Reembolsar</Button>}
              {sel.status === "enviado" && <Button variant="secondary" onClick={() => act("set_order_status", { status: "entregue" })}>Marcar entregue</Button>}
            </div>
            {sel.status === "embalado" && (
              <div className="flex gap-2">
                <input className="input" placeholder="Código de rastreio" value={tracking || sel.tracking_code || ""} onChange={(e) => setTracking(e.target.value)} />
                <Button onClick={() => act("set_order_status", { status: "enviado", tracking_code: tracking || sel.tracking_code })} disabled={!(tracking || sel.tracking_code)}>Marcar enviado</Button>
              </div>
            )}
            <div>
              <div className="mb-1 text-xs font-medium uppercase text-ink-500">Linha do tempo</div>
              {(sel.events ?? []).filter((e: any) => !e.print_job_id).sort((a: any, b: any) => a.created_at.localeCompare(b.created_at)).map((e: any, i: number) => (
                <div key={i} className="text-xs">{dateBR(e.created_at, true)} — {STATUS_LABEL[e.to_status] ?? e.to_status}</div>
              ))}
            </div>
            <p className="text-xs text-ink-500">Dossiê contra contestação: aceite dos termos {dateBR(sel.terms_accepted_at, true)} (IP {sel.terms_ip ?? "—"}), itens, fotos na Produção, rastreio.</p>
          </Card>
        )}
      </div>
    </div>
  );
}
