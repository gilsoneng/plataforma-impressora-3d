// Transições de pedido com efeito financeiro ou de produção. Só servidor.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.4";
import { DEFAULT_RISK, scoreRisk, type RiskSettings } from "./risk.ts";
import { refundPayment } from "./asaas.ts";
import { notifyUser, STATUS_LABEL } from "./notify.ts";
import { setting, audit } from "./supa.ts";
import { HttpError } from "./cors.ts";
import { CREDIT_PACKS } from "./credits.ts";

type Order = Record<string, any>;

export async function getOrder(db: SupabaseClient, id: string): Promise<Order> {
  const { data } = await db.from("orders").select("*").eq("id", id).maybeSingle();
  if (!data) throw new HttpError(404, "Pedido não encontrado.");
  return data;
}

async function setStatus(db: SupabaseClient, order: Order, status: string, extra: Record<string, unknown> = {}) {
  await db.from("orders").update({ status, ...extra }).eq("id", order.id);
  await notifyUser(order.user_id, `Pedido #${order.number}: ${STATUS_LABEL[status] ?? status}`,
    `<p>Seu pedido <b>#${order.number}</b> agora está: <b>${STATUS_LABEL[status] ?? status}</b>.</p>`);
}

export async function onPaid(db: SupabaseClient, order: Order, info: { billingType?: string; payerName?: string | null }) {
  if (!["aguardando_pagamento"].includes(order.status)) return; // idempotente
  const paidAt = new Date().toISOString();

  if (order.kind === "creditos") {
    const pack = CREDIT_PACKS.find((p) => p.code === order.credit_pack);
    if (pack) {
      await db.from("credit_ledger").insert([
        { user_id: order.user_id, delta: pack.credits, reason: "compra", ref_type: "order", ref_id: order.id },
        ...(pack.bonus ? [{ user_id: order.user_id, delta: pack.bonus, reason: "bonus", ref_type: "order", ref_id: order.id }] : []),
      ]);
    }
    await setStatus(db, order, "entregue", { paid_at: paidAt, billing_type: info.billingType ?? order.billing_type });
    return;
  }

  if (order.kind === "modelagem") {
    await db.from("modeling_proposals").update({ status: "paga" }).eq("id", order.modeling_proposal_id);
    const { data: prop } = await db.from("modeling_proposals").select("request_id").eq("id", order.modeling_proposal_id).maybeSingle();
    if (prop) await db.from("modeling_requests").update({ status: "em_modelagem" }).eq("id", prop.request_id);
    await setStatus(db, order, "liberado", { paid_at: paidAt, billing_type: info.billingType ?? order.billing_type });
    return;
  }

  await db.from("orders").update({ status: "pago", paid_at: paidAt, billing_type: info.billingType ?? order.billing_type, payer_name: info.payerName ?? null }).eq("id", order.id);

  // Portão 4 — risco
  const risk = await setting<RiskSettings>("risk", DEFAULT_RISK);
  const [{ data: items }, { data: prof }, { data: prev }, { data: u }, { data: cb }] = await Promise.all([
    db.from("order_items").select("quantity, urgent, quote:quotes(kind, hours, flags)").eq("order_id", order.id),
    db.from("profiles").select("full_name").eq("id", order.user_id).maybeSingle(),
    db.from("orders").select("status").eq("user_id", order.user_id).neq("id", order.id),
    db.auth.admin.getUserById(order.user_id),
    db.from("orders").select("id").eq("user_id", order.user_id).ilike("notes", "%[contestação]%"),
  ]);
  const its = (items ?? []) as any[];
  const created = u?.user?.created_at ? new Date(u.user.created_at) : new Date();
  const result = scoreRisk({
    order_total: Number(order.total),
    total_print_hours: its.reduce((a, i) => a + Number(i.quote?.hours ?? 0) * i.quantity, 0),
    billing_type: (info.billingType ?? order.billing_type ?? "UNDEFINED") as any,
    account_age_days: (Date.now() - created.getTime()) / 86_400_000,
    previous_paid_orders: (prev ?? []).filter((o: any) => !["aguardando_pagamento", "cancelado", "recusado"].includes(o.status)).length,
    previous_chargebacks: (cb ?? []).length,
    payer_name: info.payerName,
    profile_name: prof?.full_name,
    urgent: its.some((i) => i.urgent),
    has_ai_model: its.some((i) => i.quote?.kind === "ia"),
    has_flagged_content: its.some((i) => (i.quote?.flags ?? []).length > 0),
    failed_payment_attempts: order.failed_payment_attempts ?? 0,
    address_changed_after_payment: false,
  }, risk);

  await db.from("orders").update({ risk: result }).eq("id", order.id);
  const fresh = await getOrder(db, order.id);
  if (result.decision === "liberado") return await releaseOrder(db, fresh, null);
  if (result.decision === "recusado") return await rejectOrder(db, fresh, null, "Recusado pela análise de risco: " + result.reasons.join("; "));
  await db.from("risk_reviews").insert({ order_id: order.id, gate: 4, score: result.score, reasons: result.reasons });
  await setStatus(db, fresh, "em_revisao");
}

/** Cria os trabalhos de impressão e põe o pedido na fila. */
export async function releaseOrder(db: SupabaseClient, order: Order, actor: string | null) {
  if (!["pago", "em_revisao"].includes(order.status)) throw new HttpError(409, `Pedido em "${order.status}" não pode ser liberado.`);
  const { data: items } = await db.from("order_items").select("id, quantity, quote:quotes(printer_id, hours, grams_by_color, options, sliced_file_path)").eq("order_id", order.id);
  const jobs = ((items ?? []) as any[]).map((i) => ({
    order_id: order.id,
    order_item_id: i.id,
    printer_id: i.quote?.printer_id ?? null,
    material_code: i.quote?.options?.material ?? null,
    colors: i.quote?.options?.color_ids ?? [],
    copies: i.quantity,
    grams_planned: (i.quote?.grams_by_color ?? []).reduce((a: number, g: number) => a + Number(g), 0) * i.quantity,
    hours_planned: Number(i.quote?.hours ?? 0) * i.quantity,
    sliced_file_path: i.quote?.sliced_file_path ?? null,
    priority: i.quote?.options?.urgent ? 10 : 0,
  }));
  if (jobs.length) await db.from("print_jobs").insert(jobs);
  await db.from("risk_reviews").update({ decision: "aprovado", reviewer_id: actor, decided_at: new Date().toISOString() })
    .eq("order_id", order.id).eq("decision", "pendente");
  if (actor) await audit(actor, "liberar_pedido", "orders", order.id);
  await setStatus(db, order, "na_fila");
}

export async function rejectOrder(db: SupabaseClient, order: Order, actor: string | null, reason: string) {
  if (order.gateway_payment_id && order.paid_at) await refundPayment(order.gateway_payment_id, undefined, reason);
  await db.from("risk_reviews").update({ decision: "recusado", reviewer_id: actor, note: reason, decided_at: new Date().toISOString() })
    .eq("order_id", order.id).eq("decision", "pendente");
  if (actor) await audit(actor, "recusar_pedido", "orders", order.id, { reason });
  await setStatus(db, order, order.paid_at ? "reembolsado" : "recusado", { notes: [order.notes, reason].filter(Boolean).join("\n") });
}
