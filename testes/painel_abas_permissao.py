"""Painel: as abas sem permissão não aparecem no menu (computador e celular), e o grupo vazio some. Dados fictícios."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
sim = Sim(); sim.perms_painel = ['visita', 'cli', 'neg', 'cong', 'vendas']
with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    for w, h in ((1280, 900), (390, 844)):
        pg = br.new_context(viewport={'width': w, 'height': h}).new_page(); pg.route('**/*', sim.rota)
        pg.goto(BASE + '/painel'); pg.wait_for_selector('#aUsu'); pg.fill('#aUsu', 'operador'); pg.fill('#aSen', 'senha1'); pg.click('#aOk')
        pg.wait_for_selector('#vAdm .atabs [data-at="souzinha"][hidden]', state='attached', timeout=15000); pg.wait_for_timeout(800)
        vis = pg.evaluate("[...document.querySelectorAll('#vAdm .atabs [data-at]')].filter(b => b.getClientRects().length).map(b => b.dataset.at)")
        proibidas = {'prod', 'mrg', 'intel', 'souzinha', 'cfg', 'ocor', 'perm', 'exe', 'estoque', 'ban'}
        checar(not (set(vis) & proibidas), f'{w}: abas sem permissão visíveis: {set(vis) & proibidas}')
        checar('cli' in vis or w < 761, f'{w}: Clientes devia aparecer: {vis}')
        if w > 1023:
            grupos = pg.evaluate("[...document.querySelectorAll('#vAdm .atabs .amg')].filter(g => g.getClientRects().length).map(g => g.querySelector('.amt')?.textContent || '')")
            checar('Sistema' not in grupos, f'grupo Sistema vazio apareceu: {grupos}')
        barra = pg.evaluate("[...document.querySelectorAll('#eqBar [data-eq]')].filter(b => b.getClientRects().length).map(b => b.dataset.eq)")
        checar(not (set(barra) & proibidas), f'{w}: barra de baixo com aba proibida: {barra}')
    br.close()
print('FALHAS:', falhas) if falhas else print('Abas do painel por permissão: todos os testes passaram.')
