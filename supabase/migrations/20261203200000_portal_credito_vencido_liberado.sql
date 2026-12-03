-- Liberar compra a prazo (boleto/prazo) mesmo com título vencido, por cliente (decisão da Souza Ribeiro em 03/12/2026).
-- Só o administrador do painel liga/desliga (função precadastro-g360). O limite de crédito continua valendo.
-- Sem política para anon/authenticated: o comprador só lê o "sim/não" dele por portal_meu_credito().
create table if not exists public.portal_credito_liberacao (
  loja text not null check (loja ~ '^[a-f0-9]{16}$'),
  comprador_codigo integer not null check (comprador_codigo > 0),
  liberado_por integer not null,
  liberado_em timestamptz not null default now(),
  primary key (loja, comprador_codigo)
);
alter table public.portal_credito_liberacao enable row level security;
revoke all on public.portal_credito_liberacao from anon, authenticated;

create or replace function public.portal_meu_credito()
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
declare v_loja text; v_cod integer; v_lim numeric; v_pad boolean; r record; v_sinc timestamptz; v_lib boolean;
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
  v_lib := exists (select 1 from portal_credito_liberacao where loja = v_loja and comprador_codigo = v_cod);
  return jsonb_build_object('limite', coalesce(v_lim, 2500)::text, 'limite_padrao', v_pad,
    'em_aberto', coalesce(r.em_aberto, 0)::text, 'vencido', coalesce(r.vencido, 0)::text, 'atualizado_em', v_sinc,
    'vencido_liberado', v_lib);
end $function$;
