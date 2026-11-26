import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { call, signedUrl } from "@/lib/api";
import { brl, dateBR } from "@/lib/format";
import { Alert, Button, Card, Empty, PageTitle, StatusBadge } from "@/components/ui";

/** Fila dos portões 1, 2 e 4: itens retidos antes do pagamento e pedidos pagos retidos por risco. */
export default function Review() {
  const [rows, setRows] = useState<any[]>([]);
  const [note, setNote] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from("risk_reviews")
      .select("*, quote:quotes(id, kind, total, options, model:models(file_name, file_path)), order:orders(id, number, total, billing_type, risk, status)")
      .eq("decision", "pendente").order("created_at");
    setRows(data ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);

  const act = async (r: any, ok: boolean) => {
    setErr(null);
    try {
      if (r.quote_id) await call("admin-action", { action: ok ? "approve_quote" : "reject_quote", quote_id: r.quote_id, note: note[r.id] });
      else await call("admin-action", { action: ok ? "approve_order" : "reject_order", order_id: r.order_id, note: note[r.id] });
      load();
    } catch (e) { setErr((e as Error).message); }
  };
  const download = async (path: string) => window.open(await signedUrl("models", path, 600), "_blank");

  return (
    <div>
      <PageTitle title="Revisão" subtitle="Aprovar libera o item para pagamento ou o pedido para a fila. Recusar um pedido pago estorna o valor." />
      {err && <Alert tone="red">{err}</Alert>}
      {rows.length === 0 ? <Empty>Nada pendente.</Empty> : (
        <div className="space-y-3">
          {rows.map((r) => (
            <Card key={r.id} className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-ink-900 px-2 py-0.5 text-xs text-white">Portão {r.gate}</span>
                {r.order ? <span className="font-medium">Pedido #{r.order.number} · {brl(r.order.total)} · {r.order.billing_type}</span>
                  : <span className="font-medium">Orçamento {r.quote?.kind} · {brl(r.quote?.total)}</span>}
                {r.order && <StatusBadge status={r.order.status} />}
                {r.score != null && <span className="text-sm text-ink-500">pontuação {r.score}</span>}
                <span className="ml-auto text-xs text-ink-500">{dateBR(r.created_at, true)}</span>
              </div>
              <ul className="list-disc pl-5 text-sm">{(r.reasons ?? []).map((x: string) => <li key={x}>{x}</li>)}</ul>
              {r.quote?.model && <button className="text-sm text-brand-700" onClick={() => download(r.quote.model.file_path)}>Baixar arquivo: {r.quote.model.file_name}</button>}
              {r.quote?.options?.name_params && <div className="text-sm">Texto: <b>{r.quote.options.name_params.text}</b></div>}
              <div className="flex flex-wrap gap-2">
                <input className="input max-w-md" placeholder="Nota para o cliente (obrigatória ao recusar)" value={note[r.id] ?? ""} onChange={(e) => setNote({ ...note, [r.id]: e.target.value })} />
                <Button onClick={() => act(r, true)}>Aprovar</Button>
                <Button variant="danger" disabled={!note[r.id]} onClick={() => act(r, false)}>{r.order ? "Recusar e estornar" : "Recusar"}</Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
