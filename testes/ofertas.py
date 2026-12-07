"""Aba Ofertas (07/12/2026): a função promocoes-g360 diz quais produtos estão em promoção para o comprador logado;
o portal mostra só os que o catálogo devolve com o bloco promocao, com o preço do catálogo. Dados fictícios.
Roda contra http://localhost:5173 (npm run build && npm run preview), com o simulador."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
CHROME = os.environ.get('CHROME') or None
falhas = []
def checar(c, m):
    if not c: falhas.append(m)

sim = Sim()
U1, U2 = '11.111.111/0001-11', '22.222.222/0001-22'
c1 = sim.compradores[U1]['codigo']
sim.promos = {
    106: {'nome': 'Oferta Fictícia', 'normal': '20.00', 'oferta': '15.00', 'meta': '0', 'restam': '30', 'fim': {'data': '2026-12-20', 'hora': '18:00'}, 'clientes': {c1}},
    107: {'nome': 'Leve Mais Fictícia', 'normal': '18.50', 'oferta': '14.00', 'meta': '5', 'restam': None, 'fim': {'data': '2026-12-31', 'hora': None}, 'clientes': {c1}},
}
# A função diz que o 110 está em promoção, mas o catálogo não devolve o bloco: não pode aparecer.
sim.cenario['promocoes_extras'] = [{'promocao': 900, 'nome': 'Sem bloco', 'fim': {'data': '2026-12-10', 'hora': None}, 'produto': 110, 'unidade_id': None}]

def entrar(pg, quem):
    pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
    pg.eval_on_selector('#tbConta', 'b => b.click()'); pg.wait_for_selector('#lgC'); pg.fill('#lgC', quem); pg.fill('#lgS', sim.compradores[quem]['senha']); pg.click('#lgOk')
    pg.wait_for_selector('body.logged #grid .card'); pg.wait_for_timeout(600)
def txt(pg, sel): return ' '.join((pg.text_content(sel) or '').split())
def ids(pg): return pg.eval_on_selector_all('#grid .card', 'cs => cs.map(c => Number(c.dataset.id))')

with sync_playwright() as pw:
    br = pw.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    for largura in (1280, 390):
        ctx = br.new_context(viewport={'width': largura, 'height': 900}); pg = ctx.new_page(); erros = []
        pg.on('pageerror', lambda e: erros.append(str(e))); pg.route('**/*', sim.rota)
        # Visitante: pede para entrar, sem chamar a função.
        antes = sum(1 for c in sim.chamadas if c[0] == 'PROMOCOES')
        pg.goto(BASE + '/ofertas'); pg.wait_for_selector('#ofEntrar')
        checar(sum(1 for c in sim.chamadas if c[0] == 'PROMOCOES') == antes, 'visitante chamou a função de promoções')
        checar(pg.locator('#cats [data-ofe].on').count() == 1, 'botão Ofertas não ficou marcado')
        entrar(pg, U1)
        pg.locator('#cats [data-ofe]').click()
        pg.wait_for_function("location.pathname === '/ofertas' && !/Carregando/.test(document.getElementById('grid').innerText)")
        pg.wait_for_selector('#grid .card[data-id="106"]')
        vistos = ids(pg)
        checar(vistos == [106, 107], f'ofertas do comprador 1 (na ordem do término): {vistos}')
        a = txt(pg, '.card[data-id="106"] .price')
        checar('R$ 15,00' in a and 'Oferta válida até 20/12 às 18:00' in a, f'preço e término do catálogo: {a}')
        checar(pg.locator('.hero:visible, #banners:visible').count() == 0, 'hero ou banner na aba Ofertas')
        checar('Ofertas' in txt(pg, '#cnt') and '2 produtos' in txt(pg, '#cnt'), f'título: {txt(pg, "#cnt")}')
        # Adicionar ao carrinho pela aba Ofertas
        pg.locator('.card[data-id="106"] .add').click(); pg.wait_for_timeout(300)
        checar(txt(pg, '#cartN') == '1', 'não adicionou ao carrinho pela aba Ofertas')
        # A função só recebe o token (nada de código de cliente vindo da tela).
        chamadas = [c for c in sim.chamadas if c[0] == 'PROMOCOES']
        checar(chamadas and all(c[2] == {} for c in chamadas), f'corpo da função com algo além do token: {chamadas[-1:]}')
        checar(chamadas and set(k.lower() for k in chamadas[-1][1]) & {'authorization', 'x-chave-sistema'} == set(), 'cabeçalho a mais na chamada da função')
        checar(pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), f'rolagem horizontal em {largura}px')
        # Buscar estando em Ofertas: volta ao catálogo com a busca.
        pg.fill('#q', 'Fictício 112'); pg.press('#q', 'Enter'); pg.wait_for_timeout(1500)
        checar(not pg.evaluate("document.body.classList.contains('ofertasmode')") and pg.evaluate('location.pathname') != '/ofertas', 'busca ficou presa na aba Ofertas')
        checar(112 in ids(pg), f'busca não trouxe o produto: {ids(pg)}')
        # Voltar ao catálogo: banner/hero voltam.
        pg.locator('#cats [data-ofe]').click(); pg.wait_for_selector('#grid .card[data-id="106"]')
        checar(txt(pg, '#q') == '' and pg.input_value('#q') == '', 'busca antiga ficou no campo ao abrir Ofertas')
        pg.locator('.hb[data-v="cat"]:visible, .tabbar [data-v="cat"]:visible').first.click(); pg.wait_for_selector('#grid .card'); pg.wait_for_timeout(500)
        checar(not pg.evaluate("document.body.classList.contains('ofertasmode')"), 'ficou no modo Ofertas depois de ir ao catálogo')
        checar(not erros, f'erros na página: {erros[:2]}')
        ctx.close()
    # Comprador 2 não está nas promoções: aba vazia, com caminho para o catálogo.
    ctx = br.new_context(viewport={'width': 1280, 'height': 900}); pg = ctx.new_page(); pg.route('**/*', sim.rota)
    entrar(pg, U2); pg.goto(BASE + '/ofertas'); pg.wait_for_selector('#ofCat')
    checar(ids(pg) == [], f'comprador 2 viu ofertas do 1: {ids(pg)}')
    # Tem de dar erro: função fora do ar → "Promoções indisponíveis", e o resto segue.
    sim.cenario['promocoes'] = 'fora'
    pg.reload(); pg.wait_for_selector('#ofDeNovo')
    checar('Promoções indisponíveis no momento' in txt(pg, '#grid'), f'mensagem de indisponível: {txt(pg, "#grid")}')
    pg.locator('.hb[data-v="cat"]').click(); pg.wait_for_selector('#grid .card'); pg.wait_for_timeout(500)
    checar(pg.locator('#grid .card').count() > 0, 'catálogo não abriu com a função fora')
    ctx.close(); br.close()

print('Aba Ofertas: todos os testes passaram.' if not falhas else 'FALHAS:\n- ' + '\n- '.join(falhas))
sys.exit(1 if falhas else 0)
