"""Funções comuns dos testes do "Quero ser cliente" (dados fictícios)."""
from simulador import BASE

def abrir(br, sim, largura, relogio=False):
    ctx = br.new_context(viewport={'width': largura, 'height': 900}); pg = ctx.new_page(); erros = []
    pg.on('pageerror', lambda e: erros.append(str(e)))
    if relogio: pg.clock.install()
    pg.route('**/*', sim.rota)
    for h in ('publica.cnpj.ws', 'open.cnpja.com', 'brasilapi.com.br', 'viacep.com.br'):
        pg.route(f'**/{h}/**', lambda r: r.fulfill(status=404, headers={'Access-Control-Allow-Origin': '*'}, body='{}'))
    pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
    return ctx, pg, erros

def preencher(pg, doc, senha='Fict12', senha2=None):
    for i, v in [('kDoc', doc), ('kRazao', 'Empresa Fictícia LTDA'), ('kResp', 'Pessoa Fictícia'), ('kWhats', '(34) 99999-0000'),
                 ('kEmail', 'compras@example.invalid'), ('kRua', 'Rua Exemplo'), ('kNum', '10'), ('kCidade', 'Cidade Exemplo'), ('kBairro', 'Centro')]:
        pg.fill('#' + i, v)
    pg.fill('#kCep', '38400000'); pg.select_option('#kSeg', 'Escritório')
    if pg.locator('#kOrigem').is_visible(): pg.select_option('#kOrigem', 'Instagram')
    if pg.locator('#kSenha').count(): pg.fill('#kSenha', senha); pg.fill('#kSenha2', senha2 if senha2 is not None else senha)
