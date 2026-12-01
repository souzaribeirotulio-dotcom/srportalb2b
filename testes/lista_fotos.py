"""Minha Lista: a foto não pisca a cada + ou − (a mesma imagem continua na linha), passar o mouse não põe a
2ª foto ao lado da capa, e no celular não aparece "Esvaziar minha lista" na barra de baixo. Dados fictícios."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
quem = '11.111.111/0001-11'
with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    for w, h in ((1280, 900), (390, 844)):
        sim = Sim(); sim.lista[sim.compradores[quem]['codigo']] = {104, 105, 106}
        pg = br.new_context(viewport={'width': w, 'height': h}).new_page(); pg.route('**/*', sim.rota); erros = []
        pg.on('pageerror', lambda e: erros.append(str(e)))
        pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
        pg.eval_on_selector('#tbConta', 'b => b.click()'); pg.wait_for_selector('#lgC'); pg.fill('#lgC', quem); pg.fill('#lgS', sim.compradores[quem]['senha']); pg.click('#lgOk')
        pg.wait_for_selector('body.logged #grid .card'); pg.wait_for_timeout(800)
        pg.goto(BASE + '/minha-lista'); pg.wait_for_selector('.lrow[data-id="104"] .foto img', timeout=15000)
        pg.evaluate("document.querySelector('.lrow[data-id=\"104\"] .foto img').dataset.marca = 'mesma'")
        if w > 900:
            pg.hover('.lrow[data-id="104"] .foto'); pg.wait_for_timeout(1200)
            checar(pg.locator('.lrow[data-id="104"] .foto img').count() == 1, 'a 2ª foto apareceu ao lado da capa na Minha Lista')
        pg.click('.lrow[data-id="104"] [data-d="1"]'); pg.wait_for_timeout(300)
        pg.click('.lrow[data-id="104"] [data-d="1"]'); pg.wait_for_timeout(300)
        checar(pg.inner_text('.lrow[data-id="104"] .qty input') == '' and pg.input_value('.lrow[data-id="104"] .qty input') in ('2', '2,0'), f'{w}: quantidade: {pg.input_value(".lrow[data-id=\"104\"] .qty input")}')
        checar(pg.evaluate("document.querySelector('.lrow[data-id=\"104\"] .foto img')?.dataset.marca") == 'mesma', f'{w}: a foto foi recarregada no +')
        esv = pg.evaluate("(() => { const b = document.querySelector('.sticky #lEsv'); return b ? b.getClientRects().length > 0 : false; })()")
        checar(esv == (w > 900), f'{w}: Esvaziar minha lista {"sumiu no computador" if w > 900 else "aparece no celular"}')
        checar(not erros, f'{w}: erros {erros}')
    br.close()
print('FALHAS:', falhas) if falhas else print('Fotos da Minha Lista: todos os testes passaram.')
