-- Remarketing na produção (01/12/2026), depois de 20261126010000 e 20261126030000:
-- 1) todo cadastro do portal entra no remarketing (decisão da Souza Ribeiro), inclusive os já gravados;
-- 2) métricas: de quem é o envio (código do comprador) e o que aconteceu com ele (entregue, aberto, clicado,
--    devolvido, spam), para o quadro Resultados; o pedido e o faturamento vêm dos pedidos do portal;
-- 3) agenda: pg_cron chama a função a cada 30 minutos (8h às 20h) com uma chave guardada no Vault.
--    O envio de verdade continua desligado até alguém ligar no painel.
update public.portal_cadastros set aceita_whatsapp = true, aceita_whatsapp_em = coalesce(aceita_whatsapp_em, now()) where aceita_whatsapp is not true;

alter table public.whatsapp_envios
  add column if not exists comprador_codigo bigint,
  add column if not exists provedor_id text check (provedor_id is null or char_length(provedor_id) <= 80),
  add column if not exists entregue_em timestamptz,
  add column if not exists aberto_em timestamptz,
  add column if not exists clicado_em timestamptz,
  add column if not exists devolvido_em timestamptz,
  add column if not exists spam_em timestamptz;
create index if not exists whatsapp_envios_provedor_idx on public.whatsapp_envios (provedor_id) where provedor_id is not null;
create index if not exists whatsapp_envios_comprador_idx on public.whatsapp_envios (loja, comprador_codigo, criado_em desc) where comprador_codigo is not null;

-- Quem já tem a permissão de gestor do painel ('permissoes') ganha também a do Remarketing.
update public.painel_operadores set permissoes = array_append(permissoes, 'remarketing')
 where permissoes_definidas and 'permissoes' = any(permissoes) and not ('remarketing' = any(permissoes));

-- Chave da agenda: gerada aqui, guardada só no Vault (ninguém precisa vê-la).
create extension if not exists pg_cron;
create extension if not exists pg_net;
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'remarketing_agenda') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'remarketing_agenda', 'Chave do agendamento do remarketing (pg_cron -> whatsapp-g360)');
  end if;
end $$;

create or replace function public.remarketing_agenda_confere(p_chave text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select coalesce(length(p_chave) >= 32 and p_chave = (select decrypted_secret from vault.decrypted_secrets where name = 'remarketing_agenda'), false);
$$;
revoke all on function public.remarketing_agenda_confere(text) from public, anon, authenticated;
grant execute on function public.remarketing_agenda_confere(text) to service_role;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'remarketing-g360') then perform cron.unschedule('remarketing-g360'); end if;
end $$;
-- 8h às 20h (11h às 23h UTC), a cada 30 minutos, todos os dias. Com tudo desligado no painel, a rodada só simula.
select cron.schedule('remarketing-g360', '7,37 11-23 * * *', $cron$
  select net.http_post(
    url := 'https://rkhrapgxjbwghdtqjtpp.supabase.co/functions/v1/whatsapp-g360',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'X-Agenda-Chave', (select decrypted_secret from vault.decrypted_secrets where name = 'remarketing_agenda')),
    body := '{"acao":"agenda"}'::jsonb,
    timeout_milliseconds := 150000
  );
$cron$);
