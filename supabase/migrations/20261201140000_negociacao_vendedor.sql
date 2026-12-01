-- Preço proposto pelo vendedor para aprovação (01/12/2026): o vendedor sem o acesso 500110 do G360
-- propõe o preço congelado de um cliente; quem tem "Preços congelados" no painel aprova (grava no G360
-- com o próprio usuário) ou recusa. Fica na mesma tabela das negociações, com origem 'vendedor'.
-- O cliente não vê nem cria pedidos de origem 'vendedor' (só a função painel-g360, com a chave secreta).
alter table public.portal_negociacoes
  add column if not exists origem text not null default 'cliente' check (origem in ('cliente', 'vendedor')),
  add column if not exists solicitado_por_codigo bigint check (solicitado_por_codigo is null or solicitado_por_codigo > 0),
  add column if not exists solicitado_por_nome text check (solicitado_por_nome is null or char_length(solicitado_por_nome) <= 120),
  add column if not exists inicio date;
create index if not exists portal_negociacoes_vendedor_idx on public.portal_negociacoes (loja, comprador_codigo, produto_id) where origem = 'vendedor' and status = 'aberta';

drop policy if exists negociacoes_ler_do_comprador on public.portal_negociacoes;
create policy negociacoes_ler_do_comprador on public.portal_negociacoes for select to authenticated using (
  (select g360_ponte_privado.sessao_valida())
  and loja = (select auth.jwt() -> 'app_metadata' ->> 'g360_loja')
  and comprador_codigo::text = (select auth.jwt() -> 'app_metadata' ->> 'g360_comprador')
  and origem = 'cliente');

drop policy if exists negociacoes_pedir on public.portal_negociacoes;
create policy negociacoes_pedir on public.portal_negociacoes for insert to authenticated with check (
  (select g360_ponte_privado.sessao_valida())
  and loja = (select auth.jwt() -> 'app_metadata' ->> 'g360_loja')
  and comprador_codigo::text = (select auth.jwt() -> 'app_metadata' ->> 'g360_comprador')
  and status = 'aberta' and preco_aprovado is null and valido_ate is null and resposta is null and decidido_por is null
  and origem = 'cliente' and solicitado_por_codigo is null and solicitado_por_nome is null and inicio is null);

drop policy if exists negociacoes_cancelar on public.portal_negociacoes;
create policy negociacoes_cancelar on public.portal_negociacoes for update to authenticated using (
  (select g360_ponte_privado.sessao_valida())
  and loja = (select auth.jwt() -> 'app_metadata' ->> 'g360_loja')
  and comprador_codigo::text = (select auth.jwt() -> 'app_metadata' ->> 'g360_comprador')
  and status = 'aberta' and origem = 'cliente')
  with check (status = 'cancelada');
