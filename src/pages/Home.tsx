import { Link } from "react-router-dom";
import { Upload, LayoutGrid, Type, Sparkles, PenTool, Video, ShieldCheck, Truck } from "lucide-react";
import { useStore } from "@/hooks/useStore";
import { brl } from "@/lib/format";

const DOORS = [
  { to: "/enviar", icon: Upload, title: "Envie seu arquivo", text: "STL, 3MF ou OBJ. Veja a peça em 3D e o preço em segundos." },
  { to: "/galeria", icon: LayoutGrid, title: "Galeria de modelos", text: "Peças prontas, com licença que permite venda e crédito ao autor." },
  { to: "/nomes", icon: Type, title: "Nomes e letreiros 3D", text: "Digite, escolha fonte, tamanho e até 4 cores. Prévia ao vivo." },
  { to: "/ia", icon: Sparkles, title: "Crie com IA", text: "Descreva ou envie uma foto e receba opções de modelo 3D." },
  { to: "/modelagem", icon: PenTool, title: "Modelagem sob encomenda", text: "Conte o que precisa e receba uma proposta." },
];

export default function Home() {
  const { materials } = useStore();
  return (
    <div className="container-page space-y-16">
      <section className="grid items-center gap-10 md:grid-cols-2">
        <div>
          <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700">Impressão 3D sob demanda · envio para todo o Brasil</span>
          <h1 className="mt-4 text-4xl font-semibold tracking-tight md:text-5xl">Da sua ideia à peça na sua porta, com preço na hora.</h1>
          <p className="mt-4 text-lg text-ink-500">Envie o arquivo, escolha material e cores, pague por Pix ou cartão. Nós imprimimos, conferimos a qualidade e enviamos.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link to="/enviar" className="rounded-lg bg-brand-600 px-5 py-3 font-medium text-white hover:bg-brand-700">Enviar arquivo</Link>
            <Link to="/galeria" className="rounded-lg border border-ink-300 px-5 py-3 font-medium hover:bg-ink-100">Ver galeria</Link>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {[{ i: ShieldCheck, t: "Revisão antes de imprimir", d: "Cada pedido passa por conferência de arquivo e de pagamento." },
            { i: Video, t: "Vídeo da impressão", d: "Timelapse da sua peça, pronto para compartilhar." },
            { i: Truck, t: "Envio nacional", d: "Frete calculado pelo CEP, com rastreio." },
            { i: Sparkles, t: "Até 4 cores", d: "Impressão multicor automática numa só peça." }].map(({ i: I, t, d }) => (
            <div key={t} className="rounded-2xl border border-ink-100 bg-ink-100/40 p-4">
              <I className="h-5 w-5 text-brand-600" />
              <div className="mt-2 font-medium">{t}</div>
              <div className="text-sm text-ink-500">{d}</div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-4 text-xl font-semibold">Como você quer começar?</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {DOORS.map(({ to, icon: I, title, text }) => (
            <Link key={to} to={to} className="group rounded-2xl border border-ink-300/70 p-5 transition hover:-translate-y-0.5 hover:border-brand-500 hover:shadow-md">
              <I className="h-6 w-6 text-brand-600" />
              <div className="mt-3 font-medium group-hover:text-brand-700">{title}</div>
              <div className="mt-1 text-sm text-ink-500">{text}</div>
            </Link>
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-4 text-xl font-semibold">Materiais</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {materials.map((m) => (
            <div key={m.code} className="rounded-2xl border border-ink-300/70 p-5">
              <div className="flex items-baseline justify-between"><span className="font-medium">{m.name}</span><span className="text-xs text-ink-500">ref. {brl(m.price_per_kg)}/kg</span></div>
              <p className="mt-2 text-sm text-ink-500">{m.description}</p>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-ink-500">Peças impressas em FDM não são certificadas para contato com alimento, uso estrutural crítico ou brinquedos para crianças pequenas.</p>
      </section>
    </div>
  );
}
