"""Previsão de entrega no carrinho: só para endereço em Uberlândia (hoje/amanhã/próximo dia útil até as 18h).
Tem de dar erro: em outra cidade, nada de previsão. Dados fictícios."""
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
    for cidade, deve in (('UBERLÂNDIA - MG', True), ('Cidade Exemplo', False)):
        for w in (390, 1280):
            sim = Sim(); sim.cidade_endereco = cidade
            ctx = br.new_context(viewport={'width': w, 'height': 900}); pg = ctx.new_page(); erros = []
            pg.on('pageerror', lambda e: erros.append(str(e))); pg.route('**/*', sim.rota)
            pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
            pg.eval_on_selector('#tbConta', 'b => b.click()'); pg.wait_for_selector('#lgC'); pg.fill('#lgC', U1); pg.fill('#lgS', sim.compradores[U1]['senha']); pg.click('#lgOk')
            pg.wait_for_selector('body.logged #grid .card'); pg.wait_for_timeout(500)
            c = pg.locator('.card[data-id="101"]'); c.locator('.add').click(); pg.wait_for_timeout(300)
            pg.eval_on_selector('#cartBtn', 'b => b.click()'); pg.wait_for_selector('#drawer.open'); pg.click('#dGo'); pg.wait_for_selector('#mChk.open input[name=mod]')
            if pg.locator('#mChk input[name=mod][value=entrega]').count(): pg.check('#mChk input[name=mod][value=entrega]')
            pg.wait_for_function("document.querySelector('#cResumo') && !/Calculando/.test(document.querySelector('#cResumo').innerText) && document.querySelector('#cResumo').innerText.length > 5")
            pg.wait_for_timeout(600)
            t = ' '.join(pg.inner_text('#cResumo').split())
            tem = 'Será entregue' in t and 'até as 18h' in t
            checar(tem == deve, f'{cidade} {w}: previsão {"faltou" if deve else "apareceu"}: {t[:200]!r}')
            sw = pg.evaluate('document.documentElement.scrollWidth - innerWidth'); checar(sw <= 1, f'{w}: rolagem horizontal {sw}')
            checar(not erros, f'{w}: erros {erros}')
            ctx.close()
    br.close()
print('FALHAS:', falhas) if falhas else print('Previsão de entrega: todos os testes passaram.')
