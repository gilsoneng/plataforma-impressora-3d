const enc = new TextEncoder();

async function key(secret: string) {
  return await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

const toHex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

/** Assinatura = HMAC-SHA256(segredo, `${timestamp}.${corpo}`) em hex. */
export async function sign(secret: string, timestamp: string, body: string): Promise<string> {
  return toHex(await crypto.subtle.sign("HMAC", await key(secret), enc.encode(`${timestamp}.${body}`)));
}

export async function verify(secret: string, timestamp: string | null, signature: string | null, body: string, maxSkewS = 300): Promise<boolean> {
  if (!timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > maxSkewS) return false;
  const expected = await sign(secret, timestamp, body);
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

export async function sha256Hex(data: ArrayBuffer | string): Promise<string> {
  const buf = typeof data === "string" ? enc.encode(data) : data;
  return toHex(await crypto.subtle.digest("SHA-256", buf));
}
