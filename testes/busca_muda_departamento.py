"""Busca dentro de um departamento que não acha nada lá: a tela vai para o departamento dos resultados
(ou para o catálogo inteiro, se são de vários). Roda contra http://localhost:5173 com o simulador (dados fictícios)."""
import os, sys, uuid
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
sim = Sim()
nomes = {'P-120': ('Saco para Lixo Fictício 100L Preto', 'Limpeza'), 'P-122': ('Saco p Lixo Fictício 60L Preto', 'Limpeza'),
         'P-130': ('Copo Plástico Fictício 50ml Branco', 'Descartáveis'), 'P-132': ('Copo Plástico Fictício 80ml Transparente', 'Descartáveis'), 'P-137': ('Copo Plástico Fictício 180ml', 'Descartáveis'),
         'P-131': ('Copo Plástico Medidor Fictício 500ml', 'Utensílios'), 'P-135': ('Lixeira para Copo Fictícia', 'Utensílios'), 'P-136': ('Porta Copo Fictício', 'Utensílios')}
for c, (n, cat) in nomes.items(): sim.exibicao[c] = {'codigo': c, 'produto_id': int(c[2:]), 'nome': n, 'categoria': cat, 'origem': 'equipe'}
sid = str(uuid.uuid4())
sim.secoes = [{'id': sid, 'categoria': 'Limpeza', 'pai': None, 'nome': 'Sacos de lixo', 'termos': ['saco lixo', 'saco p lixo'], 'ordem': 0}]
quem = '11.111.111/0001-11'
def buscar(pg, q):
    pg.fill('#q', q); pg.keyboard.press('Enter'); pg.wait_for_timeout(1800)
def tit(pg): return pg.evaluate("document.getElementById('depTit')?.textContent || ''")
with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    for logado in (True, False):
        pg = br.new_context(viewport={'width': 1280, 'height': 900}).new_page(); erros = []
        pg.on('pageerror', lambda e: erros.append(str(e))); pg.route('**/*', sim.rota)
        pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
        if logado:
            pg.eval_on_selector('#tbConta', 'b => b.click()'); pg.wait_for_selector('#lgC'); pg.fill('#lgC', quem); pg.fill('#lgS', sim.compradores[quem]['senha']); pg.click('#lgOk')
            pg.wait_for_selector('body.logged #grid .card'); pg.wait_for_timeout(600)
        rot = 'logado' if logado else 'visitante'
        pg.goto(BASE + '/limpeza/sacos-de-lixo'); pg.wait_for_selector('#grid .card'); pg.wait_for_timeout(1200)
        checar(tit(pg) == 'Sacos de lixo', f'{rot}: começa em Sacos de lixo: {tit(pg)!r}')
        # Tem de continuar no departamento: a busca acha o que procura nele
        buscar(pg, 'saco lixo')
        checar(pg.evaluate('location.pathname') == '/limpeza/sacos-de-lixo' and 'Nada em' not in pg.inner_text('#cnt'), f'{rot}: saco fica em Sacos de lixo: {pg.evaluate("location.pathname")}')
        # Copo de 50/80ml: só em Descartáveis → a tela vai para Descartáveis
        buscar(pg, 'copo transparente')
        cnt = pg.inner_text('#cnt')
        checar(tit(pg) == 'Descartáveis' and pg.evaluate('location.pathname') == '/descartaveis', f'{rot}: foi para Descartáveis: {tit(pg)!r} {pg.evaluate("location.pathname")}')
        checar('Nada em Sacos de lixo: mostrando em Descartáveis' in cnt, f'{rot}: aviso: {cnt}')
        checar('busca=copo' in pg.evaluate('location.search'), f'{rot}: busca no link: {pg.evaluate("location.search")}')
        # A maioria em Descartáveis (3 de 4): vai para Descartáveis e oferece ver o outro
        pg.goto(BASE + '/limpeza/sacos-de-lixo'); pg.wait_for_selector('#grid .card'); pg.wait_for_timeout(1200)
        buscar(pg, 'copo plástico')
        cnt = pg.inner_text('#cnt')
        checar(tit(pg) == 'Descartáveis' and pg.locator('#grid .card').count() == 3 and 'Ver também 1 de outro departamento' in cnt, f'{rot}: maioria: {tit(pg)!r} {pg.locator("#grid .card").count()} {cnt}')
        if pg.locator('[data-busca-tudo]').count(): pg.click('[data-busca-tudo]'); pg.wait_for_timeout(1800)
        checar(pg.evaluate('location.pathname') == '/' and pg.locator('#grid .card').count() == 4, f'{rot}: ver também: {pg.evaluate("location.pathname")} {pg.locator("#grid .card").count()}')
        # Menos de 60% num só (4 Descartáveis, 3 Utensílios): catálogo inteiro
        pg.goto(BASE + '/limpeza/sacos-de-lixo'); pg.wait_for_selector('#grid .card'); pg.wait_for_timeout(1200)
        buscar(pg, 'copo')
        cnt = pg.inner_text('#cnt')
        checar(pg.evaluate('location.pathname') == '/' and 'mostrando de todo o catálogo' in cnt and pg.locator('#grid .card').count() == 7, f'{rot}: vários departamentos: {pg.evaluate("location.pathname")} {cnt} {pg.locator("#grid .card").count()}')
        checar(not erros, f'{rot}: erros {erros}')
    br.close()
print('FALHAS:', falhas) if falhas else print('Busca muda de departamento: todos os testes passaram.')
