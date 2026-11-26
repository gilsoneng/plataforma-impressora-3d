import { serve, json } from "../_shared/cors.ts";
import { admin, requireUser, setting } from "../_shared/supa.ts";
import { packageFor, quoteItems, quoteShipping } from "../_shared/shipping.ts";

serve(async (req) => {
  const user = await requireUser(req);
  const { quote_ids, postal_code } = await req.json();
  const db = admin();
  const { items, subtotal } = await quoteItems(db, user.id, quote_ids);
  const cfg = await setting<{ origin_postal_code: string }>("shipping", { origin_postal_code: "00000000" });
  const pkg = await packageFor(db, items);
  const options = await quoteShipping(cfg.origin_postal_code, String(postal_code ?? "").replace(/\D/g, ""), pkg, subtotal);
  return json({ box: pkg.box, options });
});

