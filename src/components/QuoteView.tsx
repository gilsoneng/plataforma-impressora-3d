import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { brl, hoursLabel, num } from "@/lib/format";
import { useCart } from "@/lib/cart";
import { Alert, Badge, Button, Card, Spinner, StatusBadge } from "./ui";
import { useNavigate } from "react-router-dom";

export interface Quote { id: string; status: string; total: number | null; hours: number | null; grams_by_color: number[] | null; breakdown: any; warnings: string[]; flags: string[]; error: string | null; source: string | null; expires_at: string | null; kind: string; options: any }

/** Mostra uma cotação e acompanha o fatiamento até o preço fechar. */
export default function QuoteView({ quoteId }: { quoteId: string }) {
  const [q, setQ] = useState<Quote | null>(null);
  const { add, ids } = useCart();
  const nav = useNavigate();

  useEffect(() => {
    let alive = true;
    let t: ReturnType<typeof setTimeout>;
    const load = async () => {
      const { data } = await supabase.from("quotes").select("*").eq("id", quoteId).maybeSingle();
      if (!alive) return;
      setQ(data as Quote);
      if (!data || data.status === "fatiando") t = setTimeout(load, 2500);
    };
    load();
    return () => { alive = false; clearTimeout(t); };
  }, [quoteId]);

  if (!q || q.status === "fatiando") return <Card><Spinner label="Fatiando a peça para fechar o preço…" /></Card>;
  const b = q.breakdown ?? {};
  const grams = (q.grams_by_color ?? []).reduce((a, g) => a + Number(g), 0);
  const inCart = ids.includes(q.id);

  return (
    <Card className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-sm text-ink-500">Preço fechado {q.source === "estimativa" && <Badge tone="amber">estimativa</Badge>}</div>
          <div className="text-3xl font-semibold">{q.total != null ? brl(q.total) : "—"}</div>
          {b.production_days && <div className="text-sm text-ink-500">Produção em até {b.production_days} dia(s) úteis + frete</div>}
        </div>
        <StatusBadge status={q.status} />
      </div>
      {q.status === "erro" && <Alert tone="red">{q.error ?? "Não foi possível calcular."}</Alert>}
      {(q.status === "bloqueado" || q.status === "revisao") && (
        <Alert>Este item precisa de revisão da equipe antes do pagamento. Você recebe um e-mail quando for liberado. Motivo: {q.flags.join("; ")}</Alert>
      )}
      {q.warnings?.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm text-ink-700">{q.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
      {q.total != null && (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
          <dt className="text-ink-500">Material</dt><dd>{num(grams, 0)} g</dd>
          <dt className="text-ink-500">Tempo de impressão</dt><dd>{hoursLabel(b.real_hours ?? q.hours)} por unidade</dd>
          <dt className="text-ink-500">Unitário</dt><dd>{brl(b.unit_price)}</dd>
          {b.quantity_discount_pct > 0 && <><dt className="text-ink-500">Desconto por quantidade</dt><dd>{b.quantity_discount_pct}%</dd></>}
          {b.extras?.video > 0 && <><dt className="text-ink-500">Vídeo da impressão</dt><dd>{brl(b.extras.video)}</dd></>}
          {b.extras?.urgency > 0 && <><dt className="text-ink-500">Urgência</dt><dd>{brl(b.extras.urgency)}</dd></>}
        </dl>
      )}
      {["pronto", "bloqueado", "revisao"].includes(q.status) && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => { add(q.id); nav("/carrinho"); }} disabled={inCart}>{inCart ? "Já está no carrinho" : "Adicionar ao carrinho"}</Button>
          {!inCart && <Button variant="secondary" onClick={() => add(q.id)}>Adicionar e continuar</Button>}
        </div>
      )}
      {q.expires_at && <p className="text-xs text-ink-500">Orçamento válido até {new Date(q.expires_at).toLocaleDateString("pt-BR")}.</p>}
    </Card>
  );
}
