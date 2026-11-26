-- =====================================================================
-- Plataforma Impressora 3D — schema completo (fases 1 a 3)
-- PostgreSQL / Supabase (Lovable Cloud). Rode uma vez, em ordem.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Papéis
-- ---------------------------------------------------------------------
create type public.app_role as enum ('admin', 'operador', 'cliente');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  phone text,
  document text, -- CPF ou CNPJ, para nota fiscal e gateway
  created_at timestamptz not null default now()
);

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  unique (user_id, role)
);

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;

create or replace function public.is_staff(_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role in ('admin','operador'))
$$;

-- Novo usuário ganha perfil e papel "cliente"
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'));
  insert into public.user_roles (user_id, role) values (new.id, 'cliente');
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

create table public.addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text,
  recipient text not null,
  postal_code text not null check (postal_code ~ '^\d{8}$'),
  street text not null,
  number text not null,
  complement text,
  district text,
  city text not null,
  state text not null check (char_length(state) = 2),
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Parque: impressoras, materiais, cores, carretéis
-- ---------------------------------------------------------------------
create table public.printers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  model text,
  build_x_mm numeric not null,
  build_y_mm numeric not null,
  build_z_mm numeric not null,
  materials text[] not null default '{PLA,PETG}',
  color_slots int not null default 1,
  power_kw numeric not null default 0.2,
  depreciation_per_hour numeric not null default 2,
  maintenance_per_hour numeric not null default 0.5,
  time_correction_factor numeric not null default 1,
  slicer_printer_profile text, -- nome/arquivo do perfil no serviço de fatiamento
  status text not null default 'ativa' check (status in ('ativa','manutencao','inativa')),
  hours_printed numeric not null default 0,
  notes text,
  agent_token_hash text, -- fase 4: token do agente local (sha256)
  created_at timestamptz not null default now()
);

create table public.materials (
  code text primary key, -- PLA, PLA_SILK, PETG, ABS
  name text not null,
  price_per_kg numeric not null,
  difficulty_factor numeric not null default 1,
  density_g_cm3 numeric not null,
  active boolean not null default true,
  description text, -- limites de uso mostrados ao cliente
  sort int not null default 0
);

create table public.colors (
  id uuid primary key default gen_random_uuid(),
  material_code text not null references public.materials(code) on update cascade,
  name text not null,
  hex text not null check (hex ~ '^#[0-9a-fA-F]{6}$'),
  visible boolean not null default true,
  allow_backorder boolean not null default true,
  unique (material_code, name)
);

create table public.spools (
  id uuid primary key default gen_random_uuid(),
  color_id uuid not null references public.colors(id),
  brand text,
  cost_paid numeric, -- R$ pagos pelo carretel
  grams_initial numeric not null default 1000,
  grams_left numeric not null default 1000,
  printer_id uuid references public.printers(id),
  slot int, -- posição no CFS (1-4) quando carregado
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Estado de cada cor no site: carregada / em_estoque / sob_encomenda
create or replace view public.available_colors with (security_invoker = true) as
select c.id, c.material_code, c.name, c.hex,
  case
    when exists (select 1 from public.spools s where s.color_id = c.id and s.active and s.printer_id is not null and s.grams_left > 50) then 'carregada'
    when exists (select 1 from public.spools s where s.color_id = c.id and s.active and s.grams_left > 50) then 'em_estoque'
    else 'sob_encomenda'
  end as state,
  coalesce((select sum(s.grams_left) from public.spools s where s.color_id = c.id and s.active), 0) as grams_available
from public.colors c
join public.materials m on m.code = c.material_code and m.active
where c.visible;

-- ---------------------------------------------------------------------
-- Preço e configurações (versionados)
-- ---------------------------------------------------------------------
create table public.pricing_settings (
  version int primary key,
  data jsonb not null,
  active boolean not null default false,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create unique index pricing_settings_one_active on public.pricing_settings (active) where active;

create table public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table public.box_sizes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  inner_x_mm numeric not null,
  inner_y_mm numeric not null,
  inner_z_mm numeric not null,
  box_weight_g numeric not null default 150,
  active boolean not null default true
);

create table public.coupons (
  code text primary key,
  pct numeric not null check (pct > 0 and pct <= 100),
  valid_until timestamptz,
  max_uses int,
  used int not null default 0,
  active boolean not null default true
);

create table public.licenses (
  code text primary key, -- CC0, CC-BY, CC-BY-SA, CC-BY-NC ...
  name text not null,
  allows_commercial boolean not null,
  requires_attribution boolean not null
);

-- ---------------------------------------------------------------------
-- Modelos e catálogo
-- ---------------------------------------------------------------------
create table public.models (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users(id) on delete set null,
  source text not null check (source in ('upload','catalogo','ia','nome','modelagem')),
  file_path text not null, -- bucket "models"
  file_name text not null,
  format text not null check (format in ('stl','3mf','obj')),
  size_bytes bigint,
  sha256 text,
  stats jsonb, -- volume, área, caixa, malha fechada
  rights_declared_at timestamptz, -- cliente declarou ter direito de reproduzir
  in_library boolean not null default true,
  created_at timestamptz not null default now()
);
create index on public.models (owner_id);
create index on public.models (sha256);

create table public.catalog_items (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  title text not null,
  description text,
  category text,
  tags text[] not null default '{}',
  images text[] not null default '{}', -- caminhos no bucket público "gallery"
  model_id uuid references public.models(id),
  license_code text references public.licenses(code),
  author_name text,
  source text not null default 'proprio' check (source in ('proprio','thingiverse','makerworld','cults','outro')),
  source_url text,
  external_id text,
  item_type text not null default 'pronto' check (item_type in ('pronto','personalizavel','kit')),
  status text not null default 'rascunho' check (status in ('rascunho','publicado','despublicado')),
  featured boolean not null default false,
  last_license_check timestamptz,
  created_at timestamptz not null default now(),
  unique (source, external_id)
);

create table public.catalog_variants (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.catalog_items(id) on delete cascade,
  label text not null, -- "Pequeno 8 cm", "Médio 12 cm"
  scale numeric not null default 1,
  material_code text not null references public.materials(code),
  quality text not null default 'padrao',
  infill_pct int not null default 15,
  colors_count int not null default 1,
  grams_by_color numeric[] not null default '{}',
  hours numeric,
  price numeric, -- preço exibido (cache, recalculado no servidor na compra)
  active boolean not null default true,
  sort int not null default 0
);

create table public.collections (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  title text not null,
  description text,
  item_ids uuid[] not null default '{}',
  sort int not null default 0,
  active boolean not null default true
);

-- ---------------------------------------------------------------------
-- Cotação e venda
-- ---------------------------------------------------------------------
create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  model_id uuid references public.models(id),
  catalog_variant_id uuid references public.catalog_variants(id),
  kind text not null check (kind in ('arquivo','catalogo','nome','ia')),
  options jsonb not null, -- material, qualidade, preenchimento, cores, escala, quantidade, vídeo, urgência, texto...
  status text not null default 'fatiando' check (status in ('fatiando','pronto','erro','bloqueado','revisao','expirado','usado')),
  source text check (source in ('fatiador','estimativa')),
  printer_id uuid references public.printers(id),
  grams_by_color numeric[],
  hours numeric,
  breakdown jsonb,
  total numeric,
  warnings jsonb not null default '[]',
  flags jsonb not null default '[]', -- motivos de bloqueio/revisão (portões 1 e 2)
  settings_version int,
  slicer_job_id text,
  sliced_file_path text,
  expires_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.quotes (user_id, created_at desc);

create sequence public.order_number_seq start 1001;

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  number bigint unique not null default nextval('public.order_number_seq'),
  user_id uuid not null references auth.users(id),
  kind text not null default 'impressao' check (kind in ('impressao','creditos','modelagem')),
  status text not null default 'aguardando_pagamento' check (status in (
    'aguardando_pagamento','pago','em_revisao','liberado','na_fila','imprimindo','pos_processo','qualidade',
    'embalado','enviado','entregue','cancelado','recusado','reembolsado','reimpressao')),
  subtotal numeric not null,
  shipping_cost numeric not null default 0,
  shipping_service jsonb,
  discount numeric not null default 0,
  coupon_code text references public.coupons(code),
  total numeric not null,
  address jsonb,
  billing_type text,
  payer_name text,
  gateway text not null default 'asaas',
  gateway_payment_id text unique,
  invoice_url text,
  pix_payload text,
  pix_qr_base64 text,
  failed_payment_attempts int not null default 0,
  risk jsonb,
  credit_pack text,
  modeling_proposal_id uuid,
  video_consent boolean not null default false,
  terms_accepted_at timestamptz,
  terms_ip text,
  tracking_code text,
  label_url text,
  shipping_provider_id text,
  notes text,
  paid_at timestamptz,
  shipped_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.orders (user_id, created_at desc);
create index on public.orders (status);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  quote_id uuid references public.quotes(id),
  description text not null,
  quantity int not null default 1,
  unit_price numeric not null,
  total numeric not null,
  video boolean not null default false,
  urgent boolean not null default false
);

create table public.payment_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text not null,
  event_type text not null,
  gateway_payment_id text,
  payload jsonb not null,
  processed_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  unique (provider, event_id)
);

create table public.risk_reviews (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete cascade,
  quote_id uuid references public.quotes(id) on delete cascade,
  gate int not null check (gate between 1 and 5),
  score int,
  reasons jsonb not null default '[]',
  decision text not null default 'pendente' check (decision in ('pendente','aprovado','recusado','ajuste')),
  reviewer_id uuid references auth.users(id),
  note text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

-- ---------------------------------------------------------------------
-- Produção
-- ---------------------------------------------------------------------
create table public.print_jobs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  order_item_id uuid references public.order_items(id) on delete cascade,
  printer_id uuid references public.printers(id),
  spool_id uuid references public.spools(id),
  status text not null default 'na_fila' check (status in ('na_fila','imprimindo','pos_processo','qualidade','pronto','falhou','cancelado')),
  material_code text,
  colors jsonb,
  copies int not null default 1,
  grams_planned numeric,
  hours_planned numeric,
  grams_used numeric,
  hours_real numeric,
  failure_reason text,
  plate_group text, -- agrupa peças de pedidos diferentes na mesma mesa
  sliced_file_path text,
  priority int not null default 0,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.print_jobs (status, printer_id);

create table public.job_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete cascade,
  print_job_id uuid references public.print_jobs(id) on delete cascade,
  from_status text,
  to_status text not null,
  actor_id uuid,
  note text,
  created_at timestamptz not null default now()
);
create index on public.job_events (order_id, created_at);

create table public.media (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete cascade,
  print_job_id uuid references public.print_jobs(id) on delete set null,
  kind text not null check (kind in ('foto','video','timelapse','qualidade')),
  path text not null, -- bucket "media"
  public_consent boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Créditos, IA e modelagem
-- ---------------------------------------------------------------------
create table public.credit_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  delta int not null,
  reason text not null check (reason in ('compra','bonus','geracao','estorno','ajuste','desconto')),
  ref_type text,
  ref_id uuid,
  note text,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index on public.credit_ledger (user_id);

create or replace view public.credit_balances with (security_invoker = true) as
select user_id, sum(delta)::int as balance from public.credit_ledger group by user_id;

create table public.ai_generations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  mode text not null check (mode in ('texto','imagem')),
  prompt text,
  refined_prompt text,
  image_path text,
  action text not null,
  credits int not null,
  provider text not null default 'meshy',
  provider_task_id text,
  status text not null default 'fila' check (status in ('fila','gerando','pronto','falhou','bloqueado')),
  progress int not null default 0,
  preview_url text,
  thumbnail_url text,
  model_id uuid references public.models(id),
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create table public.modeling_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text not null,
  briefing jsonb, -- escopo estruturado pela IA
  reference_paths text[] not null default '{}',
  deadline date,
  status text not null default 'novo' check (status in ('novo','proposta_enviada','aceito','em_modelagem','entregue','cancelado')),
  created_at timestamptz not null default now()
);

create table public.modeling_proposals (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.modeling_requests(id) on delete cascade,
  price numeric not null,
  days int not null,
  scope text not null,
  status text not null default 'enviada' check (status in ('enviada','aceita','recusada','paga')),
  delivered_model_id uuid references public.models(id),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
alter table public.orders add constraint orders_modeling_proposal_fk foreign key (modeling_proposal_id) references public.modeling_proposals(id);

-- ---------------------------------------------------------------------
-- Controle
-- ---------------------------------------------------------------------
create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id text,
  data jsonb,
  created_at timestamptz not null default now()
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  channel text not null default 'email',
  subject text not null,
  body text not null,
  status text not null default 'pendente' check (status in ('pendente','enviado','falhou','sem_provedor')),
  created_at timestamptz not null default now()
);

create table public.content_reports (
  id uuid primary key default gen_random_uuid(),
  catalog_item_id uuid references public.catalog_items(id) on delete cascade,
  reporter_email text not null,
  reason text not null,
  status text not null default 'aberta' check (status in ('aberta','procedente','improcedente')),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Gatilhos
-- ---------------------------------------------------------------------
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger quotes_touch before update on public.quotes for each row execute function public.touch_updated_at();
create trigger orders_touch before update on public.orders for each row execute function public.touch_updated_at();

-- Linha do tempo: toda mudança de status de pedido e de trabalho vira job_event
create or replace function public.log_order_status() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.job_events (order_id, from_status, to_status, actor_id)
    values (new.id, case when tg_op = 'UPDATE' then old.status end, new.status, auth.uid());
  end if;
  return new;
end $$;
create trigger orders_status_log after insert or update of status on public.orders for each row execute function public.log_order_status();

create or replace function public.log_job_status() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    insert into public.job_events (order_id, print_job_id, from_status, to_status, actor_id, note)
    values (new.order_id, new.id, old.status, new.status, auth.uid(), new.failure_reason);
    if new.status = 'imprimindo' and new.started_at is null then new.started_at := now(); end if;
    if new.status in ('pronto','falhou') then
      new.finished_at := coalesce(new.finished_at, now());
      -- abate o filamento do carretel
      if new.spool_id is not null then
        update public.spools set grams_left = greatest(0, grams_left - coalesce(new.grams_used, new.grams_planned, 0))
        where id = new.spool_id;
      end if;
      if new.printer_id is not null then
        update public.printers set hours_printed = hours_printed + coalesce(new.hours_real, new.hours_planned, 0)
        where id = new.printer_id;
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger print_jobs_status before update of status on public.print_jobs for each row execute function public.log_job_status();

-- Tabelas só-inserção
create or replace function public.forbid_change() returns trigger language plpgsql as $$
begin raise exception 'Tabela % aceita apenas inserção', tg_table_name; end $$;
create trigger payment_events_append_only before update of payload, event_id or delete on public.payment_events for each row execute function public.forbid_change();
create trigger credit_ledger_append_only before update or delete on public.credit_ledger for each row execute function public.forbid_change();
create trigger audit_log_append_only before update or delete on public.audit_log for each row execute function public.forbid_change();

-- ---------------------------------------------------------------------
-- Regras de acesso por linha (RLS)
-- ---------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.addresses enable row level security;
alter table public.printers enable row level security;
alter table public.materials enable row level security;
alter table public.colors enable row level security;
alter table public.spools enable row level security;
alter table public.pricing_settings enable row level security;
alter table public.app_settings enable row level security;
alter table public.box_sizes enable row level security;
alter table public.coupons enable row level security;
alter table public.licenses enable row level security;
alter table public.models enable row level security;
alter table public.catalog_items enable row level security;
alter table public.catalog_variants enable row level security;
alter table public.collections enable row level security;
alter table public.quotes enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payment_events enable row level security;
alter table public.risk_reviews enable row level security;
alter table public.print_jobs enable row level security;
alter table public.job_events enable row level security;
alter table public.media enable row level security;
alter table public.credit_ledger enable row level security;
alter table public.ai_generations enable row level security;
alter table public.modeling_requests enable row level security;
alter table public.modeling_proposals enable row level security;
alter table public.audit_log enable row level security;
alter table public.notifications enable row level security;
alter table public.content_reports enable row level security;

-- Perfil e papéis
create policy "perfil: dono lê" on public.profiles for select using (id = auth.uid() or public.is_staff(auth.uid()));
create policy "perfil: dono edita" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());
create policy "papéis: dono lê os seus" on public.user_roles for select using (user_id = auth.uid() or public.has_role(auth.uid(), 'admin'));
create policy "papéis: admin gerencia" on public.user_roles for all using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

create policy "endereço: dono" on public.addresses for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "endereço: equipe lê" on public.addresses for select using (public.is_staff(auth.uid()));

-- Cadastros públicos para leitura, equipe escreve
create policy "materiais: todos leem ativos" on public.materials for select using (active or public.is_staff(auth.uid()));
create policy "materiais: equipe" on public.materials for all using (public.is_staff(auth.uid())) with check (public.is_staff(auth.uid()));
create policy "cores: todos leem" on public.colors for select using (true);
create policy "cores: equipe" on public.colors for all using (public.is_staff(auth.uid())) with check (public.is_staff(auth.uid()));
create policy "carretéis: todos leem" on public.spools for select using (true);
create policy "carretéis: equipe" on public.spools for all using (public.is_staff(auth.uid())) with check (public.is_staff(auth.uid()));
create policy "impressoras: todos leem ativas" on public.printers for select using (status <> 'inativa' or public.is_staff(auth.uid()));
create policy "impressoras: equipe" on public.printers for all using (public.is_staff(auth.uid())) with check (public.is_staff(auth.uid()));
create policy "preço: todos leem o ativo" on public.pricing_settings for select using (active or public.is_staff(auth.uid()));
create policy "preço: admin" on public.pricing_settings for all using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));
create policy "config: equipe lê" on public.app_settings for select using (public.is_staff(auth.uid()) or key like 'public.%');
create policy "config: admin" on public.app_settings for all using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));
create policy "caixas: todos leem" on public.box_sizes for select using (true);
create policy "caixas: equipe" on public.box_sizes for all using (public.is_staff(auth.uid())) with check (public.is_staff(auth.uid()));
create policy "cupons: equipe" on public.coupons for all using (public.is_staff(auth.uid())) with check (public.is_staff(auth.uid()));
create policy "licenças: todos leem" on public.licenses for select using (true);
create policy "licenças: admin" on public.licenses for all using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

-- Modelos: dono lê e cria; arquivos de catálogo publicados são legíveis
create policy "modelos: dono lê" on public.models for select using (
  owner_id = auth.uid() or public.is_staff(auth.uid())
  or exists (select 1 from public.catalog_items ci where ci.model_id = models.id and ci.status = 'publicado'));
create policy "modelos: dono cria upload" on public.models for insert with check (owner_id = auth.uid() and source = 'upload');
create policy "modelos: dono tira da biblioteca" on public.models for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "modelos: equipe" on public.models for all using (public.is_staff(auth.uid())) with check (public.is_staff(auth.uid()));

-- Catálogo
create policy "catálogo: público lê publicados" on public.catalog_items for select using (status = 'publicado' or public.is_staff(auth.uid()));
create policy "catálogo: equipe" on public.catalog_items for all using (public.is_staff(auth.uid())) with check (public.is_staff(auth.uid()));
create policy "variantes: público lê" on public.catalog_variants for select using (
  public.is_staff(auth.uid()) or (active and exists (select 1 from public.catalog_items ci where ci.id = item_id and ci.status = 'publicado')));
create policy "variantes: equipe" on public.catalog_variants for all using (public.is_staff(auth.uid())) with check (public.is_staff(auth.uid()));
create policy "coleções: público lê" on public.collections for select using (active or public.is_staff(auth.uid()));
create policy "coleções: equipe" on public.collections for all using (public.is_staff(auth.uid())) with check (public.is_staff(auth.uid()));
create policy "denúncia: qualquer um cria" on public.content_reports for insert with check (true);
create policy "denúncia: equipe" on public.content_reports for all using (public.is_staff(auth.uid())) with check (public.is_staff(auth.uid()));

-- Cotações: cliente só lê as suas; criação e preço só por função de servidor (service role)
create policy "cotação: dono lê" on public.quotes for select using (user_id = auth.uid() or public.is_staff(auth.uid()));
create policy "cotação: equipe" on public.quotes for update using (public.is_staff(auth.uid())) with check (public.is_staff(auth.uid()));

-- Pedidos: cliente só lê; status, preço e pagamento só por função ou equipe
create policy "pedido: dono lê" on public.orders for select using (user_id = auth.uid() or public.is_staff(auth.uid()));
create policy "pedido: equipe atualiza" on public.orders for update using (public.is_staff(auth.uid())) with check (public.is_staff(auth.uid()));
create policy "itens: dono lê" on public.order_items for select using (
  public.is_staff(auth.uid()) or exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid()));
create policy "eventos de pagamento: admin lê" on public.payment_events for select using (public.has_role(auth.uid(), 'admin'));
create policy "revisões: equipe" on public.risk_reviews for all using (public.is_staff(auth.uid())) with check (public.is_staff(auth.uid()));

-- Produção
create policy "trabalhos: equipe" on public.print_jobs for all using (public.is_staff(auth.uid())) with check (public.is_staff(auth.uid()));
create policy "trabalhos: dono lê" on public.print_jobs for select using (
  exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid()));
create policy "linha do tempo: dono lê" on public.job_events for select using (
  public.is_staff(auth.uid()) or exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid()));
create policy "mídia: equipe" on public.media for all using (public.is_staff(auth.uid())) with check (public.is_staff(auth.uid()));
create policy "mídia: dono lê" on public.media for select using (
  exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid()));

-- Créditos e IA
create policy "créditos: dono lê" on public.credit_ledger for select using (user_id = auth.uid() or public.is_staff(auth.uid()));
create policy "gerações: dono lê" on public.ai_generations for select using (user_id = auth.uid() or public.is_staff(auth.uid()));

-- Modelagem
create policy "modelagem: dono cria e lê" on public.modeling_requests for select using (user_id = auth.uid() or public.is_staff(auth.uid()));
create policy "modelagem: dono cria" on public.modeling_requests for insert with check (user_id = auth.uid() and status = 'novo');
create policy "modelagem: equipe" on public.modeling_requests for update using (public.is_staff(auth.uid())) with check (public.is_staff(auth.uid()));
create policy "propostas: dono lê" on public.modeling_proposals for select using (
  public.is_staff(auth.uid()) or exists (select 1 from public.modeling_requests r where r.id = request_id and r.user_id = auth.uid()));
create policy "propostas: equipe" on public.modeling_proposals for all using (public.is_staff(auth.uid())) with check (public.is_staff(auth.uid()));

create policy "auditoria: admin lê" on public.audit_log for select using (public.has_role(auth.uid(), 'admin'));
create policy "auditoria: equipe grava" on public.audit_log for insert with check (public.is_staff(auth.uid()) and actor_id = auth.uid());
create policy "notificações: dono lê" on public.notifications for select using (user_id = auth.uid() or public.is_staff(auth.uid()));

-- ---------------------------------------------------------------------
-- Armazenamento
-- models  (privado): uploads do cliente em {user_id}/..., arquivos de catálogo e IA
-- media   (privado): fotos e vídeos de produção em {order_id}/...
-- gallery (público): imagens da vitrine
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('models', 'models', false, 104857600), ('media', 'media', false, 524288000), ('gallery', 'gallery', true, 20971520)
on conflict (id) do nothing;

create policy "models: cliente envia na própria pasta" on storage.objects for insert
  with check (bucket_id = 'models' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "models: cliente lê a própria pasta" on storage.objects for select
  using (bucket_id = 'models' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_staff(auth.uid())));
create policy "models: equipe gerencia" on storage.objects for all
  using (bucket_id = 'models' and public.is_staff(auth.uid())) with check (bucket_id = 'models' and public.is_staff(auth.uid()));
create policy "media: equipe gerencia" on storage.objects for all
  using (bucket_id = 'media' and public.is_staff(auth.uid())) with check (bucket_id = 'media' and public.is_staff(auth.uid()));
create policy "media: dono do pedido lê" on storage.objects for select
  using (bucket_id = 'media' and exists (
    select 1 from public.orders o where o.id::text = (storage.foldername(name))[1] and o.user_id = auth.uid()));
create policy "gallery: leitura pública" on storage.objects for select using (bucket_id = 'gallery');
create policy "gallery: equipe gerencia" on storage.objects for all
  using (bucket_id = 'gallery' and public.is_staff(auth.uid())) with check (bucket_id = 'gallery' and public.is_staff(auth.uid()));

create or replace function public.increment_coupon(_code text) returns void language sql security definer set search_path = public as $$
  update public.coupons set used = used + 1 where code = _code
$$;
revoke execute on function public.increment_coupon(text) from public, anon, authenticated;
