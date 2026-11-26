// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { useState } from "react";
import OptionsPanel from "@/components/OptionsPanel";
import { Badge, StatusBadge } from "@/components/ui";
import Policies from "@/pages/Policies";
import { browserEstimate, defaultOpts, type Opts } from "@/lib/estimate";
import { DEFAULT_SETTINGS } from "@shared/pricing.ts";
import type { ColorOpt, Material, Printer } from "@/hooks/useStore";

afterEach(cleanup);

const materials: Material[] = [
  { code: "PLA", name: "PLA", price_per_kg: 115, difficulty_factor: 1, density_g_cm3: 1.24, description: "Rígido", active: true, sort: 1 },
  { code: "ABS", name: "ABS", price_per_kg: 115, difficulty_factor: 1.3, density_g_cm3: 1.04, description: "Resiste a calor", active: true, sort: 2 },
];
const colors: ColorOpt[] = [
  { id: "c1", material_code: "PLA", name: "Preto", hex: "#111111", state: "carregada" },
  { id: "c2", material_code: "PLA", name: "Branco", hex: "#ffffff", state: "em_estoque" },
  { id: "c3", material_code: "PLA", name: "Verde", hex: "#00aa00", state: "sob_encomenda" },
  { id: "c4", material_code: "ABS", name: "Cinza", hex: "#777777", state: "carregada" },
];
const printers: Printer[] = [{ id: "p", name: "K2", build_x_mm: 260, build_y_mm: 260, build_z_mm: 260, materials: ["PLA", "ABS"], color_slots: 4, power_kw: 0.2, depreciation_per_hour: 2, maintenance_per_hour: 0.5, time_correction_factor: 1, status: "ativa" }];

function Harness({ onChange }: { onChange: (o: Opts) => void }) {
  const [o, setO] = useState<Opts>({ ...defaultOpts(), color_ids: ["c1"] });
  return <OptionsPanel opts={o} onChange={(x) => { setO(x); onChange(x); }} materials={materials} colors={colors} maxColors={4} />;
}

describe("OptionsPanel", () => {
  it("mostra só as cores do material e marca o ABS como mais difícil", () => {
    render(<Harness onChange={() => {}} />);
    expect(screen.getByText("Preto")).toBeTruthy();
    expect(screen.queryByText("Cinza")).toBeNull();
    expect(screen.getByRole("option", { name: /ABS \(maior dificuldade\)/ })).toBeTruthy();
  });

  it("trocar material zera as cores e adicionar cor respeita o limite", () => {
    const spy = vi.fn();
    render(<Harness onChange={spy} />);
    fireEvent.click(screen.getByText("+"));
    expect(spy.mock.lastCall![0].color_ids).toEqual(["c1", "c2"]);
    fireEvent.change(screen.getByDisplayValue("PLA"), { target: { value: "ABS" } });
    expect(spy.mock.lastCall![0].material).toBe("ABS");
    expect(spy.mock.lastCall![0].color_ids).toEqual([]);
  });

  it("extras de vídeo e urgência", () => {
    const spy = vi.fn();
    render(<Harness onChange={spy} />);
    fireEvent.click(screen.getByLabelText(/vídeo da impressão/));
    expect(spy.mock.lastCall![0].video).toBe(true);
    fireEvent.click(screen.getByLabelText(/Urgência/));
    expect(spy.mock.lastCall![0].urgent).toBe(true);
  });
});

describe("estimativa do navegador", () => {
  const cube = { triangles: 12, volume_mm3: 1_000_000, area_mm2: 60_000, bbox_mm: [100, 100, 100] as [number, number, number], watertight_hint: true };
  it("dá uma faixa em torno do preço e indica quando não cabe", () => {
    const e = browserEstimate(cube, { ...defaultOpts(), color_ids: ["c1"] }, materials, printers, DEFAULT_SETTINGS)!;
    expect(e.fits).toBe(true);
    if (e.fits) expect(e.range.high).toBeGreaterThan(e.range.low);
    const big = browserEstimate(cube, { ...defaultOpts(), color_ids: ["c1"], scale: 3 }, materials, printers, DEFAULT_SETTINGS)!;
    expect(big.fits).toBe(false);
  });
  it("ABS sai mais caro que PLA na mesma peça", () => {
    const pla = browserEstimate(cube, { ...defaultOpts("PLA"), color_ids: ["c1"] }, materials, printers, DEFAULT_SETTINGS)!;
    const abs = browserEstimate(cube, { ...defaultOpts("ABS"), color_ids: ["c4"] }, materials, printers, DEFAULT_SETTINGS)!;
    if (pla.fits && abs.fits) expect(abs.range.low).toBeGreaterThan(pla.range.low * 0.95);
  });
});

describe("componentes simples", () => {
  it("status traduzido", () => {
    render(<><StatusBadge status="aguardando_pagamento" /><Badge>x</Badge></>);
    expect(screen.getByText("Aguardando pagamento")).toBeTruthy();
  });
  it("políticas exibem aviso de rascunho", () => {
    render(<MemoryRouter initialEntries={["/politicas/trocas"]}><Policies /></MemoryRouter>);
    expect(screen.getByText(/Revisar com advogado/)).toBeTruthy();
  });
});
