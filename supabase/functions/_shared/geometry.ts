// Análise geométrica de malhas — sem dependências, roda no Deno e no navegador.
// Usado para: (1) estimativa instantânea no navegador; (2) estimativa de servidor
// quando o serviço de fatiamento não está configurado; (3) validação de arquivo.

export interface MeshStats {
  triangles: number;
  volume_mm3: number;
  area_mm2: number;
  bbox_mm: [number, number, number];
  watertight_hint: boolean; // volume com sinal consistente
}

export interface EstimateParams {
  density_g_cm3: number;
  infill_pct: number; // 0-100
  wall_mm: number; // espessura de parede/topo/fundo somadas por face
  throughput_g_per_h: number; // vazão média da qualidade escolhida
  overhead_h: number; // aquecimento, nivelamento, purga inicial
  support_factor: number; // 1.0 = sem suporte
  color_count: number; // nº de cores (para purga)
  purge_g_per_change: number;
  changes_per_layer_estimate: number; // trocas por mm de altura quando multicor
}

/** Converte STL (binário ou ASCII) num array plano de vértices [x,y,z, x,y,z, ...] (9 por triângulo). */
export function parseSTL(buf: ArrayBuffer): Float32Array {
  const bytes = new Uint8Array(buf);
  if (bytes.length >= 84) {
    const dv = new DataView(buf);
    const n = dv.getUint32(80, true);
    if (84 + n * 50 === bytes.length) return parseBinarySTL(dv, n);
  }
  const head = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 512))).trim().toLowerCase();
  if (head.startsWith("solid")) return parseAsciiSTL(new TextDecoder().decode(bytes));
  if (bytes.length >= 84) {
    const dv = new DataView(buf);
    const n = Math.floor((bytes.length - 84) / 50);
    return parseBinarySTL(dv, n);
  }
  throw new Error("Arquivo STL inválido");
}

function parseBinarySTL(dv: DataView, n: number): Float32Array {
  const out = new Float32Array(n * 9);
  let o = 84;
  for (let i = 0; i < n; i++) {
    o += 12; // normal
    for (let k = 0; k < 9; k++) out[i * 9 + k] = dv.getFloat32(o + k * 4, true);
    o += 36 + 2;
  }
  return out;
}

function parseAsciiSTL(text: string): Float32Array {
  const re = /vertex\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)/g;
  const vals: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) vals.push(+m[1], +m[2], +m[3]);
  if (vals.length === 0 || vals.length % 9 !== 0) throw new Error("STL ASCII sem triângulos válidos");
  return new Float32Array(vals);
}

/** OBJ simples (v / f, com faces poligonais trianguladas em leque). */
export function parseOBJ(text: string): Float32Array {
  const v: number[][] = [];
  const out: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("v ")) {
      const p = line.split(/\s+/);
      v.push([+p[1], +p[2], +p[3]]);
    } else if (line.startsWith("f ")) {
      const idx = line
        .split(/\s+/)
        .slice(1)
        .map((t) => {
          const i = parseInt(t.split("/")[0], 10);
          return i < 0 ? v.length + i : i - 1;
        });
      for (let k = 1; k + 1 < idx.length; k++) {
        for (const j of [idx[0], idx[k], idx[k + 1]]) {
          const p = v[j];
          if (!p) throw new Error("OBJ com índice de vértice inválido");
          out.push(p[0], p[1], p[2]);
        }
      }
    }
  }
  if (!out.length) throw new Error("OBJ sem faces");
  return new Float32Array(out);
}

export function meshStats(tri: Float32Array): MeshStats {
  let vol = 0;
  let area = 0;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const n = tri.length / 9;
  for (let i = 0; i < n; i++) {
    const o = i * 9;
    const ax = tri[o], ay = tri[o + 1], az = tri[o + 2];
    const bx = tri[o + 3], by = tri[o + 4], bz = tri[o + 5];
    const cx = tri[o + 6], cy = tri[o + 7], cz = tri[o + 8];
    const v = (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    vol += v;
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const wx = cx - ax, wy = cy - ay, wz = cz - az;
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    area += Math.sqrt(nx * nx + ny * ny + nz * nz) / 2;
    for (let k = 0; k < 9; k += 3) {
      for (let d = 0; d < 3; d++) {
        const val = tri[o + k + d];
        if (val < min[d]) min[d] = val;
        if (val > max[d]) max[d] = val;
      }
    }
  }
  const absVol = Math.abs(vol);
  return {
    triangles: n,
    volume_mm3: absVol,
    area_mm2: area,
    bbox_mm: [max[0] - min[0], max[1] - min[1], max[2] - min[2]].map((x) => (n ? x : 0)) as [number, number, number],
    watertight_hint: n > 0 && absVol > 0 && isClosed(tri),
  };
}

/** Malha fechada: toda aresta é compartilhada por exatamente 2 triângulos. Acima de 400 mil triângulos, assume fechada. */
export function isClosed(tri: Float32Array): boolean {
  const n = tri.length / 9;
  if (n > 400_000) return true;
  const key = (o: number) => `${tri[o].toFixed(4)},${tri[o + 1].toFixed(4)},${tri[o + 2].toFixed(4)}`;
  const ids = new Map<string, number>();
  const id = (o: number) => {
    const k = key(o);
    let v = ids.get(k);
    if (v === undefined) { v = ids.size; ids.set(k, v); }
    return v;
  };
  const edges = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const a = id(i * 9), b = id(i * 9 + 3), c = id(i * 9 + 6);
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      if (u === v) continue;
      const e = u < v ? `${u}_${v}` : `${v}_${u}`;
      edges.set(e, (edges.get(e) ?? 0) + 1);
    }
  }
  for (const c of edges.values()) if (c !== 2) return false;
  return edges.size > 0;
}

export const QUALITY_PRESETS: Record<string, { throughput_g_per_h: number; wall_mm: number; label: string }> = {
  rapida: { throughput_g_per_h: 30, wall_mm: 1.2, label: "Rápida (0,28 mm)" },
  padrao: { throughput_g_per_h: 20, wall_mm: 1.6, label: "Padrão (0,20 mm)" },
  fina: { throughput_g_per_h: 11, wall_mm: 1.6, label: "Fina (0,12 mm)" },
};

/** Estima gramas e horas a partir da geometria. Não substitui o fatiador. */
export function estimateFromStats(s: MeshStats, p: EstimateParams): { grams_by_color: number[]; hours: number } {
  const volCm3 = s.volume_mm3 / 1000;
  const shellCm3 = Math.min(volCm3, (s.area_mm2 * p.wall_mm) / 1000);
  const coreCm3 = Math.max(0, volCm3 - shellCm3);
  const solidCm3 = (shellCm3 + coreCm3 * (p.infill_pct / 100)) * p.support_factor;
  const partG = solidCm3 * p.density_g_cm3;
  const colors = Math.max(1, Math.floor(p.color_count));
  const changes = colors > 1 ? Math.ceil(s.bbox_mm[2] * p.changes_per_layer_estimate) * (colors - 1) : 0;
  const purgeG = changes * p.purge_g_per_change;
  const per = partG / colors;
  const grams_by_color = Array.from({ length: colors }, (_, i) => per + (i === 0 ? purgeG : 0));
  const changeHours = (changes * 50) / 3600; // ~50 s por troca no CFS
  const hours = p.overhead_h + (partG + purgeG) / p.throughput_g_per_h + changeHours;
  return { grams_by_color: grams_by_color.map((g) => Math.round(g * 10) / 10), hours: Math.round(hours * 100) / 100 };
}

export function fitsBuildVolume(bbox: [number, number, number], build: [number, number, number]): boolean {
  const a = [...bbox].sort((x, y) => x - y);
  const b = [...build].sort((x, y) => x - y);
  return a[0] <= b[0] && a[1] <= b[1] && a[2] <= b[2];
}

/** Aproximação para nomes/letreiros 3D (antes de o fatiador gerar o arquivo final). */
export interface NameParams {
  text: string;
  letter_height_mm: number;
  letter_depth_mm: number;
  base: "nenhuma" | "placa" | "contorno";
  base_depth_mm: number;
}

export function approxNameStats(p: NameParams): MeshStats {
  const chars = [...p.text.replace(/\s/g, "")].length;
  const spaces = [...p.text].length - chars;
  const width = (chars * 0.62 + spaces * 0.3) * p.letter_height_mm;
  const glyphArea = chars * p.letter_height_mm * p.letter_height_mm * 0.28; // cobertura média de um glifo
  let vol = glyphArea * p.letter_depth_mm;
  let area = glyphArea * 2 + chars * p.letter_height_mm * 3.2 * p.letter_depth_mm;
  let w = width, h = p.letter_height_mm;
  if (p.base !== "nenhuma") {
    const pad = p.base === "placa" ? 6 : 3;
    w = width + pad * 2;
    h = p.letter_height_mm + pad * 2;
    const baseArea = p.base === "placa" ? w * h : glyphArea * 1.6;
    vol += baseArea * p.base_depth_mm;
    area += baseArea * 2 + (w + h) * 2 * p.base_depth_mm;
  }
  return {
    triangles: 0,
    volume_mm3: vol,
    area_mm2: area,
    bbox_mm: [w, h, p.letter_depth_mm + (p.base === "nenhuma" ? 0 : p.base_depth_mm)],
    watertight_hint: true,
  };
}

/** Lê o XML 3D/3dmodel.model de um 3MF (o descompactar fica com quem chama). Ignora transformações de componentes. */
export function parse3MFModelXml(xml: string): Float32Array {
  const out: number[] = [];
  const meshRe = /<(?:\w+:)?mesh\b[\s\S]*?<\/(?:\w+:)?mesh>/g;
  let mesh: RegExpExecArray | null;
  while ((mesh = meshRe.exec(xml))) {
    const block = mesh[0];
    const verts: number[] = [];
    const vRe = /<(?:\w+:)?vertex\b([^>]*)\/?>/g;
    let v: RegExpExecArray | null;
    while ((v = vRe.exec(block))) {
      const a = v[1];
      const g = (n: string) => Number((new RegExp(`\\b${n}="([^"]+)"`).exec(a) ?? [])[1]);
      verts.push(g("x"), g("y"), g("z"));
    }
    const tRe = /<(?:\w+:)?triangle\b([^>]*)\/?>/g;
    let t: RegExpExecArray | null;
    while ((t = tRe.exec(block))) {
      const a = t[1];
      const g = (n: string) => Number((new RegExp(`\\b${n}="(\\d+)"`).exec(a) ?? [])[1]);
      for (const i of [g("v1"), g("v2"), g("v3")]) {
        if (!(i * 3 + 2 < verts.length)) throw new Error("3MF com índice de vértice inválido");
        out.push(verts[i * 3], verts[i * 3 + 1], verts[i * 3 + 2]);
      }
    }
  }
  if (!out.length) throw new Error("3MF sem malha");
  return new Float32Array(out);
}
