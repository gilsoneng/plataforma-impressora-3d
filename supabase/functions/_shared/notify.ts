// Notificações: grava em "notifications" e envia e-mail via Resend quando configurado.
import { admin } from "./supa.ts";

export async function notifyUser(userId: string, subject: string, body: string): Promise<void> {
  const db = admin();
  const { data: u } = await db.auth.admin.getUserById(userId);
  const email = u?.user?.email;
  const key = Deno.env.get("RESEND_API_KEY");
  let status = "sem_provedor";
  if (key && email) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: Deno.env.get("EMAIL_FROM") || "Imprime3D <onboarding@resend.dev>",
        to: [email],
        subject,
        html: `<div style="font-family:Inter,Arial,sans-serif;font-size:15px;line-height:1.5">${body}</div>`,
      }),
    });
    status = res.ok ? "enviado" : "falhou";
  }
  await db.from("notifications").insert({ user_id: userId, subject, body, status });
}

export const STATUS_LABEL: Record<string, string> = {
  aguardando_pagamento: "Aguardando pagamento",
  pago: "Pagamento confirmado",
  em_revisao: "Em revisão pela equipe",
  liberado: "Liberado para produção",
  na_fila: "Na fila de impressão",
  imprimindo: "Imprimindo",
  pos_processo: "Acabamento",
  qualidade: "Controle de qualidade",
  embalado: "Embalado",
  enviado: "Enviado",
  entregue: "Entregue",
  cancelado: "Cancelado",
  recusado: "Recusado",
  reembolsado: "Reembolsado",
  reimpressao: "Reimpressão",
};
