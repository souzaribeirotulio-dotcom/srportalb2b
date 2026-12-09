-- Avisos por e-mail para a equipe (09/12/2026): cadastro novo e pedido novo no portal.
-- Quem recebe fica em portal_avisos (editado no painel, aba Remarketing). O banco chama a função
-- avisos-equipe na hora (pg_net, sem segurar a gravação) com uma chave guardada só no Vault.
-- Se o envio falhar, o cadastro e o pedido seguem normais.

create table if not exists public.portal_avisos (
  loja text primary key check (loja ~ '^[a-f0-9]{16}$'),
  destinatarios jsonb not null default '[]'::jsonb check (jsonb_typeof(destinatarios) = 'array' and jsonb_array_length(destinatarios) <= 10),
  atualizado_em timestamptz not null default now(),
  atualizado_por text check (atualizado_por is null or char_length(atualizado_por) <= 80)
);
alter table public.portal_avisos enable row level security;
revoke all on public.portal_avisos from anon, authenticated;

create table if not exists public.portal_avisos_log (
  id bigserial primary key,
  loja text not null check (loja ~ '^[a-f0-9]{16}$'),
  tipo text not null check (tipo in ('cadastro', 'pedido', 'teste')),
  ref text not null check (char_length(ref) between 1 and 80),
  comprador_codigo bigint,
  modo text not null check (modo in ('enviado', 'erro', 'sem_destinatario', 'limite')),
  detalhe text check (detalhe is null or char_length(detalhe) <= 300),
  criado_em timestamptz not null default now(),
  unique (loja, tipo, ref)
);
create index if not exists portal_avisos_log_cli_idx on public.portal_avisos_log (loja, comprador_codigo, criado_em desc) where comprador_codigo is not null;
alter table public.portal_avisos_log enable row level security;
revoke all on public.portal_avisos_log from anon, authenticated;

create extension if not exists pg_net;
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'avisos_equipe') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'avisos_equipe', 'Chave dos avisos por e-mail (banco -> avisos-equipe)');
  end if;
end $$;

create or replace function public.avisos_equipe_confere(p_chave text)
returns boolean language sql security definer set search_path = '' as $$
  select coalesce(length(p_chave) >= 32 and p_chave = (select decrypted_secret from vault.decrypted_secrets where name = 'avisos_equipe'), false);
$$;
revoke all on function public.avisos_equipe_confere(text) from public, anon, authenticated;
grant execute on function public.avisos_equipe_confere(text) to service_role;

-- Chama a função; qualquer problema aqui não pode impedir a gravação do cadastro ou do pedido.
create or replace function public.avisos_equipe_disparar() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform net.http_post(
      url := 'https://rkhrapgxjbwghdtqjtpp.supabase.co/functions/v1/avisos-equipe',
      headers := jsonb_build_object('Content-Type', 'application/json',
        'X-Aviso-Chave', (select decrypted_secret from vault.decrypted_secrets where name = 'avisos_equipe')),
      body := jsonb_build_object('acao', 'evento', 'tipo', tg_argv[0], 'id', new.id::text, 'loja', new.loja),
      timeout_milliseconds := 30000);
  exception when others then
    null;
  end;
  return new;
end $$;
revoke all on function public.avisos_equipe_disparar() from public, anon, authenticated;

drop trigger if exists avisos_equipe_cadastro on public.portal_cadastros;
create trigger avisos_equipe_cadastro after insert on public.portal_cadastros
  for each row execute function public.avisos_equipe_disparar('cadastro');
drop trigger if exists avisos_equipe_pedido on public.portal_eventos;
create trigger avisos_equipe_pedido after insert on public.portal_eventos
  for each row when (new.tipo = 'pedido') execute function public.avisos_equipe_disparar('pedido');
