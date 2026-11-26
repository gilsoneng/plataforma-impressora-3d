import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { call } from "@/lib/api";
import { brl, dateBR } from "@/lib/format";
import { Alert, Button, Card, Field, PageTitle, StatusBadge } from "@/components/ui";

export default function Modeling() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [deadline, setDeadline] = useState("");
  const [files, setFiles] = useState<FileList | null>(null);
  const [briefing, setBriefing] = useState<any>(null);
  const [list, setList] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "red" | "green"; t: string } | null>(null);

  const refresh = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase.from("modeling_requests").select("*, proposals:modeling_proposals(*)").eq("user_id", user.id).order("created_at", { ascending: false });
    setList(data ?? []);
  }, [user]);
  useEffect(() => { refresh(); }, [refresh]);

  const organize = async () => {
    setBusy(true);
    try { setBriefing(await call("ai-assist", { mode: "briefing", text: `${title}\n${description}` })); } catch (e) { setMsg({ tone: "red", t: (e as Error).message }); }
    setBusy(false);
  };

  const send = async () => {
    if (!user) return;
    setBusy(true); setMsg(null);
    try {
      const refs: string[] = [];
      for (const f of Array.from(files ?? []).slice(0, 6)) {
        const path = `${user.id}/referencias/${crypto.randomUUID()}-${f.name}`;
        const up = await supabase.storage.from("models").upload(path, f);
        if (!up.error) refs.push(path);
      }
      const { error } = await supabase.from("modeling_requests").insert({ user_id: user.id, title, description, briefing, reference_paths: refs, deadline: deadline || null });
      if (error) throw error;
      setTitle(""); setDescription(""); setBriefing(null); setFiles(null);
      setMsg({ tone: "green", t: "Pedido enviado. Você recebe a proposta por e-mail e nesta página." });
      refresh();
    } catch (e) { setMsg({ tone: "red", t: (e as Error).message }); }
    setBusy(false);
  };

  const pay = async (proposalId: string) => {
    try {
      const r = await call<{ order_id: string }>("checkout-create", { kind: "modelagem", proposal_id: proposalId, billing_type: "UNDEFINED", accept_terms: true, return_url: window.location.origin });
      nav(`/pedidos/${r.order_id}`);
    } catch (e) { setMsg({ tone: "red", t: `${(e as Error).message} — complete nome e CPF/CNPJ em Minha conta.` }); }
  };

  if (!user) return (
    <div className="container-page">
      <PageTitle title="Modelagem sob encomenda" subtitle="Não tem o arquivo? Descreva a peça e receba uma proposta." />
      <Link to="/entrar?voltar=/modelagem" className="rounded-lg bg-brand-600 px-5 py-3 font-medium text-white">Entre para pedir</Link>
    </div>
  );

  return (
    <div className="container-page grid gap-6 lg:grid-cols-2">
      <div>
        <PageTitle title="Modelagem sob encomenda" subtitle="Descreva a peça; o assistente organiza o briefing e nós enviamos a proposta." />
        <Card className="space-y-3">
          <Field label="O que você precisa?"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: tampa para caixa de controle" /></Field>
          <Field label="Descrição"><textarea className="input" rows={5} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Função, medidas, onde encaixa, fotos que vai anexar…" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Prazo desejado"><input type="date" className="input" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></Field>
            <Field label="Fotos e desenhos"><input type="file" multiple accept="image/*,.pdf,.stl,.step,.stp" onChange={(e) => setFiles(e.target.files)} /></Field>
          </div>
          <Button variant="secondary" onClick={organize} loading={busy} disabled={description.length < 10}>Organizar com o assistente</Button>
          {briefing && (
            <div className="rounded-xl bg-ink-100/60 p-3 text-sm">
              <div className="font-medium">{briefing.resumo}</div>
              <div><b>Função:</b> {briefing.funcao}</div>
              <div><b>Medidas:</b> {briefing.medidas}</div>
              <div><b>Encaixes:</b> {briefing.encaixes}</div>
              <div><b>Material sugerido:</b> {briefing.material_sugerido}</div>
              {briefing.perguntas?.length > 0 && <div className="mt-2"><b>Ajuda se você responder:</b><ul className="list-disc pl-5">{briefing.perguntas.map((q: string) => <li key={q}>{q}</li>)}</ul></div>}
            </div>
          )}
          {msg && <Alert tone={msg.tone}>{msg.t}</Alert>}
          <Button className="w-full" onClick={send} loading={busy} disabled={title.length < 3 || description.length < 10}>Enviar pedido de proposta</Button>
        </Card>
      </div>
      <div className="space-y-3 lg:pt-16">
        {list.map((r) => (
          <Card key={r.id} className="space-y-2">
            <div className="flex items-center justify-between"><span className="font-medium">{r.title}</span><StatusBadge status={r.status} /></div>
            <div className="text-xs text-ink-500">Enviado em {dateBR(r.created_at)}</div>
            {(r.proposals ?? []).map((p: any) => (
              <div key={p.id} className="rounded-xl border border-ink-300 p-3 text-sm">
                <div className="flex justify-between"><b>{brl(p.price)}</b><span>{p.days} dias úteis</span></div>
                <p className="mt-1 whitespace-pre-line text-ink-700">{p.scope}</p>
                {["enviada", "aceita"].includes(p.status) && <Button className="mt-2" onClick={() => pay(p.id)}>Aprovar e pagar</Button>}
                {p.status === "paga" && <div className="mt-1 text-emerald-700">Pago — em modelagem.</div>}
              </div>
            ))}
            {r.status === "entregue" && <Link to="/conta" className="text-sm text-brand-700">O modelo está na sua biblioteca →</Link>}
          </Card>
        ))}
      </div>
    </div>
  );
}
