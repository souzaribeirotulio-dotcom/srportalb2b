-- Conversões do Meta pelo servidor (decisão da Souza Ribeiro em 03/12/2026): a função meta-conversoes
-- anota aqui cada evento que só pode ir uma vez (cadastro, primeiro login, pedido), para não duplicar.
-- Sem documento, token ou dado pessoal: a chave é um hash ou o número do pedido.
create table if not exists public.portal_meta_eventos (
  loja text not null,
  chave text not null,
  evento text not null,
  enviado_em timestamptz not null default now(),
  primary key (loja, chave)
);
alter table public.portal_meta_eventos enable row level security;
-- Sem nenhuma política: o navegador não lê nem grava. Só a função, com a chave secreta.
revoke all on public.portal_meta_eventos from anon, authenticated;
