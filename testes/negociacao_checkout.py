"""Negociação só no fechamento do pedido: não aparece no produto nem no carrinho; aparece em "Entrega e pagamento"
e abre o pedido de negociação com os itens do carrinho. Tem de dar erro: botão no detalhe do produto. Dados fictícios."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
U1 = '11.111.111/0001-11'
with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    for w in (390, 1280):
        sim = Sim(); pg = br.new_page(viewport={'width': w, 'height': 900}); erros = []
        pg.on('pageerror', lambda e: erros.append(str(e))); pg.route('**/*', sim.rota)
        pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
        pg.eval_on_selector('#tbConta', 'b => b.click()'); pg.wait_for_selector('#lgC'); pg.fill('#lgC', U1); pg.fill('#lgS', sim.compradores[U1]['senha']); pg.click('#lgOk')
        pg.wait_for_selector('body.logged #grid .card'); pg.wait_for_timeout(800)
        pg.click('.card[data-id="101"] .name'); pg.wait_for_selector('#mDet.open'); pg.wait_for_timeout(400)
        checar(pg.locator('#dNegociar').count() == 0, f'{w}: negociação apareceu no detalhe do produto')
        pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
        c = pg.locator('.card[data-id="101"]'); c.locator('.add').click(); pg.wait_for_timeout(300)
        pg.eval_on_selector('#cartBtn', 'b => b.click()'); pg.wait_for_selector('#drawer.open')
        checar(pg.locator('#dNeg').count() == 0, f'{w}: negociação apareceu no carrinho')
        pg.click('#dGo'); pg.wait_for_selector('#mChk.open #cNeg', timeout=15000)
        pg.click('#cNeg'); pg.wait_for_selector('#mCad.open #ngEnviar', timeout=8000)
        checar('Cód.' in pg.inner_text('#cadBox'), f'{w}: negociação sem os itens do carrinho')
        checar(not pg.locator('#mChk.open').count(), f'{w}: checkout continuou aberto por baixo')
        checar(not erros, f'{w}: erros {erros}')
        pg.close()
    br.close()
print('FALHAS:', falhas) if falhas else print('Negociação no fechamento: todos os testes passaram.')
