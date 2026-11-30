"""F5 com o login guardado: uma falha passageira da API no GET me não pode deslogar (tenta de novo),
e só o 401 apaga o login. Com a API fora do ar, aparece o aviso para tentar de novo. Dados fictícios."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
sim = Sim(); quem = '11.111.111/0001-11'
falhar_me = {'n': 0}
def rota(route):
    if route.request.url.split('?')[0].endswith('/me') and falhar_me['n'] > 0:
        falhar_me['n'] -= 1; return route.abort('connectionreset')
    return sim.rota(route)
with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox']); c = br.new_context(viewport={'width': 1280, 'height': 800}); pg = c.new_page(); erros = []
    pg.on('pageerror', lambda e: erros.append(str(e))); c.route('**/*', rota)
    pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
    pg.eval_on_selector('#tbConta', 'b => b.click()'); pg.wait_for_selector('#lgC'); pg.fill('#lgC', quem); pg.fill('#lgS', sim.compradores[quem]['senha']); pg.click('#lgOk')
    pg.wait_for_selector('body.logged #grid .card'); pg.wait_for_timeout(800)
    # 1. Uma falha no GET me: continua logado
    falhar_me['n'] = 1; pg.reload(); pg.wait_for_timeout(6000)
    checar(pg.evaluate("document.body.classList.contains('logged')") and pg.locator('#grid .price').count() > 0, 'uma falha no me deslogou')
    # 2. API fora do ar (3 falhas): não apaga o login e mostra o aviso; ao tentar de novo, volta logado
    falhar_me['n'] = 3; pg.reload(); pg.wait_for_selector('#avRestaurar', timeout=20000)
    checar(not pg.evaluate("document.body.classList.contains('logged')") and 'Não conseguimos confirmar o seu login' in pg.inner_text('#g360Avisos'), 'aviso de falha')
    pg.click('#avRestaurar'); pg.wait_for_selector('body.logged #grid .price', timeout=15000)
    # 3. Tem de deslogar: token que o G360 recusa (401)
    sim.tokens.clear(); pg.reload(); pg.wait_for_timeout(5000)
    checar(not pg.evaluate("document.body.classList.contains('logged')") and pg.locator('#avRestaurar').count() == 0, '401 tem de deslogar sem o aviso')
    checar(not erros, f'erros {erros}')
    br.close()
print('FALHAS:', falhas) if falhas else print('F5 e sessão: todos os testes passaram.')
