// Asaas (Pix, cartão e boleto). Docs: https://docs.asaas.com
// Sem ASAAS_API_KEY e com ALLOW_FAKE_PAYMENTS=true, gera cobranças simuladas para teste.
import { HttpError } from "./cors.ts";

const base = () => Deno.env.get("ASAAS_BASE_URL") || "https://api-sandbox.asaas.com/v3";
const apiKey = () => Deno.env.get("ASAAS_API_KEY") || "";
export const fakePayments = () => !apiKey() && Deno.env.get("ALLOW_FAKE_PAYMENTS") === "true";

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${base()}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", access_token: apiKey(), "User-Agent": "plataforma-impressora-3d", ...(init.headers ?? {}) },
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const msg = body?.errors?.[0]?.description ?? `Asaas respondeu ${res.status}`;
    throw new HttpError(502, `Pagamento: ${msg}`);
  }
  return body as T;
}

export interface Customer { name: string; email: string; cpfCnpj: string; phone?: string | null; externalReference: string }

export async function ensureCustomer(c: Customer): Promise<string> {
  if (fakePayments()) return `fake_cus_${c.externalReference}`;
  if (!apiKey()) throw new HttpError(500, "Gateway de pagamento não configurado (ASAAS_API_KEY).");
  const found = await call<{ data: { id: string }[] }>(`/customers?externalReference=${encodeURIComponent(c.externalReference)}`);
  if (found.data?.length) return found.data[0].id;
  const created = await call<{ id: string }>("/customers", {
    method: "POST",
    body: JSON.stringify({ name: c.name, email: c.email, cpfCnpj: c.cpfCnpj, mobilePhone: c.phone ?? undefined, externalReference: c.externalReference, notificationDisabled: true }),
  });
  return created.id;
}

export type BillingType = "PIX" | "CREDIT_CARD" | "BOLETO" | "UNDEFINED";

export interface PaymentResult { id: string; invoiceUrl: string; pixPayload?: string; pixQrBase64?: string }

export async function createPayment(p: { customer: string; billingType: BillingType; value: number; description: string; externalReference: string; successUrl?: string }): Promise<PaymentResult> {
  if (fakePayments()) {
    const id = `fake_pay_${crypto.randomUUID()}`;
    return { id, invoiceUrl: p.successUrl ?? "", pixPayload: "PAGAMENTO-SIMULADO" };
  }
  const due = new Date(Date.now() + (p.billingType === "BOLETO" ? 3 : 1) * 86_400_000).toISOString().slice(0, 10);
  const pay = await call<{ id: string; invoiceUrl: string }>("/payments", {
    method: "POST",
    body: JSON.stringify({
      customer: p.customer,
      billingType: p.billingType,
      value: p.value,
      dueDate: due,
      description: p.description.slice(0, 500),
      externalReference: p.externalReference,
      callback: p.successUrl ? { successUrl: p.successUrl, autoRedirect: true } : undefined,
    }),
  });
  const out: PaymentResult = { id: pay.id, invoiceUrl: pay.invoiceUrl };
  if (p.billingType === "PIX") {
    try {
      const qr = await call<{ encodedImage: string; payload: string }>(`/payments/${pay.id}/pixQrCode`);
      out.pixPayload = qr.payload;
      out.pixQrBase64 = qr.encodedImage;
    } catch (e) {
      console.warn("QR Pix indisponível; cliente usa a fatura", e);
    }
  }
  return out;
}

export async function refundPayment(id: string, value?: number, description?: string): Promise<void> {
  if (id.startsWith("fake_")) return;
  await call(`/payments/${id}/refund`, { method: "POST", body: JSON.stringify({ value, description }) });
}

export function webhookTokenOk(req: Request): boolean {
  const expected = Deno.env.get("ASAAS_WEBHOOK_TOKEN") || "";
  return !!expected && req.headers.get("asaas-access-token") === expected;
}
