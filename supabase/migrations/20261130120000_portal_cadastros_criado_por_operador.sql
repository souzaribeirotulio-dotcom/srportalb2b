-- Quem criou a ficha pelo painel (código do operador no G360), para o vendedor ver as fichas dele.
alter table public.portal_cadastros add column if not exists criado_por_operador integer check (criado_por_operador is null or criado_por_operador > 0);
comment on column public.portal_cadastros.criado_por_operador is 'Código do operador do G360 (GET operadores/me) que criou a ficha pelo painel. Gravado só pela função painel-g360.';
