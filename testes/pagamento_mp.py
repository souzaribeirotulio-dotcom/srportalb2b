"""Pagar agora pelo Mercado Pago: o pedido só vai ao G360 depois do pagamento aprovado.
A função portal-pagamentos e o Mercado Pago são simulados aqui (dados fictícios).
Precisa do build com VITE_PAGAMENTO_URL=https://pagamento.example.invalid/portal-pagamentos.
Roda contra http://localhost:5173 com o simulador."""
import os, sys, json, uuid
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE, CORS
falhas = []
def checar(c, m):
    if not c: falhas.append(m)

sim = Sim(); quem = '11.111.111/0001-11'
FN = 'https://pagamento.example.invalid/portal-pagamentos'
pags = {}      # id -> registro
chamadas = []

def funcao(route):
    req = route.request
    if req.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'Access-Control-Allow-Headers': 'content-type'})
    b = json.loads(req.post_data or '{}'); chamadas.append(b.get('acao'))
    doc = sim.tokens.get(b.get('token'))
    res = lambda st, d: route.fulfill(status=st, headers={**CORS, 'Content-Type': 'application/json'}, body=json.dumps(d))
    if not doc: return res(401, {'mensagem': 'Sua sessão terminou.'})
    checar('valor' not in json.dumps(b.get('corpo') or {}) and 'total' not in (b.get('corpo') or {}), 'o portal mandou valor para a função')
    a = b.get('acao')
    if a == 'config': return res(200, {'disponivel': True, 'condicoes_ids': [1], 'modo': 'teste'})
    if a == 'criar':
        rev = sim.revisar(doc, b['corpo'])
        if b['corpo'].get('condicao_pagamento_id') != 1: return res(409, {'mensagem': 'Essa condição de pagamento não permite pagar agora.'})
        i = str(uuid.uuid4())
        pags[i] = {'id': i, 'status': 'aguardando', 'valor': rev['total'], 'corpo': {**b['corpo'], 'assinatura': rev['assinatura']}, 'chave': str(uuid.uuid4()),
                   'pedido_id': None, 'pedido_erro': None, 'metodo_tipo': None}
        return res(200, {'id': i, 'checkout_url': f'https://www.mercadopago.com.br/checkout/v1/redirect?order_id={i}', 'valor': rev['total']})
    if a == 'situacao':
        lst = [p for p in pags.values() if (b.get('id') and p['id'] == b['id']) or (not b.get('id') and p['status'] == 'pago' and not p['pedido_id'] and not p['pedido_erro'])]
        out = [{**{k: v for k, v in p.items() if k not in ('corpo', 'chave')}, **({'corpo': p['corpo'], 'chave': p['chave']} if p['status'] == 'pago' and not p['pedido_id'] and not p['pedido_erro'] else {})} for p in lst]
        return res(200, {'pagamentos': out})
    if a == 'vincular': pags[b['id']]['pedido_id'] = b['pedido_id']; return res(200, {'ok': True})
    if a == 'falha': pags[b['id']]['pedido_erro'] = f"{b.get('codigo')} {b.get('mensagem')}"; return res(200, {'ok': True})
    return res(400, {'mensagem': 'Ação desconhecida.'})

segurar = {'sim': False}
def mercado_pago(route):
    # O "Mercado Pago" aprova na hora e volta ao portal (success_url da função real).
    i = route.request.url.split('order_id=')[1]
    if segurar['sim']: return route.fulfill(status=200, headers={'Content-Type': 'text/html'}, body='<p>Pagina de pagamento</p>')
    pags[i]['status'] = 'pago'; pags[i]['metodo_tipo'] = 'bank_transfer'
    return route.fulfill(status=200, headers={'Content-Type': 'text/html'}, body=f'<script>location.href="{BASE}/pedidos?pagamento={i}"</script>')

def abrir_revisao(pg, cond_id=1):
    pg.locator('#grid .card .add').first.click(); pg.wait_for_timeout(400)
    pg.click('#cartBtn'); pg.wait_for_selector('#drawer.open'); pg.click('#dGo')
    pg.wait_for_selector('#cResumo .rv-tot', timeout=10000)
    pg.check('input[name=mod][value="retirada"]'); pg.wait_for_timeout(1500)   # entrega no simulador = frete a combinar
    pg.check(f'input[name=pg][value="{cond_id}"]'); pg.wait_for_timeout(1500)

with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    ctxb = br.new_context(viewport={'width': 1280, 'height': 900}); pg = ctxb.new_page(); erros = []
    pg.on('pageerror', lambda e: erros.append(str(e)))
    ctxb.route('**/*', sim.rota)
    ctxb.route('https://pagamento.example.invalid/**', funcao)
    ctxb.route('https://www.mercadopago.com.br/**', mercado_pago)
    pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
    pg.eval_on_selector('#tbConta', 'b => b.click()'); pg.wait_for_selector('#lgC'); pg.fill('#lgC', quem); pg.fill('#lgS', sim.compradores[quem]['senha']); pg.click('#lgOk')
    pg.wait_for_selector('body.logged #grid .card'); pg.wait_for_timeout(800)

    # 0. Frete a combinar (entrega no simulador): sem "Pagar agora" (tem de não aparecer)
    pg.locator('#grid .card .add').first.click(); pg.wait_for_timeout(400)
    pg.click('#cartBtn'); pg.wait_for_selector('#drawer.open'); pg.click('#dGo'); pg.wait_for_selector('#cResumo .rv-tot', timeout=10000); pg.wait_for_timeout(1200)
    checar('A combinar' in pg.inner_text('#cResumo') and pg.locator('#cPagar').count() == 0, 'frete a combinar não pode ter Pagar agora')
    pg.click('#cX'); pg.wait_for_timeout(300)
    # 1. Condição a prazo: não aparece o "Pagar agora" (tem de não aparecer)
    abrir_revisao(pg, 2)
    checar(pg.locator('#cPagar').count() == 0 and pg.inner_text('#cOk') == 'Confirmar pedido', 'a prazo não pode ter Pagar agora')
    # 2. À vista: aparece; escolhe Pagar agora → vai ao Mercado Pago → volta → o pedido é enviado
    pg.check('input[name=pg][value="1"]'); pg.wait_for_timeout(1500)
    checar(pg.locator('#cPagar').count() == 1, 'à vista tem de mostrar Pagar agora')
    checar(pg.is_checked('input[name=qp][value="entrega"]'), 'o padrão é Pagar na entrega')
    antes = sim.post_pedidos
    pg.check('input[name=qp][value="agora"]')
    checar(pg.inner_text('#cOk') == 'Ir para o pagamento', f'rótulo: {pg.inner_text("#cOk")}')
    with ctxb.expect_page() as nova:
        pg.click('#cOk')
    aba = nova.value
    aba.wait_for_url('**/pedidos?pagamento=**', timeout=15000); aba.wait_for_selector('text=Pode fechar esta aba', timeout=10000)
    tx = pg.inner_text('#chkBox'); checar('Pague na aba do Mercado Pago' in tx or 'Pagamento aprovado' in tx or pg.locator('#chkBox .ok').count(), f'a aba do portal não ficou esperando: {tx[:300]}')
    pg.wait_for_selector('#chkBox .ok', timeout=20000)
    checar(aba.locator('#grid').count() == 0 or not aba.locator('#chkBox .ok').count(), 'a aba do Mercado Pago também enviou')
    aba.close()
    t = pg.inner_text('#chkBox')
    checar('Pedido enviado' in t and 'Pago pelo Mercado Pago' in t and 'Pix' in t, f'sucesso: {t}')
    checar(sim.post_pedidos == antes + 1, f'pedidos enviados: {sim.post_pedidos - antes}')
    p = list(pags.values())[0]
    checar(p['pedido_id'] and sim.pedidos[-1]['chave'] == p['chave'], 'o pedido não usou a chave do pagamento ou não foi vinculado')
    checar('pagamento=' not in pg.url, 'o ?pagamento= ficou no endereço')
    # Abrir a revisão e escolher a condição: o "Quando pagar" fica logo abaixo da condição de pagamento
    # 3. Abrir de novo não reenvia
    pg.click('#okC'); pg.goto(BASE + '/pedidos'); pg.wait_for_timeout(2500)
    checar(sim.post_pedidos == antes + 1, 'reenviou o pedido pago')

    # 3b. Sem pagar ainda: "Abrir o pagamento de novo" abre outra aba e a aba do portal continua no portal
    pg.goto(BASE + '/'); pg.wait_for_selector('body.logged #grid .card'); pg.wait_for_timeout(800)
    abrir_revisao(pg, 1); pg.check('input[name=qp][value="agora"]'); segurar['sim'] = True
    with ctxb.expect_page() as nova:
        pg.click('#cOk')
    pg.wait_for_selector('#pgAbrir', timeout=15000); nova.value.close()
    url = pg.url
    with ctxb.expect_page() as nova2:
        pg.click('#pgAbrir')
    checar('mercadopago' in nova2.value.url and pg.url == url, f'abrir de novo: {nova2.value.url} / {pg.url}')
    nova2.value.close(); segurar['sim'] = False
    pg.evaluate("document.getElementById('mChk').classList.remove('open')")
    # 4. Pago, mas o preço mudou no G360 antes do envio: não manda sozinho, avisa a equipe (tem de dar erro)
    pg.goto(BASE + '/'); pg.wait_for_selector('body.logged #grid .card'); pg.wait_for_timeout(800)
    abrir_revisao(pg, 1); pg.check('input[name=qp][value="agora"]')
    sim.cenario['pedidos_post'] = ['mudar_preco']
    antes = len(sim.pedidos)
    with ctxb.expect_page() as nova:
        pg.click('#cOk')
    nova.value.wait_for_selector('text=Pode fechar esta aba', timeout=15000); nova.value.close()
    pg.wait_for_selector('text=o pedido não pôde ser concluído', timeout=20000)
    p2 = list(pags.values())[-1]
    checar(len(sim.pedidos) == antes and p2['pedido_erro'] and 'REVISAO_ALTERADA' in p2['pedido_erro'], f'falha não registrada: {p2}')
    checar('falha' in chamadas, 'não avisou a falha')
    checar(not erros, f'erros {erros}')
    br.close()
print('FALHAS:', falhas) if falhas else print('Pagamento Mercado Pago: todos os testes passaram.')
