// Testes Deno das regras de servidor (rode: cd supabase/functions && deno test tests/)
import nodeAssert from "node:assert/strict";

// asserções mínimas sobre node:assert (o registro JSR pode não estar acessível)
const assert = (v: unknown, msg = "falhou") => nodeAssert.ok(v, msg);
const assertEquals = (a: unknown, b: unknown) => nodeAssert.deepStrictEqual(a, b);
function assertThrows(fn: () => unknown, cls?: new (...a: any[]) => Error, includes?: string) {
  nodeAssert.throws(fn, (e: Error) => (!cls || e instanceof cls) && (!includes || e.message.includes(includes)));
}
async function assertRejects(fn: () => Promise<unknown>, cls?: new (...a: any[]) => Error, includes?: string) {
  await nodeAssert.rejects(fn, (e: Error) => (!cls || e instanceof cls) && (!includes || e.message.includes(includes)));
}
import { eligiblePrinters, estimateStats, price, scaleStats, validateOptions, type Ctx, type Printer } from "../_shared/quote-engine.ts";
import { DEFAULT_SETTINGS } from "../_shared/pricing.ts";
import { fallbackTable, packageFor, quoteItems } from "../_shared/shipping.ts";
import { createPayment, ensureCustomer, fakePayments, refundPayment, webhookTokenOk } from "../_shared/asaas.ts";
import { mapLicense } from "../_shared/licenses.ts";
import { parse3MFModelXml, meshStats } from "../_shared/geometry.ts";
import { HttpError } from "../_shared/cors.ts";

const k2: Printer = {
  id: "p1", name: "Creality 4 cores", build_x_mm: 260, build_y_mm: 260, build_z_mm: 260, materials: ["PLA", "ABS"], color_slots: 4,
  power_kw: 0.2, depreciation_per_hour: 2, maintenance_per_hour: 0.5, time_correction_factor: 1, slicer_printer_profile: "creality_k2", status: "ativa",
};
const small: Printer = { ...k2, id: "p2", name: "Impressora 2", build_x_mm: 220, build_y_mm: 220, build_z_mm: 250, materials: ["PLA", "PETG"], color_slots: 1, power_kw: 0.15 };
const ctx: Ctx = {
  settings: DEFAULT_SETTINGS,
  materials: new Map([
    ["PLA", { code: "PLA", name: "PLA", price_per_kg: 115, difficulty_factor: 1, density_g_cm3: 1.24, active: true }],
    ["ABS", { code: "ABS", name: "ABS", price_per_kg: 115, difficulty_factor: 1.3, density_g_cm3: 1.04, active: true }],
    ["PETG", { code: "PETG", name: "PETG", price_per_kg: 93, difficulty_factor: 1, density_g_cm3: 1.27, active: false }],
  ]),
  printers: [k2, small],
  energyRate: 1,
  estimate: { infill_default: 15, support_factor: 1.12, overhead_h: 0.15, purge_g_per_change: 0.8, changes_per_mm: 0.2 },
  limits: { max_upload_mb: 100, max_quote_hours: 120 },
};

Deno.test("validateOptions aplica padrões e limites", () => {
  const o = validateOptions({ material: "PLA", color_ids: ["c1"] }, ctx);
  assertEquals(o.quality, "padrao");
  assertEquals(o.infill_pct, 15);
  assertEquals(o.quantity, 1);
  assertThrows(() => validateOptions({ material: "PETG", color_ids: ["c"] }, ctx), HttpError, "Material indisponível");
  assertThrows(() => validateOptions({ material: "PLA", color_ids: [] }, ctx), HttpError, "cor");
  assertThrows(() => validateOptions({ material: "PLA", color_ids: ["c"], quantity: 0 }, ctx), HttpError);
  assertThrows(() => validateOptions({ material: "PLA", color_ids: ["c"], infill_pct: 2 }, ctx), HttpError);
  assertThrows(() => validateOptions({ material: "PLA", color_ids: ["c"], quality: "ultra" as never }, ctx), HttpError);
});

Deno.test("impressora elegível respeita volume, material e número de cores", () => {
  assertEquals(eligiblePrinters(ctx, [200, 200, 200], "PLA", 1).map((p) => p.id), ["p1", "p2"]);
  assertEquals(eligiblePrinters(ctx, [200, 200, 200], "PLA", 3).map((p) => p.id), ["p1"]);
  assertEquals(eligiblePrinters(ctx, [250, 100, 100], "PETG", 1).map((p) => p.id), ["p2"]); // gira a peça para caber
  assertEquals(eligiblePrinters(ctx, [260, 100, 100], "PETG", 1).map((p) => p.id), []); // PETG só na pequena, e não cabe
  assertEquals(eligiblePrinters(ctx, [100, 100, 100], "ABS", 1).map((p) => p.id), ["p1"]);
  assertEquals(eligiblePrinters(ctx, [300, 10, 10], "PLA", 1).length, 0);
});

Deno.test("preço do servidor reproduz o exemplo do plano e o fator do ABS", () => {
  const opts = validateOptions({ material: "PLA", color_ids: ["c"] }, ctx);
  assertEquals(price(ctx, k2, opts, [120], 5).total, 84.36);
  const abs = validateOptions({ material: "ABS", color_ids: ["c"] }, ctx);
  assertEquals(price(ctx, k2, abs, [120], 5).total, 104.15);
});

Deno.test("escala e estimativa do servidor", () => {
  const s = scaleStats({ triangles: 12, volume_mm3: 1000, area_mm2: 600, bbox_mm: [10, 10, 10], watertight_hint: true }, 2);
  assertEquals(s.bbox_mm, [20, 20, 20]);
  assertEquals(s.volume_mm3, 8000);
  const est = estimateStats(ctx, s, validateOptions({ material: "PLA", color_ids: ["a", "b"] }, ctx));
  assertEquals(est.grams_by_color.length, 2);
  assert(est.hours > 0.15);
});

// banco falso mínimo para as funções que só leem
function fakeDb(tables: Record<string, unknown[]>) {
  const q = (rows: unknown[]) => {
    const b: Record<string, unknown> = {};
    const chain = () => b;
    Object.assign(b, { select: chain, eq: chain, in: chain, order: chain, then: (r: (v: unknown) => unknown) => r({ data: rows, error: null }) });
    return b;
  };
  return { from: (t: string) => q(tables[t] ?? []) } as never;
}

Deno.test("caixa de envio: menor que comporta as peças, com peso", async () => {
  const db = fakeDb({ box_sizes: [
    { name: "P", inner_x_mm: 160, inner_y_mm: 110, inner_z_mm: 60, box_weight_g: 120 },
    { name: "M", inner_x_mm: 240, inner_y_mm: 160, inner_z_mm: 110, box_weight_g: 220 },
  ] });
  const p1 = await packageFor(db, [{ bbox_mm: [50, 40, 30], grams: 100, quantity: 2 }]);
  assertEquals(p1.box, "P");
  assertEquals(p1.weight, 0.32);
  const p2 = await packageFor(db, [{ bbox_mm: [200, 100, 80], grams: 300, quantity: 1 }]);
  assertEquals(p2.box, "M");
});

Deno.test("frete de contingência usa peso cubado", () => {
  const leve = fallbackTable({ height: 10, width: 10, length: 10, weight: 0.2 });
  const grande = fallbackTable({ height: 40, width: 40, length: 40, weight: 0.2 });
  assert(grande[0].price > leve[0].price);
  assertEquals(leve[0].source, "tabela");
});

Deno.test("carrinho: recusa cotação de outro cliente", async () => {
  const db = fakeDb({ quotes: [{ id: "q1", user_id: "outro", total: 10, options: {}, grams_by_color: [] }] });
  await assertRejects(() => quoteItems(db, "eu", ["q1"]), HttpError, "não encontrado");
  await assertRejects(() => quoteItems(db, "eu", []), HttpError, "vazio");
});

Deno.test("Asaas em modo simulado não chama a rede", async () => {
  Deno.env.delete("ASAAS_API_KEY");
  Deno.env.set("ALLOW_FAKE_PAYMENTS", "true");
  assert(fakePayments());
  assertEquals(await ensureCustomer({ name: "A", email: "a@x", cpfCnpj: "1", externalReference: "u1" }), "fake_cus_u1");
  const p = await createPayment({ customer: "c", billingType: "PIX", value: 10, description: "x", externalReference: "o1" });
  assert(p.id.startsWith("fake_pay_"));
  await refundPayment(p.id); // não lança
  Deno.env.set("ALLOW_FAKE_PAYMENTS", "false");
  await assertRejects(() => ensureCustomer({ name: "A", email: "a@x", cpfCnpj: "1", externalReference: "u1" }), HttpError, "ASAAS_API_KEY");
});

Deno.test("token do webhook", () => {
  Deno.env.set("ASAAS_WEBHOOK_TOKEN", "tok");
  assert(webhookTokenOk(new Request("http://x", { headers: { "asaas-access-token": "tok" } })));
  assert(!webhookTokenOk(new Request("http://x", { headers: { "asaas-access-token": "errado" } })));
  Deno.env.set("ASAAS_WEBHOOK_TOKEN", "");
  assert(!webhookTokenOk(new Request("http://x", { headers: { "asaas-access-token": "" } })));
});

Deno.test("licenças e 3MF", () => {
  assertEquals(mapLicense("Creative Commons - Attribution - Non-Commercial"), "CC-BY-NC");
  const xml = `<model><resources><object id="1"><mesh><vertices>
    <vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/><vertex x="10" y="10" z="0"/><vertex x="0" y="10" z="0"/>
    <vertex x="0" y="0" z="10"/><vertex x="10" y="0" z="10"/><vertex x="10" y="10" z="10"/><vertex x="0" y="10" z="10"/></vertices><triangles>
    <triangle v1="0" v2="2" v3="1"/><triangle v1="0" v2="3" v3="2"/><triangle v1="4" v2="5" v3="6"/><triangle v1="4" v2="6" v3="7"/>
    <triangle v1="0" v2="1" v3="5"/><triangle v1="0" v2="5" v3="4"/><triangle v1="1" v2="2" v3="6"/><triangle v1="1" v2="6" v3="5"/>
    <triangle v1="2" v2="3" v3="7"/><triangle v1="2" v2="7" v3="6"/><triangle v1="3" v2="0" v3="4"/><triangle v1="3" v2="4" v3="7"/>
  </triangles></mesh></object></resources></model>`;
  const s = meshStats(parse3MFModelXml(xml));
  assertEquals(Math.round(s.volume_mm3), 1000);
  assert(s.watertight_hint);
});
