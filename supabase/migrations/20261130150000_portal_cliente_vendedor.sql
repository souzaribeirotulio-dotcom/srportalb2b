-- Vendedor do cadastro de cada cliente no G360 (vendedor_codigo 0 = sem vendedor no cadastro).
-- A API não devolve esse dado; é copiado do relatório Carteira do G360 e só o servidor lê (sem políticas).
create table if not exists public.portal_cliente_vendedor (
  loja text not null check (loja ~ '^[a-f0-9]{16}$'),
  comprador_codigo integer not null check (comprador_codigo > 0),
  vendedor_codigo integer not null check (vendedor_codigo >= 0),
  vendedor_nome text check (vendedor_nome is null or char_length(vendedor_nome) <= 80),
  atualizado_em timestamptz not null default now(),
  primary key (loja, comprador_codigo)
);
alter table public.portal_cliente_vendedor enable row level security;
revoke all on public.portal_cliente_vendedor from anon, authenticated;
alter table public.portal_config add column if not exists vendedores_g360_em timestamptz;
