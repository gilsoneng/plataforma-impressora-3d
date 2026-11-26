# Plataforma Impressora 3D

Loja de impressão 3D sob demanda: o cliente envia o arquivo (ou escolhe na galeria, cria um nome 3D ou gera com IA), vê o preço na hora, paga por Pix, cartão ou boleto, e o pedido passa por portões de revisão antes de entrar na fila das impressoras.

Implementa as fases 1 a 3 do plano ([documento vivo](https://claude.ai/artifact/RAmQtUYeicdPo14UxGyefj)). A fase 4 (agente local que conversa com as impressoras) ficou de fora.

## O que tem aqui

| Pasta | Conteúdo |
| --- | --- |
| `src/` | App web (React + TypeScript + Tailwind + three.js): loja, conta do cliente e painel `/admin` |
| `supabase/migrations/` | Banco completo: 31 tabelas, regras de acesso por linha, gatilhos, buckets e dados iniciais |
| `supabase/functions/` | 10 funções de servidor (Deno) e os módulos compartilhados de preço, geometria, risco e integrações |
| `supabase/cron.sql` | Tarefas agendadas (consulta de IA, vencimento de orçamentos, revalidação de licenças) |
| `slicer/` | Serviço de fatiamento (FastAPI + OrcaSlicer em Docker), roda fora do Lovable |
| `tests/` | Testes unitários, de componentes, de banco e de navegador |

## Regra de preço

```
Custo bruto = (material + máquina) × fator de dificuldade + mão de obra + embalagem
Preço       = max(custo bruto × 2,30 ; piso) + extras          (frete à parte)
```

ABS usa o preço por kg do PLA com fator de dificuldade 1,30. Peça de 120 g e 5 h sai por R$ 84,36 em PLA e R$ 104,15 em ABS (os dois casos estão nos testes). Todos os parâmetros ficam em Admin → Precificação, versionados.

## Subir no Lovable

1. Crie um repositório no GitHub com esta pasta (`git init`, `git add .`, `git commit`, `git push`).
2. No Lovable, importe o projeto a partir do GitHub ou do ZIP desta pasta.
3. Ative o backend embutido (Lovable Cloud). Ele preenche `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY`.
4. Rode as migrations em ordem: `20261120000001_schema.sql` e depois `20261120000002_seed.sql` (peça no chat do Lovable para aplicá-las, ou cole no editor SQL).
5. Publique as funções de `supabase/functions/`. O `config.toml` já desliga o JWT nas quatro chamadas por terceiros.
6. Cadastre os segredos (tabela abaixo).
7. Crie sua conta pelo site e torne-se administrador no editor SQL:
   ```sql
   insert into public.user_roles (user_id, role)
   select id, 'admin' from auth.users where email = 'SEU-EMAIL';
   ```
8. Rode `supabase/cron.sql` trocando `<PROJETO>` e `<CRON_SECRET>`.
9. Em Admin → Impressoras, corrija modelo, volume e custos reais. Em Configurações → `shipping`, informe o CEP de origem e os dados do remetente.

> O Lovable fixa a stack dos apps novos. Se a importação pedir ajustes, use o arquivo `LOVABLE_KNOWLEDGE.md` como base de conhecimento do projeto: ele descreve as regras que não podem ser quebradas.

## Segredos das funções

| Segredo | Para quê | Sem ele |
| --- | --- | --- |
| `ASAAS_API_KEY` | Cobranças (Pix, cartão, boleto) | Checkout falha, a não ser no modo simulado |
| `ASAAS_BASE_URL` | `https://api-sandbox.asaas.com/v3` (teste) ou `https://api.asaas.com/v3` | Usa o sandbox |
| `ASAAS_WEBHOOK_TOKEN` | Valida o webhook (configure o mesmo token no painel Asaas) | Webhook recusado |
| `ALLOW_FAKE_PAYMENTS` | `true` para testar sem Asaas: o painel ganha "Simular pagamento" | Desligado |
| `MELHORENVIO_TOKEN`, `MELHORENVIO_BASE_URL`, `MELHORENVIO_USER_AGENT` | Frete e etiqueta | Frete por tabela de contingência |
| `SLICER_URL`, `SLICER_SHARED_SECRET` | Serviço de fatiamento | Preço por estimativa geométrica |
| `MESHY_API_KEY` | Criação com IA (texto e foto para 3D) | Tela de IA avisa que não está disponível |
| `LOVABLE_API_KEY` | Triagem de conteúdo, assistente e reescrita de prompt (o Lovable cria) | Só triagem por palavra-chave |
| `THINGIVERSE_TOKEN` | Importação da galeria com filtro de licença | Galeria só com itens próprios |
| `RESEND_API_KEY`, `EMAIL_FROM` | E-mails de status | Notificações ficam só registradas |
| `CRON_SECRET` | Chamadas das tarefas agendadas | Tarefas recusadas |

Webhook no painel Asaas: `https://<PROJETO>.supabase.co/functions/v1/payment-webhook`, eventos de cobrança.

## Serviço de fatiamento

```bash
cd slicer
docker build --build-arg ORCA_APPIMAGE_URL=<url do AppImage Linux de uma versão estável do OrcaSlicer> -t fatiador .
docker run -p 8000:8000 -e SLICER_SHARED_SECRET=... -e SUPABASE_URL=... -e SUPABASE_SERVICE_ROLE_KEY=... fatiador
```

Coloque HTTPS na frente e informe a URL em `SLICER_URL`. Os perfis calibrados de cada impressora vão em `slicer/profiles/` (veja o README de lá). Sem OrcaSlicer ou sem perfil, o serviço responde com estimativa geométrica.

## Testes

| Comando | O que cobre |
| --- | --- |
| `npm test` | Preço, geometria (STL, OBJ, malha fechada), risco, licenças, créditos, HMAC e componentes React — 42 testes |
| `npm run test:deno` | Regras de servidor: validação de opções, escolha de impressora, preço, caixa e frete, Asaas simulado, webhook, 3MF — 10 testes |
| `npm run test:slicer` | Fatiador: assinatura, reparo, estimativa igual à do TypeScript, nomes 3D, API — 18 testes |
| `npm run test:db` | Migrations num Postgres descartável: regras de acesso entre clientes, equipe e arquivos; gatilhos de produção; livro-razão — requer PostgreSQL local |
| `npm run test:e2e` | Navegador: navegação, leitura de STL no navegador, rotas, celular sem rolagem (rode `npm run build && npx vite preview` antes) |
| `npm run test:all` | Tudo, menos o de navegador |

O workflow `.github/workflows/testes.yml` roda tudo a cada push.

## Pontos que dependem de você

- Modelo exato das duas impressoras, volume real e custo por hora (Admin → Impressoras).
- Preço de compra real dos carretéis (Admin → Carretéis) e tarifa de energia (Admin → Precificação).
- Valor definitivo do fator de dificuldade do ABS (1,30 é sugestão).
- Textos das políticas em `src/pages/Policies.tsx`: são rascunhos para revisão com advogado.
- Enquadramento fiscal do CNPJ; a emissão de nota fiscal não está automatizada.
- Endpoints de Thingiverse, Melhor Envio e Meshy seguem a documentação pública lida em novembro de 2026; confirme no ambiente de teste de cada um antes de ligar em produção.
