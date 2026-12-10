"""Faixa "Instale o app" (10/12/2026): não aparece mais sozinha, nem no iPhone nem no Android; o link do rodapé continua."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    for ua in (IPHONE, None):
        sim = Sim()
        ctx = br.new_context(viewport={'width': 390, 'height': 850}, user_agent=ua) if ua else br.new_context(viewport={'width': 390, 'height': 850})
        pg = ctx.new_page(); pg.route('**/*', sim.rota); pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
        pg.evaluate("window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt() {}, userChoice: Promise.resolve({}) }))")
        pg.wait_for_timeout(6000)
        checar(pg.locator('#srFaixaApp').count() == 0, f'{"iPhone" if ua else "Android"}: faixa Instale o app apareceu')
        checar(pg.locator('#btnInstalarRodape').count() == 1, 'link do rodapé sumiu')
        ctx.close()
    br.close()
if falhas: print('FALHAS:'); [print(' -', f) for f in falhas]; sys.exit(1)
print('Sem faixa Instale o app: todos os testes passaram.')
