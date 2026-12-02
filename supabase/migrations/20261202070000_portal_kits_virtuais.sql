-- Kits só do portal (decisão da Souza Ribeiro em 02/12/2026): a equipe monta o kit no painel (nome, foto,
-- departamento, peças) sem cadastro no G360. O kit tem um id negativo, que nunca vai para a API: no catálogo
-- ele aparece pela soma das peças e, na revisão e no pedido, o portal manda só as peças (produtos do G360).
alter table public.portal_kits drop constraint if exists portal_kits_kit_produto_id_check;
alter table public.portal_kits add constraint portal_kits_kit_produto_id_check check (kit_produto_id <> 0);
alter table public.portal_kits add column if not exists categoria text check (categoria is null or char_length(categoria) between 1 and 40);
alter table public.portal_kits add column if not exists secao text check (secao is null or char_length(secao) between 1 and 40);
alter table public.portal_kits add column if not exists descricao text check (descricao is null or char_length(descricao) <= 1500);
alter table public.portal_kits add column if not exists foto text check (foto is null or char_length(foto) <= 120);
alter table public.portal_kits add column if not exists criado_por integer;
create sequence if not exists public.portal_kits_virtual_seq start 1;
revoke all on sequence public.portal_kits_virtual_seq from anon, authenticated;

-- Minha Lista guarda o kit do portal pelo id negativo.
alter table public.minha_lista drop constraint if exists minha_lista_produto_id_check;
alter table public.minha_lista add constraint minha_lista_produto_id_check check (produto_id <> 0);

-- Fotos dos kits do portal: leitura pública (como os banners); envio só por URL assinada pela função.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('portal-kits', 'portal-kits', true, 3145728, array['image/jpeg', 'image/webp', 'image/png'])
on conflict (id) do nothing;

-- Id do kit novo (negativo), pedido pela função do painel com a chave secreta.
create or replace function public.portal_kits_novo_id() returns integer language sql security definer set search_path = public
as $$ select -(1000000 + nextval('public.portal_kits_virtual_seq'))::integer $$;
revoke execute on function public.portal_kits_novo_id() from public, anon, authenticated;
