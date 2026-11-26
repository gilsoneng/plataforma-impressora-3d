import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { call, galleryUrl } from "@/lib/api";
import { brl } from "@/lib/format";
import { useStore } from "@/hooks/useStore";
import { useAuth } from "@/hooks/useAuth";
import { defaultOpts, type Opts } from "@/lib/estimate";
import OptionsPanel from "@/components/OptionsPanel";
import QuoteView from "@/components/QuoteView";
import { Alert, Button, Card, Spinner } from "@/components/ui";

export default function GalleryItem() {
  const { slug } = useParams();
  const store = useStore();
  const { user } = useAuth();
  const [item, setItem] = useState<any>(null);
  const [variant, setVariant] = useState<any>(null);
  const [opts, setOpts] = useState<Opts>(defaultOpts());
  const [img, setImg] = useState(0);
  const [quoteId, setQuoteId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState(false);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from("catalog_items").select("*, license:licenses(name, requires_attribution), variants:catalog_variants(*)").eq("slug", slug).maybeSingle();
      setItem(data ?? false);
      const vs = ((data?.variants ?? []) as any[]).filter((v) => v.active).sort((a, b) => a.sort - b.sort);
      if (vs[0]) pick(vs[0]);
    })();
  }, [slug]);

  const pick = (v: any) => {
    setVariant(v);
    setQuoteId(null);
    setOpts((o) => ({ ...o, material: v.material_code, quality: v.quality, infill_pct: v.infill_pct, color_ids: [] }));
  };

  const buy = async () => {
    setBusy(true); setErr(null);
    try {
      const q = await call<{ id: string }>("quote-create", { kind: "catalogo", catalog_variant_id: variant.id, options: opts });
      setQuoteId(q.id);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };

  if (item === null) return <div className="container-page"><Spinner label="Carregando…" /></div>;
  if (item === false) return <div className="container-page text-ink-500">Item não encontrado.</div>;
  const variants = (item.variants as any[]).filter((v) => v.active).sort((a, b) => a.sort - b.sort);

  return (
    <div className="container-page grid gap-8 lg:grid-cols-2">
      <div className="space-y-3">
        <div className="aspect-square overflow-hidden rounded-2xl bg-ink-100">{item.images[img] && <img src={galleryUrl(item.images[img])} alt={item.title} className="h-full w-full object-cover" />}</div>
        <div className="flex gap-2">{item.images.map((p: string, i: number) => (
          <button key={p} onClick={() => setImg(i)} className={`h-16 w-16 overflow-hidden rounded-lg border ${i === img ? "border-brand-600" : "border-ink-300"}`}><img src={galleryUrl(p)} alt="" className="h-full w-full object-cover" /></button>
        ))}</div>
        <div className="rounded-xl bg-ink-100/60 p-3 text-sm text-ink-700">
          {item.source === "proprio" ? "Modelo próprio." : <>Modelo de <b>{item.author_name ?? "autor desconhecido"}</b>, licença <b>{item.license?.name ?? item.license_code}</b>. {item.source_url && <a className="text-brand-700" href={item.source_url} target="_blank" rel="noreferrer">Ver original</a>}</>}
          <button className="ml-2 text-xs text-ink-500 underline" onClick={() => setReport(true)}>Denunciar uso indevido</button>
        </div>
        {report && <ReportForm itemId={item.id} onDone={() => setReport(false)} />}
      </div>
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">{item.title}</h1>
        {item.description && <p className="whitespace-pre-line text-ink-700">{item.description}</p>}
        <div className="flex flex-wrap gap-2">
          {variants.map((v) => (
            <button key={v.id} onClick={() => pick(v)} className={`rounded-xl border px-3 py-2 text-left text-sm ${variant?.id === v.id ? "border-brand-600 ring-2 ring-brand-100" : "border-ink-300"}`}>
              <div className="font-medium">{v.label}</div>
              <div className="text-ink-500">{v.price ? brl(v.price) : "—"}</div>
            </button>
          ))}
        </div>
        {variant && (
          <Card>
            <OptionsPanel opts={opts} onChange={(o) => { setOpts(o); setQuoteId(null); }} materials={store.materials} colors={store.colors} maxColors={variant.colors_count}
              fixedMaterial fixedColorCount={variant.colors_count} hideScale hideQuality />
          </Card>
        )}
        {err && <Alert tone="red">{err}</Alert>}
        {variant && !quoteId && (user
          ? <Button className="w-full" onClick={buy} loading={busy} disabled={opts.color_ids.length !== variant.colors_count}>Ver preço com essas opções</Button>
          : <Link to={`/entrar?voltar=/galeria/${slug}`} className="block rounded-lg bg-brand-600 px-4 py-2 text-center text-sm font-medium text-white">Entre para comprar</Link>)}
        {quoteId && <QuoteView quoteId={quoteId} />}
      </div>
    </div>
  );
}

function ReportForm({ itemId, onDone }: { itemId: string; onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [reason, setReason] = useState("");
  const [sent, setSent] = useState(false);
  const send = async () => {
    await supabase.from("content_reports").insert({ catalog_item_id: itemId, reporter_email: email, reason });
    setSent(true);
    setTimeout(onDone, 2000);
  };
  return sent ? <Alert tone="green">Recebemos a denúncia. O item será analisado.</Alert> : (
    <Card className="space-y-2">
      <input className="input" type="email" placeholder="Seu e-mail" value={email} onChange={(e) => setEmail(e.target.value)} />
      <textarea className="input" rows={3} placeholder="Explique: você é o autor? Qual o problema?" value={reason} onChange={(e) => setReason(e.target.value)} />
      <Button onClick={send} disabled={!email.includes("@") || reason.length < 10}>Enviar denúncia</Button>
    </Card>
  );
}
