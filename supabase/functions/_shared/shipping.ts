// Frete via Melhor Envio. Sem MELHORENVIO_TOKEN, usa tabela de contingência (marcada como tal).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.4";
import { HttpError } from "./cors.ts";

const base = () => Deno.env.get("MELHORENVIO_BASE_URL") || "https://sandbox.melhorenvio.com.br";
const token = () => Deno.env.get("MELHORENVIO_TOKEN") || "";
const ua = () => Deno.env.get("MELHORENVIO_USER_AGENT") || "Plataforma Impressora 3D (contato@exemplo.com)";

export interface Pkg { height: number; width: number; length: number; weight: number } // cm e kg
export interface ShippingOption { id: string; name: string; company: string; price: number; days: number; source: "melhorenvio" | "tabela" }

interface Box { name: string; inner_x_mm: number; inner_y_mm: number; inner_z_mm: number; box_weight_g: number }

/** Escolhe a menor caixa que comporta todas as peças (bbox) com 30% de folga para proteção. */
export async function packageFor(db: SupabaseClient, items: { bbox_mm: number[]; grams: number; quantity: number }[]): Promise<Pkg & { box: string }> {
  const { data } = await db.from("box_sizes").select("*").eq("active", true);
  const boxes = ((data ?? []) as Box[]).sort((a, b) => a.inner_x_mm * a.inner_y_mm * a.inner_z_mm - b.inner_x_mm * b.inner_y_mm * b.inner_z_mm);
  const vol = items.reduce((a, i) => a + i.bbox_mm[0] * i.bbox_mm[1] * i.bbox_mm[2] * i.quantity, 0) * 1.3;
  const largest = items.map((i) => [...i.bbox_mm].sort((x, y) => x - y)).reduce((a, b) => a.map((v, k) => Math.max(v, b[k])), [0, 0, 0]);
  const fit = boxes.find((b) => {
    const d = [b.inner_x_mm, b.inner_y_mm, b.inner_z_mm].sort((x, y) => x - y);
    return d[0] >= largest[0] && d[1] >= largest[1] && d[2] >= largest[2] && d[0] * d[1] * d[2] >= vol;
  }) ?? boxes[boxes.length - 1];
  if (!fit) throw new HttpError(500, "Nenhuma caixa cadastrada.");
  const grams = items.reduce((a, i) => a + i.grams * i.quantity, 0) + Number(fit.box_weight_g);
  return {
    box: fit.name,
    length: Math.ceil(fit.inner_x_mm / 10) + 1,
    width: Math.ceil(fit.inner_y_mm / 10) + 1,
    height: Math.ceil(fit.inner_z_mm / 10) + 1,
    weight: Math.max(0.1, Math.round(grams) / 1000),
  };
}

export async function quoteShipping(fromCep: string, toCep: string, pkg: Pkg, insurance: number): Promise<ShippingOption[]> {
  if (!/^\d{8}$/.test(toCep)) throw new HttpError(400, "CEP inválido.");
  if (!token()) return fallbackTable(pkg);
  const res = await fetch(`${base()}/api/v2/me/shipment/calculate`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${token()}`, "User-Agent": ua() },
    body: JSON.stringify({ from: { postal_code: fromCep }, to: { postal_code: toCep }, package: pkg, options: { insurance_value: insurance, receipt: false, own_hand: false } }),
  });
  if (!res.ok) {
    console.error("Melhor Envio", res.status, await res.text());
    throw new HttpError(502, "Não foi possível cotar o frete agora.");
  }
  const list = (await res.json()) as { id: number; name: string; price?: string; custom_price?: string; delivery_time?: number; custom_delivery_time?: number; error?: string; company?: { name: string } }[];
  return list
    .filter((o) => !o.error && (o.custom_price ?? o.price))
    .map((o) => ({
      id: String(o.id),
      name: o.name,
      company: o.company?.name ?? "",
      price: Number(o.custom_price ?? o.price),
      days: Number(o.custom_delivery_time ?? o.delivery_time ?? 0),
      source: "melhorenvio" as const,
    }))
    .sort((a, b) => a.price - b.price);
}

/** Tabela de contingência enquanto o Melhor Envio não está configurado. */
export function fallbackTable(pkg: Pkg): ShippingOption[] {
  const cubic = (pkg.height * pkg.width * pkg.length) / 6000;
  const kg = Math.max(pkg.weight, cubic);
  return [
    { id: "tabela-economico", name: "Econômico (estimativa)", company: "Tabela", price: Math.round((22 + 9 * kg) * 100) / 100, days: 9, source: "tabela" },
    { id: "tabela-expresso", name: "Expresso (estimativa)", company: "Tabela", price: Math.round((36 + 14 * kg) * 100) / 100, days: 4, source: "tabela" },
  ];
}

/** Compra a etiqueta: carrinho → checkout → gerar → imprimir. Retorna id do envio e URL da etiqueta. */
export async function buyLabel(args: {
  serviceId: string; pkg: Pkg; insurance: number;
  from: Record<string, string>; to: Record<string, string>; products: { name: string; quantity: number; unitary_value: number }[];
}): Promise<{ shipmentId: string; labelUrl: string; tracking: string | null }> {
  if (!token()) throw new HttpError(400, "Melhor Envio não configurado: gere a etiqueta manualmente.");
  const h = { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${token()}`, "User-Agent": ua() };
  const post = async (path: string, body: unknown) => {
    const r = await fetch(`${base()}${path}`, { method: "POST", headers: h, body: JSON.stringify(body) });
    const t = await r.text();
    if (!r.ok) throw new HttpError(502, `Melhor Envio (${path}): ${t.slice(0, 200)}`);
    return t ? JSON.parse(t) : {};
  };
  const cart = await post("/api/v2/me/cart", {
    service: Number(args.serviceId), from: args.from, to: args.to, products: args.products,
    volumes: [{ height: args.pkg.height, width: args.pkg.width, length: args.pkg.length, weight: args.pkg.weight }],
    options: { insurance_value: args.insurance, receipt: false, own_hand: false, non_commercial: false },
  });
  const id = String(cart.id);
  await post("/api/v2/me/shipment/checkout", { orders: [id] });
  await post("/api/v2/me/shipment/generate", { orders: [id] });
  const printed = await post("/api/v2/me/shipment/print", { mode: "public", orders: [id] });
  let tracking: string | null = null;
  try {
    const tr = await post("/api/v2/me/shipment/tracking", { orders: [id] });
    tracking = tr?.[id]?.tracking ?? null;
  } catch { /* rastreio pode demorar a existir */ }
  return { shipmentId: id, labelUrl: printed.url ?? "", tracking };
}

/** Carrega as cotações do carrinho do cliente e calcula itens para o pacote. */
export async function quoteItems(db: SupabaseClient, userId: string, ids: string[]) {
  if (!Array.isArray(ids) || !ids.length) throw new HttpError(400, "Carrinho vazio.");
  const { data } = await db.from("quotes").select("*").in("id", ids);
  const qs = (data ?? []) as any[];
  if (qs.length !== new Set(ids).size || qs.some((q) => q.user_id !== userId)) throw new HttpError(404, "Item do carrinho não encontrado.");
  const items = qs.map((q) => ({
    bbox_mm: q.breakdown?.bbox_mm ?? [100, 100, 50],
    grams: (q.grams_by_color ?? []).reduce((a: number, g: number) => a + Number(g), 0),
    quantity: q.options?.quantity ?? 1,
  }));
  return { quotes: qs, items, subtotal: qs.reduce((a, q) => a + Number(q.total ?? 0), 0) };
}
