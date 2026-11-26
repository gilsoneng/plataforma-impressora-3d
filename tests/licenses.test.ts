import { describe, expect, it } from "vitest";
import { mapLicense } from "../supabase/functions/_shared/licenses.ts";

describe("licenças do Thingiverse", () => {
  it.each([
    ["Creative Commons - Public Domain Dedication", "CC0"],
    ["Creative Commons - Attribution", "CC-BY"],
    ["Creative Commons - Attribution - Share Alike", "CC-BY-SA"],
    ["Creative Commons - Attribution - Non-Commercial", "CC-BY-NC"],
    ["Creative Commons - Attribution - Non-Commercial - Share Alike", "CC-BY-NC-SA"],
    ["Creative Commons - Attribution - Non-Commercial - No Derivatives", "CC-BY-NC-ND"],
    ["Creative Commons - Attribution - No Derivatives", "CC-BY-ND"],
    ["GNU - GPL", "GPL"],
    ["All Rights Reserved", "DESCONHECIDA"],
  ])("%s → %s", (raw, code) => expect(mapLicense(raw)).toBe(code));
});
