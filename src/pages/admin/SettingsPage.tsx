import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Alert, Button, Card, PageTitle } from "@/components/ui";

const HELP: Record<string, string> = {
  risk: "Limites do portão de risco: valores em R$ e horas de impressão.",
  limits: "Tamanho máximo de upload (MB) e horas máximas por item antes de exigir revisão.",
  shipping: "CEP de origem e dados do remetente (sender_name, sender_document, sender_street, sender_number, sender_district, sender_city, sender_state, sender_phone, sender_email).",
  blocklist: "Termos extras para a triagem de conteúdo (lista em \"terms\").",
  estimate: "Parâmetros da estimativa geométrica (quando o fatiador não responde).",
  ai: "Câmbio de referência, limite de gerações por hora e modelo de chat.",
  energy: "Tarifa de energia em R$/kWh.",
  "public.store": "Nome da loja e contatos exibidos no site.",
};

export default function SettingsPage() {
  const [rows, setRows] = useState<{ key: string; text: string }[]>([]);
  const [msg, setMsg] = useState<{ tone: "red" | "green"; t: string } | null>(null);
  useEffect(() => {
    supabase.from("app_settings").select("*").order("key").then(({ data }) => setRows((data ?? []).map((r: any) => ({ key: r.key, text: JSON.stringify(r.value, null, 2) }))));
  }, []);
  const save = async (k: string, text: string) => {
    try {
      const value = JSON.parse(text);
      const { error } = await supabase.from("app_settings").update({ value, updated_at: new Date().toISOString() }).eq("key", k);
      if (error) throw error;
      setMsg({ tone: "green", t: `"${k}" salvo.` });
    } catch (e) { setMsg({ tone: "red", t: `${k}: ${(e as Error).message}` }); }
  };
  return (
    <div className="space-y-4">
      <PageTitle title="Configurações" subtitle="Só administradores salvam. Formato JSON." />
      {msg && <Alert tone={msg.tone}>{msg.t}</Alert>}
      <div className="grid gap-4 lg:grid-cols-2">
        {rows.map((r, i) => (
          <Card key={r.key} className="space-y-2">
            <div className="font-medium">{r.key}</div>
            <div className="text-xs text-ink-500">{HELP[r.key]}</div>
            <textarea className="input font-mono text-xs" rows={8} value={r.text} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
            <Button variant="secondary" onClick={() => save(r.key, r.text)}>Salvar</Button>
          </Card>
        ))}
      </div>
    </div>
  );
}
