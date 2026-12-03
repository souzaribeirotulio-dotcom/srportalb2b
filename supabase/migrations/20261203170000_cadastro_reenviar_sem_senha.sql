-- "Quero ser cliente" (03/12/2026): cliente do lote ou cliente antigo cuja ficha foi liberada,
-- mas a senha não foi gravada (o G360 recusou o link logo depois da liberação), pode enviar de novo
-- o formulário e entrar direto. Vale só enquanto ele ainda não entrou no portal com essa ficha.
-- O pedido volta para pendente e sem ficha, e o cadastro automático acha a ficha de novo pelo documento.
create or replace function public.portal_cadastro_solicitar(p_loja text, d jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_doc text := upper(regexp_replace(coalesce(d->>'documento',''), '[^A-Za-z0-9]', '', 'g'));
  v_exec text := upper(regexp_replace(coalesce(d->>'executivo',''), '[^A-Za-z0-9]', '', 'g'));
  v_recentes int;
  v_id uuid;
  v_exec_id uuid;
  v_travado uuid;
  v_vend_cod integer := case when coalesce(d->>'vendedor_codigo','') ~ '^[0-9]{1,6}$' then (d->>'vendedor_codigo')::integer end;
  v_vend_nome text;
begin
  if p_loja !~ '^[a-f0-9]{16}$' then raise exception 'Loja inválida.'; end if;
  if v_doc !~ '^[A-Z0-9]{11,14}$' then raise exception 'Informe um CPF ou CNPJ válido.'; end if;
  if v_exec <> '' and v_exec !~ '^[A-Z0-9]{3,20}$' then v_exec := ''; end if;
  if v_vend_cod is not null then
    select vendedor_nome into v_vend_nome from portal_cliente_vendedor
     where loja = p_loja and vendedor_codigo = v_vend_cod and vendedor_codigo > 0 and coalesce(vendedor_nome, '') <> '' limit 1;
    if v_vend_nome is null then v_vend_cod := null;
    else
      select coalesce((select nome from portal_vendedores where loja = p_loja
         and upper(split_part(unaccent_simples(nome), ' ', 1)) = upper(split_part(unaccent_simples(v_vend_nome), ' ', 1)) order by ordem limit 1),
         initcap(lower(v_vend_nome))) into v_vend_nome;
    end if;
  end if;
  select c.id into v_travado from portal_cadastros c
   where c.loja = p_loja and c.documento = v_doc and (
     (c.status = 'pendente' and c.codigo_g360 is null and c.auto_status in ('revisar', 'erro'))
     -- Ficha achada e liberada, mas sem senha: ainda não entrou no portal com ela.
     or (c.auto_status = 'revisar' and c.codigo_g360 is not null and c.auto_obs like '%a senha não foi gravada%'
         and not exists (select 1 from portal_acessos a where a.loja = c.loja and a.comprador_codigo = c.codigo_g360))
   )
   order by c.criado_em desc limit 1;
  if v_travado is not null then
    update portal_cadastros set
      razao_social = left(trim(d->>'razao_social'),200), fantasia = nullif(left(trim(d->>'fantasia'),200),''),
      inscricao_estadual = nullif(left(trim(d->>'inscricao_estadual'),30),''), responsavel = left(trim(d->>'responsavel'),120),
      whats = nullif(regexp_replace(coalesce(d->>'whats',''),'\D','','g'),''), telefone = nullif(regexp_replace(coalesce(d->>'telefone',''),'\D','','g'),''),
      email = lower(left(trim(d->>'email'),160)), cep = nullif(regexp_replace(coalesce(d->>'cep',''),'\D','','g'),''),
      logradouro = nullif(left(trim(d->>'logradouro'),200),''), numero = nullif(left(trim(d->>'numero'),20),''),
      complemento = nullif(left(trim(d->>'complemento'),120),''), bairro = nullif(left(trim(d->>'bairro'),120),''),
      cidade = nullif(left(trim(d->>'cidade'),120),''), uf = nullif(upper(left(trim(d->>'uf'),2)),''),
      origem = coalesce(nullif(left(trim(d->>'origem'),120),''), origem), segmento = coalesce(nullif(left(trim(d->>'segmento'),60),''), segmento),
      aceita_whatsapp = coalesce(d->'aceita_whatsapp' = 'true'::jsonb, false),
      vendedor_codigo = coalesce(v_vend_cod, vendedor_codigo), vendedor = coalesce(vendedor, case when v_vend_cod is not null then v_vend_nome end),
      aceita_whatsapp_em = case when coalesce(d->'aceita_whatsapp' = 'true'::jsonb, false) then now() end,
      status = 'pendente', codigo_g360 = null,
      auto_status = null, auto_obs = null, auto_em = null, criado_em = now()
    where id = v_travado;
    return jsonb_build_object('status', 'pendente');
  end if;
  if exists (select 1 from portal_cadastros where loja = p_loja and documento = v_doc) then
    raise exception 'Já recebemos um cadastro com este documento. A equipe da Souza Ribeiro vai entrar em contato.';
  end if;
  select count(*) into v_recentes from portal_cadastros where criado_em > now() - interval '1 hour';
  if v_recentes >= 30 then raise exception 'Muitos cadastros agora. Tente de novo em alguns minutos.'; end if;
  insert into portal_cadastros (loja, documento, razao_social, fantasia, inscricao_estadual, responsavel, whats, telefone, email,
    cep, logradouro, numero, complemento, bairro, cidade, uf, origem, segmento, executivo_codigo, aceita_whatsapp, aceita_whatsapp_em, vendedor_codigo, vendedor)
  values (p_loja, v_doc, left(trim(d->>'razao_social'),200), nullif(left(trim(d->>'fantasia'),200),''), nullif(left(trim(d->>'inscricao_estadual'),30),''),
    left(trim(d->>'responsavel'),120), nullif(regexp_replace(coalesce(d->>'whats',''),'\D','','g'),''), nullif(regexp_replace(coalesce(d->>'telefone',''),'\D','','g'),''),
    lower(left(trim(d->>'email'),160)), nullif(regexp_replace(coalesce(d->>'cep',''),'\D','','g'),''), nullif(left(trim(d->>'logradouro'),200),''),
    nullif(left(trim(d->>'numero'),20),''), nullif(left(trim(d->>'complemento'),120),''), nullif(left(trim(d->>'bairro'),120),''),
    nullif(left(trim(d->>'cidade'),120),''), nullif(upper(left(trim(d->>'uf'),2)),''), nullif(left(trim(d->>'origem'),120),''),
    nullif(left(trim(d->>'segmento'),60),''), nullif(v_exec,''),
    coalesce(d->'aceita_whatsapp' = 'true'::jsonb, false), case when coalesce(d->'aceita_whatsapp' = 'true'::jsonb, false) then now() end, v_vend_cod, case when v_vend_cod is not null then v_vend_nome end)
  returning id into v_id;
  if v_exec <> '' then
    select id into v_exec_id from executivos where loja = p_loja and codigo = v_exec and ativo;
    if v_exec_id is not null then
      insert into executivo_clientes (loja, executivo_id, cadastro_id, documento, razao_social, situacao)
      values (p_loja, v_exec_id, v_id, v_doc, left(coalesce(trim(d->>'razao_social'),''),200), 'aguardando')
      on conflict do nothing;
    end if;
  end if;
  return jsonb_build_object('status', 'pendente');
end $function$;
