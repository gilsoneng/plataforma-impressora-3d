import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Copy } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { signedUrl } from "@/lib/api";
import { brl, dateBR, STATUS_LABEL } from "@/lib/format";
import { Alert, Button, Card, PageTitle, Spinner, StatusBadge } from "@/components/ui";

export default function OrderDetail() {
  const { id } = useParams();
  const [o, setO] = useState<any>(null);
  const [events, setEvents] = useState<any[]>([]);
  const [media, setMedia] = useState<{ kind: string; url: string }[]>([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const load = async () => {
      const [a, e, m] = await Promise.all([
        supabase.from("orders").select("*, items:order_items(*)").eq("id", id).maybeSingle(),
        supabase.from("job_events").select("*").eq("order_id", id).is("print_job_id", null).order("created_at"),
        supabase.from("media").select("*").eq("order_id", id),
      ]);
      setO(a.data ?? false);
      setEvents(e.data ?? []);
      setMedia(await Promise.all((m.data ?? []).map(async (x: any) => ({ kind: x.kind, url: await signedUrl("media", x.path) }))));
      if (a.data?.status === "aguardando_pagamento") t = setTimeout(load, 8000);
    };
    load();
    return () => clearTimeout(t);
  }, [id]);

  if (o === null) return <div className="container-page"><Spinner /></div>;
  if (o === false) return <div className="container-page text-ink-500">Pedido não encontrado.</div>;

  return (
    <div className="container-page grid gap-6 lg:grid-cols-[1.3fr_1fr]">
      <div className="space-y-4">
        <PageTitle title={`Pedido #${o.number}`} subtitle={`Feito em ${dateBR(o.created_at, true)}`} action={<StatusBadge status={o.status} />} />
        {o.status === "aguardando_pagamento" && (
          <Card className="space-y-3">
            <div className="font-medium">Pague para iniciar a produção</div>
            {o.pix_qr_base64 && <img src={`data:image/png;base64,${o.pix_qr_base64}`} alt="QR Code Pix" className="h-48 w-48" />}
            {o.pix_payload && o.pix_payload !== "PAGAMENTO-SIMULADO" && (
              <Button variant="secondary" onClick={() => { navigator.clipboard.writeText(o.pix_payload); setCopied(true); }}><Copy className="h-4 w-4" />{copied ? "Copiado" : "Copiar Pix copia e cola"}</Button>
            )}
            {o.invoice_url && <a href={o.invoice_url} target="_blank" rel="noreferrer" className="block rounded-lg bg-brand-600 px-4 py-2 text-center text-sm font-medium text-white">Abrir página de pagamento</a>}
            {o.pix_payload === "PAGAMENTO-SIMULADO" && <Alert tone="blue">Modo de teste: a equipe simula o pagamento pelo painel.</Alert>}
            <p className="text-xs text-ink-500">A confirmação chega sozinha; esta página atualiza.</p>
          </Card>
        )}
        <Card className="divide-y divide-ink-100 p-0">
          {(o.items ?? []).map((i: any) => (
            <div key={i.id} className="flex justify-between gap-3 p-4 text-sm"><span>{i.description} × {i.quantity}</span><b>{brl(i.total)}</b></div>
          ))}
          <div className="space-y-1 p-4 text-sm">
            <div className="flex justify-between"><span>Frete {o.shipping_service?.name ? `(${o.shipping_service.company} ${o.shipping_service.name})` : ""}</span><span>{brl(o.shipping_cost)}</span></div>
            {Number(o.discount) > 0 && <div className="flex justify-between"><span>Desconto</span><span>−{brl(o.discount)}</span></div>}
            <div className="flex justify-between text-base font-semibold"><span>Total</span><span>{brl(o.total)}</span></div>
          </div>
        </Card>
        {media.length > 0 && (
          <Card>
            <div className="mb-3 font-medium">Fotos e vídeo da sua peça</div>
            <div className="grid grid-cols-2 gap-3">
              {media.map((m, i) => m.kind === "foto" || m.kind === "qualidade"
                ? <img key={i} src={m.url} alt="" className="rounded-lg" />
                : <video key={i} src={m.url} controls className="rounded-lg" />)}
            </div>
          </Card>
        )}
      </div>
      <div className="space-y-4 lg:pt-16">
        {o.tracking_code && <Card><div className="text-sm text-ink-500">Rastreio</div><div className="font-mono text-lg">{o.tracking_code}</div></Card>}
        <Card>
          <div className="mb-3 font-medium">Linha do tempo</div>
          <ol className="space-y-3 border-l border-ink-300 pl-4">
            {events.map((e) => (
              <li key={e.id} className="relative text-sm">
                <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-brand-600" />
                <div className="font-medium">{STATUS_LABEL[e.to_status] ?? e.to_status}</div>
                <div className="text-xs text-ink-500">{dateBR(e.created_at, true)}</div>
              </li>
            ))}
          </ol>
        </Card>
        {o.address && <Card className="text-sm"><div className="mb-1 font-medium">Entrega</div>{o.address.recipient}<br />{o.address.street}, {o.address.number} {o.address.complement}<br />{o.address.district} — {o.address.city}/{o.address.state} · {o.address.postal_code}</Card>}
      </div>
    </div>
  );
}
