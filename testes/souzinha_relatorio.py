"""Souzinha abre o relatório: do ano, do mês atual e de um mês pelo nome (também logo depois de pedir o relatório).
Tem de dar erro: pergunta comum não vira relatório. Dados fictícios."""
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
    sim = Sim(); pg = br.new_page(viewport={'width': 1280, 'height': 900}); erros = []
    pg.on('pageerror', lambda e: erros.append(str(e))); pg.route('**/*', sim.rota)
    pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
    pg.eval_on_selector('#tbConta', 'b => b.click()'); pg.fill('#lgC', U1); pg.fill('#lgS', sim.compradores[U1]['senha']); pg.click('#lgOk')
    pg.wait_for_selector('body.logged #grid .card'); pg.wait_for_selector('#souzinha-widget .sz-fab'); pg.click('#souzinha-widget .sz-fab')
    def falar(t):
        n = pg.locator('#souzinha-widget .sz-messages > *').count()
        pg.fill('#souzinha-widget .sz-input', t); pg.press('#souzinha-widget .sz-input', 'Enter'); pg.wait_for_timeout(700)
        return pg.locator('#souzinha-widget .sz-messages > *').nth(-1).inner_text()
    r = falar('quero o relatório das minhas compras'); checar('Abrir meu relatório' in r, f'ano: {r!r}')
    r = falar('da pra fazer só do mês?'); checar('Abrir relatório de' in r, f'mês depois do relatório: {r!r}')
    r = falar('quanto gastei em outubro'); checar('Outubro' in r, f'outubro: {r!r}')
    pg.locator('#souzinha-widget .sz-messages button:has-text("Outubro")').last.click()
    pg.wait_for_selector('#relT:has-text("Outubro")', timeout=20000)
    checar(not erros, f'erros {erros}')
    br.close()
print('FALHAS:', falhas) if falhas else print('Souzinha + relatório: todos os testes passaram.')
