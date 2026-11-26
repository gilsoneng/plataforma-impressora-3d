import { describe, expect, it } from "vitest";
import { parseSTL, parseOBJ, meshStats, estimateFromStats, fitsBuildVolume, approxNameStats } from "../supabase/functions/_shared/geometry.ts";

// cubo de 10 mm (12 triângulos)
const V = [[0,0,0],[10,0,0],[10,10,0],[0,10,0],[0,0,10],[10,0,10],[10,10,10],[0,10,10]];
const F = [[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]];

function binaryCube(): ArrayBuffer {
  const buf = new ArrayBuffer(84 + F.length * 50);
  const dv = new DataView(buf);
  dv.setUint32(80, F.length, true);
  F.forEach((f, i) => {
    let o = 84 + i * 50 + 12;
    for (const vi of f) for (const c of V[vi]) { dv.setFloat32(o, c, true); o += 4; }
  });
  return buf;
}
const asciiCube = "solid cube\n" + F.map((f) => "facet normal 0 0 0\nouter loop\n" + f.map((vi) => `vertex ${V[vi].join(" ")}`).join("\n") + "\nendloop\nendfacet").join("\n") + "\nendsolid cube\n";

describe("geometria", () => {
  it("STL binário: volume, área, caixa e malha fechada", () => {
    const s = meshStats(parseSTL(binaryCube()));
    expect(s.triangles).toBe(12);
    expect(s.volume_mm3).toBeCloseTo(1000, 3);
    expect(s.area_mm2).toBeCloseTo(600, 3);
    expect(s.bbox_mm).toEqual([10, 10, 10]);
    expect(s.watertight_hint).toBe(true);
  });
  it("STL ASCII", () => {
    const s = meshStats(parseSTL(new TextEncoder().encode(asciiCube).buffer as ArrayBuffer));
    expect(s.volume_mm3).toBeCloseTo(1000, 3);
  });
  it("detecta malha aberta", () => {
    const tri = parseSTL(binaryCube()).slice(0, 9 * 11);
    expect(meshStats(tri).watertight_hint).toBe(false);
  });
  it("OBJ com quadriláteros", () => {
    const obj = V.map((v) => `v ${v.join(" ")}`).join("\n") + "\n" +
      ["f 1 4 3 2", "f 5 6 7 8", "f 1 2 6 5", "f 2 3 7 6", "f 3 4 8 7", "f 4 1 5 8"].join("\n");
    const s = meshStats(parseOBJ(obj));
    expect(s.triangles).toBe(12);
    expect(s.volume_mm3).toBeCloseTo(1000, 3);
  });
  it("estimativa cresce com cores (purga) e cabe na mesa", () => {
    const s = meshStats(parseSTL(binaryCube()));
    const base = { density_g_cm3: 1.24, infill_pct: 15, wall_mm: 1.6, throughput_g_per_h: 20, overhead_h: 0.15, support_factor: 1, color_count: 1, purge_g_per_change: 0.8, changes_per_layer_estimate: 0.2 };
    const one = estimateFromStats(s, base);
    const four = estimateFromStats(s, { ...base, color_count: 4 });
    expect(one.grams_by_color[0]).toBeGreaterThan(0.9);
    expect(four.grams_by_color.reduce((a, b) => a + b)).toBeGreaterThan(one.grams_by_color[0]);
    expect(four.hours).toBeGreaterThan(one.hours);
    expect(fitsBuildVolume([10, 300, 10], [260, 260, 260])).toBe(false);
    expect(fitsBuildVolume([250, 10, 200], [260, 260, 260])).toBe(true);
  });
  it("estimativa idêntica à do fatiador em Python (slicer/tests)", () => {
    const e = estimateFromStats({ triangles: 12, volume_mm3: 1000, area_mm2: 600, bbox_mm: [10, 10, 10], watertight_hint: true },
      { density_g_cm3: 1.24, infill_pct: 15, wall_mm: 1.6, throughput_g_per_h: 20, overhead_h: 0.15, support_factor: 1, color_count: 1, purge_g_per_change: 0.8, changes_per_layer_estimate: 0.2 });
    expect(e.grams_by_color).toEqual([1.2]);
    expect(e.hours).toBeCloseTo(0.21, 2);
  });
  it("aproximação de nomes", () => {
    const s = approxNameStats({ text: "Ana", letter_height_mm: 30, letter_depth_mm: 5, base: "placa", base_depth_mm: 3 });
    expect(s.volume_mm3).toBeGreaterThan(3 * 30 * 30 * 0.28 * 5);
    expect(s.bbox_mm[2]).toBe(8);
  });
});
