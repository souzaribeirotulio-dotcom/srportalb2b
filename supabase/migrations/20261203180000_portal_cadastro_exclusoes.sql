-- Registro de quem excluiu um pedido de "Quero ser cliente" no painel (03/12/2026), para a pessoa refazer do zero.
-- Só o necessário para conferência: sem documento, nome ou contato do cliente. Só a função do painel grava e lê.
create table if not exists public.portal_cadastro_exclusoes (
  id bigint generated always as identity primary key,
  loja text not null check (loja ~ '^[a-f0-9]{16}$'),
  cadastro_id uuid not null,
  codigo_g360 integer,
  operador_codigo integer not null,
  excluido_em timestamptz not null default now()
);
alter table public.portal_cadastro_exclusoes enable row level security;
revoke all on public.portal_cadastro_exclusoes from anon, authenticated;
