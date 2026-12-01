"""Preço proposto pelo vendedor: sem a permissão Preços congelados, o botão vira "Enviar para aprovação" e
nada vai ao G360; com a permissão, mas sem o acesso 500110 no G360, o erro oferece mandar para aprovação.
Quem tem Preços congelados aprova em Negociações (grava no G360) — e quem não tem não vê os botões.
Dados fictícios."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
TODAS = ['visita', 'cli', 'neg', 'prod', 'cong', 'mrg', 'intel', 'souzinha', 'cfg', 'ocor', 'remarketing']
def painel(br, sim, w):
    ctx = br.new_context(viewport={'width': w, 'height': 900}); pg = ctx.new_page(); pg.route('**/*', sim.rota); erros = []
    pg.on('pageerror', lambda e: erros.append(str(e)))
    pg.goto(BASE + '/painel'); pg.wait_for_selector('#aUsu'); pg.fill('#aUsu', 'operador'); pg.fill('#aSen', 'senha1'); pg.click('#aOk')
    pg.wait_for_selector('#vAdm [data-at="ini"].on', state='attached')
    return ctx, pg, erros
def abrir_lista(pg):
    pg.eval_on_selector('#vAdm [data-at="acessos"]', 'b => b.click()')
    pg.wait_for_selector('[data-mlc="1165"]', timeout=15000); pg.click('[data-mlc="1165"]')
    pg.wait_for_selector('#mlItens .crow[data-id="104"]')
    pg.click('#mlItens .crow[data-id="104"] [data-cgl]'); pg.wait_for_selector('[data-cgbox="104"]:not([hidden]) [data-cgv]')
with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    for w in (390, 1280):
        # 1) vendedor sem "Preços congelados": propõe, nada vai ao G360
        sim = Sim(); sim.acessos[1165] = 'Comprador Fictício Um LTDA'; sim.lista[1165] = {101, 104}; sim.perms_painel = [p for p in TODAS if p != 'cong']
        ctx, pg, erros = painel(br, sim, w); abrir_lista(pg)
        checar('Enviar para aprovação' in pg.inner_text('[data-cgbox="104"] [data-cgok]'), f'{w}: botão sem permissão')
        antes = len(sim.congelados)
        pg.fill('[data-cgbox="104"] [data-cgv]', '7,25'); pg.click('[data-cgbox="104"] [data-cgok]')
        pg.wait_for_selector('#mlItens .crow[data-id="104"] >> text=aguardando aprovação', timeout=10000)
        checar(len(sim.congelados) == antes, f'{w}: gravou no G360 sem aprovação')
        prop = [n for n in sim.negociacoes if n.get('origem') == 'vendedor' and n['status'] == 'aberta']
        checar(len(prop) == 1 and prop[0]['preco_desejado'] == '7.25' and prop[0]['produto_id'] == 104, f'{w}: proposta: {prop}')
        # Em Negociações, sem a permissão não aparece Aprovar
        pg.eval_on_selector('#vAdm [data-at="neg"]', 'b => b.click()'); pg.wait_for_selector('.negadm', timeout=10000)
        t = pg.inner_text('.negadm')
        checar('Proposta do vendedor' in t and 'Aguardando aprovação de quem tem' in t and not pg.locator('.negadm [data-ok]').count(), f'{w}: negociação vista pelo vendedor: {t[:200]}')
        checar(not erros, f'{w}: erros {erros}'); ctx.close()
        # 2) quem tem "Preços congelados" aprova: grava no G360
        sim.perms_painel = TODAS
        ctx, pg, erros = painel(br, sim, w)
        pg.eval_on_selector('#vAdm [data-at="neg"]', 'b => b.click()'); pg.wait_for_selector('.negadm [data-ok]', timeout=10000)
        pg.click('.negadm [data-ok]'); pg.wait_for_timeout(1500)
        checar(sim.congelados and sim.congelados[-1]['produto'] == 104 and sim.congelados[-1]['valor'].startswith('7.25'), f'{w}: aprovar não gravou no G360: {sim.congelados[-1:]}')
        checar(prop[0]['status'] == 'aprovada', f'{w}: proposta não ficou aprovada: {prop[0]["status"]}')
        checar(not erros, f'{w}: erros {erros}'); ctx.close()
        # 3) tem a permissão no painel, mas o G360 recusa (sem o acesso 500110): oferece mandar para aprovação
        sim2 = Sim(); sim2.acessos[1165] = 'Comprador Fictício Um LTDA'; sim2.lista[1165] = {101, 104}; sim2.congelar_sem_acesso = True
        ctx, pg, erros = painel(br, sim2, w); abrir_lista(pg)
        pg.fill('[data-cgbox="104"] [data-cgv]', '7,10'); pg.click('[data-cgbox="104"] [data-cgok]')
        pg.wait_for_selector('[data-cgbox="104"] [data-cgprop]', timeout=10000)
        checar('não tem acesso para gerir preço congelado' in pg.inner_text('[data-cgbox="104"] [data-cgerr]'), f'{w}: mensagem do G360')
        pg.click('[data-cgbox="104"] [data-cgprop]'); pg.wait_for_selector('#mlItens .crow[data-id="104"] >> text=aguardando aprovação', timeout=10000)
        checar(any(n.get('origem') == 'vendedor' and n['preco_desejado'] == '7.10' for n in sim2.negociacoes), f'{w}: proposta depois do erro do G360')
        checar(pg.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'{w}: rolagem horizontal')
        checar(not erros, f'{w}: erros {erros}'); ctx.close()
    br.close()
print('FALHAS:', falhas) if falhas else print('Proposta do vendedor: todos os testes passaram.')
