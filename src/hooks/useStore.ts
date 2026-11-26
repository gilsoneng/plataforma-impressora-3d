import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { DEFAULT_SETTINGS, type PricingSettings } from "@shared/pricing.ts";

export interface Material { code: string; name: string; price_per_kg: number; difficulty_factor: number; density_g_cm3: number; description: string | null; active: boolean; sort: number }
export interface ColorOpt { id: string; material_code: string; name: string; hex: string; state: "carregada" | "em_estoque" | "sob_encomenda" }
export interface Printer { id: string; name: string; build_x_mm: number; build_y_mm: number; build_z_mm: number; materials: string[]; color_slots: number; power_kw: number; depreciation_per_hour: number; maintenance_per_hour: number; time_correction_factor: number; status: string }

export interface StoreData { materials: Material[]; colors: ColorOpt[]; printers: Printer[]; settings: PricingSettings; maxSlots: number; loading: boolean }

let cache: Omit<StoreData, "loading"> | null = null;

/** Cadastros públicos usados na vitrine e na estimativa do navegador. */
export function useStore(): StoreData {
  const [d, setD] = useState<Omit<StoreData, "loading"> | null>(cache);
  useEffect(() => {
    if (cache) return;
    (async () => {
      const [m, c, p, s] = await Promise.all([
        supabase.from("materials").select("*").eq("active", true).order("sort"),
        supabase.from("available_colors").select("*").order("name"),
        supabase.from("printers").select("*").eq("status", "ativa"),
        supabase.from("pricing_settings").select("data, version").eq("active", true).maybeSingle(),
      ]);
      const printers = (p.data ?? []) as Printer[];
      cache = {
        materials: (m.data ?? []) as Material[],
        colors: (c.data ?? []) as ColorOpt[],
        printers,
        settings: { ...DEFAULT_SETTINGS, ...((s.data?.data as object) ?? {}), version: s.data?.version ?? 1 },
        maxSlots: Math.max(1, ...printers.map((x) => x.color_slots)),
      };
      setD(cache);
    })();
  }, []);
  return d ? { ...d, loading: false } : { materials: [], colors: [], printers: [], settings: DEFAULT_SETTINGS, maxSlots: 1, loading: true };
}

export const invalidateStore = () => { cache = null; };
