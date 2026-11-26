import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { call, signedUrl } from "@/lib/api";
import { hoursLabel, num } from "@/lib/format";
import { Alert, Button, Card, PageTitle, StatusBadge } from "@/components/ui";

const NEXT: Record<string, string[]> = {
  na_fila: ["imprimindo"], imprimindo: ["pos_processo", "falhou"], pos_processo: ["qualidade"], qualidade: ["pronto", "falhou"],
};
const LABEL: Record<string, string> = { imprimindo: "Iniciar", pos_processo: "Terminou", qualidade: "Acabamento ok", pronto: "Aprovar qualidade", falhou: "Falhou" };

export default function Production() {
  const [jobs, setJobs] = useState<any[]>([]);
  const [printers, setPrinters] = useState<any[]>([]);
  const [spools, setSpools] = useState<any[]>([]);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [j, p, s] = await Promise.all([
      supabase.from("print_jobs").select("*, order:orders(number, id), item:order_items(description)").in("status", ["na_fila", "imprimindo", "pos_processo", "qualidade"]).order("priority", { ascending: false }).order("created_at"),
      supabase.from("printers").select("*").neq("status", "inativa"),
      supabase.from("spools").select("id, grams_left, printer_id, slot, color:colors(name, material_code)").eq("active", true),
    ]);
    setJobs(j.data ?? []); setPrinters(p.data ?? []); setSpools(s.data ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);

  const move = async (job: any, status: string) => {
    setErr(null);
    const extra: Record<string, unknown> = {};
    if (status === "falhou") {
      const reason = window.prompt("Motivo da falha (ex.: descolou da mesa, entupiu)");
      if (!reason) return;
      extra.failure_reason = reason;
    }
    if (status === "pos_processo") {
      const g = window.prompt("Gramas usados (deixe vazio para usar o previsto)", String(Math.round(job.grams_planned ?? 0)));
      const h = window.prompt("Horas reais de impressão (ex.: 5.5)", String(job.hours_planned ?? ""));
      if (g) extra.grams_used = Number(g);
      if (h) extra.hours_real = Number(h);
    }
    try { await call("admin-action", { action: "set_job_status", job_id: job.id, status, ...extra }); load(); } catch (e) { setErr((e as Error).message); }
  };
  const assign = async (job: any, patch: Record<string, unknown>) => { await supabase.from("print_jobs").update(patch).eq("id", job.id); load(); };
  const file = async (path: string) => window.open(await signedUrl("models", path, 600), "_blank");
  const upload = async (job: any, f: File | undefined) => {
    if (!f) return;
    const path = `${job.order_id}/${Date.now()}-${f.name}`;
    const up = await supabase.storage.from("media").upload(path, f);
    if (up.error) return setErr(up.error.message);
    await supabase.from("media").insert({ order_id: job.order_id, print_job_id: job.id, kind: f.type.startsWith("video") ? "timelapse" : "qualidade", path });
    load();
  };

  const groups = [...printers.map((p) => ({ p, list: jobs.filter((j) => j.printer_id === p.id) })), { p: { id: null, name: "Sem impressora" }, list: jobs.filter((j) => !j.printer_id) }];

  return (
    <div className="space-y-4">
      <PageTitle title="Produção" subtitle="Baixe o arquivo, imprima e avance o status. Falha reabre o trabalho com prioridade." />
      {err && <Alert tone="red">{err}</Alert>}
      {groups.filter((g) => g.list.length || g.p.id).map(({ p, list }) => (
        <Card key={p.id ?? "none"} className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-medium">{p.name}</span>
            <span className="text-sm text-ink-500">{list.length} trabalho(s) · {hoursLabel(list.reduce((a: number, j: any) => a + Number(j.hours_planned ?? 0), 0))}</span>
          </div>
          {p.id && <div className="flex flex-wrap gap-2 text-xs">{spools.filter((s) => s.printer_id === p.id).sort((a, b) => a.slot - b.slot).map((s) => <span key={s.id} className="rounded bg-ink-100 px-2 py-1">Slot {s.slot}: {s.color?.material_code} {s.color?.name} ({num(s.grams_left)} g)</span>)}</div>}
          {list.map((j: any) => (
            <div key={j.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-ink-100 p-3 text-sm">
              <span className="font-medium">#{j.order?.number}</span>
              <StatusBadge status={j.status} />
              {j.priority > 0 && <span className="rounded bg-red-50 px-1.5 text-xs text-red-700">prioridade</span>}
              <span className="flex-1 text-ink-700">{j.item?.description} · {j.copies} un. · {num(j.grams_planned)} g · {hoursLabel(j.hours_planned)}</span>
              <select className="input w-40" value={j.printer_id ?? ""} onChange={(e) => assign(j, { printer_id: e.target.value || null })}>
                <option value="">Impressora…</option>{printers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
              <select className="input w-44" value={j.spool_id ?? ""} onChange={(e) => assign(j, { spool_id: e.target.value || null })}>
                <option value="">Carretel…</option>{spools.filter((s) => s.color?.material_code === j.material_code).map((s) => <option key={s.id} value={s.id}>{s.color?.name} ({num(s.grams_left)} g)</option>)}
              </select>
              {j.sliced_file_path && <Button variant="secondary" onClick={() => file(j.sliced_file_path)}>Arquivo fatiado</Button>}
              <label className="cursor-pointer rounded-lg border border-ink-300 px-3 py-2 text-xs">Foto/vídeo<input type="file" accept="image/*,video/*" className="hidden" onChange={(e) => upload(j, e.target.files?.[0])} /></label>
              {(NEXT[j.status] ?? []).map((s) => <Button key={s} variant={s === "falhou" ? "danger" : "primary"} onClick={() => move(j, s)}>{LABEL[s]}</Button>)}
            </div>
          ))}
        </Card>
      ))}
    </div>
  );
}
