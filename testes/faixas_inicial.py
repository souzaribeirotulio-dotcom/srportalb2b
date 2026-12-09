"""Página inicial (09/12/2026): 5 faixas de departamento (Limpeza primeiro) com até 12 produtos com estoque,
rolagem para o lado, "Ver tudo" abre o departamento; a lista variada continua embaixo. Dados fictícios."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
CHROME = os.environ.get('CHROME') or None
falhas = []
def checar(c, m):
    if not c: falhas.append(m)

sim = Sim()
deps = ['Limpeza', 'Descartáveis', 'Embalagens', 'Copa & Alimentos', 'Higiene', 'Utensílios & EPI']
for i, p in enumerate(sim.produtos):
    sim.exibicao[p['codigo']] = {'codigo': p['codigo'], 'produto_id': p['id'], 'nome': p['nome'], 'categoria': deps[i % len(deps)], 'origem': 'legado', 'curva': 'A' if i % 3 == 0 else 'B'}
# Caso que tem de ficar de fora: produto de Limpeza sem estoque.
zerado = sim.produtos[0]; zerado['quantidade_disponivel'] = '0'; zerado['disponibilidade'] = 'indisponivel'; zerado['faixa_disponibilidade'] = 'sem_estoque'
U1 = '11.111.111/0001-11'

with sync_playwright() as pw:
    br = pw.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    for largura in (1280, 390):
        ctx = br.new_context(viewport={'width': largura, 'height': 900}); pg = ctx.new_page(); erros = []
        pg.on('pageerror', lambda e: erros.append(str(e))); pg.route('**/*', sim.rota)
        pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
        pg.eval_on_selector('#tbConta', 'b => b.click()'); pg.wait_for_selector('#lgC'); pg.fill('#lgC', U1); pg.fill('#lgS', sim.compradores[U1]['senha']); pg.click('#lgOk')
        pg.wait_for_selector('body.logged #grid .prat', timeout=15000)
        nomes = pg.eval_on_selector_all('#grid .prat', 'ss => ss.map(s => s.getAttribute("aria-label"))')
        checar(nomes and nomes[0] == 'Limpeza', f'{largura}: Limpeza não veio primeiro: {nomes}')
        checar(1 <= len(nomes) <= 5, f'{largura}: número de faixas: {nomes}')
        limp = pg.eval_on_selector_all('#grid .prat[aria-label="Limpeza"] .card', 'cs => cs.map(c => Number(c.dataset.id))')
        checar(4 <= len(limp) <= 12, f'{largura}: itens na faixa de Limpeza: {limp}')
        checar(zerado['id'] not in limp, f'{largura}: produto sem estoque apareceu na faixa')
        checar(pg.locator('#grid .prat-mais').count() == 1 and pg.locator('#grid > .card').count() > 0, f'{largura}: lista de baixo sumiu')
        # Rola para o lado, não quebra a página.
        larg = pg.evaluate("(() => { const l = document.querySelector('.prat-l'); return [l.scrollWidth > l.clientWidth, document.documentElement.scrollWidth <= innerWidth + 1]; })()")
        checar(larg[0] and larg[1], f'{largura}: rolagem lateral errada: {larg}')
        # Pôr no carrinho direto da faixa.
        pg.locator('#grid .prat[aria-label="Limpeza"] .card .add').first.click(); pg.wait_for_timeout(400)
        checar(pg.evaluate("Number(document.querySelector('#cCount, .cart-count, [data-carrinho-n]')?.textContent || 0)") >= 1 or 'carrinho' in pg.inner_text('body').lower(), f'{largura}: não pôs no carrinho pela faixa')
        # Celular: o 3º cartão aparece cortado (dá para ver que tem mais) e a seta some no fim.
        if largura == 390:
            vis = pg.evaluate("(() => { const l = document.querySelector('.prat-l'); const r = l.getBoundingClientRect(); return [...l.children].filter(c => { const b = c.getBoundingClientRect(); return b.left < r.right && b.right > r.left; }).length; })()")
            checar(vis >= 3, f'390: só {vis} cartões visíveis, não dá para ver que tem mais')
            checar(not pg.locator('.prat-c').first.evaluate('c => c.classList.contains("fim")'), '390: seta sumiu no começo')
            pg.locator('.prat-l').first.evaluate('l => { l.scrollLeft = l.scrollWidth; }'); pg.wait_for_timeout(300)
            checar(pg.locator('.prat-c').first.evaluate('c => c.classList.contains("fim")'), '390: seta não sumiu no fim')
            pg.locator('.prat-l').first.evaluate('l => { l.scrollLeft = 0; }'); pg.wait_for_timeout(200)
        if largura == 390: pg.screenshot(path='/tmp/faixas390.png')
        else: pg.screenshot(path='/tmp/faixas1280.png')
        # Ver tudo: vai para o departamento, sem faixas.
        pg.click('#grid .prat[aria-label="Limpeza"] [data-prat-dep]')
        pg.wait_for_function("location.pathname === '/limpeza' && !document.querySelector('#grid .prat') && document.querySelector('#grid .card')", timeout=10000)
        checar(not erros, f'{largura}: erros: {erros}')
        ctx.close()
    br.close()
if falhas: print('FALHAS:'); [print(' -', f) for f in falhas]; sys.exit(1)
print('Faixas da página inicial: todos os testes passaram.')
