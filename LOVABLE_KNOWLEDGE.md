Projeto: loja de impressão 3D sob demanda (Brasil, pt-BR, R$, envio nacional).
Fluxo: enviar arquivo, galeria, nome 3D ou IA -> cotação -> carrinho -> pagamento (Asaas) -> portões de revisão -> fila de impressão -> envio.

Regras fixas (não quebrar):
- Preço SEMPRE calculado no servidor (função quote-create, módulo supabase/functions/_shared/pricing.ts). O navegador só mostra estimativa em faixa e nunca envia preço.
- Custo bruto = (material + máquina) x fator de dificuldade do material + mão de obra + embalagem. Preço = max(custo bruto x markup, piso) + extras. Markup padrão 2,30.
- ABS usa o preço por kg do PLA, com fator de dificuldade 1,30. PLA e PETG 1,00.
- Parâmetros de preço ficam em pricing_settings, versionados; cada orçamento guarda a versão.
- Papéis em user_roles (cliente, operador, admin), checados pelas funções has_role e is_staff. Nunca guardar papel em profiles.
- Regra de acesso por linha em todas as tabelas. Cliente só lê o que é dele e nunca altera preço, status ou saldo.
- Status de pagamento só muda pelo webhook assinado (payment-webhook) ou pela ação de equipe "simulate_payment" no modo de teste.
- payment_events, credit_ledger e audit_log só aceitam inserção.
- Tarefas demoradas são assíncronas: gravar trabalho, responder, receber retorno de chamada (slicer-callback com HMAC).
- Serviços externos (fatiador) só chamam funções de servidor, com assinatura HMAC (_shared/hmac.ts).
- Arquivos de cliente no bucket privado "models", na pasta {user_id}/; imagens da vitrine no bucket público "gallery".
- Impressoras, materiais, cores, caixas e limites são dados do painel, nunca valores fixos no código.
- Galeria: só modelos com licença que permite venda (tabela licenses.allows_commercial). Mostrar autor e licença.
- Modelos gerados por IA sempre passam por revisão humana antes de imprimir.
