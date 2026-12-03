-- Vendedores que cada usuário do painel vê (03/12/2026). null = os que o G360 libera para ele (carteira).
-- Só restringe: o que o G360 nega continua negado. Lido e gravado só pelas funções do painel (sem política
-- para anon/authenticated em painel_operadores).
alter table public.painel_operadores add column if not exists vendedores_permitidos integer[];

create or replace function public.painel_vendedores_permitidos(p_loja text, p_codigo integer)
returns integer[] language sql stable security definer set search_path = '' as $$
  select o.vendedores_permitidos from public.painel_operadores o where o.loja = p_loja and o.codigo = p_codigo;
$$;
revoke all on function public.painel_vendedores_permitidos(text, integer) from public, anon, authenticated;
grant execute on function public.painel_vendedores_permitidos(text, integer) to service_role;
