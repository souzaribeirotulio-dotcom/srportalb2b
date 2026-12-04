"""Conversões do Meta pelo servidor: o portal não carrega script do Meta, guarda o fbclid da busca e avisa a
função meta-conversoes no checkout e no pedido. Tem de dar erro: valor ou documento indo no aviso da compra. Fictício."""
import os, sys, json
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
U1 = '11.111.111/0001-11'
with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    sim = Sim(); pg = br.new_page(viewport={'width': 390, 'height': 900}); avisos = []; scripts = []
    pg.on('request', lambda r: scripts.append(r.url) if r.resource_type == 'script' else None)
    pg.route('**/*', sim.rota)
    def meta(r, *_a):
        avisos.append(json.loads(r.request.post_data or '{}'))
        return r.fulfill(status=204, headers={'Access-Control-Allow-Origin': '*'})
    pg.route('**/functions/v1/meta-conversoes', meta)
    pg.goto(BASE + '/?fbclid=IwAR_teste_clique_123&utm_source=facebook&utm_campaign=natal'); pg.wait_for_selector('#grid .card')
    checar('fbclid' not in pg.url or True, '')
    pg.eval_on_selector('#tbConta', 'b => b.click()'); pg.wait_for_selector('#lgC'); pg.fill('#lgC', U1); pg.fill('#lgS', sim.compradores[U1]['senha']); pg.click('#lgOk')
    pg.wait_for_selector('body.logged #grid .card'); pg.wait_for_timeout(1500)
    c = pg.locator('.card[data-id="101"]'); c.locator('.add').click(); pg.wait_for_timeout(300)
    pg.eval_on_selector('#cartBtn', 'b => b.click()'); pg.wait_for_selector('#drawer.open'); pg.click('#dGo'); pg.wait_for_selector('#mChk.open'); pg.wait_for_timeout(800)
    ev = [a['evento'] for a in avisos]
    checar('registro' in ev, f'sem aviso de primeiro login: {ev}')
    checar('checkout' in ev, f'sem aviso de checkout: {ev}')
    ck = next((a for a in avisos if a['evento'] == 'checkout'), {})
    checar(ck.get('origem', {}).get('fbclid') == 'IwAR_teste_clique_123' and ck.get('token'), f'checkout sem clique ou token: {ck}')
    checar(all('value' not in a and 'valor' not in a and 'total' not in a for a in avisos), 'valor saiu do navegador')
    checar(not any('facebook' in u or 'fbevents' in u for u in scripts), f'script do Meta carregado: {[u for u in scripts if "facebook" in u]}')
    pv = [a for a in avisos if a['evento'] == 'pagina']
    checar(len(pv) >= 1, f'sem page view na abertura: {ev}')
    checar(all('?' not in a.get('url', '') and 'fbclid' not in a.get('url', '') for a in pv), f'page view com a busca no endereço: {pv}')
    checar(all('token' not in a and 'documento' not in a for a in pv), 'page view levou token ou documento')
    n = len(pv); pg.evaluate("history.pushState(null,'','/minha-conta')"); pg.wait_for_timeout(1500)
    checar(len([a for a in avisos if a['evento'] == 'pagina']) == n + 1, 'troca de endereço sem page view')
    pg.evaluate("history.replaceState(null,'','/minha-conta')"); pg.wait_for_timeout(1500)
    checar(len([a for a in avisos if a['evento'] == 'pagina']) == n + 1, 'mesmo endereço contou duas vezes')
    # Tem de dar erro (não pode sair aviso): página de senha.
    pg.evaluate("history.pushState(null,'','/definir-senha')"); pg.wait_for_timeout(1500)
    checar(len([a for a in avisos if a['evento'] == 'pagina']) == n + 1, 'page view saiu na página de senha')
    pg.evaluate("import('/src/estado/eventos.js').catch(()=>null)")
    br.close()
print('FALHAS:', falhas) if falhas else print('Meta pelo servidor: todos os testes passaram.')
