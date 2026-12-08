-- Lista compartilhada da página de Ofertas (07/12/2026).
-- Guarda só QUAIS produtos foram vistos com o bloco promocao no catálogo de algum comprador, e quando.
-- Nada de preço, valor de oferta ou cliente. Cada comprador confere esses produtos com o próprio login
-- (filtro ids do catálogo) e só vê os que voltarem com promoção para ele.
-- Leitura e gravação só pelas funções abaixo, com a sessão do Supabase vinculada pela ponte e válida.

create table if not exists public.portal_ofertas_vistas (
  loja text not null check (loja ~ '^[a-f0-9]{16}$'),
  produto_id bigint not null check (produto_id > 0),
  visto_em timestamptz not null default statement_timestamp(),
  primary key (loja, produto_id)
);
alter table public.portal_ofertas_vistas enable row level security;
revoke all on public.portal_ofertas_vistas from anon, authenticated;

create table if not exists public.portal_ofertas_varredura (
  loja text primary key check (loja ~ '^[a-f0-9]{16}$'),
  em timestamptz not null
);
alter table public.portal_ofertas_varredura enable row level security;
revoke all on public.portal_ofertas_varredura from anon, authenticated;

-- Lê a lista: produtos vistos nos últimos 7 dias (os de oferta exclusiva de um cliente também entram;
-- quem não tem a oferta não vê, porque o catálogo dele não devolve o bloco) e a hora da última varredura completa.
create or replace function public.portal_ofertas_ler()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_loja text := (select auth.jwt() -> 'app_metadata' ->> 'g360_loja');
begin
  if not (select g360_ponte_privado.sessao_valida()) then raise exception 'sessao'; end if;
  if v_loja is null or v_loja !~ '^[a-f0-9]{16}$' then raise exception 'identidade'; end if;
  return jsonb_build_object(
    'ids', coalesce((select jsonb_agg(v.produto_id order by v.visto_em desc)
                     from (select produto_id, visto_em from public.portal_ofertas_vistas
                           where loja = v_loja and visto_em > statement_timestamp() - interval '7 days'
                           order by visto_em desc limit 1000) v), '[]'::jsonb),
    'varrido_em', (select em from public.portal_ofertas_varredura where loja = v_loja));
end;
$$;

-- Grava o resultado de uma varredura do catálogo: marca os produtos vistos agora e, se a varredura foi
-- completa, a hora dela (é isso que faz os próximos compradores não precisarem varrer por 6 horas).
create or replace function public.portal_ofertas_gravar(p_ids bigint[], p_completa boolean)
returns boolean
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_loja text := (select auth.jwt() -> 'app_metadata' ->> 'g360_loja');
begin
  if not (select g360_ponte_privado.sessao_valida()) then raise exception 'sessao'; end if;
  if v_loja is null or v_loja !~ '^[a-f0-9]{16}$' then raise exception 'identidade'; end if;
  if p_ids is null or cardinality(p_ids) > 2000 then raise exception 'dados'; end if;
  insert into public.portal_ofertas_vistas (loja, produto_id, visto_em)
  select distinct v_loja, i, statement_timestamp() from unnest(p_ids) i where i > 0
  on conflict (loja, produto_id) do update set visto_em = excluded.visto_em;
  if p_completa then
    insert into public.portal_ofertas_varredura (loja, em) values (v_loja, statement_timestamp())
    on conflict (loja) do update set em = excluded.em;
  end if;
  delete from public.portal_ofertas_vistas where loja = v_loja and visto_em < statement_timestamp() - interval '30 days';
  return true;
end;
$$;

revoke all on function public.portal_ofertas_ler() from public, anon;
revoke all on function public.portal_ofertas_gravar(bigint[], boolean) from public, anon;
grant execute on function public.portal_ofertas_ler() to authenticated;
grant execute on function public.portal_ofertas_gravar(bigint[], boolean) to authenticated;
