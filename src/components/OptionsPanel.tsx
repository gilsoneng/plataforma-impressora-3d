import { QUALITY_PRESETS } from "@shared/geometry.ts";
import type { ColorOpt, Material } from "@/hooks/useStore";
import type { Opts } from "@/lib/estimate";
import { Field } from "./ui";

const STATE_LABEL = { carregada: "", em_estoque: "troca de carretel", sob_encomenda: "sob encomenda (+3 dias)" };

interface Props {
  opts: Opts;
  onChange: (o: Opts) => void;
  materials: Material[];
  colors: ColorOpt[];
  maxColors: number;
  fixedMaterial?: boolean;
  fixedColorCount?: number;
  hideScale?: boolean;
  hideQuality?: boolean;
  colorLabels?: string[];
}

export default function OptionsPanel({ opts, onChange, materials, colors, maxColors, fixedMaterial, fixedColorCount, hideScale, hideQuality, colorLabels }: Props) {
  const set = (patch: Partial<Opts>) => onChange({ ...opts, ...patch });
  const matColors = colors.filter((c) => c.material_code === opts.material);
  const count = fixedColorCount ?? Math.max(1, opts.color_ids.length);
  const slots = Array.from({ length: count }, (_, i) => opts.color_ids[i] ?? "");
  const setSlot = (i: number, id: string) => {
    const next = [...slots];
    next[i] = id;
    set({ color_ids: next.filter(Boolean) });
  };
  const material = materials.find((m) => m.code === opts.material);

  return (
    <div className="space-y-4">
      <Field label="Material" hint={material?.description ?? undefined}>
        <select className="input" disabled={fixedMaterial} value={opts.material} onChange={(e) => set({ material: e.target.value, color_ids: [] })}>
          {materials.map((m) => <option key={m.code} value={m.code}>{m.name}{+m.difficulty_factor > 1 ? " (maior dificuldade)" : ""}</option>)}
        </select>
      </Field>

      <div>
        <div className="mb-1 flex items-center justify-between">
          <span className="label">Cores {fixedColorCount ? "" : `(até ${maxColors})`}</span>
          {!fixedColorCount && (
            <div className="flex gap-1">
              <button type="button" className="rounded border border-ink-300 px-2 text-sm disabled:opacity-40" disabled={count <= 1} onClick={() => set({ color_ids: slots.slice(0, count - 1).filter(Boolean) })}>−</button>
              <button type="button" className="rounded border border-ink-300 px-2 text-sm disabled:opacity-40" disabled={count >= maxColors} onClick={() => set({ color_ids: [...slots.filter(Boolean), matColors.find((c) => !slots.includes(c.id))?.id ?? ""].filter(Boolean) })}>+</button>
            </div>
          )}
        </div>
        <div className="space-y-2">
          {slots.map((sel, i) => (
            <div key={i}>
              {colorLabels?.[i] && <div className="mb-1 text-xs text-ink-500">{colorLabels[i]}</div>}
              <div className="flex flex-wrap gap-2">
                {matColors.map((c) => (
                  <button type="button" key={c.id} onClick={() => setSlot(i, c.id)} title={`${c.name}${STATE_LABEL[c.state] ? ` — ${STATE_LABEL[c.state]}` : ""}`}
                    className={`flex items-center gap-1.5 rounded-full border px-2 py-1 text-xs ${sel === c.id ? "border-brand-600 ring-2 ring-brand-100" : "border-ink-300"} ${c.state === "sob_encomenda" ? "opacity-60" : ""}`}>
                    <span className="h-4 w-4 rounded-full border border-black/10" style={{ background: c.hex }} />
                    {c.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {!hideQuality && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Qualidade">
            <select className="input" value={opts.quality} onChange={(e) => set({ quality: e.target.value as Opts["quality"] })}>
              {Object.entries(QUALITY_PRESETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </Field>
          <Field label={`Preenchimento ${opts.infill_pct}%`}>
            <input type="range" min={5} max={100} step={5} value={opts.infill_pct} onChange={(e) => set({ infill_pct: +e.target.value })} className="w-full" />
          </Field>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        {!hideScale && (
          <Field label={`Escala ${Math.round(opts.scale * 100)}%`}>
            <input type="number" className="input" min={5} max={2000} step={5} value={Math.round(opts.scale * 100)} onChange={(e) => set({ scale: Math.max(0.05, +e.target.value / 100) })} />
          </Field>
        )}
        <Field label="Quantidade">
          <input type="number" className="input" min={1} max={500} value={opts.quantity} onChange={(e) => set({ quantity: Math.min(500, Math.max(1, Math.round(+e.target.value))) })} />
        </Field>
      </div>

      <div className="space-y-2 rounded-xl bg-ink-100/60 p-3 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={opts.video} onChange={(e) => set({ video: e.target.checked })} /> Quero o vídeo da impressão (timelapse)</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={opts.urgent} onChange={(e) => set({ urgent: e.target.checked })} /> Urgência: furar a fila</label>
      </div>
    </div>
  );
}
