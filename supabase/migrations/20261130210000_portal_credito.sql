-- Limite de crédito do portal (decisão da Souza Ribeiro em 30/11/2026): compra a prazo só dentro do limite
-- e sem título vencido. O limite é do portal (padrão em portal_config); o "em aberto" é copiado do
-- Contas a Receber do G360 de hora em hora. Só o servidor grava; o comprador lê o dele por portal_meu_credito().
alter table public.portal_config add column if not exists credito_limite_padrao numeric(12,2) not null default 2500 check (credito_limite_padrao >= 0),
  add column if not exists credito_sinc_em timestamptz;

create table if not exists public.portal_credito_limite (
  loja text not null check (loja ~ '^[a-f0-9]{16}$'),
  comprador_codigo integer not null check (comprador_codigo > 0),
  limite numeric(12,2) not null check (limite >= 0),
  definido_por integer, atualizado_em timestamptz not null default now(),
  primary key (loja, comprador_codigo)
);
create table if not exists public.portal_credito_aberto (
  loja text not null check (loja ~ '^[a-f0-9]{16}$'),
  comprador_codigo integer not null check (comprador_codigo > 0),
  em_aberto numeric(14,2) not null default 0,
  vencido numeric(14,2) not null default 0,
  titulos integer not null default 0,
  vencimento_mais_antigo date,
  primary key (loja, comprador_codigo)
);
alter table public.portal_credito_limite enable row level security;
alter table public.portal_credito_aberto enable row level security;
revoke all on public.portal_credito_limite, public.portal_credito_aberto from anon, authenticated;

-- Troca tudo de uma vez (numa transação). p_dados = [[codigo, em_aberto, vencido, titulos, "AAAA-MM-DD"|null], ...]
create or replace function public.portal_credito_sincronizar(p_loja text, p_dados jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if jsonb_typeof(p_dados) <> 'array' then raise exception 'dados inválidos'; end if;
  delete from portal_credito_aberto where loja = p_loja;
  insert into portal_credito_aberto (loja, comprador_codigo, em_aberto, vencido, titulos, vencimento_mais_antigo)
    select p_loja, (e->>0)::int, (e->>1)::numeric, (e->>2)::numeric, (e->>3)::int, nullif(e->>4, '')::date
    from jsonb_array_elements(p_dados) e where (e->>0)::int > 0;
  get diagnostics n = row_count;
  update portal_config set credito_sinc_em = now() where loja = p_loja;
  return n;
end $$;
revoke all on function public.portal_credito_sincronizar(text, jsonb) from public, anon, authenticated;

-- Crédito do comprador logado (sessão vinculada pela ponte, a mesma regra da Minha Lista).
create or replace function public.portal_meu_credito()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_loja text; v_cod integer; v_lim numeric; v_pad boolean; r record; v_sinc timestamptz;
begin
  if not g360_ponte_privado.sessao_valida() then return null; end if;
  v_loja := auth.jwt() -> 'app_metadata' ->> 'g360_loja';
  v_cod := nullif(auth.jwt() -> 'app_metadata' ->> 'g360_comprador', '')::int;
  if v_loja is null or v_cod is null then return null; end if;
  select limite into v_lim from portal_credito_limite where loja = v_loja and comprador_codigo = v_cod;
  v_pad := v_lim is null;
  if v_pad then select credito_limite_padrao, credito_sinc_em into v_lim, v_sinc from portal_config where loja = v_loja;
  else select credito_sinc_em into v_sinc from portal_config where loja = v_loja; end if;
  select em_aberto, vencido, titulos into r from portal_credito_aberto where loja = v_loja and comprador_codigo = v_cod;
  return jsonb_build_object('limite', coalesce(v_lim, 2500)::text, 'limite_padrao', v_pad,
    'em_aberto', coalesce(r.em_aberto, 0)::text, 'vencido', coalesce(r.vencido, 0)::text, 'atualizado_em', v_sinc);
end $$;
revoke all on function public.portal_meu_credito() from public, anon;
grant execute on function public.portal_meu_credito() to authenticated;
