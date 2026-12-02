"""Souzinha abre o relatório: do ano, do mês atual e de um mês pelo nome (também logo depois de pedir o relatório).
Tem de dar erro: pergunta comum não vira relatório. Dados fictícios."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
U1 = '11.111.111/0001-11'
with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    sim = Sim(); pg = br.new_page(viewport={'width': 1280, 'height': 900}); erros = []
    pg.on('pageerror', lambda e: erros.append(str(e))); pg.route('**/*', sim.rota)
    import json as _j
    ia = []
    def falsa_ia(route):
        ia.append(_j.loads(route.request.post_data or '{}'))
        route.fulfill(status=200, content_type='application/json', body=_j.dumps({'reply': 'Deixei o botão para você abrir.', 'search_query': '', 'product_codes': [], 'contact_support': False, 'action': 'relatorio_mes:9'}))
    pg.route('**/api/souzinha', falsa_ia)
    pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
    pg.eval_on_selector('#tbConta', 'b => b.click()'); pg.fill('#lgC', U1); pg.fill('#lgS', sim.compradores[U1]['senha']); pg.click('#lgOk')
    pg.wait_for_selector('body.logged #grid .card'); pg.wait_for_selector('#souzinha-widget .sz-fab'); pg.click('#souzinha-widget .sz-fab')
    def falar(t):
        n = pg.locator('#souzinha-widget .sz-messages > *').count()
        pg.fill('#souzinha-widget .sz-input', t); pg.press('#souzinha-widget .sz-input', 'Enter'); pg.wait_for_timeout(700)
        return pg.locator('#souzinha-widget .sz-messages > *').nth(-1).inner_text()
    r = falar('quero o relatório das minhas compras'); checar('Abrir meu relatório' in r, f'ano: {r!r}')
    r = falar('da pra fazer só do mês?'); checar('Abrir relatório de' in r, f'mês depois do relatório: {r!r}')
    r = falar('quanto gastei em outubro'); checar('Outubro' in r, f'outubro: {r!r}')
    pg.locator('#souzinha-widget .sz-messages button:has-text("Outubro")').last.click()
    pg.wait_for_selector('#relT:has-text("Outubro")', timeout=20000)
    pg.click('#mRel #relX'); pg.wait_for_timeout(200); pg.click('#souzinha-widget .sz-fab')
    r = falar('me mostra aquilo de novo mas daquele periodo antigo')
    checar('Abrir relatório de Setembro' in r, f'ação da IA: {r!r}')
    checar(ia and ia[-1].get('logado') is True and any('relat' in (h.get('content') or '').lower() for h in ia[-1].get('history', [])), f'contexto para a IA: {ia[-1] if ia else None}')
    checar(not erros, f'erros {erros}')
    # Sem login: não pode dizer que montou o relatório; pede para entrar e o botão leva ao login (tem de dar erro se disser "Montei").
    for w in (390, 1280):
        sim = Sim(); pg = br.new_page(viewport={'width': w, 'height': 900}); erros = []
        pg.on('pageerror', lambda e: erros.append(str(e))); pg.route('**/*', sim.rota); pg.route('**/api/souzinha', falsa_ia)
        pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card'); pg.wait_for_selector('#souzinha-widget .sz-fab'); pg.click('#souzinha-widget .sz-fab')
        r = falar('consegue relatorio de compras?')
        checar('Montei' not in r and 'entre no portal' in r and 'Entrar e ver o relatório' in r, f'{w} visitante: {r!r}')
        r = falar('me mostra aquilo de novo mas daquele periodo antigo')
        checar('Entrar para ver' in r and 'Abrir relatório' not in r, f'{w} visitante, ação da IA: {r!r}')
        checar(ia[-1].get('logado') is False, f'{w} visitante: logado enviado {ia[-1].get("logado")!r}')
        pg.locator('#souzinha-widget .sz-messages button:has-text("Entrar e ver o relatório")').last.click(); pg.wait_for_timeout(600)
        checar(pg.locator('#lgC').is_visible(), f'{w} visitante: botão não abriu o login')
        pg.fill('#lgC', U1); pg.fill('#lgS', sim.compradores[U1]['senha']); pg.click('#lgOk')
        try: pg.wait_for_selector('#relT', timeout=20000)
        except Exception: checar(False, f'{w} visitante: relatório não abriu depois de entrar')
        checar(not erros, f'{w} visitante: erros {erros}')
        pg.close()
    br.close()
print('FALHAS:', falhas) if falhas else print('Souzinha + relatório: todos os testes passaram.')
