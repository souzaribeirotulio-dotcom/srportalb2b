-- Conversões do Google Ads pelo servidor (09/12/2026).
-- A função meta-conversoes anota aqui o cadastro e o pedido de quem chegou pelo anúncio do Google (gclid/gbraid/wbraid),
-- e a função google-ads-conversoes entrega a lista ao Google Ads (importação off-line agendada).
-- Só o identificador do clique e o valor do pedido: nenhum dado pessoal.
create table if not exists public.google_ads_conversoes (
  id            bigint generated always as identity primary key,
  loja          text not null,
  chave         text not null,                 -- cadastro:<clique> ou pedido:<id do pedido>
  conversao     text not null check (conversao in ('cadastro', 'pedido')),
  gclid         text,
  gbraid        text,
  wbraid        text,
  valor         numeric(14, 2),
  clique_em     timestamptz,
  convertido_em timestamptz not null default now(),
  constraint google_ads_conversoes_clique check (gclid is not null or gbraid is not null or wbraid is not null),
  constraint google_ads_conversoes_chave unique (loja, chave)
);
create index if not exists google_ads_conversoes_quando on public.google_ads_conversoes (loja, convertido_em desc);

-- Só as funções (chave secreta) leem e gravam. Sem regra de acesso para o site.
alter table public.google_ads_conversoes enable row level security;
revoke all on public.google_ads_conversoes from anon, authenticated;
