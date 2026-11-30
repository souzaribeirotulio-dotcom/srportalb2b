-- Vendedor do cliente no portal (ideia da equipe em 30/11/2026): começa com o vendedor do cadastro no G360
-- e o próprio vendedor se marca nos clientes sem vendedor. Só o servidor lê e grava.
alter table public.portal_cliente_vendedor
  add column if not exists origem text not null default 'g360' check (origem in ('g360', 'portal')),
  add column if not exists marcado_por integer check (marcado_por is null or marcado_por > 0);

create table if not exists public.portal_cliente_vendedor_hist (
  id bigint generated always as identity primary key,
  loja text not null check (loja ~ '^[a-f0-9]{16}$'),
  comprador_codigo integer not null check (comprador_codigo > 0),
  de_vendedor integer, para_vendedor integer not null,
  por_operador integer not null, como text not null check (como in ('assumiu', 'administrador', 'preparar')),
  em timestamptz not null default now()
);
alter table public.portal_cliente_vendedor_hist enable row level security;
revoke all on public.portal_cliente_vendedor_hist from anon, authenticated;

-- Vendedor assume um cliente sem vendedor (numa transação, sem corrida entre dois vendedores).
create or replace function public.portal_assumir_cliente(p_loja text, p_comprador integer, p_vendedor integer, p_nome text, p_por integer, p_como text default 'assumiu')
returns text language plpgsql security definer set search_path = public as $$
declare v_atual integer;
begin
  if p_vendedor is null or p_vendedor <= 0 then return 'sem_vendedor'; end if;
  perform pg_advisory_xact_lock(hashtext(p_loja || ':' || p_comprador));
  select vendedor_codigo into v_atual from portal_cliente_vendedor where loja = p_loja and comprador_codigo = p_comprador;
  if v_atual = p_vendedor then return 'ja_era'; end if;
  if coalesce(v_atual, 0) <> 0 then return 'outro'; end if;
  insert into portal_cliente_vendedor (loja, comprador_codigo, vendedor_codigo, vendedor_nome, origem, marcado_por, atualizado_em)
    values (p_loja, p_comprador, p_vendedor, left(p_nome, 80), 'portal', p_por, now())
    on conflict (loja, comprador_codigo) do update set vendedor_codigo = excluded.vendedor_codigo, vendedor_nome = excluded.vendedor_nome,
      origem = 'portal', marcado_por = excluded.marcado_por, atualizado_em = now();
  insert into portal_cliente_vendedor_hist (loja, comprador_codigo, de_vendedor, para_vendedor, por_operador, como)
    values (p_loja, p_comprador, v_atual, p_vendedor, p_por, p_como);
  return 'ok';
end $$;
revoke all on function public.portal_assumir_cliente(text, integer, integer, text, integer, text) from public, anon, authenticated;
