"""Link de indicação do vendedor (?v=<código no G360>): o código some do endereço, fica guardado e vai no
"Quero ser cliente"; sem o link, não vai código nenhum (caso que tem de dar vazio). No painel, o Início mostra
o link do vendedor logado e os dos outros vendedores para o administrador. Dados fictícios."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)

def preencher(pg, doc):
    pg.fill('#kCep', '38400000'); pg.wait_for_timeout(600)
    for i, v in [('kDoc', doc), ('kRazao', 'Empresa Fictícia LTDA'), ('kResp', 'Pessoa Fictícia'), ('kWhats', '(34) 99999-0000'),
                 ('kEmail', 'compras@example.invalid'), ('kRua', 'Rua Exemplo'), ('kNum', '10'), ('kCidade', 'Cidade Exemplo'), ('kBairro', 'Centro')]:
        pg.fill('#' + i, v)
    pg.select_option('#kSeg', 'Escritório')
    if pg.locator('#kOrigem').is_visible(): pg.select_option('#kOrigem', 'Instagram')
    if pg.locator('#kSenha').count(): pg.fill('#kSenha', 'Fict12'); pg.fill('#kSenha2', 'Fict12')
    if len(''.join(ch for ch in pg.input_value('#kCep') if ch.isdigit())) != 8: pg.fill('#kCep', '38400000')

def cadastrar(br, largura, url):
    sim = Sim()
    ctx = br.new_context(viewport={'width': largura, 'height': 900}); pg = ctx.new_page(); erros = []
    pg.on('pageerror', lambda e: erros.append(str(e)))
    pg.route('**/*', sim.rota)
    for h in ('publica.cnpj.ws', 'open.cnpja.com', 'brasilapi.com.br', 'viacep.com.br'):
        pg.route(f'**/{h}/**', lambda r: r.fulfill(status=404, headers={'Access-Control-Allow-Origin': '*'}, body='{}'))
    pg.goto(url); pg.wait_for_selector('#grid .card')
    endereco = pg.url
    pg.click('#heroCadB'); pg.wait_for_selector('#mCad.open #kDoc')
    preencher(pg, '529.982.247-25'); pg.click('#kEnviar')
    for i in range(80):
        if sim.cadastros: break
        if i == 40 and pg.locator('#kEnviar').is_enabled(): pg.click('#kEnviar')
        pg.wait_for_timeout(250)
    ctx.close()
    return sim, endereco, erros

with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    for largura in (390, 1280):
        sim, endereco, erros = cadastrar(br, largura, BASE + '/?v=8')
        checar('v=' not in endereco, f'{largura}: o ?v= ficou no endereço: {endereco}')
        checar(sim.cadastros and str(sim.cadastros[-1].get('vendedor_codigo')) == '8', f'{largura}: não mandou o vendedor do link: {sim.cadastros[-1:] }')
        checar(not erros, f'{largura}: erros {erros}')
        # Sem link: não vai código (tem de ficar vazio)
        sim2, _, erros2 = cadastrar(br, largura, BASE + '/')
        checar(sim2.cadastros and not sim2.cadastros[-1].get('vendedor_codigo'), f'{largura}: mandou vendedor sem link: {sim2.cadastros[-1:]}')
        # Painel: Início com o link do vendedor e os dos outros (administrador)
        sim3 = Sim(); sim3.links_vend = {'meus': [{'codigo': 1, 'nome': 'Matheus'}], 'todos': [{'codigo': 1, 'nome': 'Matheus'}, {'codigo': 13, 'nome': 'Isadora'}]}
        ctx = br.new_context(viewport={'width': largura, 'height': 900}); pg = ctx.new_page(); pg.route('**/*', sim3.rota)
        pg.goto(BASE + '/painel'); pg.wait_for_selector('#aUsu'); pg.fill('#aUsu', 'operador'); pg.fill('#aSen', 'senha1'); pg.click('#aOk')
        pg.wait_for_selector('#iniLinks .lk-v', timeout=15000)
        t = pg.inner_text('#iniLinks')
        checar('Seu link de indicação' in t and '/?v=1' in t, f'{largura}: link do vendedor: {t[:200]}')
        checar('Isadora' in pg.inner_html('#iniLinks') and '/?v=13' in pg.inner_html('#iniLinks'), f'{largura}: links dos outros vendedores')
        checar(pg.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'{largura}: rolagem horizontal no Início')
        ctx.close()
    br.close()
print('FALHAS:', falhas) if falhas else print('Link do vendedor: todos os testes passaram.')
