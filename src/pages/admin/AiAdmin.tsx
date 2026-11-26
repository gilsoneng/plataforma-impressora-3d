import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { call } from "@/lib/api";
import { AI_ACTIONS } from "@shared/credits.ts";
import { dateBR, num } from "@/lib/format";
import { Alert, Button, Card, Field, PageTitle, StatusBadge } from "@/components/ui";

export default function AiAdmin() {
  const [gens, setGens] = useState<any[]>([]);
  const [ledger, setLedger] = useState<any[]>([]);
  const [adj, setAdj] = useState({ user_id: "", delta: "", note: "" });
  const [msg, setMsg] = useState<{ tone: "red" | "green"; t: string } | null>(null);
  const load = async () => {
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const [g, l] = await Promise.all([
      supabase.from("ai_generations").select("*").order("created_at", { ascending: false }).limit(50),
      supabase.from("credit_ledger").select("delta, reason").gte("created_at", since),
    ]);
    setGens(g.data ?? []); setLedger(l.data ?? []);
  };
  useEffect(() => { load(); }, []);
  const sum = (r: string) => ledger.filter((x) => x.reason === r).reduce((a, x) => a + x.delta, 0);
  const apiCost = gens.filter((g) => g.status === "pronto").reduce((a, g) => a + (AI_ACTIONS.find((x) => x.code === g.action)?.api_cost_usd ?? 0), 0);
  const adjust = async () => {
    try { await call("admin-action", { action: "adjust_credits", user_id: adj.user_id, delta: Number(adj.delta), note: adj.note }); setMsg({ tone: "green", t: "Saldo ajustado." }); load(); }
    catch (e) { setMsg({ tone: "red", t: (e as Error).message }); }
  };
  return (
    <div className="space-y-4">
      <PageTitle title="IA e créditos" />
      <div className="grid gap-4 sm:grid-cols-4">
        <Card><div className="text-sm text-ink-500">Créditos vendidos (30 d)</div><div className="text-2xl font-semibold">{sum("compra")}</div></Card>
        <Card><div className="text-sm text-ink-500">Gastos em gerações</div><div className="text-2xl font-semibold">{-sum("geracao")}</div></Card>
        <Card><div className="text-sm text-ink-500">Estornados</div><div className="text-2xl font-semibold">{sum("estorno")}</div></Card>
        <Card><div className="text-sm text-ink-500">Custo de API estimado (lista)</div><div className="text-2xl font-semibold">US$ {num(apiCost, 2)}</div></Card>
      </div>
      <Card className="space-y-2">
        <div className="font-medium">Ajuste manual de saldo</div>
        {msg && <Alert tone={msg.tone}>{msg.t}</Alert>}
        <div className="grid gap-2 md:grid-cols-[1fr_100px_1fr_auto]">
          <Field label="ID do usuário"><input className="input" value={adj.user_id} onChange={(e) => setAdj({ ...adj, user_id: e.target.value })} /></Field>
          <Field label="Créditos (±)"><input className="input" value={adj.delta} onChange={(e) => setAdj({ ...adj, delta: e.target.value })} /></Field>
          <Field label="Justificativa"><input className="input" value={adj.note} onChange={(e) => setAdj({ ...adj, note: e.target.value })} /></Field>
          <div className="flex items-end"><Button onClick={adjust} disabled={!adj.user_id || !adj.delta || !adj.note}>Ajustar</Button></div>
        </div>
      </Card>
      <Card className="overflow-x-auto">
        <table className="table-basic"><thead><tr><th>Data</th><th>Usuário</th><th>Pedido</th><th>Créditos</th><th>Status</th></tr></thead>
          <tbody>{gens.map((g) => <tr key={g.id}><td>{dateBR(g.created_at, true)}</td><td className="font-mono text-xs">{g.user_id.slice(0, 8)}</td><td className="max-w-md truncate">{g.prompt ?? "imagem"}</td><td>{g.credits}</td><td><StatusBadge status={g.status} /></td></tr>)}</tbody>
        </table>
      </Card>
    </div>
  );
}
