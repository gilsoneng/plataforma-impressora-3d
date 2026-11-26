-- Dados iniciais. Ajuste no painel depois (Admin → Impressoras, Materiais, Precificação).

insert into public.materials (code, name, price_per_kg, difficulty_factor, density_g_cm3, sort, description) values
  ('PLA',      'PLA',          115, 1.00, 1.24, 1, 'Rígido e com ótimo acabamento. Uso interno; amolece acima de ~55 °C.'),
  ('PLA_SILK', 'PLA Silk',     147, 1.00, 1.24, 2, 'Brilho acetinado, ideal para decoração e presentes.'),
  ('PETG',     'PETG',          93, 1.00, 1.27, 3, 'Mais resistente a impacto, umidade e sol que o PLA. Bom para peças funcionais.'),
  ('ABS',      'ABS',          115, 1.30, 1.04, 4, 'Resiste a calor (~90 °C). Mais difícil de imprimir: preço inclui fator de dificuldade.')
on conflict (code) do nothing;

insert into public.colors (material_code, name, hex) values
  ('PLA','Preto','#111111'), ('PLA','Branco','#f5f5f5'), ('PLA','Cinza','#8a8f98'), ('PLA','Vermelho','#d7263d'),
  ('PLA','Azul','#1f5fbf'), ('PLA','Amarelo','#f2c230'), ('PLA','Verde','#2e9e5b'), ('PLA','Laranja','#f07f1e'),
  ('PLA_SILK','Dourado','#c9a227'), ('PLA_SILK','Prata','#c0c4cc'), ('PLA_SILK','Cobre','#b26b3d'),
  ('PETG','Preto','#121212'), ('PETG','Branco','#f2f2f2'), ('PETG','Transparente','#d6eef5'),
  ('ABS','Preto','#101010'), ('ABS','Branco','#efefef'), ('ABS','Cinza','#7d828a')
on conflict do nothing;

-- Impressoras: ajuste modelo, volume e custos reais na fase 0
insert into public.printers (name, model, build_x_mm, build_y_mm, build_z_mm, materials, color_slots, power_kw, depreciation_per_hour, maintenance_per_hour, slicer_printer_profile, notes) values
  ('Creality 4 cores', 'Creality com CFS (modelo a confirmar)', 260, 260, 260, '{PLA,PLA_SILK,PETG,ABS}', 4, 0.20, 2.00, 0.50, 'creality_k2', 'Volume conservador (K2). Atualize para K2 Pro 300 ou K2 Plus 350 se for o caso.'),
  ('Impressora 2', 'A informar', 220, 220, 250, '{PLA,PETG}', 1, 0.15, 1.00, 0.40, 'generic_220', 'Cadastre o modelo e o volume reais.');

insert into public.pricing_settings (version, active, data) values (1, true, '{
  "version": 1,
  "markup": 2.3,
  "waste_factor": 1.1,
  "labor_minutes_per_job": 10,
  "labor_rate_per_hour": 30,
  "packaging_cost": 3,
  "min_order_value": 25,
  "video_price": 15,
  "urgency_pct": 30,
  "quantity_discounts": [{"min_qty": 5, "pct": 5}, {"min_qty": 10, "pct": 10}, {"min_qty": 25, "pct": 15}],
  "markup_base": "full",
  "quote_validity_days": 7
}'::jsonb);

insert into public.app_settings (key, value) values
  ('energy', '{"rate_kwh": 1.00}'),
  ('risk', '{"auto_release_max_value": 300, "auto_release_max_hours": 24, "always_review_value": 1500, "always_review_hours": 72, "new_account_days": 7, "review_score_threshold": 40, "reject_score_threshold": 100}'),
  ('blocklist', '{"terms": []}'),
  ('limits', '{"max_upload_mb": 100, "max_quote_hours": 120}'),
  ('estimate', '{"infill_default": 15, "support_factor": 1.12, "overhead_h": 0.15, "purge_g_per_change": 0.8, "changes_per_mm": 0.2}'),
  ('shipping', '{"origin_postal_code": "00000000", "services": [1, 2, 3, 4, 17]}'),
  ('ai', '{"usd_brl": 5.5, "max_generations_per_hour": 6, "chat_model": "google/gemini-2.5-flash"}'),
  ('public.store', '{"name": "Imprime3D", "whatsapp": "", "email": ""}')
on conflict (key) do nothing;

insert into public.box_sizes (name, inner_x_mm, inner_y_mm, inner_z_mm, box_weight_g) values
  ('P', 160, 110, 60, 120), ('M', 240, 160, 110, 220), ('G', 320, 240, 160, 380), ('GG', 420, 320, 260, 650);

insert into public.licenses (code, name, allows_commercial, requires_attribution) values
  ('PROPRIO', 'Modelo próprio', true, false),
  ('CC0', 'Creative Commons — Domínio Público (CC0)', true, false),
  ('CC-BY', 'Creative Commons — Atribuição', true, true),
  ('CC-BY-SA', 'Creative Commons — Atribuição-CompartilhaIgual', true, true),
  ('COMERCIAL-ASSINATURA', 'Licença comercial por assinatura do criador', true, true),
  ('CC-BY-ND', 'Creative Commons — Atribuição-SemDerivações', false, true),
  ('CC-BY-NC', 'Creative Commons — Atribuição-NãoComercial', false, true),
  ('CC-BY-NC-SA', 'Creative Commons — Atribuição-NãoComercial-CompartilhaIgual', false, true),
  ('CC-BY-NC-ND', 'Creative Commons — Atribuição-NãoComercial-SemDerivações', false, true),
  ('GPL', 'GNU GPL', true, true),
  ('DESCONHECIDA', 'Licença não identificada', false, true)
on conflict (code) do nothing;

insert into public.collections (slug, title, description) values
  ('presentes', 'Presentes', 'Peças personalizadas para presentear'),
  ('organizadores', 'Organizadores', 'Para mesa, gaveta e oficina'),
  ('setup', 'Setup gamer', 'Suportes e acessórios para o seu canto'),
  ('tecnicas', 'Peças técnicas', 'Suportes, encaixes e reposição');
