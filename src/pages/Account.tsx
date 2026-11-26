import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { dateBR } from "@/lib/format";
import { Alert, Button, Card, Field, PageTitle } from "@/components/ui";

export default function Account() {
  const { user, signOut } = useAuth();
  const nav = useNavigate();
  const [p, setP] = useState({ full_name: "", document: "", phone: "" });
  const [models, setModels] = useState<any[]>([]);
  const [ledger, setLedger] = useState<any[]>([]);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    (async () => {
      const [pr, m, l] = await Promise.all([
        supabase.from("profiles").select("*").eq("id", user!.id).maybeSingle(),
        supabase.from("models").select("*").eq("owner_id", user!.id).eq("in_library", true).order("created_at", { ascending: false }),
        supabase.from("credit_ledger").select("*").eq("user_id", user!.id).order("created_at", { ascending: false }).limit(30),
      ]);
      if (pr.data) setP({ full_name: pr.data.full_name ?? "", document: pr.data.document ?? "", phone: pr.data.phone ?? "" });
      setModels(m.data ?? []);
      setLedger(l.data ?? []);
    })();
  }, [user]);

  const save = async () => {
    await supabase.from("profiles").update({ ...p, document: p.document.replace(/\D/g, "") }).eq("id", user!.id);
    setSaved(true);
  };
  const hide = async (id: string) => {
    await supabase.from("models").update({ in_library: false }).eq("id", id);
    setModels((ms) => ms.filter((m) => m.id !== id));
  };
  const balance = ledger.reduce((a, r) => a + r.delta, 0);

  return (
    <div className="container-page">
      <PageTitle title="Minha conta" subtitle={user?.email ?? ""} action={<div className="flex gap-2"><Link to="/pedidos"><Button variant="secondary">Meus pedidos</Button></Link><Button variant="ghost" onClick={async () => { await signOut(); nav("/"); }}>Sair</Button></div>} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="space-y-3">
          <div className="font-medium">Dados</div>
          <Field label="Nome completo"><input className="input" value={p.full_name} onChange={(e) => setP({ ...p, full_name: e.target.value })} /></Field>
          <Field label="CPF ou CNPJ" hint="Necessário para pagamento e nota fiscal."><input className="input" value={p.document} onChange={(e) => setP({ ...p, document: e.target.value })} /></Field>
          <Field label="Celular"><input className="input" value={p.phone} onChange={(e) => setP({ ...p, phone: e.target.value })} /></Field>
          {saved && <Alert tone="green">Dados salvos.</Alert>}
          <Button onClick={save}>Salvar</Button>
        </Card>
        <Card className="space-y-2 lg:col-span-2">
          <div className="font-medium">Biblioteca de modelos</div>
          {models.length === 0 && <p className="text-sm text-ink-500">Os arquivos enviados e gerados aparecem aqui para pedir de novo.</p>}
          {models.map((m) => (
            <div key={m.id} className="flex items-center gap-3 rounded-lg border border-ink-100 p-2 text-sm">
              <span className="flex-1 truncate">{m.file_name}</span>
              <span className="text-xs text-ink-500">{m.source} · {dateBR(m.created_at)}</span>
              <Button variant="secondary" onClick={() => nav(`/enviar?modelo=${m.id}`)}>Imprimir de novo</Button>
              <Button variant="ghost" onClick={() => hide(m.id)}>Remover</Button>
            </div>
          ))}
        </Card>
        <Card className="space-y-2 lg:col-span-3">
          <div className="flex items-center justify-between"><span className="font-medium">Créditos de IA</span><span>Saldo: <b>{balance}</b> <Link to="/ia" className="ml-2 text-sm text-brand-700">comprar</Link></span></div>
          <table className="table-basic"><thead><tr><th>Data</th><th>Movimento</th><th>Créditos</th></tr></thead>
            <tbody>{ledger.map((r) => <tr key={r.id}><td>{dateBR(r.created_at, true)}</td><td>{r.reason}{r.note ? ` — ${r.note}` : ""}</td><td className={r.delta > 0 ? "text-emerald-700" : ""}>{r.delta > 0 ? "+" : ""}{r.delta}</td></tr>)}</tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}
