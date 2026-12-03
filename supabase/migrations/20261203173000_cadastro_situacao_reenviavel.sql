-- "Quero ser cliente" (03/12/2026): o aviso "já tem cadastro" não aparece para quem pode reenviar o formulário
-- (pedido travado no cadastro automático, ou ficha liberada sem a senha gravada e que nunca entrou no portal).
create or replace function public.portal_cadastro_situacao(p_loja text, p_documento text)
 returns text
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare v_doc text := upper(regexp_replace(coalesce(p_documento, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if p_loja !~ '^[a-f0-9]{16}$' or v_doc !~ '^[A-Z0-9]{11,14}$' then return null; end if;
  if exists (select 1 from portal_cadastros c where c.loja = p_loja and c.documento = v_doc and (
       (c.status = 'pendente' and c.codigo_g360 is null and c.auto_status in ('revisar', 'erro'))
       or (c.auto_status = 'revisar' and c.codigo_g360 is not null and c.auto_obs like '%a senha não foi gravada%'
           and not exists (select 1 from portal_acessos a where a.loja = c.loja and a.comprador_codigo = c.codigo_g360)))) then
    return null;
  end if;
  return (select case when codigo_g360 is not null then 'aprovado' else status end
            from portal_cadastros where loja = p_loja and documento = v_doc
           order by (codigo_g360 is not null) desc, atualizado_em desc nulls last limit 1);
end $function$;
