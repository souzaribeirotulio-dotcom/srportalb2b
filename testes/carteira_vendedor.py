"""Carteira do portal: o vendedor vê Meus clientes e Sem vendedor, assume um cliente e ele muda de lista. Dados fictícios."""
import os, sys, json
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
sim = Sim(); sim.perms_painel = ['visita', 'cli', 'neg', 'cong', 'vendas']
base = {'documento': '11222333000181', 'cidade': 'Cidade Exemplo', 'curva': 'B', 'itens_lista': 2, 'itens_congelados': 1, 'cong_gravados': 1, 'cong_pendentes': 0, 'cong_fora': 0, 'tipo': 'CNPJ', 'pedidos': 0, 'valor': 0}
estado = {'meus': [dict(base, comprador_codigo=901, nome='Mercado Exemplo Um', vendedor_codigo=5, vendedor_nome='VENDEDOR TESTE')],
          'sem': [{'comprador_codigo': 902, 'nome': 'Padaria Exemplo Dois', 'cidade': 'Cidade Exemplo', 'documento': '22333444000181', 'curva': 'C'}]}
chamadas = []
def pre(route):
    req = route.request
    if req.method == 'OPTIONS': return route.fulfill(status=204, headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST'})
    b = json.loads(req.post_data or '{}'); a = b.get('acao'); chamadas.append(a)
    h = {'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'}
    if a == 'pre_listar':
        return route.fulfill(status=200, headers=h, body=json.dumps({'dados': estado['meus'], 'sem_vendedor': estado['sem'], 'recorte': {'vendedores': ['VENDEDOR TESTE'], 'carteira': [{'codigo': 5, 'nome': 'VENDEDOR TESTE'}], 'total': 2}}))
    if a == 'pre_assumir':
        c = next(x for x in estado['sem'] if x['comprador_codigo'] == b['dados']['comprador'])
        estado['sem'].remove(c); estado['meus'].append(dict(base, **c, vendedor_codigo=5, vendedor_nome='VENDEDOR TESTE'))
        return route.fulfill(status=200, headers=h, body=json.dumps({'ok': True}))
    if a == 'pre_config_ler': return route.fulfill(status=200, headers=h, body=json.dumps({'dados': {'pre_conferir_contato': False}}))
    return route.fulfill(status=200, headers=h, body='{}')
with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    pg = br.new_context(viewport={'width': 1280, 'height': 900}).new_page(); pg.route('**/*', sim.rota); pg.route('**/precadastro-g360', pre)
    pg.goto(BASE + '/painel'); pg.wait_for_selector('#aUsu'); pg.fill('#aUsu', 'operador'); pg.fill('#aSen', 'senha1'); pg.click('#aOk')
    pg.wait_for_selector('#vAdm .atabs [data-at="cli"]:not([hidden])', timeout=15000); pg.wait_for_timeout(800)
    pg.click('#vAdm .atabs [data-at="cli"]'); pg.wait_for_selector('[data-pre-aba="sem"]', timeout=15000)
    t = pg.inner_text('#clPre')
    checar('Meus clientes (1)' in t and 'Sem vendedor (1)' in t, f'abas erradas: {t[:300]!r}')
    checar('Mercado Exemplo Um' in t and 'Padaria Exemplo Dois' not in t, 'Meus clientes mostrou cliente sem vendedor')
    checar(pg.locator('#clPre [data-fi]').count() == 1, 'sem botão de ficha')
    checar(pg.locator('#clPre [data-vd]').count() == 0, 'vendedor viu o botão de trocar vendedor')
    pg.click('[data-pre-aba="sem"]'); pg.wait_for_selector('[data-assumir]')
    checar(pg.locator('#clPre [data-ml]').count() == 0, 'Sem vendedor mostrou Minha Lista/preços')
    pg.click('[data-assumir]'); pg.wait_for_timeout(1200)
    checar('pre_assumir' in chamadas, 'não chamou pre_assumir')
    t = pg.inner_text('#clPre')
    checar('Meus clientes (2)' in t and 'Sem vendedor (0)' in t, f'depois de assumir: {t[:200]!r}')
    br.close()
print('FALHAS:', falhas) if falhas else print('Carteira do vendedor: todos os testes passaram.')
