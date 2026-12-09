"""Avisos para a equipe (09/12/2026): painel → Remarketing → "Avisos para a equipe".
Roda contra http://localhost:5173 (npm run build && npm run preview), com o simulador (dados fictícios)."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
CHROME = os.environ.get('CHROME') or None
falhas = []
def checar(c, m):
    if not c: falhas.append(m)

with sync_playwright() as pw:
    br = pw.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    for largura in (390, 1280):
        sim = Sim(); erros = []
        ctx = br.new_context(viewport={'width': largura, 'height': 900}); pg = ctx.new_page()
        pg.on('pageerror', lambda e: erros.append(str(e)))
        pg.route('**/*', sim.rota); pg.goto(BASE + '/painel'); pg.wait_for_selector('#aUsu')
        pg.fill('#aUsu', 'operador'); pg.fill('#aSen', 'senha1'); pg.click('#aOk')
        pg.wait_for_selector('#vAdm [data-at="wpp"]:not([hidden])', state='attached')
        pg.eval_on_selector('#vAdm [data-at="wpp"]', 'b => b.click()'); pg.wait_for_selector('#avisosPanel #avAdd')
        checar('Ninguém recebe ainda' in pg.inner_text('#avisosPanel'), f'{largura}: lista vazia sem aviso')
        # Teste sem ninguém: tem de recusar.
        pg.click('#avTeste'); pg.wait_for_selector('#avisosPanel #avMsg.bad')
        checar('Adicione um e-mail' in pg.inner_text('#avMsg'), f'{largura}: teste sem e-mail não foi recusado')
        # Caso que precisa falhar: e-mail mal digitado.
        pg.click('#avAdd'); pg.fill('[data-av="0"] [data-av-email]', 'tulio@semdominio')
        pg.click('#avSalvar'); pg.wait_for_selector('[data-av="0"] .okmsg.bad')
        checar('linha 1 não é válido' in pg.inner_text('[data-av="0"]') and not sim.avisos['destinatarios'], f'{largura}: aceitou e-mail inválido')
        checar(pg.input_value('[data-av="0"] [data-av-email]') == 'tulio@semdominio', f'{largura}: apagou o que foi digitado')
        # Certo: dois e-mails, o segundo só pedido; uma linha vazia é ignorada.
        pg.fill('[data-av="0"] [data-av-email]', 'Equipe@Example.invalid')
        pg.click('#avAdd'); pg.fill('[data-av="1"] [data-av-email]', 'expedicao@example.invalid'); pg.uncheck('[data-av="1"] [data-av-cad]')
        pg.click('#avAdd')
        pg.click('#avSalvar'); pg.wait_for_function("!document.querySelector('#avisosPanel .okmsg.bad') && document.querySelectorAll('#avisosPanel [data-av]').length === 2", timeout=10000)
        checar(sim.avisos['destinatarios'] == [{'email': 'equipe@example.invalid', 'cadastro': True, 'pedido': True}, {'email': 'expedicao@example.invalid', 'cadastro': False, 'pedido': True}], f'{largura}: salvou errado: {sim.avisos["destinatarios"]}')
        # Repetido: tem de falhar.
        pg.click('#avAdd'); pg.fill('[data-av="2"] [data-av-email]', 'equipe@example.invalid'); pg.click('#avSalvar'); pg.wait_for_selector('[data-av="2"] .okmsg.bad')
        checar('repetido' in pg.inner_text('[data-av="2"]') and len(sim.avisos['destinatarios']) == 2, f'{largura}: aceitou e-mail repetido')
        pg.click('[data-av-tirar="2"]'); pg.click('#avSalvar'); pg.wait_for_function("!document.querySelector('#avisosPanel .okmsg.bad')", timeout=10000)
        pg.click('#avTeste'); pg.wait_for_function("document.querySelector('#avMsg')?.textContent.includes('Teste enviado')", timeout=10000)
        checar(sim.avisos['testes'] == [['equipe@example.invalid', 'expedicao@example.invalid']], f'{largura}: teste não foi para a lista')
        # O remarketing continua funcionando embaixo.
        checar(pg.locator('#wppPanel .wpp-topo').count() == 1, f'{largura}: remarketing sumiu')
        checar(not erros, f'{largura}: erros: {erros}')
        if largura == 390: pg.screenshot(path='/tmp/avisos390.png')
        ctx.close()
    br.close()
if falhas: print('FALHAS:'); [print(' -', f) for f in falhas]; sys.exit(1)
print('Avisos: todos os testes passaram.')
