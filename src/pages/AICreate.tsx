import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Sparkles, ImagePlus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { call } from "@/lib/api";
import { AI_ACTIONS, CREDIT_PACKS } from "@shared/credits.ts";
import { brl, dateBR } from "@/lib/format";
import { Alert, Button, Card, Empty, PageTitle, StatusBadge } from "@/components/ui";

export default function AICreate() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [balance, setBalance] = useState(0);
  const [gens, setGens] = useState<any[]>([]);
  const [mode, setMode] = useState<"texto" | "imagem">("texto");
  const [prompt, setPrompt] = useState("");
  const [image, setImage] = useState<File | null>(null);
  const [action, setAction] = useState(AI_ACTIONS[1].code);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!user) return;
    const [b, g] = await Promise.all([
      supabase.from("credit_balances").select("balance").eq("user_id", user.id).maybeSingle(),
      supabase.from("ai_generations").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(20),
    ]);
    setBalance(b.data?.balance ?? 0);
    setGens(g.data ?? []);
  }, [user]);

  useEffect(() => { refresh(); }, [refresh]);
  // acompanha gerações em andamento
  useEffect(() => {
    if (!gens.some((g) => g.status === "gerando")) return;
    const t = setInterval(async () => { await call("ai-poll", {}).catch(() => null); refresh(); }, 6000);
    return () => clearInterval(t);
  }, [gens, refresh]);

  const generate = async () => {
    if (!user) return;
    setBusy(true); setErr(null);
    try {
      let image_path: string | undefined;
      if (mode === "imagem" && image) {
        image_path = `${user.id}/referencias/${crypto.randomUUID()}.${image.name.split(".").pop()}`;
        const up = await supabase.storage.from("models").upload(image_path, image, { contentType: image.type });
        if (up.error) throw up.error;
      }
      await call("ai-generate", { mode, prompt, image_path, action });
      setPrompt(""); setImage(null);
      await refresh();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };

  const buy = async (pack: string) => {
    try {
      const r = await call<{ order_id: string }>("checkout-create", { kind: "creditos", pack, billing_type: "UNDEFINED", accept_terms: true, return_url: window.location.origin });
      nav(`/pedidos/${r.order_id}`);
    } catch (e) {
      setErr(`${(e as Error).message} — complete nome e CPF/CNPJ em Minha conta.`);
    }
  };

  const cost = AI_ACTIONS.find((a) => a.code === action)!.credits;
  if (!user) return (
    <div className="container-page">
      <PageTitle title="Crie com IA" subtitle="Descreva a peça ou envie uma foto e receba um modelo 3D pronto para imprimir." />
      <Link to="/entrar?voltar=/ia" className="rounded-lg bg-brand-600 px-5 py-3 font-medium text-white">Entre para começar</Link>
    </div>
  );

  return (
    <div className="container-page">
      <PageTitle title="Crie com IA" subtitle="Cada geração consome créditos. Se falhar, os créditos voltam." action={<div className="rounded-xl bg-brand-50 px-4 py-2 text-brand-700">Saldo: <b>{balance}</b> créditos</div>} />
      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <div className="space-y-4">
          <Card className="space-y-3">
            <div className="flex gap-2">
              <Button variant={mode === "texto" ? "primary" : "secondary"} onClick={() => setMode("texto")}><Sparkles className="h-4 w-4" />Texto</Button>
              <Button variant={mode === "imagem" ? "primary" : "secondary"} onClick={() => setMode("imagem")}><ImagePlus className="h-4 w-4" />Foto ou desenho</Button>
            </div>
            {mode === "texto"
              ? <textarea className="input" rows={4} placeholder="Ex.: um dinossauro fofo segurando uma placa, estilo cartoon, para enfeite de mesa" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
              : <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setImage(e.target.files?.[0] ?? null)} />}
            <select className="input" value={action} onChange={(e) => setAction(e.target.value as typeof action)}>
              {AI_ACTIONS.map((a) => <option key={a.code} value={a.code}>{a.label} — {a.credits} créditos</option>)}
            </select>
            {err && <Alert tone="red">{err}</Alert>}
            <Button className="w-full" onClick={generate} loading={busy} disabled={balance < cost || (mode === "texto" ? prompt.trim().length < 5 : !image)}>
              Gerar ({cost} créditos)
            </Button>
            <p className="text-xs text-ink-500">Todo modelo gerado por IA passa por revisão humana antes de imprimir. <Link className="text-brand-700" to="/politicas/creditos">Regras dos créditos</Link>.</p>
          </Card>
          <Card>
            <div className="mb-3 font-medium">Comprar créditos</div>
            <div className="grid grid-cols-3 gap-2">
              {CREDIT_PACKS.map((p) => (
                <button key={p.code} onClick={() => buy(p.code)} className="rounded-xl border border-ink-300 p-3 text-left hover:border-brand-500">
                  <div className="text-lg font-semibold">{p.credits}{p.bonus ? <span className="text-sm text-emerald-700"> +{p.bonus}</span> : null}</div>
                  <div className="text-sm text-ink-500">{brl(p.price)}</div>
                </button>
              ))}
            </div>
          </Card>
        </div>
        <div className="space-y-3">
          {gens.length === 0 ? <Empty>Suas gerações aparecem aqui.</Empty> : gens.map((g) => (
            <Card key={g.id} className="flex gap-4">
              <div className="h-24 w-24 shrink-0 overflow-hidden rounded-lg bg-ink-100">{g.thumbnail_url && <img src={g.thumbnail_url} alt="" className="h-full w-full object-cover" />}</div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2"><StatusBadge status={g.status} /><span className="text-xs text-ink-500">{dateBR(g.created_at, true)} · {g.credits} créditos</span></div>
                <div className="line-clamp-2 text-sm">{g.prompt ?? "Gerado a partir de imagem"}</div>
                {g.status === "gerando" && <div className="h-2 overflow-hidden rounded bg-ink-100"><div className="h-full bg-brand-500 transition-all" style={{ width: `${g.progress}%` }} /></div>}
                {g.status === "falhou" && <div className="text-xs text-red-700">{g.error} — créditos devolvidos.</div>}
                {g.status === "pronto" && g.model_id && <Button variant="secondary" onClick={() => nav(`/enviar?modelo=${g.model_id}`)}>Ver em 3D e cotar impressão</Button>}
              </div>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
