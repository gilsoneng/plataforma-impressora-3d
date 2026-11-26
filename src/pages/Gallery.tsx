import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { galleryUrl } from "@/lib/api";
import { brl } from "@/lib/format";
import { Empty, PageTitle, Spinner } from "@/components/ui";

interface Item { id: string; slug: string; title: string; category: string | null; tags: string[]; images: string[]; author_name: string | null; featured: boolean; variants: { price: number | null }[] }
interface Collection { id: string; slug: string; title: string; item_ids: string[] }

export default function Gallery() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [cols, setCols] = useState<Collection[]>([]);
  const [sp, setSp] = useSearchParams();
  const q = sp.get("q") ?? "";
  const cat = sp.get("categoria") ?? "";
  const col = sp.get("colecao") ?? "";

  useEffect(() => {
    (async () => {
      const [i, c] = await Promise.all([
        supabase.from("catalog_items").select("id, slug, title, category, tags, images, author_name, featured, variants:catalog_variants(price)").eq("status", "publicado").order("featured", { ascending: false }).order("created_at", { ascending: false }),
        supabase.from("collections").select("*").eq("active", true).order("sort"),
      ]);
      setItems((i.data ?? []) as Item[]);
      setCols((c.data ?? []) as Collection[]);
    })();
  }, []);

  const cats = useMemo(() => [...new Set((items ?? []).map((i) => i.category).filter(Boolean))] as string[], [items]);
  const shown = useMemo(() => {
    const t = q.toLowerCase();
    const inCol = cols.find((c) => c.slug === col)?.item_ids;
    return (items ?? []).filter((i) =>
      (!t || i.title.toLowerCase().includes(t) || i.tags.some((g) => g.toLowerCase().includes(t))) &&
      (!cat || i.category === cat) && (!inCol || inCol.includes(i.id)));
  }, [items, q, cat, col, cols]);
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };

  return (
    <div className="container-page">
      <PageTitle title="Galeria" subtitle="Modelos prontos para imprimir. Cada item mostra o autor e a licença." />
      <div className="mb-6 flex flex-wrap gap-2">
        <input className="input max-w-xs" placeholder="Buscar" value={q} onChange={(e) => set("q", e.target.value)} />
        <select className="input max-w-[12rem]" value={cat} onChange={(e) => set("categoria", e.target.value)}>
          <option value="">Todas as categorias</option>
          {cats.map((c) => <option key={c}>{c}</option>)}
        </select>
        <div className="flex flex-wrap gap-1">
          {cols.map((c) => (
            <button key={c.id} onClick={() => set("colecao", col === c.slug ? "" : c.slug)} className={`rounded-full px-3 py-1.5 text-sm ${col === c.slug ? "bg-ink-900 text-white" : "bg-ink-100"}`}>{c.title}</button>
          ))}
        </div>
      </div>
      {!items ? <Spinner label="Carregando…" /> : shown.length === 0 ? <Empty>Nenhum item encontrado.</Empty> : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {shown.map((i) => {
            const prices = i.variants.map((v) => Number(v.price)).filter((p) => p > 0);
            return (
              <Link key={i.id} to={`/galeria/${i.slug}`} className="group overflow-hidden rounded-2xl border border-ink-300/70 transition hover:shadow-md">
                <div className="aspect-square bg-ink-100">{i.images[0] && <img src={galleryUrl(i.images[0])} alt={i.title} loading="lazy" className="h-full w-full object-cover transition group-hover:scale-105" />}</div>
                <div className="p-3">
                  <div className="line-clamp-1 font-medium">{i.title}</div>
                  <div className="text-sm text-ink-500">{prices.length ? `a partir de ${brl(Math.min(...prices))}` : "sob consulta"}</div>
                  {i.author_name && <div className="text-xs text-ink-500">por {i.author_name}</div>}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
