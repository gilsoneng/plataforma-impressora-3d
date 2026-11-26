import { parseOBJ, parseSTL, meshStats, type MeshStats } from "@shared/geometry.ts";

export type ModelFormat = "stl" | "3mf" | "obj";

export function formatOf(name: string): ModelFormat | null {
  const ext = name.toLowerCase().split(".").pop();
  return ext === "stl" || ext === "3mf" || ext === "obj" ? ext : null;
}

/** Lê o arquivo no navegador e devolve triângulos + estatísticas (3MF via three.js). */
export async function readModel(buf: ArrayBuffer, format: ModelFormat): Promise<{ tri: Float32Array; stats: MeshStats }> {
  let tri: Float32Array;
  if (format === "stl") tri = parseSTL(buf);
  else if (format === "obj") tri = parseOBJ(new TextDecoder().decode(buf));
  else {
    const { ThreeMFLoader } = await import("three/examples/jsm/loaders/3MFLoader.js");
    const THREE = await import("three");
    const group = new ThreeMFLoader().parse(buf);
    const parts: number[] = [];
    group.updateMatrixWorld(true);
    group.traverse((o) => {
      const mesh = o as import("three").Mesh;
      if (!mesh.isMesh) return;
      const g = (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry).clone();
      g.applyMatrix4(mesh.matrixWorld);
      const p = g.getAttribute("position") as import("three").BufferAttribute;
      for (let i = 0; i < p.count; i++) parts.push(p.getX(i), p.getY(i), p.getZ(i));
    });
    void THREE;
    tri = new Float32Array(parts);
  }
  if (!tri.length) throw new Error("Arquivo sem malha.");
  return { tri, stats: meshStats(tri) };
}

export async function sha256(buf: ArrayBuffer): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
