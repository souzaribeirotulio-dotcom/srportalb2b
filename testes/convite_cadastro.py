"""Convite para cadastrar (10/12/2026): visitante vê o convite depois de 15 s com a página na frente;
aparece toda vez que o portal é aberto; quem entrou não vê; não abre por cima de outra janela. Relógio simulado, dados fictícios."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
CHROME = os.environ.get('CHROME') or None
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
aberto = lambda pg: pg.evaluate("document.getElementById('mConvite')?.classList.contains('open') === true")

with sync_playwright() as pw:
    br = pw.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    for largura in (390, 1280):
        sim = Sim(); ctx = br.new_context(viewport={'width': largura, 'height': 850}); pg = ctx.new_page(); erros = []
        pg.on('pageerror', lambda e: erros.append(str(e))); pg.route('**/*', sim.rota)
        pg.clock.install(); pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
        pg.clock.run_for(10_000); checar(not aberto(pg), f'{largura}: convite antes de 15 s')
        pg.clock.run_for(6_000); checar(aberto(pg), f'{largura}: convite não apareceu depois de 15 s')
        if largura == 390: pg.screenshot(path='/tmp/convite390.png')
        pg.click('#cvCad'); pg.wait_for_selector('#mCad.open #kDoc')
        checar(not aberto(pg), f'{largura}: convite não fechou ao abrir o cadastro')
        # Na mesma visita não volta.
        pg.evaluate("document.getElementById('mCad').classList.remove('open')"); pg.clock.run_for(60_000)
        checar(not aberto(pg), f'{largura}: convite voltou na mesma visita')
        # Toda abertura do portal mostra de novo (pedido de 10/12/2026); "Agora não" fecha só nesta abertura.
        pg2 = ctx.new_page(); pg2.route('**/*', sim.rota); pg2.clock.install(); pg2.goto(BASE + '/'); pg2.wait_for_selector('#grid .card')
        pg2.clock.run_for(16_000); checar(aberto(pg2), f'{largura}: convite não apareceu na nova abertura')
        pg2.click('#cvDepois'); checar(not aberto(pg2), f'{largura}: Agora não não fechou')
        pg2.clock.run_for(60_000); checar(not aberto(pg2), f'{largura}: convite voltou na mesma abertura depois de Agora não')
        pg2.reload(); pg2.wait_for_selector('#grid .card'); pg2.clock.run_for(16_000)
        checar(aberto(pg2), f'{largura}: convite não voltou ao abrir o portal de novo')
        pg2.close()
        # Abriu o cadastro sozinho antes dos 15 s e fechou: o convite não pode aparecer nesta visita.
        pg4 = ctx.new_page(); pg4.route('**/*', sim.rota); pg4.clock.install(); pg4.goto(BASE + '/'); pg4.wait_for_selector('#grid .card')
        pg4.clock.run_for(3_000); pg4.click('#heroCadB'); pg4.wait_for_selector('#mCad.open'); pg4.clock.run_for(2_000)
        pg4.evaluate("document.getElementById('mCad').classList.remove('open')"); pg4.clock.run_for(60_000)
        checar(not aberto(pg4), f'{largura}: convite apareceu depois de a pessoa abrir o cadastro sozinha')
        pg4.close()
        # Outra janela aberta (Entrar): espera fechar.
        pg3 = ctx.new_page(); pg3.route('**/*', sim.rota); pg3.clock.install(); pg3.goto(BASE + '/'); pg3.wait_for_selector('#grid .card')
        pg3.eval_on_selector('#tbConta', 'b => b.click()'); pg3.wait_for_selector('#mLogin.open')
        pg3.clock.run_for(40_000); checar(not aberto(pg3), f'{largura}: convite por cima do Entrar')
        # Quem entra não vê.
        U1 = '11.111.111/0001-11'; pg3.fill('#lgC', U1); pg3.fill('#lgS', sim.compradores[U1]['senha']); pg3.click('#lgOk')
        pg3.wait_for_selector('body.logged'); pg3.clock.run_for(60_000)
        checar(not aberto(pg3), f'{largura}: convite para quem já entrou')
        checar(not erros, f'{largura}: erros: {erros}')
        ctx.close()
    br.close()
if falhas: print('FALHAS:'); [print(' -', f) for f in falhas]; sys.exit(1)
print('Convite para cadastrar: todos os testes passaram.')
