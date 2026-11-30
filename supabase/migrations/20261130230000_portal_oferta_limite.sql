-- Limite por cliente nas ofertas (decisão da Souza Ribeiro em 30/11/2026, semana do lançamento).
-- A equipe define no painel (aba Ofertas, função ofertas-g360) o máximo por cliente de um produto num período,
-- na unidade base. O portal soma o carrinho + os pedidos do cliente pelo portal no período (sem os cancelados).
-- Não é dado de cliente: a leitura é aberta, só no período (horário de Brasília). Só o servidor grava.
create table if not exists public.portal_oferta_limite (
  loja text not null check (loja ~ '^[a-f0-9]{16}$'),
  produto_id integer not null check (produto_id > 0),
  maximo numeric(11,4) not null check (maximo > 0),
  inicio date not null,
  fim date not null,
  nome text check (char_length(nome) <= 160),
  codigo text check (char_length(codigo) <= 40),
  definido_por integer,
  atualizado_em timestamptz not null default now(),
  primary key (loja, produto_id),
  check (fim >= inicio)
);
alter table public.portal_oferta_limite enable row level security;
revoke all on public.portal_oferta_limite from public, anon, authenticated;
grant select (loja, produto_id, maximo, inicio, fim) on public.portal_oferta_limite to anon, authenticated;
drop policy if exists portal_oferta_limite_leitura on public.portal_oferta_limite;
create policy portal_oferta_limite_leitura on public.portal_oferta_limite for select to anon, authenticated
  using (inicio <= (now() at time zone 'America/Sao_Paulo')::date and fim >= (now() at time zone 'America/Sao_Paulo')::date);
