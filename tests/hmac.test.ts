import { describe, expect, it } from "vitest";
import { sign, verify, sha256Hex } from "../supabase/functions/_shared/hmac.ts";

describe("HMAC entre funções e fatiador", () => {
  it("bate com o vetor do lado Python (slicer/tests)", async () => {
    expect(await sign("segredo", "1700000000", '{"a":1}')).toBe("41634607aa61528682a37f94a43a64ca2d3a6a30bc8f2fb88f8f754286d90e85");
  });
  it("verifica, recusa adulteração e carimbo vencido", async () => {
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = await sign("s", ts, "corpo");
    expect(await verify("s", ts, sig, "corpo")).toBe(true);
    expect(await verify("s", ts, sig, "corpo2")).toBe(false);
    const old = String(Math.floor(Date.now() / 1000) - 3600);
    expect(await verify("s", old, await sign("s", old, "corpo"), "corpo")).toBe(false);
    expect(await verify("s", null, sig, "corpo")).toBe(false);
  });
  it("sha256", async () => expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"));
});
