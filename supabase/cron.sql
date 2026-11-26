-- Tarefas agendadas (rode no SQL Editor DEPOIS de publicar as funções).
-- Troque <PROJETO> pela URL do projeto e <CRON_SECRET> pelo mesmo valor do segredo CRON_SECRET das funções.
-- No Lovable Cloud você também pode pedir no chat: "crie uma tarefa agendada que chame a função ai-poll a cada minuto".
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Consulta gerações de IA pendentes a cada minuto
select cron.schedule('ai-poll', '* * * * *', $$
  select net.http_post(url := 'https://<PROJETO>.supabase.co/functions/v1/ai-poll',
    headers := '{"Content-Type":"application/json","x-cron-secret":"<CRON_SECRET>"}'::jsonb, body := '{}'::jsonb)
$$);

-- Vence orçamentos e cancela pedidos sem pagamento há 3 dias (a cada hora)
select cron.schedule('expirar', '7 * * * *', $$
  update public.quotes set status = 'expirado' where status in ('pronto','fatiando') and expires_at < now();
  update public.orders set status = 'cancelado' where status = 'aguardando_pagamento' and created_at < now() - interval '3 days';
$$);

-- Revalida licenças da galeria (mensal, dia 1 às 04:13)
select cron.schedule('galeria-licencas', '13 4 1 * *', $$
  select net.http_post(url := 'https://<PROJETO>.supabase.co/functions/v1/gallery-import',
    headers := '{"Content-Type":"application/json","x-cron-secret":"<CRON_SECRET>"}'::jsonb, body := '{"mode":"recheck"}'::jsonb)
$$);
