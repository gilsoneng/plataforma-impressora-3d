-- Cada bloco falha (raise) se a regra não se comportar como esperado.
\set ON_ERROR_STOP 1
grant select, insert, update, delete on all tables in schema public to authenticated, anon;
grant usage, select on all sequences in schema public to authenticated;
grant select, insert on storage.objects to authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','a@x.com','{"full_name":"Cliente A"}'),
 ('00000000-0000-0000-0000-00000000000b','b@x.com','{}'),
 ('00000000-0000-0000-0000-0000000000ff','op@x.com','{}');
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-0000000000ff','operador');
insert into public.orders (id, user_id, subtotal, total) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a',100,100);
insert into public.quotes (id, user_id, kind, options, status) values ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','arquivo','{}','pronto');

do $$ begin
  if (select count(*) from public.profiles) <> 3 then raise exception 'perfil não criado no cadastro'; end if;
  if not public.has_role('00000000-0000-0000-0000-00000000000a', 'cliente') then raise exception 'papel cliente não atribuído'; end if;
  if not public.is_staff('00000000-0000-0000-0000-0000000000ff') then raise exception 'operador não reconhecido como equipe'; end if;
  if (select count(*) from public.pricing_settings where active) <> 1 then raise exception 'deve haver exatamente 1 versão de preço ativa'; end if;
  if (select difficulty_factor from public.materials where code = 'ABS') <> 1.30 then raise exception 'fator do ABS'; end if;
  if (select price_per_kg from public.materials where code = 'ABS') <> (select price_per_kg from public.materials where code = 'PLA') then raise exception 'ABS deve usar o preço do PLA'; end if;
  if (select count(*) from public.licenses where allows_commercial and code like '%NC%') > 0 then raise exception 'licença NC marcada como comercial'; end if;
end $$;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  if (select count(*) from public.orders) <> 0 then raise exception 'B enxerga pedido de A'; end if;
  if (select count(*) from public.quotes) <> 0 then raise exception 'B enxerga cotação de A'; end if;
  if (select count(*) from public.available_colors) = 0 then raise exception 'cores públicas não visíveis'; end if;
end $$;

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  if (select count(*) from public.orders) <> 1 then raise exception 'A não enxerga o próprio pedido'; end if;
  update public.orders set status = 'pago';
  if (select status from public.orders) <> 'aguardando_pagamento' then raise exception 'cliente conseguiu mudar status do pedido'; end if;
  begin
    insert into public.quotes (user_id, kind, options, total) values ('00000000-0000-0000-0000-00000000000a','arquivo','{}',1);
    raise exception 'cliente conseguiu criar cotação com preço';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.credit_ledger (user_id, delta, reason) values ('00000000-0000-0000-0000-00000000000a', 1000, 'compra');
    raise exception 'cliente conseguiu criar créditos';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-00000000000a', 'admin');
    raise exception 'cliente conseguiu se promover a admin';
  exception when insufficient_privilege then null; end;
  begin
    update public.pricing_settings set data = '{}';
    if (select data->>'markup' from public.pricing_settings where active) is null then raise exception 'cliente alterou preço'; end if;
  end;
  insert into storage.objects (bucket_id, name) values ('models', '00000000-0000-0000-0000-00000000000a/peca.stl');
  begin
    insert into storage.objects (bucket_id, name) values ('models', '00000000-0000-0000-0000-00000000000b/peca.stl');
    raise exception 'cliente enviou arquivo na pasta de outro';
  exception when insufficient_privilege then null; end;
end $$;

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  if (select count(*) from storage.objects) <> 0 then raise exception 'B enxerga arquivo de A'; end if;
end $$;

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ff';
do $$ begin
  update public.orders set status = 'na_fila' where id = '10000000-0000-0000-0000-000000000001';
  if (select status from public.orders) <> 'na_fila' then raise exception 'operador não consegue mover pedido'; end if;
  if (select count(*) from storage.objects) <> 1 then raise exception 'operador não enxerga arquivos'; end if;
end $$;
reset role;

-- produção: abate carretel, horas da impressora e linha do tempo
insert into public.spools (id, color_id, grams_left) select '30000000-0000-0000-0000-000000000001', id, 1000 from public.colors limit 1;
insert into public.print_jobs (id, order_id, printer_id, spool_id, grams_planned, hours_planned)
  select '40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001', id, '30000000-0000-0000-0000-000000000001', 120, 5 from public.printers limit 1;
update public.print_jobs set status = 'imprimindo';
update public.print_jobs set status = 'pronto', grams_used = 130, hours_real = 5.5;
do $$ begin
  if (select grams_left from public.spools where id = '30000000-0000-0000-0000-000000000001') <> 870 then raise exception 'carretel não abatido'; end if;
  if (select hours_printed from public.printers p join public.print_jobs j on j.printer_id = p.id) <> 5.5 then raise exception 'horas da impressora'; end if;
  if (select started_at is null or finished_at is null from public.print_jobs) then raise exception 'datas do trabalho'; end if;
  if (select string_agg(to_status, ',' order by created_at) from public.job_events where order_id = '10000000-0000-0000-0000-000000000001' and print_job_id is null) <> 'aguardando_pagamento,na_fila'
    then raise exception 'linha do tempo do pedido'; end if;
end $$;

-- livro-razão só aceita inserção
insert into public.credit_ledger (user_id, delta, reason) values ('00000000-0000-0000-0000-00000000000a', 50, 'compra');
do $$ begin
  begin update public.credit_ledger set delta = 999; raise exception 'ledger aceitou update'; exception when raise_exception then
    if sqlerrm not like '%apenas inserção%' then raise; end if; end;
  if (select balance from public.credit_balances) <> 50 then raise exception 'saldo'; end if;
end $$;

-- cupom
insert into public.coupons (code, pct) values ('TESTE10', 10);
select public.increment_coupon('TESTE10');
do $$ begin if (select used from public.coupons where code = 'TESTE10') <> 1 then raise exception 'cupom'; end if; end $$;

\echo 'TODAS AS ASSERÇÕES DO BANCO PASSARAM'
