import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { invalidateStore } from "@/hooks/useStore";
import { Alert, Button, Card } from "@/components/ui";

export interface Col { key: string; label: string; type?: "text" | "number" | "bool" | "list" | "select" | "color"; options?: { value: string; label: string }[]; width?: string }

/** Tabela editável genérica para cadastros (RLS garante que só a equipe grava). */
export default function CrudTable({ table, cols, pk = "id", orderBy, defaults = {}, title }: { table: string; cols: Col[]; pk?: string; orderBy?: string; defaults?: Record<string, unknown>; title: string }) {
  const [rows, setRows] = useState<any[]>([]);
  const [dirty, setDirty] = useState<Record<string, any>>({});
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    let q = supabase.from(table).select("*");
    if (orderBy) q = q.order(orderBy);
    const { data, error } = await q;
    if (error) setErr(error.message);
    setRows(data ?? []);
    setDirty({});
  }, [table, orderBy]);
  useEffect(() => { load(); }, [load]);

  const edit = (id: string, key: string, v: unknown) => setDirty((d) => ({ ...d, [id]: { ...(d[id] ?? {}), [key]: v } }));
  const val = (r: any, k: string) => (dirty[r[pk]]?.[k] !== undefined ? dirty[r[pk]][k] : r[k]);

  const save = async () => {
    setErr(null);
    for (const [id, patch] of Object.entries(dirty)) {
      const { error } = await supabase.from(table).update(patch).eq(pk, id);
      if (error) { setErr(error.message); return; }
    }
    invalidateStore();
    load();
  };
  const add = async () => {
    const { error } = await supabase.from(table).insert(defaults);
    if (error) setErr(error.message); else load();
  };

  const input = (r: any, c: Col) => {
    const v = val(r, c.key);
    const on = (x: unknown) => edit(r[pk], c.key, x);
    switch (c.type) {
      case "bool": return <input type="checkbox" checked={!!v} onChange={(e) => on(e.target.checked)} />;
      case "number": return <input className="input" type="number" step="any" value={v ?? ""} onChange={(e) => on(e.target.value === "" ? null : Number(e.target.value))} />;
      case "list": return <input className="input" value={(v ?? []).join(",")} onChange={(e) => on(e.target.value.split(",").map((s) => s.trim()).filter(Boolean))} />;
      case "select": return <select className="input" value={v ?? ""} onChange={(e) => on(e.target.value || null)}><option value="">—</option>{c.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
      case "color": return <div className="flex items-center gap-1"><input type="color" value={v ?? "#000000"} onChange={(e) => on(e.target.value)} /><input className="input" value={v ?? ""} onChange={(e) => on(e.target.value)} /></div>;
      default: return <input className="input" value={v ?? ""} onChange={(e) => on(e.target.value)} />;
    }
  };

  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="font-medium">{title}</div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={add}>Adicionar</Button>
          <Button onClick={save} disabled={!Object.keys(dirty).length}>Salvar alterações</Button>
        </div>
      </div>
      {err && <Alert tone="red">{err}</Alert>}
      <div className="overflow-x-auto">
        <table className="table-basic min-w-[720px]">
          <thead><tr>{cols.map((c) => <th key={c.key} style={{ width: c.width }}>{c.label}</th>)}</tr></thead>
          <tbody>{rows.map((r) => <tr key={r[pk]} className={dirty[r[pk]] ? "bg-amber-50/50" : ""}>{cols.map((c) => <td key={c.key}>{input(r, c)}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </Card>
  );
}
