-- Kits do portal (decisão da Souza Ribeiro em 01/12/2026): o portal mostra o kit do G360 (nome, fotos,
-- categoria), mas o preço é a soma das peças para o comprador (vem da API, com o preço congelado de cada
-- peça) e, na revisão e no pedido, o portal manda as peças. A API não aceita preço congelado em kit.
-- Leitura liberada (o catálogo precisa); gravação só pela função permissoes-g360 (permissão 'prod').
create table if not exists public.portal_kits (
  loja text not null,
  kit_produto_id integer not null check (kit_produto_id > 0),
  kit_codigo text not null,
  nome text,
  pecas jsonb not null check (jsonb_typeof(pecas) = 'array' and jsonb_array_length(pecas) between 1 and 10),
  ativo boolean not null default true,
  atualizado_em timestamptz not null default now(),
  primary key (loja, kit_produto_id)
);
alter table public.portal_kits enable row level security;
drop policy if exists portal_kits_ler on public.portal_kits;
create policy portal_kits_ler on public.portal_kits for select to anon, authenticated using (ativo);
grant select on public.portal_kits to anon, authenticated;

insert into public.portal_kits (loja, kit_produto_id, kit_codigo, nome, pecas) values
 ('5149dad76848a732', 11731, 'KIT3DULTRA', 'Marmitex 3 Divisórias 750ml Ultra', '[{"produto_id":9138,"codigo":"24165","nome":"Base 3D 090F 750ml Ultra","quantidade":"1"},{"produto_id":9139,"codigo":"45412","nome":"Tampa TP-090 3D Ultra","quantidade":"1"}]'),
 ('5149dad76848a732', 11729, 'KITPT1104DCOPOBRAS', 'Marmitex 4 Divisórias 1100ml Copobras', '[{"produto_id":1121,"codigo":"401026","nome":"Base PT 110 4D 1100ml Copobras","quantidade":"1"},{"produto_id":1122,"codigo":"401027","nome":"Tampa TP 110 3D/4D Copobras","quantidade":"1"}]'),
 ('5149dad76848a732', 11730, 'KIT4DULTRA', 'Marmitex 4 Divisórias 1200ml Ultra', '[{"produto_id":9685,"codigo":"31830120","nome":"Base 4D 1200ml Ultra","quantidade":"1"},{"produto_id":9686,"codigo":"31315","nome":"Tampa 4D 1200ml Ultra","quantidade":"1"}]'),
 ('5149dad76848a732', 11735, 'KITPT500ISOBRAS', 'Marmitex 500ml Cumbuca Isobras', '[{"produto_id":3313,"codigo":"8256","nome":"Cumbuca PT-500 500ml Isobras","quantidade":"1"},{"produto_id":11008,"codigo":"106225","nome":"Tampa PT-500 Isobras","quantidade":"1"}]'),
 ('5149dad76848a732', 11734, 'KITPT100COPOPLAST', 'Marmitex 500ml Rasa Copoplast', '[{"produto_id":7671,"codigo":"3373","nome":"Base PT 100 500ml Copoplast","quantidade":"1"},{"produto_id":6647,"codigo":"4315","nome":"Tampa 500/750/1200 Copoplast","quantidade":"1"}]'),
 ('5149dad76848a732', 11650, 'KIT21312', 'Marmitex 102 750ml Copoplast', '[{"produto_id":6646,"codigo":"3414","nome":"Base PT 102 750ml Copoplast","quantidade":"1"},{"produto_id":6647,"codigo":"4315","nome":"Tampa 500/750/1200 Copoplast","quantidade":"1"}]'),
 ('5149dad76848a732', 11727, 'KIT102COPOBRAS', 'Marmitex 102 750ml Copobras', '[{"produto_id":197,"codigo":"400801","nome":"Base PT 102 750ml Copobras","quantidade":"1"},{"produto_id":209,"codigo":"400803","nome":"Tampa TP 100/102/104 Copobras","quantidade":"1"}]'),
 ('5149dad76848a732', 11728, 'KIT104COPOPLAST', 'Marmitex 104 Copoplast', '[{"produto_id":338,"codigo":"000338","nome":"Base PT 104 Copoplast","quantidade":"1"},{"produto_id":6647,"codigo":"4315","nome":"Tampa 500/750/1200 Copoplast","quantidade":"1"}]'),
 ('5149dad76848a732', 11736, 'KIT104ISOBRAS', 'Marmitex 104 1100ml Isobras', '[{"produto_id":10497,"codigo":"0002311","nome":"Base PT 104 1100ml Isobras","quantidade":"1"},{"produto_id":352,"codigo":"000352","nome":"Tampa TP 100/102/104 Isobras","quantidade":"1"}]'),
 ('5149dad76848a732', 11726, 'KIT104COPOBRAS', 'Marmitex 104 1100ml Copobras', '[{"produto_id":1608,"codigo":"400802","nome":"Base PT 104 1100ml Copobras","quantidade":"1"},{"produto_id":209,"codigo":"400803","nome":"Tampa TP 100/102/104 Copobras","quantidade":"1"}]')
on conflict (loja, kit_produto_id) do nothing;
