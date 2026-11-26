import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { call, signedUrl } from "@/lib/api";
import { brl, dateBR } from "@/lib/format";
import { formatOf } from "@/lib/loadModel";
import { Alert, Button, Card, Field, PageTitle, StatusBadge } from "@/components/ui";

export default function ModelingAdmin() {
  const [rows, setRows] = useState<any[]>([]);
  const [form, setForm] = useState<Record<string, { price: string; days: string; scope: string }>>({});
  const [msg, setMsg] = useState<{ tone: "red" | "green"; t: string } | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from("modeling_requests").select("*, proposals:modeling_proposals(*)").not("status", "in", "(entregue,cancelado)").order("created_at");
    setRows(data ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);

  const f = (id: string) => form[id] ?? { price: "", days: "", scope: "" };
  const send = async (r: any) => {
    try { await call("admin-action", { action: "send_proposal", request_id: r.id, ...f(r.id) }); setMsg({ tone: "green", t: "Proposta enviada." }); load(); }
    catch (e) { setMsg({ tone: "red", t: (e as Error).message }); }
  };
  const deliver = async (p: any, file?: File) => {
    if (!file) return;
    const fmt = formatOf(file.name);
    if (!fmt) return setMsg({ tone: "red", t: "Use STL, 3MF ou OBJ." });
    const path = `modelagem/${p.id}/${file.name}`;
    const up = await supabase.storage.from("models").upload(path, file, { upsert: true });
    if (up.error) return setMsg({ tone: "red", t: up.error.message });
    const { data: m, error } = await supabase.from("models").insert({ source: "modelagem", file_path: path, file_name: file.name, format: fmt, size_bytes: file.size }).select().single();
    if (error) return setMsg({ tone: "red", t: error.message });
    try { await call("admin-action", { action: "deliver_modeling", proposal_id: p.id, model_id: m.id }); setMsg({ tone: "green", t: "Modelo entregue ao cliente." }); load(); }
    catch (e) { setMsg({ tone: "red", t: (e as Error).message }); }
  };
  const open = async (path: string) => window.open(await signedUrl("models", path, 600), "_blank");

  return (
    <div className="space-y-3">
      <PageTitle title="Modelagem sob encomenda" />
      {msg && <Alert tone={msg.tone}>{msg.t}</Alert>}
      {rows.map((r) => (
        <Card key={r.id} className="space-y-2">
          <div className="flex items-center justify-between"><span className="font-medium">{r.title}</span><StatusBadge status={r.status === "novo" ? "fila" : r.status === "em_modelagem" ? "imprimindo" : "pronto"} /></div>
          <div className="text-xs text-ink-500">{dateBR(r.created_at, true)}{r.deadline ? ` · prazo desejado ${dateBR(r.deadline)}` : ""}</div>
          <p className="whitespace-pre-line text-sm">{r.description}</p>
          {r.briefing && <pre className="whitespace-pre-wrap rounded bg-ink-100 p-2 text-xs">{JSON.stringify(r.briefing, null, 2)}</pre>}
          <div className="flex flex-wrap gap-2">{r.reference_paths.map((p: string) => <button key={p} className="text-xs text-brand-700" onClick={() => open(p)}>{p.split("/").pop()}</button>)}</div>
          {(r.proposals ?? []).map((p: any) => (
            <div key={p.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-ink-100 p-2 text-sm">
              <b>{brl(p.price)}</b> · {p.days} dias · <StatusBadge status={p.status === "paga" ? "pago" : p.status === "enviada" ? "aguardando_pagamento" : "fila"} />
              {p.status === "paga" && <label className="cursor-pointer rounded-lg border border-ink-300 px-3 py-1.5">Entregar modelo<input type="file" accept=".stl,.3mf,.obj" className="hidden" onChange={(e) => deliver(p, e.target.files?.[0])} /></label>}
            </div>
          ))}
          {r.status === "novo" && (
            <div className="grid gap-2 md:grid-cols-[120px_100px_1fr_auto]">
              <Field label="Preço R$"><input className="input" value={f(r.id).price} onChange={(e) => setForm({ ...form, [r.id]: { ...f(r.id), price: e.target.value } })} /></Field>
              <Field label="Dias"><input className="input" value={f(r.id).days} onChange={(e) => setForm({ ...form, [r.id]: { ...f(r.id), days: e.target.value } })} /></Field>
              <Field label="Escopo"><input className="input" value={f(r.id).scope} onChange={(e) => setForm({ ...form, [r.id]: { ...f(r.id), scope: e.target.value } })} /></Field>
              <div className="flex items-end"><Button onClick={() => send(r)}>Enviar proposta</Button></div>
            </div>
          )}
        </Card>
      ))}
      {rows.length === 0 && <div className="text-sm text-ink-500">Nenhum pedido em aberto.</div>}
    </div>
  );
}
