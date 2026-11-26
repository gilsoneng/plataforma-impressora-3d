import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useCart } from "@/lib/cart";
import { call } from "@/lib/api";
import { brl } from "@/lib/format";
import { Alert, Button, Card, Empty, Field, PageTitle, Spinner, StatusBadge } from "@/components/ui";

interface Ship { id: string; name: string; company: string; price: number; days: number; source: string }
const blankAddr = { recipient: "", postal_code: "", street: "", number: "", complement: "", district: "", city: "", state: "" };

export default function Cart() {
  const { user } = useAuth();
  const { ids, remove, clear } = useCart();
  const nav = useNavigate();
  const [quotes, setQuotes] = useState<any[] | null>(null);
  const [addr, setAddr] = useState(blankAddr);
  const [ships, setShips] = useState<Ship[] | null>(null);
  const [ship, setShip] = useState<string>("");
  const [profile, setProfile] = useState({ full_name: "", document: "", phone: "" });
  const [billing, setBilling] = useState("PIX");
  const [coupon, setCoupon] = useState("");
  const [terms, setTerms] = useState(false);
  const [videoConsent, setVideoConsent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const [q, p, a] = await Promise.all([
        ids.length ? supabase.from("quotes").select("*").in("id", ids) : Promise.resolve({ data: [] }),
        supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
        supabase.from("addresses").select("*").eq("user_id", user.id).order("is_default", { ascending: false }).limit(1),
      ]);
      const list = (q.data ?? []) as any[];
      // remove do carrinho o que já virou pedido ou venceu
      list.filter((x) => ["usado", "expirado", "erro"].includes(x.status)).forEach((x) => remove(x.id));
      setQuotes(list.filter((x) => !["usado", "expirado", "erro"].includes(x.status)));
      if (p.data) setProfile({ full_name: p.data.full_name ?? "", document: p.data.document ?? "", phone: p.data.phone ?? "" });
      if (a.data?.[0]) { const { id: _i, user_id: _u, label: _l, is_default: _d, created_at: _c, ...rest } = a.data[0]; setAddr({ ...blankAddr, ...rest }); }
    })();
  }, [user, ids.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  // endereço salvo: cota o frete assim que o carrinho carrega
  useEffect(() => {
    if (quotes?.length && addr.postal_code.replace(/\D/g, "").length === 8 && ships === null) lookupCep();
  }, [quotes?.length, addr.postal_code]); // eslint-disable-line react-hooks/exhaustive-deps

  const subtotal = useMemo(() => (quotes ?? []).reduce((a, q) => a + Number(q.total ?? 0), 0), [quotes]);
  const chosen = ships?.find((s) => s.id === ship);
  const hasVideo = (quotes ?? []).some((q) => q.options?.video);
  const blocked = (quotes ?? []).some((q) => q.status !== "pronto");

  const lookupCep = async () => {
    const cep = addr.postal_code.replace(/\D/g, "");
    if (cep.length !== 8) return;
    try {
      const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
      const j = await r.json();
      if (!j.erro) setAddr((a) => ({ ...a, postal_code: cep, street: j.logradouro || a.street, district: j.bairro || a.district, city: j.localidade || a.city, state: j.uf || a.state }));
    } catch { /* preenchimento manual */ }
    setShips(null); setShip("");
    try {
      const r = await call<{ options: Ship[] }>("shipping-quote", { quote_ids: (quotes ?? []).map((q) => q.id), postal_code: cep });
      setShips(r.options);
      if (r.options[0]) setShip(r.options[0].id);
    } catch (e) { setErr((e as Error).message); }
  };

  const checkout = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await call<{ order_id: string }>("checkout-create", {
        kind: "impressao", quote_ids: (quotes ?? []).map((q) => q.id), shipping_option_id: ship, address: addr,
        billing_type: billing, coupon: coupon || undefined, accept_terms: terms, video_consent: videoConsent,
        full_name: profile.full_name, document: profile.document, phone: profile.phone, return_url: window.location.origin,
      });
      if (user) {
        const { count } = await supabase.from("addresses").select("id", { count: "exact", head: true }).eq("user_id", user.id);
        if (!count) await supabase.from("addresses").insert({ ...addr, postal_code: addr.postal_code.replace(/\D/g, ""), state: addr.state.toUpperCase(), user_id: user.id, is_default: true });
      }
      clear();
      nav(`/pedidos/${r.order_id}`);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };

  if (!user) return <div className="container-page"><PageTitle title="Carrinho" /><Link className="text-brand-700" to="/entrar?voltar=/carrinho">Entre para ver seu carrinho</Link></div>;
  if (!quotes) return <div className="container-page"><Spinner label="Carregando…" /></div>;
  if (!quotes.length) return <div className="container-page"><PageTitle title="Carrinho" /><Empty>Seu carrinho está vazio. <Link to="/enviar" className="text-brand-700">Envie um arquivo</Link> ou <Link to="/galeria" className="text-brand-700">veja a galeria</Link>.</Empty></div>;

  const A = (k: keyof typeof blankAddr) => ({ value: addr[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setAddr({ ...addr, [k]: e.target.value }) });

  return (
    <div className="container-page">
      <PageTitle title="Carrinho" />
      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <div className="space-y-4">
          <Card className="divide-y divide-ink-100 p-0">
            {quotes.map((q) => (
              <div key={q.id} className="flex items-center gap-3 p-4">
                <div className="flex-1">
                  <div className="font-medium">{q.kind === "nome" ? `Nome 3D "${q.options?.name_params?.text}"` : q.kind === "catalogo" ? "Item da galeria" : q.kind === "ia" ? "Modelo criado com IA" : "Peça enviada"}</div>
                  <div className="text-sm text-ink-500">{q.options.material} · {q.options.color_ids.length} cor(es) · {q.options.quantity} un.{q.options.video ? " · vídeo" : ""}{q.options.urgent ? " · urgente" : ""}</div>
                </div>
                <StatusBadge status={q.status} />
                <div className="w-24 text-right font-medium">{brl(q.total)}</div>
                <button className="p-1 text-ink-500 hover:text-red-600" onClick={() => remove(q.id)} title="Remover"><Trash2 className="h-4 w-4" /></button>
              </div>
            ))}
          </Card>
          {blocked && <Alert>Há item aguardando revisão da equipe. O pagamento libera quando ele for aprovado.</Alert>}
          <Card className="space-y-3">
            <div className="font-medium">Entrega</div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="CEP"><input className="input" {...A("postal_code")} onBlur={lookupCep} placeholder="00000-000" /></Field>
              <div className="col-span-2"><Field label="Destinatário"><input className="input" {...A("recipient")} /></Field></div>
              <div className="col-span-2"><Field label="Rua"><input className="input" {...A("street")} /></Field></div>
              <Field label="Número"><input className="input" {...A("number")} /></Field>
              <Field label="Complemento"><input className="input" {...A("complement")} /></Field>
              <Field label="Bairro"><input className="input" {...A("district")} /></Field>
              <Field label="Cidade"><input className="input" {...A("city")} /></Field>
              <Field label="UF"><input className="input" maxLength={2} {...A("state")} /></Field>
            </div>
            {ships && (
              <div className="space-y-2">
                {ships.map((s) => (
                  <label key={s.id} className={`flex cursor-pointer items-center justify-between rounded-xl border p-3 text-sm ${ship === s.id ? "border-brand-600" : "border-ink-300"}`}>
                    <span className="flex items-center gap-2"><input type="radio" checked={ship === s.id} onChange={() => setShip(s.id)} />{s.company} {s.name} · até {s.days} dias úteis</span>
                    <b>{brl(s.price)}</b>
                  </label>
                ))}
                {ships.some((s) => s.source === "tabela") && <p className="text-xs text-ink-500">Frete por tabela de referência.</p>}
              </div>
            )}
          </Card>
        </div>
        <div className="space-y-4">
          <Card className="space-y-3">
            <div className="font-medium">Pagamento</div>
            <Field label="Nome completo"><input className="input" value={profile.full_name} onChange={(e) => setProfile({ ...profile, full_name: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="CPF ou CNPJ"><input className="input" value={profile.document} onChange={(e) => setProfile({ ...profile, document: e.target.value })} /></Field>
              <Field label="Celular"><input className="input" value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} /></Field>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[["PIX", "Pix"], ["CREDIT_CARD", "Cartão"], ["BOLETO", "Boleto"]].map(([k, l]) => (
                <button key={k} onClick={() => setBilling(k)} className={`rounded-lg border py-2 text-sm ${billing === k ? "border-brand-600 bg-brand-50 font-medium" : "border-ink-300"}`}>{l}</button>
              ))}
            </div>
            <Field label="Cupom"><input className="input uppercase" value={coupon} onChange={(e) => setCoupon(e.target.value)} /></Field>
            <dl className="space-y-1 border-t border-ink-100 pt-3 text-sm">
              <div className="flex justify-between"><dt>Produtos</dt><dd>{brl(subtotal)}</dd></div>
              <div className="flex justify-between"><dt>Frete</dt><dd>{chosen ? brl(chosen.price) : "informe o CEP"}</dd></div>
              <div className="flex justify-between text-lg font-semibold"><dt>Total</dt><dd>{brl(subtotal + (chosen?.price ?? 0))}</dd></div>
              {coupon && <div className="text-xs text-ink-500">O desconto do cupom é aplicado na confirmação.</div>}
            </dl>
            {hasVideo && <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={videoConsent} onChange={(e) => setVideoConsent(e.target.checked)} />Autorizo usar o vídeo da minha peça na vitrine da loja (opcional).</label>}
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
              <span>Li e aceito os <Link to="/politicas/termos" className="text-brand-700">termos</Link> e a <Link to="/politicas/trocas" className="text-brand-700">política de trocas</Link>.</span></label>
            {err && <Alert tone="red">{err}</Alert>}
            <Button className="w-full" onClick={checkout} loading={busy} disabled={!terms || !chosen || blocked}>Finalizar pedido</Button>
          </Card>
        </div>
      </div>
    </div>
  );
}
