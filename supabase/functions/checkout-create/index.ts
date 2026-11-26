// Cria pedido + cobrança. Recalcula tudo no servidor: total, frete, cupom.
import { serve, json, HttpError } from "../_shared/cors.ts";
import { admin, requireUser, setting } from "../_shared/supa.ts";
import { packageFor, quoteItems, quoteShipping } from "../_shared/shipping.ts";
import { createPayment, ensureCustomer, type BillingType } from "../_shared/asaas.ts";
import { CREDIT_PACKS } from "../_shared/credits.ts";
import { round2 } from "../_shared/pricing.ts";

const onlyDigits = (s: unknown) => String(s ?? "").replace(/\D/g, "");

serve(async (req) => {
  const user = await requireUser(req);
  const b = await req.json();
  const db = admin();
  const appUrl = String(b.return_url ?? "").startsWith("http") ? String(b.return_url) : undefined;
  const billing = (["PIX", "CREDIT_CARD", "BOLETO", "UNDEFINED"].includes(b.billing_type) ? b.billing_type : "UNDEFINED") as BillingType;
  if (b.accept_terms !== true) throw new HttpError(400, "É preciso aceitar os termos e a política de trocas.");

  // Dados do pagador
  const { data: prof } = await db.from("profiles").select("*").eq("id", user.id).single();
  const name = String(b.full_name ?? prof?.full_name ?? "").trim();
  const document = onlyDigits(b.document ?? prof?.document);
  if (name.length < 3) throw new HttpError(400, "Informe o nome completo.");
  if (![11, 14].includes(document.length)) throw new HttpError(400, "Informe um CPF ou CNPJ válido.");
  await db.from("profiles").update({ full_name: name, document, phone: b.phone ?? prof?.phone ?? null }).eq("id", user.id);

  const kind = String(b.kind ?? "impressao");
  let subtotal = 0, shipping = 0, discount = 0;
  let description = "";
  let address: unknown = null, shippingService: unknown = null, items: any[] = [];
  let creditPack: string | null = null, proposalId: string | null = null;
  let couponCode: string | null = null;

  if (kind === "impressao") {
    const { quotes, items: pkgItems, subtotal: sub } = await quoteItems(db, user.id, b.quote_ids);
    for (const q of quotes) {
      if (q.status !== "pronto") throw new HttpError(409, q.status === "revisao" || q.status === "bloqueado"
        ? "Um item aguarda revisão da equipe antes do pagamento." : "Um item do carrinho não está pronto ou já foi usado.");
      if (new Date(q.expires_at) < new Date()) throw new HttpError(409, "Um orçamento venceu. Recalcule o item.");
    }
    subtotal = round2(sub);
    const a = b.address ?? {};
    const cep = onlyDigits(a.postal_code);
    for (const f of ["recipient", "street", "number", "city", "state"]) if (!String(a[f] ?? "").trim()) throw new HttpError(400, "Endereço incompleto.");
    if (cep.length !== 8) throw new HttpError(400, "CEP inválido.");
    address = { ...a, postal_code: cep, state: String(a.state).toUpperCase().slice(0, 2) };
    const cfg = await setting<{ origin_postal_code: string }>("shipping", { origin_postal_code: "00000000" });
    const pkg = await packageFor(db, pkgItems);
    const opts = await quoteShipping(cfg.origin_postal_code, cep, pkg, subtotal);
    const chosen = opts.find((o) => o.id === String(b.shipping_option_id));
    if (!chosen) throw new HttpError(409, "Opção de frete expirou. Escolha de novo.");
    shipping = chosen.price;
    shippingService = { ...chosen, package: pkg };
    if (b.coupon) {
      const { data: c } = await db.from("coupons").select("*").eq("code", String(b.coupon).toUpperCase()).maybeSingle();
      const valid = c && c.active && (!c.valid_until || new Date(c.valid_until) > new Date()) && (c.max_uses == null || c.used < c.max_uses);
      if (!valid) throw new HttpError(400, "Cupom inválido ou expirado.");
      discount = round2(subtotal * (Number(c.pct) / 100));
      couponCode = c.code;
    }
    items = quotes.map((q) => ({
      quote_id: q.id,
      description: describe(q),
      quantity: q.options.quantity,
      unit_price: Number(q.breakdown?.unit_price ?? q.total),
      total: Number(q.total),
      video: !!q.options.video,
      urgent: !!q.options.urgent,
    }));
    description = `Impressão 3D — ${items.length} item(ns)`;
  } else if (kind === "creditos") {
    const pack = CREDIT_PACKS.find((p) => p.code === b.pack);
    if (!pack) throw new HttpError(400, "Pacote inválido.");
    subtotal = pack.price;
    creditPack = pack.code;
    items = [{ description: `${pack.credits} créditos de IA${pack.bonus ? ` + ${pack.bonus} de bônus` : ""}`, quantity: 1, unit_price: pack.price, total: pack.price }];
    description = items[0].description;
  } else if (kind === "modelagem") {
    const { data: p } = await db.from("modeling_proposals").select("*, request:modeling_requests(user_id, title)").eq("id", b.proposal_id).maybeSingle();
    if (!p || p.request?.user_id !== user.id) throw new HttpError(404, "Proposta não encontrada.");
    if (p.status !== "enviada" && p.status !== "aceita") throw new HttpError(409, "Proposta já paga ou recusada.");
    await db.from("modeling_proposals").update({ status: "aceita" }).eq("id", p.id);
    await db.from("modeling_requests").update({ status: "aceito" }).eq("id", p.request_id);
    subtotal = Number(p.price);
    proposalId = p.id;
    items = [{ description: `Modelagem 3D: ${p.request.title}`, quantity: 1, unit_price: subtotal, total: subtotal }];
    description = items[0].description;
  } else {
    throw new HttpError(400, "Tipo de pedido inválido.");
  }

  const total = round2(subtotal + shipping - discount);
  const { data: order, error } = await db.from("orders").insert({
    user_id: user.id, kind, subtotal, shipping_cost: shipping, discount, total, coupon_code: couponCode, address,
    shipping_service: shippingService, billing_type: billing, credit_pack: creditPack, modeling_proposal_id: proposalId,
    video_consent: !!b.video_consent, terms_accepted_at: new Date().toISOString(),
    terms_ip: req.headers.get("x-forwarded-for")?.split(",")[0] ?? null,
  }).select().single();
  if (error) throw error;
  await db.from("order_items").insert(items.map((i) => ({ ...i, order_id: order.id })));
  if (kind === "impressao") {
    await db.from("quotes").update({ status: "usado" }).in("id", b.quote_ids);
    if (couponCode) await db.rpc("increment_coupon", { _code: couponCode }).then(() => null, () => null);
  }

  try {
    const customer = await ensureCustomer({ name, email: user.email ?? "", cpfCnpj: document, phone: b.phone, externalReference: user.id });
    const pay = await createPayment({
      customer, billingType: billing, value: total, description: `Pedido #${order.number} — ${description}`, externalReference: order.id,
      successUrl: appUrl ? `${appUrl.replace(/\/$/, "")}/pedidos/${order.id}` : undefined,
    });
    await db.from("orders").update({ gateway_payment_id: pay.id, invoice_url: pay.invoiceUrl || null, pix_payload: pay.pixPayload ?? null, pix_qr_base64: pay.pixQrBase64 ?? null }).eq("id", order.id);
    return json({ order_id: order.id, number: order.number, total, invoice_url: pay.invoiceUrl, pix_payload: pay.pixPayload, pix_qr_base64: pay.pixQrBase64, simulated: pay.id.startsWith("fake_") });
  } catch (e) {
    // Desfaz: pedido cancelado, cotações voltam a valer
    await db.from("orders").update({ status: "cancelado", notes: `Falha ao criar cobrança: ${(e as Error).message}` }).eq("id", order.id);
    if (kind === "impressao") await db.from("quotes").update({ status: "pronto" }).in("id", b.quote_ids);
    throw e;
  }
});

function describe(q: any): string {
  const o = q.options ?? {};
  const what = q.kind === "nome" ? `Nome 3D "${o.name_params?.text ?? ""}"` : q.kind === "catalogo" ? "Item da galeria" : q.kind === "ia" ? "Modelo criado com IA" : "Peça enviada";
  return `${what} · ${o.material} · ${o.color_ids?.length ?? 1} cor(es) · ${o.quality}${o.video ? " · com vídeo" : ""}${o.urgent ? " · urgente" : ""}`;
}
