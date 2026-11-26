import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { invalidateStore } from "@/hooks/useStore";
import { computeQuote, DEFAULT_SETTINGS, type PricingSettings } from "@shared/pricing.ts";
import { brl, dateBR } from "@/lib/format";
import { Alert, Button, Card, Field, PageTitle } from "@/components/ui";

/** Parâmetros versionados: salvar cria uma versão nova e ativa; cada orçamento guarda a versão usada. */
export default function Pricing() {
  const [s, setS] = useState<PricingSettings>(DEFAULT_SETTINGS);
  const [versions, setVersions] = useState<any[]>([]);
  const [materials, setMaterials] = useState<any[]>([]);
  const [printers, setPrinters] = useState<any[]>([]);
  const [energy, setEnergy] = useState(1);
  const [sim, setSim] = useState({ grams: 120, hours: 5, material: "PLA", printer: "" });
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    const [v, m, p, e] = await Promise.all([
      supabase.from("pricing_settings").select("*").order("version", { ascending: false }),
      supabase.from("materials").select("*").order("sort"),
      supabase.from("printers").select("*"),
      supabase.from("app_settings").select("value").eq("key", "energy").maybeSingle(),
    ]);
    setVersions(v.data ?? []);
    const active = (v.data ?? []).find((x: any) => x.active);
    if (active) setS({ ...DEFAULT_SETTINGS, ...active.data, version: active.version });
    setMaterials(m.data ?? []); setPrinters(p.data ?? []);
    setEnergy(Number(e.data?.value?.rate_kwh ?? 1));
    setSim((x) => ({ ...x, printer: x.printer || p.data?.[0]?.id || "" }));
  };
  useEffect(() => { load(); }, []);

  const result = useMemo(() => {
    const m = materials.find((x) => x.code === sim.material);
    const p = printers.find((x) => x.id === sim.printer);
    if (!m || !p) return null;
    return computeQuote({ grams_by_color: [sim.grams], hours: sim.hours }, { code: m.code, price_per_kg: +m.price_per_kg, difficulty_factor: +m.difficulty_factor, density_g_cm3: +m.density_g_cm3 },
      { power_kw: +p.power_kw, energy_rate_kwh: energy, depreciation_per_hour: +p.depreciation_per_hour, maintenance_per_hour: +p.maintenance_per_hour, time_correction_factor: +p.time_correction_factor }, s, { quantity: 1, video: false, urgent: false });
  }, [s, sim, materials, printers, energy]);

  const save = async () => {
    const next = Math.max(0, ...versions.map((v) => v.version)) + 1;
    const { data: u } = await supabase.auth.getUser();
    await supabase.from("pricing_settings").update({ active: false }).eq("active", true);
    const { error } = await supabase.from("pricing_settings").insert({ version: next, active: true, data: { ...s, version: next }, created_by: u.user?.id });
    if (error) { setMsg(error.message); return; }
    await supabase.from("app_settings").upsert({ key: "energy", value: { rate_kwh: energy } });
    invalidateStore();
    setMsg(`Versão ${next} ativada. Recalcule os preços da galeria em Galeria → Recalcular preços.`);
    load();
  };

  const N = (k: keyof PricingSettings, label: string, step = 0.01) => (
    <Field label={label}><input type="number" step={step} className="input" value={s[k] as number} onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })} /></Field>
  );

  return (
    <div className="space-y-4">
      <PageTitle title="Precificação" subtitle="Preço = (material + máquina) × fator de dificuldade + mão de obra + embalagem, × markup." />
      {msg && <Alert tone="blue">{msg}</Alert>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="grid grid-cols-2 gap-3">
          {N("markup", "Markup (2,30 = custo + 130%)")}
          {N("waste_factor", "Fator de perda de material")}
          {N("labor_minutes_per_job", "Mão de obra (min por item)", 1)}
          {N("labor_rate_per_hour", "Valor da hora (R$)", 1)}
          {N("packaging_cost", "Embalagem (R$)")}
          {N("min_order_value", "Piso por item (R$)")}
          {N("video_price", "Vídeo da impressão (R$)")}
          {N("urgency_pct", "Urgência (%)", 1)}
          {N("quote_validity_days", "Validade do orçamento (dias)", 1)}
          <Field label="Tarifa de energia (R$/kWh)"><input type="number" step={0.01} className="input" value={energy} onChange={(e) => setEnergy(Number(e.target.value))} /></Field>
          <Field label="Base do markup">
            <select className="input" value={s.markup_base} onChange={(e) => setS({ ...s, markup_base: e.target.value as PricingSettings["markup_base"] })}>
              <option value="full">Custo completo (recomendado)</option><option value="material_only">Só material</option>
            </select>
          </Field>
          <Field label="Descontos por quantidade (qtd:% , ...)">
            <input className="input" value={s.quantity_discounts.map((d) => `${d.min_qty}:${d.pct}`).join(", ")}
              onChange={(e) => setS({ ...s, quantity_discounts: e.target.value.split(",").map((x) => x.split(":").map(Number)).filter((x) => x.length === 2 && x.every(Number.isFinite)).map(([min_qty, pct]) => ({ min_qty, pct })) })} />
          </Field>
          <div className="col-span-2"><Button onClick={save}>Salvar como nova versão</Button></div>
        </Card>
        <Card className="space-y-3">
          <div className="font-medium">Simulador</div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Gramas"><input type="number" className="input" value={sim.grams} onChange={(e) => setSim({ ...sim, grams: +e.target.value })} /></Field>
            <Field label="Horas"><input type="number" step={0.1} className="input" value={sim.hours} onChange={(e) => setSim({ ...sim, hours: +e.target.value })} /></Field>
            <Field label="Material"><select className="input" value={sim.material} onChange={(e) => setSim({ ...sim, material: e.target.value })}>{materials.map((m) => <option key={m.code} value={m.code}>{m.name}</option>)}</select></Field>
            <Field label="Impressora"><select className="input" value={sim.printer} onChange={(e) => setSim({ ...sim, printer: e.target.value })}>{printers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          </div>
          {result && (
            <table className="table-basic"><tbody>
              <tr><td>Material</td><td className="text-right">{brl(result.material_cost)}</td></tr>
              <tr><td>Máquina ({result.real_hours} h)</td><td className="text-right">{brl(result.machine_cost)}</td></tr>
              <tr><td>Fator de dificuldade</td><td className="text-right">× {result.difficulty_factor}</td></tr>
              <tr><td>Mão de obra</td><td className="text-right">{brl(result.labor_cost)}</td></tr>
              <tr><td>Embalagem</td><td className="text-right">{brl(result.packaging_cost)}</td></tr>
              <tr className="font-medium"><td>Custo bruto</td><td className="text-right">{brl(result.unit_gross_cost)}</td></tr>
              <tr className="text-lg font-semibold"><td>Preço (× {s.markup})</td><td className="text-right">{brl(result.unit_price)}</td></tr>
            </tbody></table>
          )}
        </Card>
      </div>
      <Card>
        <div className="mb-2 font-medium">Histórico de versões</div>
        {versions.map((v) => <div key={v.version} className="text-sm">v{v.version} {v.active && "(ativa)"} — {dateBR(v.created_at, true)} — markup {v.data.markup}</div>)}
      </Card>
    </div>
  );
}
