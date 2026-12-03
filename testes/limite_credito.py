"""Limite de crédito do portal: compra a prazo trava com título vencido ou acima do limite; à vista segue. Dados fictícios."""
import os, sys, json
from datetime import datetime, timezone, timedelta
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
agora = datetime.now(timezone.utc).isoformat()
velho = (datetime.now(timezone.utc) - timedelta(days=2)).isoformat()
CASOS = [
    ('vencido', {'limite': '2500', 'limite_padrao': True, 'em_aberto': '300', 'vencido': '120.50', 'atualizado_em': agora}, True, 'títulos vencidos'),
    ('acima do limite', {'limite': '2500', 'limite_padrao': True, 'em_aberto': '2490', 'vencido': '0', 'atualizado_em': agora}, True, 'disponível'),
    ('dentro do limite', {'limite': '100000', 'limite_padrao': False, 'em_aberto': '0', 'vencido': '0', 'atualizado_em': agora}, False, ''),
    ('cópia velha não trava', {'limite': '2500', 'limite_padrao': True, 'em_aberto': '0', 'vencido': '999', 'atualizado_em': velho}, False, ''),
    # Liberado pela equipe (03/12/2026): vencido não trava, mas o limite continua valendo.
    ('vencido liberado', {'limite': '100000', 'limite_padrao': False, 'em_aberto': '300', 'vencido': '120.50', 'atualizado_em': agora, 'vencido_liberado': True}, False, ''),
    ('vencido liberado acima do limite', {'limite': '2500', 'limite_padrao': True, 'em_aberto': '2490', 'vencido': '120.50', 'atualizado_em': agora, 'vencido_liberado': True}, True, 'disponível'),
]
quem = '11.111.111/0001-11'
with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    for nome, cred, trava, txt in CASOS:
        sim = Sim()
        pg = br.new_context(viewport={'width': 1280, 'height': 900}).new_page(); pg.route('**/*', sim.rota)
        pg.route('**/rest/v1/rpc/portal_meu_credito', lambda r, *_a, c=cred: r.fulfill(status=200, content_type='application/json', body=json.dumps(c)))
        pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
        pg.eval_on_selector('#tbConta', 'b => b.click()'); pg.wait_for_selector('#lgC'); pg.fill('#lgC', quem); pg.fill('#lgS', sim.compradores[quem]['senha']); pg.click('#lgOk')
        pg.wait_for_selector('body.logged #grid .card'); pg.wait_for_timeout(600)
        c = pg.locator('#grid .card[data-id="104"]'); c.locator('.qty input').fill('40'); c.locator('.add').click(); pg.wait_for_timeout(300)
        pg.click('#cartBtn'); pg.wait_for_selector('#drawer.open'); pg.click('#dGo'); pg.wait_for_selector('#mChk.open input[name=mod]')
        pg.check('input[name=mod][value=retirada]'); pg.wait_for_timeout(1200)
        pg.check('input[name=pg][value="2"]'); pg.wait_for_timeout(1800)
        r = pg.inner_text('#cResumo')
        tem = 'Limite para compra a prazo' in r
        checar(tem == trava, f'{nome}: aviso de limite {"faltou" if trava else "apareceu sem motivo"}: {r[:300]!r}')
        if trava:
            checar(txt in r and pg.is_disabled('#cOk'), f'{nome}: texto/envio desligado')
            pg.check('input[name=pg][value="1"]'); pg.wait_for_timeout(1800)
            checar('Limite para compra a prazo' not in pg.inner_text('#cResumo'), f'{nome}: à vista também travou')
            checar(pg.is_enabled('#cOk'), f'{nome}: à vista ficou sem poder enviar')
        else:
            checar(pg.is_enabled('#cOk'), f'{nome}: a prazo deveria poder enviar')
        pg.context.close()
    br.close()
print('FALHAS:', falhas) if falhas else print('Limite de crédito: todos os testes passaram.')
