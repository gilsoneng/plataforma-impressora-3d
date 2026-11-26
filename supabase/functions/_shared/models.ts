import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.4";
import { unzipSync, strFromU8 } from "npm:fflate@0.8.2";
import { meshStats, parse3MFModelXml, parseOBJ, parseSTL, type MeshStats } from "./geometry.ts";
import { sha256Hex } from "./hmac.ts";
import { HttpError } from "./cors.ts";

export interface ModelRow {
  id: string; owner_id: string | null; source: string; file_path: string; file_name: string;
  format: "stl" | "3mf" | "obj"; stats: MeshStats | null; sha256: string | null; size_bytes: number | null;
}

export function trianglesFrom(format: string, buf: ArrayBuffer): Float32Array {
  if (format === "stl") return parseSTL(buf);
  if (format === "obj") return parseOBJ(new TextDecoder().decode(buf));
  if (format === "3mf") {
    const files = unzipSync(new Uint8Array(buf));
    const entry = Object.keys(files).find((k) => /3dmodel\.model$/i.test(k)) ?? Object.keys(files).find((k) => k.toLowerCase().endsWith(".model"));
    if (!entry) throw new Error("3MF sem 3D/3dmodel.model");
    return parse3MFModelXml(strFromU8(files[entry]));
  }
  throw new Error("Formato não suportado");
}

/** Garante estatísticas e hash do modelo (baixa e analisa o arquivo uma vez). */
export async function ensureStats(db: SupabaseClient, model: ModelRow, maxMb: number): Promise<ModelRow> {
  if (model.stats && model.sha256) return model;
  const { data, error } = await db.storage.from("models").download(model.file_path);
  if (error || !data) throw new HttpError(400, "Arquivo do modelo não encontrado.");
  if (data.size > maxMb * 1024 * 1024) throw new HttpError(400, `Arquivo acima de ${maxMb} MB.`);
  const buf = await data.arrayBuffer();
  let stats: MeshStats;
  try {
    stats = meshStats(trianglesFrom(model.format, buf));
  } catch (e) {
    throw new HttpError(400, `Não consegui ler o arquivo: ${(e as Error).message}`);
  }
  if (!(stats.volume_mm3 > 0)) throw new HttpError(400, "O arquivo não tem volume (malha vazia ou plana).");
  const sha = await sha256Hex(buf);
  await db.from("models").update({ stats, sha256: sha, size_bytes: buf.byteLength }).eq("id", model.id);
  return { ...model, stats, sha256: sha, size_bytes: buf.byteLength };
}

export async function signedUrl(db: SupabaseClient, bucket: string, path: string, seconds = 3600): Promise<string> {
  const { data, error } = await db.storage.from(bucket).createSignedUrl(path, seconds);
  if (error || !data) throw new HttpError(500, "Falha ao gerar link do arquivo.");
  return data.signedUrl;
}
