"""Carrinho guardado + F5 na Minha Lista: o carrinho volta com preço e foto do momento. Dados fictícios."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
sim = Sim(); quem = '11.111.111/0001-11'
with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    pg = br.new_context(viewport={'width': 1280, 'height': 900}).new_page(); pg.route('**/*', sim.rota)
    pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
    pg.eval_on_selector('#tbConta', 'b => b.click()'); pg.wait_for_selector('#lgC'); pg.fill('#lgC', quem); pg.fill('#lgS', sim.compradores[quem]['senha']); pg.click('#lgOk')
    pg.wait_for_selector('body.logged #grid .card'); pg.wait_for_timeout(800)
    pg.locator('#grid .card .add').first.click(); pg.wait_for_timeout(400)
    pg.goto(BASE + '/minha-lista'); pg.wait_for_timeout(1500)
    pg.reload(); pg.wait_for_selector('body.logged'); pg.wait_for_timeout(2500)
    pg.click('#cartBtn'); pg.wait_for_selector('#drawer.open'); pg.wait_for_timeout(1500)
    r = pg.inner_text('#dBody .ci .r'); tot = pg.inner_text('#drawer').replace('\n', ' ')
    checar('R$' in r, f'linha sem preço depois do F5: {r!r}')
    checar('R$ 0,00' not in tot, 'total estimado ficou R$ 0,00')
    br.close()
print('FALHAS:', falhas) if falhas else print('Carrinho depois do F5 na Minha Lista: todos os testes passaram.')
