-- Feriados para a previsão de entrega (Uberlândia): dia útil = segunda a sexta fora desta lista.
-- Leitura liberada; gravação só pelo SQL Editor (ou função do painel no futuro).
create table if not exists public.portal_feriados (
  loja text not null,
  data date not null,
  nome text not null,
  primary key (loja, data)
);
alter table public.portal_feriados enable row level security;
drop policy if exists portal_feriados_ler on public.portal_feriados;
create policy portal_feriados_ler on public.portal_feriados for select to anon, authenticated using (true);
grant select on public.portal_feriados to anon, authenticated;
insert into public.portal_feriados (loja, data, nome) values
 ('5149dad76848a732','2026-12-25','Natal'),
 ('5149dad76848a732','2027-01-01','Confraternização Universal'),
 ('5149dad76848a732','2027-03-26','Sexta-feira Santa'),
 ('5149dad76848a732','2027-04-21','Tiradentes'),
 ('5149dad76848a732','2027-05-01','Dia do Trabalho'),
 ('5149dad76848a732','2027-05-27','Corpus Christi (Uberlândia)'),
 ('5149dad76848a732','2027-08-15','Nossa Senhora da Abadia (Uberlândia)'),
 ('5149dad76848a732','2027-08-31','Aniversário de Uberlândia'),
 ('5149dad76848a732','2027-09-07','Independência'),
 ('5149dad76848a732','2027-10-12','Nossa Senhora Aparecida'),
 ('5149dad76848a732','2027-11-02','Finados'),
 ('5149dad76848a732','2027-11-15','Proclamação da República'),
 ('5149dad76848a732','2027-11-20','Consciência Negra'),
 ('5149dad76848a732','2027-12-25','Natal')
on conflict (loja, data) do nothing;
