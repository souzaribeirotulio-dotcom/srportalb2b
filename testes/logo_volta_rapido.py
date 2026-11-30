"""Clicar na logo depois de uma busca volta para a página inicial sem pedir a vitrine de novo à API.
Roda contra http://localhost:5173 com o simulador (dados fictícios)."""
import os, sys, time
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
sim = Sim(); quem = '11.111.111/0001-11'
with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    pg = br.new_context(viewport={'width': 1280, 'height': 900}).new_page(); erros = []
    pg.on('pageerror', lambda e: erros.append(str(e))); pg.route('**/*', sim.rota)
    pedidos = []
    pg.on('request', lambda r: pedidos.append(r.url) if '/b2b/v1/' in r.url and r.url.split('?')[0].endswith('/produtos') else None)
    pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
    pg.eval_on_selector('#tbConta', 'b => b.click()'); pg.wait_for_selector('#lgC'); pg.fill('#lgC', quem); pg.fill('#lgS', sim.compradores[quem]['senha']); pg.click('#lgOk')
    pg.wait_for_selector('body.logged #grid .card'); pg.wait_for_timeout(1500)
    inicio = pg.eval_on_selector_all('#grid .card', 'cs => cs.map(c => c.dataset.id).join(",")')
    pg.fill('#q', 'saco'); pg.keyboard.press('Enter'); pg.wait_for_timeout(1500)
    checar(pg.eval_on_selector_all('#grid .card', 'cs => cs.map(c => c.dataset.id).join(",")') != inicio, 'a busca mudou a tela')
    antes = len(pedidos); t = time.time()
    pg.click('header .logo'); pg.wait_for_function(f"[...document.querySelectorAll('#grid .card')].map(c => c.dataset.id).join(',') === {inicio!r}", timeout=5000)
    ms = int((time.time() - t) * 1000)
    checar(len(pedidos) == antes, f'logo pediu a vitrine de novo: {len(pedidos) - antes} chamadas')
    checar(pg.input_value('#q') == '' and pg.evaluate('location.pathname') == '/' and 'busca=' not in pg.evaluate('location.search'), 'logo limpou a busca e o endereço')
    checar(ms < 1500, f'demorou {ms} ms')
    checar(not erros, f'erros {erros}')
    print('voltou em', ms, 'ms')
    br.close()
print('FALHAS:', falhas) if falhas else print('Logo volta rápido: todos os testes passaram.')
