import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import CrudTable from "./CrudTable";
import { PageTitle } from "@/components/ui";

const TABS = ["Impressoras", "Materiais", "Cores", "Carretéis", "Caixas", "Cupons"] as const;

export default function Registry() {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Impressoras");
  const [colors, setColors] = useState<{ value: string; label: string }[]>([]);
  const [printers, setPrinters] = useState<{ value: string; label: string }[]>([]);
  const [materials, setMaterials] = useState<{ value: string; label: string }[]>([]);
  useEffect(() => {
    supabase.from("colors").select("id, name, material_code").then(({ data }) => setColors((data ?? []).map((c: any) => ({ value: c.id, label: `${c.material_code} ${c.name}` }))));
    supabase.from("printers").select("id, name").then(({ data }) => setPrinters((data ?? []).map((p: any) => ({ value: p.id, label: p.name }))));
    supabase.from("materials").select("code, name").then(({ data }) => setMaterials((data ?? []).map((m: any) => ({ value: m.code, label: m.name }))));
  }, [tab]);

  return (
    <div>
      <PageTitle title="Impressoras e materiais" subtitle="Tudo aqui é dado, não código: adicionar uma impressora é criar uma linha." />
      <div className="mb-4 flex flex-wrap gap-1">{TABS.map((t) => <button key={t} onClick={() => setTab(t)} className={`rounded-full px-3 py-1.5 text-sm ${tab === t ? "bg-ink-900 text-white" : "bg-ink-100"}`}>{t}</button>)}</div>
      {tab === "Impressoras" && <CrudTable title="Impressoras" table="printers" orderBy="name" defaults={{ name: "Nova impressora", build_x_mm: 220, build_y_mm: 220, build_z_mm: 250 }} cols={[
        { key: "name", label: "Nome" }, { key: "model", label: "Modelo" },
        { key: "build_x_mm", label: "X mm", type: "number", width: "80px" }, { key: "build_y_mm", label: "Y mm", type: "number", width: "80px" }, { key: "build_z_mm", label: "Z mm", type: "number", width: "80px" },
        { key: "materials", label: "Materiais (vírgula)", type: "list" }, { key: "color_slots", label: "Cores", type: "number", width: "70px" },
        { key: "power_kw", label: "kW", type: "number", width: "70px" }, { key: "depreciation_per_hour", label: "Depreciação R$/h", type: "number", width: "90px" },
        { key: "maintenance_per_hour", label: "Manutenção R$/h", type: "number", width: "90px" }, { key: "time_correction_factor", label: "Correção de tempo", type: "number", width: "90px" },
        { key: "slicer_printer_profile", label: "Perfil do fatiador" },
        { key: "status", label: "Status", type: "select", options: [{ value: "ativa", label: "Ativa" }, { value: "manutencao", label: "Manutenção" }, { value: "inativa", label: "Inativa" }] },
      ]} />}
      {tab === "Materiais" && <CrudTable title="Materiais (preço de referência por kg)" table="materials" pk="code" orderBy="sort" defaults={{ code: `NOVO_${Date.now() % 1000}`, name: "Novo material", price_per_kg: 100, density_g_cm3: 1.2 }} cols={[
        { key: "code", label: "Código", width: "110px" }, { key: "name", label: "Nome" }, { key: "price_per_kg", label: "R$/kg", type: "number", width: "90px" },
        { key: "difficulty_factor", label: "Fator de dificuldade", type: "number", width: "100px" }, { key: "density_g_cm3", label: "Densidade g/cm³", type: "number", width: "100px" },
        { key: "description", label: "Descrição para o cliente" }, { key: "sort", label: "Ordem", type: "number", width: "70px" }, { key: "active", label: "Ativo", type: "bool", width: "60px" },
      ]} />}
      {tab === "Cores" && <CrudTable title="Cores oferecidas" table="colors" orderBy="material_code" defaults={{ material_code: materials[0]?.value ?? "PLA", name: "Nova cor", hex: "#888888" }} cols={[
        { key: "material_code", label: "Material", type: "select", options: materials }, { key: "name", label: "Nome" }, { key: "hex", label: "Cor", type: "color" },
        { key: "visible", label: "Visível", type: "bool", width: "70px" }, { key: "allow_backorder", label: "Aceita sob encomenda", type: "bool", width: "100px" },
      ]} />}
      {tab === "Carretéis" && <CrudTable title="Carretéis (estoque e o que está carregado em cada slot)" table="spools" orderBy="created_at" defaults={{ color_id: colors[0]?.value }} cols={[
        { key: "color_id", label: "Cor", type: "select", options: colors }, { key: "brand", label: "Marca" }, { key: "cost_paid", label: "Custo pago R$", type: "number", width: "100px" },
        { key: "grams_initial", label: "g iniciais", type: "number", width: "90px" }, { key: "grams_left", label: "g restantes", type: "number", width: "90px" },
        { key: "printer_id", label: "Impressora", type: "select", options: printers }, { key: "slot", label: "Slot", type: "number", width: "60px" }, { key: "active", label: "Ativo", type: "bool", width: "60px" },
      ]} />}
      {tab === "Caixas" && <CrudTable title="Caixas de envio" table="box_sizes" orderBy="inner_x_mm" defaults={{ name: "Nova", inner_x_mm: 200, inner_y_mm: 150, inner_z_mm: 100 }} cols={[
        { key: "name", label: "Nome" }, { key: "inner_x_mm", label: "X mm", type: "number" }, { key: "inner_y_mm", label: "Y mm", type: "number" }, { key: "inner_z_mm", label: "Z mm", type: "number" },
        { key: "box_weight_g", label: "Peso caixa g", type: "number" }, { key: "active", label: "Ativa", type: "bool" },
      ]} />}
      {tab === "Cupons" && <CrudTable title="Cupons" table="coupons" pk="code" orderBy="code" defaults={{ code: `CUPOM${Date.now() % 10000}`, pct: 10 }} cols={[
        { key: "code", label: "Código" }, { key: "pct", label: "% desconto", type: "number" }, { key: "valid_until", label: "Válido até (AAAA-MM-DD)" },
        { key: "max_uses", label: "Usos máx.", type: "number" }, { key: "used", label: "Usados", type: "number" }, { key: "active", label: "Ativo", type: "bool" },
      ]} />}
    </div>
  );
}
