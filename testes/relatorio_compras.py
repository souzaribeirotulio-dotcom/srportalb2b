"""Relatório de compras do comprador (só pedidos do portal): totais, departamentos, produtos e meses.
Tem de dar erro: pedido cancelado e de outro ano não entram. Dados fictícios."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
U1 = '11.111.111/0001-11'
def pedido(sim, i, data, situacao, itens, frete='0.00'):
    cod = sim.compradores[U1]['codigo']
    tot = sum(float(x[3]) for x in itens) + float(frete)
    sim.pedidos.append({'comprador': cod, 'chave': f'k{i}', 'corpo': {}, 'dados': {
        'id': 900 + i, 'numero': 5000 + i, 'data': data, 'hora': '09:00', 'situacao': situacao, 'situacao_nome': situacao, 'faturado': False,
        'separacao_status': None, 'separacao_atualizada_em': None, 'data_prevista': None, 'total': f'{tot:.2f}', 'subtotal': f'{tot - float(frete):.2f}',
        'frete': {'situacao': 'definido', 'valor': frete}, 'taxa_pagamento': '0.00', 'entrega': None, 'pagamento': None, 'observacao': '',
        'itens': [{'produto_id': p, 'codigo': str(p), 'nome': f'Produto {p}', 'unidade': 'UN', 'quantidade': q, 'preco_unitario': u, 'seu_preco': None, 'total': t, 'kit_id': None} for p, q, u, t in itens]}})
with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    for w in (390, 1280):
        sim = Sim()
        pedido(sim, 1, '2026-03-10', 'entregue', [(101, '2', '11.50', '23.00'), (105, '1', '10.50', '10.50')], frete='5.00')
        pedido(sim, 2, '2026-11-20', 'faturado', [(101, '3', '11.50', '34.50')])
        pedido(sim, 3, '2026-11-25', 'cancelado', [(101, '50', '11.50', '575.00')])
        pedido(sim, 4, '2025-12-15', 'entregue', [(105, '9', '10.50', '94.50')])
        ctx = br.new_context(viewport={'width': w, 'height': 900}); pg = ctx.new_page(); erros = []
        pg.on('pageerror', lambda e: erros.append(str(e))); pg.route('**/*', sim.rota)
        pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
        pg.eval_on_selector('#tbConta', 'b => b.click()'); pg.wait_for_selector('#lgC'); pg.fill('#lgC', U1); pg.fill('#lgS', sim.compradores[U1]['senha']); pg.click('#lgOk')
        pg.wait_for_selector('body.logged #grid .card'); pg.goto(BASE + '/pedidos'); pg.wait_for_selector('#pRel')
        pg.click('#pRel'); pg.wait_for_selector('#mRel.open .rel-kpis', timeout=20000)
        t = ' '.join(pg.inner_text('#mRel').split())
        # 2026 sem cancelado: 23 + 10,50 + 5 de frete + 34,50 = 73,00 em 2 pedidos
        checar('R$ 73,00' in t and 'Pedidos 2' in t.replace('\n', ' '), f'{w}: totais {t[:300]!r}')
        checar('575' not in t and '94,50' not in t, f'{w}: entrou cancelado ou outro ano')
        checar('5 UN' in t or '5 un' in t.lower(), f'{w}: quantidade somada do 101 {t[:600]!r}')
        sw = pg.evaluate('document.documentElement.scrollWidth - innerWidth'); checar(sw <= 1, f'{w}: rolagem horizontal {sw}')
        pg.select_option('#relMes', '11'); pg.wait_for_selector('#relT:has-text("Novembro")', timeout=20000)
        t2 = ' '.join(pg.inner_text('#mRel').split())
        checar('R$ 34,50' in t2 and 'R$ 73,00' not in t2 and 'Produtos do mês' in t2, f'{w}: filtro do mês {t2[:300]!r}')
        pg.click('#relX'); pg.wait_for_timeout(200); checar(not pg.is_visible('#mRel.open'), f'{w}: não fechou')
        checar(not erros, f'{w}: erros {erros}')
        ctx.close()
    br.close()
print('FALHAS:', falhas) if falhas else print('Relatório de compras: todos os testes passaram.')
