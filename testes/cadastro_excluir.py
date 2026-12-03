"""Painel: excluir o pedido de "Quero ser cliente" para a pessoa refazer do zero (03/12/2026).
Quem já criou a senha ou já entrou no portal não pode ser excluído. Dados fictícios, simulador.
Roda contra http://localhost:5173 (npm run build && npm run preview)."""
import os, sys, uuid
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)

def cadastro(doc, **k):
    c = {'id': str(uuid.uuid4()), 'documento': doc, 'razao_social': f'Empresa Fictícia {doc[-4:]} LTDA', 'fantasia': '', 'status': 'pendente',
         'criado_por': 'portal', 'criado_em': '2026-12-03T12:00:00+00:00', 'codigo_g360': None, 'cidade': 'Cidade Exemplo', 'uf': 'MG'}
    c.update(k); return c

with sync_playwright() as pw:
    br = pw.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox'])
    for largura in (390, 1280):
        sim = Sim(); sim.perms_painel = ['visita', 'cli']
        livre = cadastro('11222333000181'); travado = cadastro('44555666000172', status='aprovado', codigo_g360=4321)
        sim.cadastros += [livre, travado]; sim.acessos_portal = {4321}
        pg = br.new_page(viewport={'width': largura, 'height': 900}); erros = []
        pg.on('pageerror', lambda e: erros.append(str(e))); pg.route('**/*', sim.rota)
        pg.goto(BASE + '/painel')
        pg.fill('#aUsu', 'operador'); pg.fill('#aSen', 'senha1'); pg.click('#aOk'); pg.wait_for_selector('#vAdm [data-at="ini"].on', state='attached')
        pg.eval_on_selector('#vAdm [data-at="cli"]', 'b => b.click()'); pg.wait_for_selector(f'#clCad .crow2[data-id="{livre["id"]}"]')

        # 1) Primeiro toque só arma; o segundo exclui
        b = f'#clCad .crow2[data-id="{livre["id"]}"] [data-excluir]'
        pg.click(b); pg.wait_for_timeout(300)
        checar(livre in sim.cadastros and 'toque de novo' in pg.inner_text(b).lower(), f'{largura}: primeiro toque não armou: {pg.inner_text(b)}')
        checar(not [c for c in sim.chamadas if c[0] == 'CADASTRO_EXCLUIR'], f'{largura}: excluiu sem confirmar')
        pg.click(b); pg.wait_for_selector(f'#clCad .crow2[data-id="{livre["id"]}"]', state='detached', timeout=10000)
        checar(livre not in sim.cadastros, f'{largura}: pedido não foi excluído')

        # 2) Tem de dar erro: cliente que já entrou no portal não sai
        b2 = f'#clCad .crow2[data-id="{travado["id"]}"] [data-excluir]'
        pg.click(b2); pg.wait_for_timeout(300); pg.click(b2); pg.wait_for_timeout(1200)
        checar(travado in sim.cadastros and pg.locator(f'#clCad .crow2[data-id="{travado["id"]}"]').count() == 1, f'{largura}: excluiu cliente que já entrou')
        checar('Esqueci minha senha' in pg.inner_text('body'), f'{largura}: sem a mensagem da recusa')
        checar(not erros, f'{largura}: erros: {erros}')
        pg.close()
    br.close()

if falhas:
    print('FALHOU:'); [print(' -', f) for f in falhas]; sys.exit(1)
print('Excluir pedido de cadastro: todos os testes passaram.')
