"""A Souzinha não fica na frente do carrinho nem da revisão do pedido; volta quando eles fecham. Dados fictícios."""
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
    for w, h in ((1280, 900), (390, 844)):
        pg = br.new_context(viewport={'width': w, 'height': h}).new_page(); pg.route('**/*', sim.rota)
        pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
        pg.eval_on_selector('#tbConta', 'b => b.click()'); pg.wait_for_selector('#lgC'); pg.fill('#lgC', quem); pg.fill('#lgS', sim.compradores[quem]['senha']); pg.click('#lgOk')
        pg.wait_for_selector('body.logged #grid .card'); pg.wait_for_timeout(1500)
        vis = lambda: pg.evaluate("(() => { const f = document.querySelector('#souzinha-widget .sz-fab'); return !!f && f.getClientRects().length > 0; })()")
        tem = pg.evaluate("!!document.querySelector('#souzinha-widget .sz-fab')")
        if not tem: print(w, 'souzinha não carregou nesta tela'); continue
        checar(vis(), f'{w}: souzinha devia aparecer no catálogo')
        pg.locator('#grid .card .add').first.click(); pg.wait_for_timeout(300)
        pg.click('#cartBtn'); pg.wait_for_selector('#drawer.open'); pg.wait_for_timeout(300)
        checar(not vis(), f'{w}: souzinha na frente do carrinho')
        pg.click('#dGo'); pg.wait_for_selector('#mChk.open'); pg.wait_for_timeout(300)
        checar(not vis(), f'{w}: souzinha na frente da revisão')
        pg.click('#cX'); pg.wait_for_timeout(400)
        checar(vis(), f'{w}: souzinha não voltou depois de fechar')
    br.close()
print('FALHAS:', falhas) if falhas else print('Souzinha e carrinho: todos os testes passaram.')
