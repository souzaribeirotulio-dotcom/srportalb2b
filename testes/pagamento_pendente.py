"""Pagar agora sem pagar: o pagamento aparece em Meus pedidos como "Aguardando pagamento" (pagar, conferir),
e depois de vencer como "Pagamento não concluído" (pagar de novo pelo carrinho ou remover).
"Já paguei, conferir" sem pagamento aprovado diz que ainda não chegou (antes parecia não fazer nada).
Função portal-pagamentos e Mercado Pago simulados (dados fictícios).
Precisa do build com VITE_PAGAMENTO_URL=https://pagamento.example.invalid/portal-pagamentos."""
import os, sys, json, uuid
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE, CORS
falhas = []
def checar(c, m):
    if not c: falhas.append(m)

sim = Sim(); quem = '11.111.111/0001-11'
pags = {}; chamadas = []
def saida(p, todos=False):
    o = {k: v for k, v in p.items() if k not in ('corpo', 'chave')}
    o['itens'] = [{'produto_id': i['produto_id'], 'quantidade': i['quantidade'], 'unidade': i.get('unidade')} for i in p['corpo']['itens']]
    if p['status'] == 'pago' and not p['pedido_id'] and not p['pedido_erro']: o.update(corpo=p['corpo'], chave=p['chave'])
    return o
def funcao(route):
    req = route.request
    if req.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'Access-Control-Allow-Headers': 'content-type'})
    b = json.loads(req.post_data or '{}'); chamadas.append(b.get('acao'))
    doc = sim.tokens.get(b.get('token'))
    res = lambda st, d: route.fulfill(status=st, headers={**CORS, 'Content-Type': 'application/json'}, body=json.dumps(d))
    if not doc: return res(401, {'mensagem': 'Sua sessão terminou.'})
    a = b.get('acao')
    if a == 'config': return res(200, {'disponivel': True, 'condicoes_ids': [1], 'modo': 'teste'})
    if a == 'criar':
        rev = sim.revisar(doc, b['corpo']); i = str(uuid.uuid4())
        pags[i] = {'id': i, 'status': 'aguardando', 'valor': rev['total'], 'corpo': {**b['corpo'], 'assinatura': rev['assinatura']}, 'chave': str(uuid.uuid4()),
                   'pedido_id': None, 'pedido_erro': None, 'metodo_tipo': None, 'criado_em': '2026-12-01T10:00:00Z', 'expira_em': '2099-12-01T10:30:00Z',
                   'checkout_url': f'https://www.mercadopago.com.br/checkout/v1/redirect?order_id={i}', 'descartado': False}
        return res(200, {'id': i, 'checkout_url': pags[i]['checkout_url'], 'valor': rev['total']})
    if a == 'situacao':
        if b.get('id'): lst = [p for p in pags.values() if p['id'] == b['id']]
        elif b.get('todos'): lst = [p for p in pags.values() if not p['pedido_id'] and not p['descartado']]
        else: lst = [p for p in pags.values() if p['status'] == 'pago' and not p['pedido_id'] and not p['pedido_erro']]
        return res(200, {'pagamentos': [saida(p) for p in lst]})
    if a == 'descartar':
        p = pags.get(b.get('id'))
        if not p: return res(404, {'mensagem': 'Pagamento não encontrado.'})
        if p['status'] != 'cancelado': return res(409, {'mensagem': 'Este pagamento ainda está em andamento e não pode ser removido.'})
        p['descartado'] = True; return res(200, {'ok': True})
    if a == 'vincular': pags[b['id']]['pedido_id'] = b['pedido_id']; return res(200, {'ok': True})
    return res(400, {'mensagem': 'Ação desconhecida.'})
def mercado_pago(route):  # não paga: só mostra a página
    return route.fulfill(status=200, headers={'Content-Type': 'text/html'}, body='<p>Pagina de pagamento</p>')

with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    for largura in (390, 1280):
        pags.clear()
        ctxb = br.new_context(viewport={'width': largura, 'height': 900}); pg = ctxb.new_page(); erros = []
        pg.on('pageerror', lambda e: erros.append(str(e)))
        ctxb.route('**/*', sim.rota)
        ctxb.route('https://pagamento.example.invalid/**', funcao)
        ctxb.route('https://www.mercadopago.com.br/**', mercado_pago)
        pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
        pg.eval_on_selector('#tbConta', 'b => b.click()'); pg.wait_for_selector('#lgC'); pg.fill('#lgC', quem); pg.fill('#lgS', sim.compradores[quem]['senha']); pg.click('#lgOk')
        pg.wait_for_selector('body.logged #grid .card'); pg.wait_for_timeout(800)
        pg.locator('#grid .card .add').first.click(); pg.wait_for_timeout(400)
        pg.click('#cartBtn'); pg.wait_for_selector('#drawer.open'); pg.click('#dGo'); pg.wait_for_selector('#cResumo .rv-tot', timeout=10000)
        pg.check('input[name=mod][value="retirada"]'); pg.wait_for_timeout(1500); pg.check('input[name=pg][value="1"]'); pg.wait_for_timeout(1500)
        pg.check('input[name=qp][value="agora"]')
        antes = sim.post_pedidos
        with ctxb.expect_page() as nova:
            pg.click('#cOk')
        nova.value.wait_for_url('**mercadopago**', timeout=15000); nova.value.close()  # fechar antes faria abrir nesta aba
        pg.wait_for_selector('#pgDeNovo', timeout=15000)
        checar('Meus pedidos' in pg.inner_text('#chkBox'), f'{largura}: não avisou que fica em Meus pedidos')
        # 1. "Já paguei" sem ter pago: tem de dizer que ainda não chegou (caso que dá erro)
        pg.click('#pgDeNovo'); pg.wait_for_function("document.getElementById('pgEstado') && /Ainda não recebemos/.test(document.getElementById('pgEstado').textContent)", timeout=10000)
        checar(sim.post_pedidos == antes, f'{largura}: enviou pedido sem pagamento')
        # 2. Fecha e vai a Meus pedidos: o pagamento está lá como Aguardando pagamento
        pg.evaluate("document.getElementById('mChk').classList.remove('open')")
        pg.goto(BASE + '/pedidos'); pg.wait_for_selector('.ped-pag', timeout=15000)
        t = pg.inner_text('.ped-pag')
        checar('Aguardando pagamento' in t and 'Pagar agora' in t and 'Já paguei' in t, f'{largura}: card aguardando: {t}')
        checar(pg.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'{largura}: rolagem horizontal')
        with ctxb.expect_page() as nova:
            pg.click('.ped-pag [data-pg="pagar"]')
        checar('mercadopago' in nova.value.url, f'{largura}: Pagar agora não abriu o Mercado Pago'); nova.value.close()
        pg.evaluate("document.getElementById('mChk').classList.remove('open')")
        # 3. O link venceu: Pagamento não concluído, Pagar de novo preenche pela Minha Lista
        p = list(pags.values())[0]; p['status'] = 'cancelado'; p['checkout_url'] = None
        pg.goto(BASE + '/pedidos'); pg.wait_for_selector('.ped-pag [data-pg="refazer"]', timeout=15000)
        checar('Pagamento não concluído' in pg.inner_text('.ped-pag'), f'{largura}: card vencido')
        pg.click('.ped-pag [data-pg="refazer"]'); pg.wait_for_selector('text=Quantidades do pedido preenchidas', timeout=15000)
        checar('/minha-lista' in pg.url, f'{largura}: Pagar de novo não foi à Minha Lista: {pg.url}')
        # 4. Remover tira de Meus pedidos
        pg.goto(BASE + '/pedidos'); pg.wait_for_selector('.ped-pag [data-pg="remover"]', timeout=15000)
        pg.click('.ped-pag [data-pg="remover"]'); pg.wait_for_timeout(1500)
        checar(pg.locator('.ped-pag').count() == 0 and p['descartado'], f'{largura}: remover não tirou')
        pg.goto(BASE + '/pedidos'); pg.wait_for_timeout(2500)
        checar(pg.locator('.ped-pag').count() == 0, f'{largura}: removido voltou')
        checar(not erros, f'{largura}: erros {erros}')
        ctxb.close()
    br.close()
print('FALHAS:', falhas) if falhas else print('Pagamento pendente em Meus pedidos: todos os testes passaram.')
