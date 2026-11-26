// Ações do painel com efeito financeiro, de produção ou de catálogo. Só equipe.
import { serve, json, HttpError } from "../_shared/cors.ts";
import { admin, audit, requireStaff, setting } from "../_shared/supa.ts";
import { getOrder, onPaid, rejectOrder, releaseOrder } from "../_shared/order-flow.ts";
import { fakePayments, refundPayment } from "../_shared/asaas.ts";
import { buyLabel } from "../_shared/shipping.ts";
import { notifyUser } from "../_shared/notify.ts";
import { loadCtx, price, eligiblePrinters, scaleStats, estimateStats } from "../_shared/quote-engine.ts";
import { ensureStats, type ModelRow } from "../_shared/models.ts";

const JOB_STATUSES = ["na_fila", "imprimindo", "pos_processo", "qualidade", "pronto", "falhou", "cancelado"];
const ORDER_MANUAL = ["pos_processo", "qualidade", "embalado", "enviado", "entregue", "cancelado"];

serve(async (req) => {
  const staff = await requireStaff(req);
  const { action, ...p } = await req.json();
  const db = admin();
  const now = new Date().toISOString();

  switch (action) {
    case "approve_quote":
    case "reject_quote": {
      const ok = action === "approve_quote";
      await db.from("quotes").update({ status: ok ? "pronto" : "erro", error: ok ? null : p.note ?? "Recusado na revisão" }).eq("id", p.quote_id);
      await db.from("risk_reviews").update({ decision: ok ? "aprovado" : "recusado", reviewer_id: staff.id, note: p.note ?? null, decided_at: now })
        .eq("quote_id", p.quote_id).eq("decision", "pendente");
      const { data: q } = await db.from("quotes").select("user_id").eq("id", p.quote_id).single();
      if (q) await notifyUser(q.user_id, ok ? "Seu orçamento foi liberado" : "Seu orçamento não pôde ser aceito",
        ok ? "<p>A equipe revisou o item e ele já pode ser pago no carrinho.</p>" : `<p>${p.note ?? "O item não atende à nossa política de conteúdo."}</p>`);
      await audit(staff.id, action, "quotes", p.quote_id, { note: p.note });
      return json({ ok: true });
    }
    case "approve_order":
      await releaseOrder(db, await getOrder(db, p.order_id), staff.id);
      return json({ ok: true });
    case "reject_order":
      await rejectOrder(db, await getOrder(db, p.order_id), staff.id, String(p.note ?? "Recusado na revisão"));
      return json({ ok: true });
    case "refund_order": {
      const o = await getOrder(db, p.order_id);
      if (!o.gateway_payment_id || !o.paid_at) throw new HttpError(409, "Pedido sem pagamento confirmado.");
      await refundPayment(o.gateway_payment_id, p.value ? Number(p.value) : undefined, p.note);
      await db.from("orders").update({ status: p.value && Number(p.value) < Number(o.total) ? o.status : "reembolsado", notes: [o.notes, `Reembolso ${p.value ?? "total"}: ${p.note ?? ""}`].filter(Boolean).join("\n") }).eq("id", o.id);
      await audit(staff.id, "refund", "orders", o.id, p);
      return json({ ok: true });
    }
    case "simulate_payment": {
      if (!fakePayments()) throw new HttpError(403, "Simulação só funciona com ALLOW_FAKE_PAYMENTS=true e sem chave Asaas.");
      const o = await getOrder(db, p.order_id);
      await onPaid(db, o, { billingType: p.billing_type ?? "PIX", payerName: null });
      await audit(staff.id, "simulate_payment", "orders", o.id);
      return json({ ok: true });
    }
    case "set_job_status": {
      if (!JOB_STATUSES.includes(p.status)) throw new HttpError(400, "Status inválido.");
      const { data: job } = await db.from("print_jobs").select("*").eq("id", p.job_id).single();
      const patch: Record<string, unknown> = { status: p.status };
      for (const k of ["grams_used", "hours_real", "failure_reason", "printer_id", "spool_id", "plate_group"]) if (p[k] !== undefined) patch[k] = p[k];
      await db.from("print_jobs").update(patch).eq("id", job.id);
      if (p.status === "falhou") {
        // reimpressão automática: novo trabalho na fila, com prioridade
        await db.from("print_jobs").insert({
          order_id: job.order_id, order_item_id: job.order_item_id, printer_id: job.printer_id, material_code: job.material_code,
          colors: job.colors, copies: job.copies, grams_planned: job.grams_planned, hours_planned: job.hours_planned,
          sliced_file_path: job.sliced_file_path, priority: job.priority + 5, plate_group: job.plate_group,
        });
      }
      // status do pedido acompanha os trabalhos
      const { data: all } = await db.from("print_jobs").select("status").eq("order_id", job.order_id);
      const st = (all ?? []).map((j: any) => j.status).filter((s: string) => !["falhou", "cancelado"].includes(s));
      const o = await getOrder(db, job.order_id);
      let next: string | null = null;
      if (st.length && st.every((s: string) => s === "pronto")) next = "qualidade";
      else if (st.some((s: string) => s === "imprimindo")) next = "imprimindo";
      else if (st.length && st.every((s: string) => ["pos_processo", "qualidade", "pronto"].includes(s))) next = "pos_processo";
      if (next && next !== o.status && ["na_fila", "imprimindo", "pos_processo", "reimpressao"].includes(o.status)) {
        await db.from("orders").update({ status: next }).eq("id", o.id);
        if (next === "imprimindo") await notifyUser(o.user_id, `Pedido #${o.number}: imprimindo`, "<p>Sua peça começou a ser impressa.</p>");
      }
      await audit(staff.id, "set_job_status", "print_jobs", job.id, patch);
      return json({ ok: true });
    }
    case "set_order_status": {
      if (!ORDER_MANUAL.includes(p.status)) throw new HttpError(400, "Status não pode ser definido manualmente.");
      const o = await getOrder(db, p.order_id);
      const patch: Record<string, unknown> = { status: p.status };
      if (p.status === "enviado") { patch.shipped_at = now; if (p.tracking_code) patch.tracking_code = p.tracking_code; }
      await db.from("orders").update(patch).eq("id", o.id);
      if (["embalado", "enviado", "entregue"].includes(p.status)) {
        await notifyUser(o.user_id, `Pedido #${o.number}: ${p.status}`,
          p.status === "enviado" ? `<p>Seu pedido foi enviado.${p.tracking_code ? ` Rastreio: <b>${p.tracking_code}</b>` : ""}</p>` : `<p>Atualização do seu pedido: <b>${p.status}</b>.</p>`);
      }
      await audit(staff.id, "set_order_status", "orders", o.id, patch);
      return json({ ok: true });
    }
    case "buy_label": {
      const o = await getOrder(db, p.order_id);
      const svc = o.shipping_service ?? {};
      if (svc.source !== "melhorenvio") throw new HttpError(400, "Frete por tabela: gere a etiqueta manualmente e informe o rastreio.");
      const store = await setting<Record<string, string>>("shipping", {});
      const { data: prof } = await db.from("profiles").select("full_name, document, phone").eq("id", o.user_id).single();
      const { data: u } = await db.auth.admin.getUserById(o.user_id);
      const a = o.address;
      const label = await buyLabel({
        serviceId: svc.id, pkg: svc.package, insurance: Number(o.subtotal),
        from: { name: store.sender_name ?? "", phone: store.sender_phone ?? "", email: store.sender_email ?? "", document: store.sender_document ?? "",
          address: store.sender_street ?? "", number: store.sender_number ?? "", district: store.sender_district ?? "", city: store.sender_city ?? "",
          state_abbr: store.sender_state ?? "", postal_code: store.origin_postal_code ?? "" },
        to: { name: a.recipient, phone: prof?.phone ?? "", email: u?.user?.email ?? "", document: prof?.document ?? "", address: a.street, number: a.number,
          complement: a.complement ?? "", district: a.district ?? "", city: a.city, state_abbr: a.state, postal_code: a.postal_code },
        products: [{ name: `Pedido ${o.number} — peças impressas em 3D`, quantity: 1, unitary_value: Number(o.subtotal) }],
      });
      await db.from("orders").update({ label_url: label.labelUrl, shipping_provider_id: label.shipmentId, tracking_code: label.tracking ?? o.tracking_code }).eq("id", o.id);
      await audit(staff.id, "buy_label", "orders", o.id, label);
      return json(label);
    }
    case "adjust_credits": {
      const delta = Math.trunc(Number(p.delta));
      if (!delta || !p.note) throw new HttpError(400, "Informe o valor e a justificativa.");
      await db.from("credit_ledger").insert({ user_id: p.user_id, delta, reason: "ajuste", note: p.note, created_by: staff.id });
      await audit(staff.id, "adjust_credits", "credit_ledger", p.user_id, { delta, note: p.note });
      return json({ ok: true });
    }
    case "send_proposal": {
      const price = Number(p.price), days = Math.round(Number(p.days));
      if (!(price > 0) || !(days > 0) || !String(p.scope ?? "").trim()) throw new HttpError(400, "Preço, prazo e escopo são obrigatórios.");
      const { data: r } = await db.from("modeling_requests").select("*").eq("id", p.request_id).single();
      await db.from("modeling_proposals").insert({ request_id: r.id, price, days, scope: p.scope, created_by: staff.id });
      await db.from("modeling_requests").update({ status: "proposta_enviada" }).eq("id", r.id);
      await notifyUser(r.user_id, "Sua proposta de modelagem chegou", `<p>Proposta para <b>${r.title}</b>: R$ ${price.toFixed(2)} em ${days} dias úteis. Aprove e pague na sua conta.</p>`);
      return json({ ok: true });
    }
    case "deliver_modeling": {
      const { data: prop } = await db.from("modeling_proposals").select("*, request:modeling_requests(user_id, title)").eq("id", p.proposal_id).single();
      const { data: model } = await db.from("models").select("file_path, file_name").eq("id", p.model_id).single();
      if (!model) throw new HttpError(404, "Modelo não encontrado.");
      // copia para a pasta do cliente, que só lê a própria pasta no armazenamento
      const dest = `${prop.request.user_id}/modelagem/${prop.id}-${model.file_name}`;
      const cp = await db.storage.from("models").copy(model.file_path, dest);
      if (cp.error) throw new HttpError(500, `Falha ao copiar o arquivo: ${cp.error.message}`);
      await db.from("models").update({ owner_id: prop.request.user_id, in_library: true, file_path: dest }).eq("id", p.model_id);
      await db.from("modeling_proposals").update({ delivered_model_id: p.model_id }).eq("id", prop.id);
      await db.from("modeling_requests").update({ status: "entregue" }).eq("id", prop.request_id);
      await notifyUser(prop.request.user_id, "Seu modelo 3D está pronto", `<p>O modelo de <b>${prop.request.title}</b> está na sua biblioteca. Você já pode pedir a impressão.</p>`);
      return json({ ok: true });
    }
    case "price_variants": {
      // recalcula o preço exibido das variantes (todas ou de um item)
      const ctx = await loadCtx(db);
      let q = db.from("catalog_variants").select("*, item:catalog_items(model_id)").eq("active", true);
      if (p.item_id) q = q.eq("item_id", p.item_id);
      const { data: vs } = await q;
      let n = 0;
      for (const v of (vs ?? []) as any[]) {
        if (!v.hours || !(v.grams_by_color ?? []).length) continue;
        const { data: m } = await db.from("models").select("stats").eq("id", v.item?.model_id).maybeSingle();
        const bbox = m?.stats ? scaleStats(m.stats, Number(v.scale)).bbox_mm : [1, 1, 1] as [number, number, number];
        const pr = eligiblePrinters(ctx, bbox, v.material_code, v.colors_count)[0] ?? ctx.printers[0];
        if (!pr) continue;
        const opts = { material: v.material_code, quality: v.quality, infill_pct: v.infill_pct, color_ids: Array(v.colors_count).fill("x"), scale: 1, quantity: 1, video: false, urgent: false };
        const b = price(ctx, pr, opts as any, v.grams_by_color.map(Number), Number(v.hours));
        await db.from("catalog_variants").update({ price: b.unit_price }).eq("id", v.id);
        n++;
      }
      return json({ updated: n });
    }
    case "estimate_variant": {
      // preenche gramas e horas da variante pela geometria (o operador pode sobrescrever com o número do fatiador)
      const ctx = await loadCtx(db);
      const { data: v } = await db.from("catalog_variants").select("*, item:catalog_items(model_id)").eq("id", p.variant_id).single();
      const { data: m } = await db.from("models").select("*").eq("id", v.item?.model_id).maybeSingle();
      if (!m) throw new HttpError(400, "Item sem arquivo de modelo.");
      const model = await ensureStats(db, m as ModelRow, 200);
      const opts = { material: v.material_code, quality: v.quality, infill_pct: v.infill_pct, color_ids: Array(v.colors_count).fill("x"), scale: Number(v.scale), quantity: 1, video: false, urgent: false };
      const est = estimateStats(ctx, scaleStats(model.stats!, Number(v.scale)), opts as any);
      await db.from("catalog_variants").update({ grams_by_color: est.grams_by_color, hours: est.hours }).eq("id", v.id);
      return json(est);
    }
    default:
      throw new HttpError(400, `Ação desconhecida: ${action}`);
  }
});
