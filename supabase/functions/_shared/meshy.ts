// Geração 3D via Meshy (texto→3D e imagem→3D). Docs: https://docs.meshy.ai
import { HttpError } from "./cors.ts";

const base = "https://api.meshy.ai/openapi";
const key = () => Deno.env.get("MESHY_API_KEY") || "";
export const meshyConfigured = () => !!key();

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${base}${path}`, { ...init, headers: { Authorization: `Bearer ${key()}`, "Content-Type": "application/json" } });
  const t = await res.text();
  if (!res.ok) throw new HttpError(502, `Provedor 3D respondeu ${res.status}: ${t.slice(0, 200)}`);
  return JSON.parse(t) as T;
}

export async function startText(prompt: string, mode: "preview" | "refine", previewTaskId?: string): Promise<string> {
  const body = mode === "preview"
    ? { mode: "preview", prompt, art_style: "realistic", should_remesh: true, topology: "triangle", target_polycount: 100000 }
    : { mode: "refine", preview_task_id: previewTaskId, enable_pbr: false };
  const r = await call<{ result: string }>("/v2/text-to-3d", { method: "POST", body: JSON.stringify(body) });
  return r.result;
}

export async function startImage(imageUrl: string): Promise<string> {
  const r = await call<{ result: string }>("/v1/image-to-3d", {
    method: "POST",
    body: JSON.stringify({ image_url: imageUrl, should_remesh: true, topology: "triangle", target_polycount: 100000, should_texture: false }),
  });
  return r.result;
}

export interface MeshyTask {
  status: "PENDING" | "IN_PROGRESS" | "SUCCEEDED" | "FAILED" | "CANCELED" | "EXPIRED";
  progress: number;
  model_urls?: { glb?: string; obj?: string; stl?: string; fbx?: string; usdz?: string };
  thumbnail_url?: string;
  task_error?: { message?: string };
}

export async function getTask(kind: "texto" | "imagem", id: string): Promise<MeshyTask> {
  return await call<MeshyTask>(kind === "texto" ? `/v2/text-to-3d/${id}` : `/v1/image-to-3d/${id}`);
}
