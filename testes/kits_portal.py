"""Kits do portal: o kit aparece com o preço da soma das peças e, na revisão e no pedido, vão as peças.
Tem de dar erro: o corpo da revisão não pode levar o kit nem preço. Dados fictícios."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
sim = Sim()
U1 = '11.111.111/0001-11'
# Kit 104 = 1 × 101 (R$ 11,50) + 2 × 105 (R$ 10,50) → R$ 32,50
sim.kits = [{'kit_produto_id': 104, 'kit_codigo': '104', 'nome': 'Kit Fictício', 'pecas': [
    {'produto_id': 101, 'codigo': '101', 'nome': 'Peça A', 'quantidade': '1'}, {'produto_id': 105, 'codigo': '105', 'nome': 'Peça B', 'quantidade': '2'}]}]
def entrar(pg, quem):
    pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
    pg.eval_on_selector('#tbConta', 'b => b.click()'); pg.wait_for_selector('#lgC'); pg.fill('#lgC', quem); pg.fill('#lgS', sim.compradores[quem]['senha']); pg.click('#lgOk')
    pg.wait_for_selector('body.logged #grid .card'); pg.wait_for_timeout(800)
def txt(pg, sel): return ' '.join((pg.text_content(sel) or '').split())
with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    for w in (390, 1280):
        kits = sim.kits; sim = Sim(); sim.kits = kits
        ctx = br.new_context(viewport={'width': w, 'height': 900}); pg = ctx.new_page(); erros = []
        pg.on('pageerror', lambda e: erros.append(str(e))); pg.route('**/*', sim.rota)
        entrar(pg, U1)
        pg.wait_for_selector('.card[data-id="104"]')
        checar('R$ 32,50' in txt(pg, '.card[data-id="104"] .price'), f'{w}: preço do kit {txt(pg, ".card[data-id=\'104\'] .price")!r}')
        # peça avulsa no carrinho também: a revisão junta numa linha só
        for pid, q in (('104', '2'), ('101', '1')):
            c = pg.locator(f'.card[data-id="{pid}"]'); c.locator('.qty input').fill(q); c.locator('.add').click(); pg.wait_for_timeout(300)
        pg.eval_on_selector('#cartBtn', 'b => b.click()'); pg.wait_for_selector('#drawer.open'); pg.click('#dGo'); pg.wait_for_selector('#mChk.open input[name=mod]')
        pg.wait_for_function("document.querySelector('#cResumo') && !/Calculando/.test(document.querySelector('#cResumo').innerText) && document.querySelector('#cResumo').innerText.length > 5")
        revs = [c_[3] for c_ in sim.chamadas if c_[1] == 'revisoes']
        itens = {it['produto_id']: it['quantidade'] for it in (revs[-1] or {}).get('itens', [])} if revs else {}
        checar(itens == {101: '3', 105: '4'}, f'{w}: itens da revisão {itens}')
        checar(not any(k != 'produto_id' and k != 'quantidade' and k != 'unidade' for it in (revs[-1] or {}).get('itens', []) for k in it) if revs else False, f'{w}: campo a mais no item')
        sw = pg.evaluate('document.documentElement.scrollWidth - innerWidth'); checar(sw <= 1, f'{w}: rolagem horizontal {sw}')
        checar(not erros, f'{w}: erros {erros}')
        ctx.close()
    br.close()
print('FALHAS:', falhas) if falhas else print('Kits do portal: todos os testes passaram.')
