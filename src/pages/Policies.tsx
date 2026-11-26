import { Link, useParams } from "react-router-dom";
import { Alert, PageTitle } from "@/components/ui";

// RASCUNHOS. Revise com advogado antes de publicar (ver plano: seção Legal e fiscal).
const DOCS: Record<string, { title: string; body: string[] }> = {
  termos: {
    title: "Termos de uso",
    body: [
      "Ao usar a plataforma você declara ter 18 anos ou mais, ou estar assistido por responsável, e fornecer dados verdadeiros.",
      "O preço mostrado após o cálculo é válido por 7 dias. Pedidos só entram em produção depois da confirmação do pagamento e da revisão da equipe.",
      "Podemos recusar qualquer pedido que viole a política de conteúdo, com reembolso integral.",
      "Arquivos enviados são confidenciais: não entram na galeria nem em divulgação sem sua autorização expressa.",
      "Peças impressas em FDM têm marcas de camada e tolerâncias típicas do processo. Não são certificadas para contato com alimento, uso médico, uso estrutural crítico ou brinquedo para crianças pequenas.",
    ],
  },
  privacidade: {
    title: "Política de privacidade",
    body: [
      "Coletamos nome, e-mail, telefone, CPF ou CNPJ (para pagamento e nota fiscal) e endereço de entrega.",
      "Arquivos de pedidos são mantidos pelo prazo necessário à produção e a eventuais trocas; depois são excluídos, salvo os que você guardar na biblioteca.",
      "Textos e imagens enviados para criação com IA são processados por provedores externos de IA.",
      "Pagamentos são processados pelo gateway; não armazenamos dados de cartão.",
      "Você pode pedir acesso, correção ou exclusão dos seus dados pelo e-mail de contato.",
    ],
  },
  trocas: {
    title: "Trocas, desistência e reembolso",
    body: [
      "Desistência antes de a impressão começar: reembolso integral.",
      "Depois de impressa, a peça é feita sob medida para você; pedidos de desistência são analisados caso a caso, conforme o Código de Defesa do Consumidor.",
      "Defeito de impressão ou peça diferente do orçado: reimprimimos ou reembolsamos, com frete de devolução por nossa conta. Avise em até 7 dias do recebimento, com fotos.",
      "Reembolsos voltam pelo mesmo meio de pagamento.",
    ],
  },
  conteudo: {
    title: "Política de conteúdo",
    body: [
      "Não imprimimos: armas de fogo, suas partes e acessórios; réplicas que se passem por arma real; dispositivos para burlar fechaduras, lacres ou medidores; itens com marca registrada ou personagem protegido sem licença; peças para uso médico.",
      "Ao enviar um arquivo, você declara ter direito de reproduzi-lo. Modelos de terceiros com licença não comercial não podem ser vendidos.",
      "Autores podem pedir a retirada de um item da galeria pelo link de denúncia; a retirada é imediata enquanto apuramos.",
    ],
  },
  creditos: {
    title: "Regras dos créditos de IA",
    body: [
      "1 crédito equivale a R$ 1,00. Cada geração debita créditos conforme o tipo escolhido.",
      "Se a geração falhar, os créditos voltam automaticamente.",
      "Créditos usados não são convertidos em dinheiro. Créditos não usados podem ser reembolsados em até 7 dias da compra.",
      "Há limite de gerações por hora por conta.",
      "Todo modelo gerado passa por revisão humana antes de ser impresso.",
    ],
  },
};

export default function Policies() {
  const { slug = "termos" } = useParams();
  const d = DOCS[slug] ?? DOCS.termos;
  return (
    <div className="container-page max-w-3xl">
      <PageTitle title={d.title} />
      <Alert>Rascunho. Revisar com advogado antes de publicar.</Alert>
      <ol className="mt-6 list-decimal space-y-3 pl-5 text-ink-700">{d.body.map((p) => <li key={p}>{p}</li>)}</ol>
      <div className="mt-8 flex flex-wrap gap-3 text-sm">{Object.entries(DOCS).map(([k, v]) => <Link key={k} to={`/politicas/${k}`} className="text-brand-700">{v.title}</Link>)}</div>
    </div>
  );
}
