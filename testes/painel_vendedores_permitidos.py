"""Permissões do painel: "Vendedores que vê" de cada usuário (03/12/2026) e link ?cadastro para abrir o formulário.
Dados fictícios, simulador. Roda contra http://localhost:5173 (npm run build && npm run preview)."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)

with sync_playwright() as pw:
    br = pw.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox'])
    for largura in (390, 1280):
        sim = Sim(); sim.perms_painel = ['visita', 'cli', 'neg', 'permissoes']
        pg = br.new_page(viewport={'width': largura, 'height': 900}); erros = []
        pg.on('pageerror', lambda e: erros.append(str(e))); pg.route('**/*', sim.rota)
        pg.goto(BASE + '/painel')
        pg.fill('#aUsu', 'operador'); pg.fill('#aSen', 'senha1'); pg.click('#aOk'); pg.wait_for_selector('#vAdm [data-at="ini"].on', state='attached')
        pg.eval_on_selector('#vAdm [data-at="perm"]', 'b => b.click()'); pg.wait_for_selector('.perm-op[data-cod="2"] .perm-vend')
        card = '.perm-op[data-cod="2"]'
        checar('todos os que o G360 libera' in pg.inner_text(f'{card} .perm-vend summary'), f'{largura}: resumo inicial')
        pg.click(f'{card} .perm-vend summary')
        pg.check(f'{card} input[data-v][value="1"]'); pg.check(f'{card} input[data-v][value="10"]')
        # Mexer nos vendedores não arma o Salvar das permissões (e vice-versa)
        checar(pg.locator(f'{card} [data-salvar]').is_disabled(), f'{largura}: Salvar das permissões armou com vendedor')
        pg.click(f'{card} [data-salvar-v]'); pg.wait_for_function("document.body.innerText.includes('Vendedores salvos')", timeout=10000)
        checar(('PERM_VEND', 2, [1, 10]) in sim.chamadas, f'{largura}: chamada: {sim.chamadas[-3:]}')
        checar('VENDEDOR UM' in pg.inner_text(f'{card} .perm-vend summary') and 'LOJA' in pg.inner_text(f'{card} .perm-vend summary'), f'{largura}: resumo depois de salvar')
        # Tem de dar errado: desmarcar tudo volta para "todos os que o G360 libera" (não fica "nenhum")
        pg.click(f'{card} .perm-vend summary'); pg.uncheck(f'{card} input[data-v][value="1"]'); pg.uncheck(f'{card} input[data-v][value="10"]')
        pg.click(f'{card} [data-salvar-v]'); pg.wait_for_timeout(800)
        checar('todos os que o G360 libera' in pg.inner_text(f'{card} .perm-vend summary'), f'{largura}: lista vazia não voltou para todos')
        checar(not erros, f'{largura}: erros: {erros}')
        pg.close()

    # Link ?cadastro=ja-sou-cliente abre "Pedir acesso ao portal"; ?cadastro abre "Quero ser cliente"
    for q, titulo in (('?cadastro=ja-sou-cliente', 'Pedir acesso'), ('?cadastro', 'Quero ser cliente')):
        sim = Sim(); pg = br.new_page(viewport={'width': 390, 'height': 900}); pg.route('**/*', sim.rota)
        pg.goto(BASE + '/' + q); pg.wait_for_selector('#mCad.open #kDoc', timeout=15000)
        checar(titulo in pg.inner_text('#cadBox h3'), f'{q}: título {pg.inner_text("#cadBox h3")}')
        checar('cadastro' not in pg.url, f'{q}: parâmetro ficou no endereço: {pg.url}')
        pg.close()
    br.close()

if falhas:
    print('FALHOU:'); [print(' -', f) for f in falhas]; sys.exit(1)
print('Vendedores que vê e link do cadastro: todos os testes passaram.')
