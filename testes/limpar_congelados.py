"""Carteira do portal: tirar do G360 os congelados do lote iguais ou abaixo da tabela (ficam só os acima).
Tem de dar erro: nada sai sem confirmar; o acima da tabela fica. Dados fictícios."""
import os, sys, json
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
sim = Sim(); sim.perms_painel = ['permissoes', 'visita', 'cli', 'neg', 'cong', 'mrg']
# Tabela no simulador: 101 = 11.50, 102 = 14.50, 103 = 15.50, 104 = 16.50
sim.congelados = [{'id': i, 'cliente': 901, 'produto': p, 'unidade_id': None, 'valor': v, 'inicio': '2026-11-27', 'fim': '2027-01-27', 'situacao': 'ativo'}
                  for i, (p, v) in enumerate([(101, '11.5000000'), (102, '13.0000000'), (103, '17.0000000')], start=1)]
grav = [{'comprador_codigo': 901, 'produto_id': 101, 'sku': '101', 'valor': '11.50', 'inicio': '2026-11-27', 'fim': '2027-01-27', 'preco_id': 1},
        {'comprador_codigo': 901, 'produto_id': 102, 'sku': '102', 'valor': '13.00', 'inicio': '2026-11-27', 'fim': '2027-01-27', 'preco_id': 2},
        {'comprador_codigo': 901, 'produto_id': 103, 'sku': '103', 'valor': '17.00', 'inicio': '2026-11-27', 'fim': '2027-01-27', 'preco_id': 3},
        # cliente em que a API falha (502 sem envelope): não pode parar a conferência e fica como está
        {'comprador_codigo': 902, 'produto_id': 104, 'sku': '104', 'valor': '10.00', 'inicio': '2026-11-27', 'fim': '2027-01-27', 'preco_id': 4}]
sim.precos_falhar = {902}
sim.congelados.append({'id': 4, 'cliente': 902, 'produto': 104, 'unidade_id': None, 'valor': '10.0000000', 'inicio': '2026-11-27', 'fim': '2027-01-27', 'situacao': 'ativo'})
encerrados = []
cli = {'comprador_codigo': 901, 'nome': 'Mercado Exemplo Um', 'documento': '11222333000181', 'cidade': 'Cidade Exemplo', 'curva': 'B', 'itens_lista': 3, 'itens_congelados': 3,
       'cong_gravados': 3, 'cong_pendentes': 0, 'cong_fora': 0, 'tipo': 'CNPJ', 'pedidos': 0, 'valor': 0}
def pre(route):
    req = route.request
    if req.method == 'OPTIONS': return route.fulfill(status=204, headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST'})
    b = json.loads(req.post_data or '{}'); a = b.get('acao'); d = b.get('dados') or {}
    h = {'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'}
    if a == 'pre_listar': return route.fulfill(status=200, headers=h, body=json.dumps({'dados': [cli], 'recorte': None}))
    if a == 'pre_config_ler': return route.fulfill(status=200, headers=h, body=json.dumps({'dados': {'pre_conferir_contato': False}}))
    if a == 'pre_congelados_gravados': return route.fulfill(status=200, headers=h, body=json.dumps({'dados': [g for g in grav if g['produto_id'] not in encerrados]}))
    if a == 'pre_congelado_atualizar':
        if d.get('encerrado'): encerrados.append(d['produto_id'])
        return route.fulfill(status=200, headers=h, body='{"ok":true}')
    return route.fulfill(status=200, headers=h, body='{}')
with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    for w in (390, 1280):
        for c in sim.congelados: c['situacao'] = 'ativo'
        encerrados.clear()
        ctx = br.new_context(viewport={'width': w, 'height': 900}); pg = ctx.new_page()
        erros = []; pg.on('pageerror', lambda e: erros.append(str(e)))
        pg.route('**/*', sim.rota); pg.route('**/precadastro-g360', pre)
        pg.goto(BASE + '/painel'); pg.wait_for_selector('#aUsu'); pg.fill('#aUsu', 'operador'); pg.fill('#aSen', 'senha1'); pg.click('#aOk')
        pg.wait_for_selector('#vAdm .atabs [data-at="cli"]:not([hidden])', state='attached', timeout=15000); pg.wait_for_timeout(800)
        pg.eval_on_selector('#vAdm .atabs [data-at="cli"]', 'b => b.click()'); pg.wait_for_selector('#preLimpa', timeout=15000)
        pg.click('#preLimpa'); pg.wait_for_selector('#lpConf'); pg.click('#lpConf')
        pg.wait_for_selector('#lpIr', timeout=60000)
        t = pg.inner_text('#lpRes')
        checar('2 saem' in t and '1 iguais' in t and '1 abaixo' in t and '1 ficam' in t and '902' in t, f'{w}: resumo {t[:300]!r}')
        # primeiro clique só pede confirmação: nada sai
        pg.click('#lpIr'); pg.wait_for_timeout(400)
        checar(all(c['situacao'] == 'ativo' for c in sim.congelados) and 'Confirmar' in pg.inner_text('#lpIr'), f'{w}: tirou sem confirmar')
        pg.click('#lpIr'); pg.wait_for_selector('#lpFim .okmsg', timeout=20000)
        sit = {c['produto']: c['situacao'] for c in sim.congelados}
        checar(sit == {101: 'encerrado', 102: 'encerrado', 103: 'ativo', 104: 'ativo'}, f'{w}: situação no G360 {sit}')
        checar(sorted(encerrados) == [101, 102], f'{w}: controle do lote {encerrados}')
        sw = pg.evaluate('document.documentElement.scrollWidth - innerWidth')
        checar(sw <= 1, f'{w}: rolagem horizontal {sw}')
        checar(not erros, f'{w}: erros {erros}')
        ctx.close()
    br.close()
print('FALHAS:', falhas) if falhas else print('Limpar congelados ≤ tabela: todos os testes passaram.')
