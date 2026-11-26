// Webhook da Asaas. Única porta que muda um pedido para "pago".
// Configure no painel Asaas: URL = <SUPABASE_URL>/functions/v1/payment-webhook, token = ASAAS_WEBHOOK_TOKEN.
import { serve, json, HttpError } from "../_shared/cors.ts";
import { admin } from "../_shared/supa.ts";
import { webhookTokenOk } from "../_shared/asaas.ts";
import { getOrder, onPaid } from "../_shared/order-flow.ts";
import { notifyUser } from "../_shared/notify.ts";

serve(async (req) => {
  if (!webhookTokenOk(req)) throw new HttpError(401, "token inválido");
  const ev = await req.json();
  const db = admin();
  const eventId = String(ev.id ?? `${ev.event}:${ev.payment?.id}:${ev.payment?.status}`);
  const { error: dup } = await db.from("payment_events").insert({
    provider: "asaas", event_id: eventId, event_type: String(ev.event), gateway_payment_id: ev.payment?.id ?? null, payload: ev,
  });
  if (dup) {
    if (dup.code === "23505") return json({ duplicate: true });
    throw dup;
  }
  const done = (error?: string) => db.from("payment_events").update({ processed_at: new Date().toISOString(), error: error ?? null }).eq("provider", "asaas").eq("event_id", eventId);

  const pay = ev.payment ?? {};
  const { data: o } = await db.from("orders").select("id").eq("gateway_payment_id", pay.id).maybeSingle();
  if (!o) { await done("pedido não encontrado"); return json({ ok: true }); }
  const order = await getOrder(db, o.id);

  switch (ev.event) {
    case "PAYMENT_RECEIVED":
    case "PAYMENT_CONFIRMED": {
      if (Number(pay.value) + 0.01 < Number(order.total)) { await done("valor menor que o pedido"); break; }
      await onPaid(db, order, { billingType: pay.billingType, payerName: null });
      await done();
      break;
    }
    case "PAYMENT_CREDIT_CARD_CAPTURE_REFUSED":
    case "PAYMENT_REPROVED_BY_RISK_ANALYSIS": {
      await db.from("orders").update({ failed_payment_attempts: (order.failed_payment_attempts ?? 0) + 1 }).eq("id", order.id);
      await done();
      break;
    }
    case "PAYMENT_REFUNDED": {
      await db.from("orders").update({ status: "reembolsado" }).eq("id", order.id);
      await done();
      break;
    }
    case "PAYMENT_CHARGEBACK_REQUESTED":
    case "PAYMENT_CHARGEBACK_DISPUTE": {
      await db.from("orders").update({ notes: [order.notes, "[contestação] aberta no cartão"].filter(Boolean).join("\n") }).eq("id", order.id);
      await db.from("risk_reviews").insert({ order_id: order.id, gate: 4, reasons: ["Contestação aberta: montar dossiê de provas"] });
      await done();
      break;
    }
    case "PAYMENT_OVERDUE":
    case "PAYMENT_DELETED": {
      if (order.status === "aguardando_pagamento") {
        await db.from("orders").update({ status: "cancelado" }).eq("id", order.id);
        await notifyUser(order.user_id, `Pedido #${order.number} cancelado`, "<p>O pagamento não foi concluído no prazo. Você pode refazer o pedido quando quiser.</p>");
      }
      await done();
      break;
    }
    default:
      await done("evento ignorado");
  }
  return json({ ok: true });
});
