import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import * as THREE from "three";
import { FontLoader } from "three/examples/jsm/loaders/FontLoader.js";
import { TextGeometry } from "three/examples/jsm/geometries/TextGeometry.js";
import ModelViewer from "@/components/ModelViewer";
import OptionsPanel from "@/components/OptionsPanel";
import QuoteView from "@/components/QuoteView";
import { Alert, Button, Card, Field, PageTitle } from "@/components/ui";
import { useStore } from "@/hooks/useStore";
import { useAuth } from "@/hooks/useAuth";
import { call } from "@/lib/api";
import { browserEstimate, defaultOpts, type Opts } from "@/lib/estimate";
import { approxNameStats, type NameParams } from "@shared/geometry.ts";
import { brl } from "@/lib/format";

// fontes carregadas sob demanda (cada uma tem ~250 kB)
const FONTS = {
  sans: { label: "Moderna", load: () => import("three/examples/fonts/helvetiker_bold.typeface.json") },
  serif: { label: "Clássica", load: () => import("three/examples/fonts/optimer_bold.typeface.json") },
  elegante: { label: "Elegante", load: () => import("three/examples/fonts/gentilis_bold.typeface.json") },
} as const;
const STYLES = {
  letras: { label: "Letras com base", base: "contorno" as const },
  placa: { label: "Placa de mesa", base: "placa" as const },
  chaveiro: { label: "Chaveiro", base: "placa" as const },
  topo: { label: "Topo de bolo", base: "nenhuma" as const },
  parede: { label: "Letreiro de parede", base: "nenhuma" as const },
};
type Style = keyof typeof STYLES;

export default function Names() {
  const store = useStore();
  const { user } = useAuth();
  const [text, setText] = useState("Ana");
  const [font, setFont] = useState<keyof typeof FONTS>("sans");
  const [style, setStyle] = useState<Style>("letras");
  const [height, setHeight] = useState(30);
  const [depth, setDepth] = useState(5);
  const [opts, setOpts] = useState<Opts>({ ...defaultOpts(), quality: "padrao", infill_pct: 20 });
  const [quoteId, setQuoteId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fontData, setFontData] = useState<unknown>(null);
  useEffect(() => { let ok = true; FONTS[font].load().then((m) => ok && setFontData(m.default)); return () => { ok = false; }; }, [font]);
  const base = STYLES[style].base;
  const layers = base === "nenhuma" ? 1 : 2;

  useEffect(() => {
    if (opts.color_ids.length !== layers && store.colors.length) {
      const pal = store.colors.filter((c) => c.material_code === opts.material);
      setOpts((o) => ({ ...o, color_ids: [pal[0]?.id, pal[1]?.id ?? pal[0]?.id].slice(0, layers).filter(Boolean) as string[] }));
    }
  }, [layers, store.colors, opts.material, opts.color_ids.length]);

  const geoms = useMemo(() => {
    if (!text.trim() || !fontData) return null;
    const f = new FontLoader().parse(fontData as any);
    const letters = new TextGeometry(text, { font: f, size: height * 0.72, depth, curveSegments: 6, bevelEnabled: false });
    letters.computeBoundingBox();
    const bb = letters.boundingBox!;
    const w = bb.max.x - bb.min.x, h = bb.max.y - bb.min.y;
    letters.translate(-bb.min.x - w / 2, -bb.min.y - h / 2, base === "nenhuma" ? 0 : 3);
    const out: THREE.BufferGeometry[] = [];
    if (base !== "nenhuma") {
      const pad = base === "placa" ? 6 : 3;
      const shape = new THREE.Shape();
      const W = w + pad * 2, H = h + pad * 2, r = Math.min(6, H / 3);
      shape.moveTo(-W / 2 + r, -H / 2); shape.lineTo(W / 2 - r, -H / 2); shape.quadraticCurveTo(W / 2, -H / 2, W / 2, -H / 2 + r);
      shape.lineTo(W / 2, H / 2 - r); shape.quadraticCurveTo(W / 2, H / 2, W / 2 - r, H / 2); shape.lineTo(-W / 2 + r, H / 2);
      shape.quadraticCurveTo(-W / 2, H / 2, -W / 2, H / 2 - r); shape.lineTo(-W / 2, -H / 2 + r); shape.quadraticCurveTo(-W / 2, -H / 2, -W / 2 + r, -H / 2);
      if (style === "chaveiro") { const hole = new THREE.Path(); hole.absarc(-W / 2 + 5, H / 2 - 5, 2.5, 0, Math.PI * 2, true); shape.holes.push(hole); }
      out.push(new THREE.ExtrudeGeometry(shape, { depth: 3, bevelEnabled: false }));
    }
    out.push(letters.toNonIndexed());
    return out;
  }, [text, fontData, height, depth, base, style]);

  const params: NameParams = { text, letter_height_mm: height, letter_depth_mm: depth, base, base_depth_mm: 3 };
  const est = useMemo(() => text.trim() ? browserEstimate(approxNameStats(params), opts, store.materials, store.printers, store.settings) : null,
    [text, height, depth, base, opts, store]); // eslint-disable-line react-hooks/exhaustive-deps
  const colorHex = opts.color_ids.map((id) => store.colors.find((c) => c.id === id)?.hex ?? "#2563eb");

  const quote = async () => {
    setBusy(true); setErr(null);
    try {
      const q = await call<{ id: string }>("quote-create", { kind: "nome", name_params: { ...params, font, style }, options: opts });
      setQuoteId(q.id);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };

  return (
    <div className="container-page">
      <PageTitle title="Nomes e letreiros 3D" subtitle="Digite, escolha o estilo e as cores. O preço muda enquanto você edita." />
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Card className="p-3">
          {geoms ? <ModelViewer geometry={geoms} colors={colorHex.length ? colorHex : ["#2563eb"]} className="h-[26rem]" /> : <div className="grid h-[26rem] place-items-center text-ink-500">Digite um texto</div>}
        </Card>
        <div className="space-y-4">
          <Card className="space-y-3">
            <Field label="Texto (até 40 caracteres)"><input className="input text-lg" maxLength={40} value={text} onChange={(e) => { setText(e.target.value); setQuoteId(null); }} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Estilo"><select className="input" value={style} onChange={(e) => { setStyle(e.target.value as Style); setQuoteId(null); }}>{Object.entries(STYLES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
              <Field label="Fonte"><select className="input" value={font} onChange={(e) => { setFont(e.target.value as keyof typeof FONTS); setQuoteId(null); }}>{Object.entries(FONTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
              <Field label={`Altura da letra: ${height} mm`}><input type="range" min={10} max={200} value={height} onChange={(e) => { setHeight(+e.target.value); setQuoteId(null); }} className="w-full" /></Field>
              <Field label={`Espessura: ${depth} mm`}><input type="range" min={2} max={30} value={depth} onChange={(e) => { setDepth(+e.target.value); setQuoteId(null); }} className="w-full" /></Field>
            </div>
          </Card>
          <Card>
            <OptionsPanel opts={opts} onChange={(o) => { setOpts(o); setQuoteId(null); }} materials={store.materials} colors={store.colors} maxColors={layers}
              fixedColorCount={layers} hideScale colorLabels={layers === 2 ? ["Base", "Letras"] : ["Letras"]} />
          </Card>
          {est && (est.fits
            ? <Card><div className="text-sm text-ink-500">Estimativa</div><div className="text-2xl font-semibold">{brl(est.range.low)} a {brl(est.range.high)}</div></Card>
            : <Alert tone="red">Ficou grande demais para as impressoras. Reduza a altura ou o texto.</Alert>)}
          {err && <Alert tone="red">{err}</Alert>}
          {!quoteId && (user
            ? <Button className="w-full" onClick={quote} loading={busy} disabled={!text.trim() || opts.color_ids.length !== layers}>Ver preço fechado</Button>
            : <Link to="/entrar?voltar=/nomes" className="block rounded-lg bg-brand-600 px-4 py-2 text-center text-sm font-medium text-white">Entre para ver o preço fechado</Link>)}
          {quoteId && <QuoteView quoteId={quoteId} />}
        </div>
      </div>
    </div>
  );
}
