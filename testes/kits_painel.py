"""Aba Kits do painel + kit só do portal (id negativo): aparece no catálogo e no departamento com a soma das peças,
e a API nunca recebe o id do kit (nem na busca, nem na revisão). Tem de dar erro: salvar kit sem peça. Dados fictícios."""
import os, sys, json
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
KID = -1000001
KIT = {'kit_produto_id': KID, 'kit_codigo': 'KITPTESTE', 'nome': 'Kit Escritório Fictício', 'categoria': 'Descartáveis', 'secao': None, 'descricao': 'Kit de teste', 'foto': None, 'ativo': True,
       'pecas': [{'produto_id': 101, 'codigo': '101', 'nome': 'Peça A', 'quantidade': '1'}, {'produto_id': 105, 'codigo': '105', 'nome': 'Peça B', 'quantidade': '2'}]}
U1 = '11.111.111/0001-11'
def txt(pg, sel): return ' '.join((pg.text_content(sel) or '').split())
with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    for w in (390, 1280):
        sim = Sim(); sim.kits = [KIT]
        sim.exibicao['KITPTESTE'] = {'codigo': 'KITPTESTE', 'produto_id': KID, 'nome': KIT['nome'], 'categoria': 'Descartáveis', 'origem': 'equipe'}
        ctx = br.new_context(viewport={'width': w, 'height': 900}); pg = ctx.new_page(); erros = []
        pg.on('pageerror', lambda e: erros.append(str(e))); pg.route('**/*', sim.rota)
        pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
        pg.eval_on_selector('#tbConta', 'b => b.click()'); pg.wait_for_selector('#lgC'); pg.fill('#lgC', U1); pg.fill('#lgS', sim.compradores[U1]['senha']); pg.click('#lgOk')
        pg.wait_for_selector('body.logged #grid .card'); pg.wait_for_timeout(1000)
        card = f'.card[data-id="{KID}"]'
        checar(pg.locator(card).count() == 1, f'{w}: kit do portal não apareceu no catálogo')
        if pg.locator(card).count():
            checar('R$ 32,50' in txt(pg, f'{card} .price'), f'{w}: preço {txt(pg, card + " .price")!r}')
            c = pg.locator(card); c.locator('.qty input').fill('2'); c.locator('.add').click(); pg.wait_for_timeout(300)
            pg.eval_on_selector('#cartBtn', 'b => b.click()'); pg.wait_for_selector('#drawer.open'); pg.click('#dGo'); pg.wait_for_selector('#mChk.open input[name=mod]')
            pg.wait_for_function("document.querySelector('#cResumo') && !/Calculando/.test(document.querySelector('#cResumo').innerText) && document.querySelector('#cResumo').innerText.length > 5")
            revs = [c_[3] for c_ in sim.chamadas if c_[1] == 'revisoes']
            itens = {it['produto_id']: it['quantidade'] for it in (revs[-1] or {}).get('itens', [])} if revs else {}
            checar(itens == {101: '2', 105: '4'}, f'{w}: itens da revisão {itens}')
        # a API nunca recebe o id nem o código do kit do portal
        vazou = [c_ for c_ in sim.chamadas if str(KID) in json.dumps(c_, default=str) or 'KITPTESTE' in json.dumps(c_, default=str)]
        checar(not vazou, f'{w}: kit do portal foi para a API: {vazou[:2]}')
        sw = pg.evaluate('document.documentElement.scrollWidth - innerWidth'); checar(sw <= 1, f'{w}: rolagem horizontal {sw}')
        checar(not erros, f'{w}: erros {erros}')
        ctx.close()

    # Painel: aba Kits — lista, recusa sem peça (tem de dar erro), salva com peça.
    for w in (390, 1280):
        sim = Sim(); enviados = []
        pg = br.new_context(viewport={'width': w, 'height': 900}).new_page(); erros = []
        pg.on('pageerror', lambda e: erros.append(str(e))); pg.route('**/*', sim.rota)
        def ofertas(r, *_a):
            b = json.loads(r.request.post_data or '{}'); enviados.append(b); d = b.get('dados') or {}
            cab = {'Access-Control-Allow-Origin': '*'}
            if b.get('acao') == 'kits_listar': return r.fulfill(status=200, content_type='application/json', headers=cab, body=json.dumps({'dados': [KIT]}))
            if b.get('acao') == 'kits_salvar' and not d.get('pecas'): return r.fulfill(status=400, content_type='application/json', headers=cab, body=json.dumps({'mensagem': 'O kit precisa de 1 a 10 peças.'}))
            return r.fulfill(status=200, content_type='application/json', headers=cab, body=json.dumps({'ok': True, 'kit_produto_id': -1000002}))
        pg.route('**/functions/v1/ofertas-g360', ofertas)
        pg.goto(BASE + '/painel?aba=kits'); pg.wait_for_selector('#aUsu', state='visible', timeout=15000)
        pg.fill('#aUsu', 'operador'); pg.fill('#aSen', 'senha1'); pg.click('#aOk'); pg.wait_for_timeout(2500)
        if pg.locator('#kNovo').count() == 0: pg.evaluate("() => document.querySelector('#vAdm [data-at=\"kits\"]')?.click()"); pg.wait_for_timeout(1500)
        checar(pg.locator('#kNovo').count() == 1, f'painel {w}: aba Kits não abriu')
        if pg.locator('#kNovo').count():
            pg.wait_for_selector('#kLista [data-k]', timeout=8000)
            checar('kit do portal' in txt(pg, '#kLista') and 'Peça A' in txt(pg, '#kLista'), f'painel {w}: lista {txt(pg, "#kLista")[:120]!r}')
            pg.click('#kNovo'); pg.fill('#kNome', 'Kit Novo Fictício'); pg.select_option('#kCat', index=1)
            pg.click('#kSalvar'); pg.wait_for_timeout(600)
            checar('1 a 10 peças' in txt(pg, '#kMsg'), f'painel {w}: sem peça não deu erro ({txt(pg, "#kMsg")!r})')
            pg.fill('#kBusca', 'produto'); pg.click('#kBuscar'); pg.wait_for_selector('#kAchados [data-add]', timeout=8000)
            pg.locator('#kAchados [data-add]').first.click(); pg.locator('#kAchados [data-add]').first.click(); pg.wait_for_timeout(400)
            checar('Preço de tabela do kit' in txt(pg, '#kSoma'), f'painel {w}: soma {txt(pg, "#kSoma")!r}')
            pg.click('#kSalvar'); pg.wait_for_timeout(800)
            sal = [b for b in enviados if b.get('acao') == 'kits_salvar']
            ok = sal and sal[-1]['dados']['pecas'] and sal[-1]['dados']['pecas'][0]['quantidade'] == '2' and sal[-1]['dados']['categoria']
            checar(ok, f'painel {w}: salvou {sal[-1]["dados"] if sal else None}')
            checar(str(sal[-1].get('token', '')).startswith('op_') if sal else False, f'painel {w}: sem token do operador')
            sw = pg.evaluate('document.documentElement.scrollWidth - innerWidth'); checar(sw <= 1, f'painel {w}: rolagem horizontal {sw}')
        checar(not erros, f'painel {w}: erros {erros}')
        pg.context.close()
    br.close()
print('FALHAS:', falhas) if falhas else print('Kits do painel: todos os testes passaram.')
