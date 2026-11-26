// Sem imports: usado no servidor e nos testes.
/** Mapeia o texto de licença do Thingiverse para o código da tabela licenses. */
export function mapLicense(raw: string): string {
  const s = (raw || "").toLowerCase();
  if (s.includes("public domain") || s.includes("cc0")) return "CC0";
  if (s.includes("gnu") || s.includes("gpl")) return "GPL";
  if (!s.includes("creative commons")) return "DESCONHECIDA";
  const nc = s.includes("non-commercial") || s.includes("noncommercial");
  const nd = s.includes("no derivatives") || s.includes("noderivatives");
  const sa = s.includes("share alike") || s.includes("sharealike");
  if (nc && nd) return "CC-BY-NC-ND";
  if (nc && sa) return "CC-BY-NC-SA";
  if (nc) return "CC-BY-NC";
  if (nd) return "CC-BY-ND";
  if (sa) return "CC-BY-SA";
  return "CC-BY";
}

