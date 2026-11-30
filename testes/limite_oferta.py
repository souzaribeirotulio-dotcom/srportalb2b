"""Limite por cliente nas ofertas: carrinho + pedidos do portal no período (sem cancelados). Dados fictícios."""
import os, sys, json, copy
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
quem = '11.111.111/0001-11'
LIM = [{'produto_id': 104, 'maximo': '10', 'inicio': '2026-11-01', 'fim': '2099-12-31'}]

def pedido_antigo(sim, cod, qtd, situacao='separado'):
    n = len(sim.pedidos) + 1
    sim.pedidos.append({'comprador': cod, 'chave': f'chave-antiga-{n:04d}-xxxxxx', 'corpo': '', 'dados': {
        'id': 700 + n, 'numero': 8000 + n, 'data': '2026-11-16', 'hora': '10:00', 'situacao': situacao, 'situacao_nome': situacao, 'faturado': False,
        'separacao_status': None, 'separacao_atualizada_em': None, 'total': '10.00',
        'itens': [{'produto_id': 104, 'codigo': '104', 'nome': 'Produto 104', 'unidade': None, 'quantidade': qtd, 'preco_unitario': '1.00', 'seu_preco': None, 'total': '1.00', 'kit_id': None}],
        'subtotal': '10.00', 'frete': {'situacao': 'definido', 'origem': None, 'valor': '0.00'}, 'taxa_pagamento': '0.00', 'entrega': {'modalidade': 'retirada', 'endereco': None},
        'pagamento': {'descricao': 'À vista', 'parcelas': []}, 'observacao': '', 'data_prevista': None}})

def abrir(br, sim):
    pg = br.new_context(viewport={'width': 1280, 'height': 900}).new_page(); pg.route('**/*', sim.rota)
    pg.route('**/rest/v1/portal_oferta_limite*', lambda r, *_a: r.fulfill(status=200, content_type='application/json', body=json.dumps(LIM)))
    pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
    pg.eval_on_selector('#tbConta', 'b => b.click()'); pg.wait_for_selector('#lgC'); pg.fill('#lgC', quem); pg.fill('#lgS', sim.compradores[quem]['senha']); pg.click('#lgOk')
    pg.wait_for_selector('body.logged #grid .card'); pg.wait_for_timeout(1500)
    return pg

def add(pg, q):
    c = pg.locator('#grid .card[data-id="104"]'); c.locator('.qty input').fill(str(q)); c.locator('.add').click(); pg.wait_for_timeout(400)
    return pg.text_content('#toast') or ''

def qtd_carrinho(pg):
    return pg.evaluate("() => { const k = Object.keys(localStorage).find((x) => x.includes('carrinho')); if (!k) return null; const v = JSON.parse(localStorage.getItem(k)); const l = (v.linhas || v).find((x) => x.produto_id === 104); return l ? l.quantidade : null; }")

with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    # 1) Já pediu 6 no período: pede 15, entram só 4; depois não entra mais nada.
    sim = Sim(); cod = sim.compradores[quem].get('codigo', 1165)
    pedido_antigo(sim, cod, '6'); pedido_antigo(sim, cod, '50', 'cancelado')
    pg = abrir(br, sim)
    t = add(pg, 15)
    checar('Limite de 10 por cliente' in t and 'já pediu 6' in t and 'Ficaram 4 no carrinho' in t, f'aviso ao passar do limite: {t!r}')
    checar(qtd_carrinho(pg) == '4', f'entrou só o que cabe (4): {qtd_carrinho(pg)!r}')
    t = add(pg, 1)
    checar('já atingiu o limite' in t and qtd_carrinho(pg) == '4', f'no limite não entra mais: {t!r} {qtd_carrinho(pg)!r}')
    pg.click('#cartBtn'); pg.wait_for_selector('#drawer.open .ci'); pg.locator('#dBody .ci [data-d="1"]').click(); pg.wait_for_timeout(400)
    checar('Limite de 10' in (pg.text_content('#toast') or '') and qtd_carrinho(pg) == '4', 'o + do carrinho também respeita o limite')
    checar(pg.locator('#dBody .lim-oferta').count() == 0, 'no limite exato não aparece aviso de excesso')
    pg.context.close()

    # 2) Pedido cancelado não conta: sem pedidos válidos, entram 10.
    sim = Sim(); cod = sim.compradores[quem].get('codigo', 1165)
    pedido_antigo(sim, cod, '50', 'cancelado')
    pg = abrir(br, sim)
    add(pg, 12)
    checar(qtd_carrinho(pg) == '10', f'cancelado não conta: entram 10 ({qtd_carrinho(pg)!r})')
    # 3) Carrinho guardado com 10 e um pedido novo de 6 no meio: no F5 o carrinho avisa e o fechamento trava.
    pedido_antigo(sim, cod, '6')
    pg.reload(); pg.wait_for_selector('body.logged'); pg.wait_for_timeout(2500)
    pg.click('#cartBtn'); pg.wait_for_selector('#drawer.open .ci'); pg.wait_for_timeout(1200)
    checar(pg.locator('#dBody .lim-oferta').count() == 1, 'carrinho avisa o excesso depois do F5')
    pg.click('#dGo'); pg.wait_for_selector('#mChk.open input[name=mod]'); pg.check('input[name=mod][value=retirada]'); pg.wait_for_timeout(2000)
    checar(pg.locator('#cResumo .lim-oferta').count() == 1 and pg.is_disabled('#cOk'), 'fechamento trava acima do limite')
    pg.context.close()

    print('parte 1-3:', falhas)
    # 4) Painel: aba Ofertas lista e salva pela função ofertas-g360.
    sim = Sim(); enviados = []
    pg = br.new_context(viewport={'width': 1280, 'height': 900}).new_page(); pg.route('**/*', sim.rota)
    def ofertas(r, *_a):
        b = json.loads(r.request.post_data or '{}'); enviados.append(b)
        if b.get('acao') == 'listar': return r.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body=json.dumps({'dados': [], 'hoje': '2026-11-30'}))
        return r.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body=json.dumps({'ok': True}))
    pg.route('**/functions/v1/ofertas-g360', ofertas)
    pg.goto(BASE + '/painel?aba=ofe'); pg.wait_for_selector('#aUsu', state='visible', timeout=15000)
    pg.fill('#aUsu', 'operador'); pg.fill('#aSen', 'senha1'); pg.click('#aOk'); pg.wait_for_timeout(2500)
    if pg.locator('#ofQ').count() == 0: pg.evaluate("() => document.querySelector('#vAdm [data-at=\"ofe\"]')?.click()"); pg.wait_for_timeout(1500)
    checar(pg.locator('#ofQ').count() == 1 and 'Nenhum limite' in (pg.text_content('#ofLista') or ''), 'aba Ofertas abre e lista')
    if pg.locator('#ofQ').count():
        pg.fill('#ofQ', 'produto'); pg.click('#ofBuscar'); pg.wait_for_selector('.of-res', timeout=8000); pg.locator('.of-res').first.click()
        pg.fill('#ofMax', '2,5'); pg.fill('#ofFim', '2026-11-20'); pg.fill('#ofIni', '2026-11-25'); pg.click('#ofSalvar'); pg.wait_for_timeout(300)
        checar('depois do início' in (pg.text_content('#ofErr') or ''), 'fim antes do início dá erro')
        pg.fill('#ofFim', '2026-12-07'); pg.click('#ofSalvar'); pg.wait_for_timeout(800)
        sal = [b for b in enviados if b.get('acao') == 'salvar']
        checar(sal and sal[-1]['dados']['maximo'] == '2.5' and sal[-1]['dados']['inicio'] == '2026-11-25' and str(sal[-1].get('token', '')).startswith('op_') is not None, f'salvou: {sal[-1]["dados"] if sal else None}')
    pg.context.close()
    br.close()

print('FALHAS:', falhas) if falhas else print('Limite por cliente nas ofertas: todos os testes passaram.')
