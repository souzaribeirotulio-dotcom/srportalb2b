"""Aba Ofertas (07/12/2026): a função promocoes-g360 diz quais produtos estão em promoção para o comprador logado;
o portal mostra só os que o catálogo devolve com o bloco promocao, com o preço do catálogo. Dados fictícios.
Roda contra http://localhost:5173 (npm run build && npm run preview), com o simulador."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
import simulador
def varredura(c): return (c[0] == 'GET' and c[1] == 'produtos') or (c[0] == 'POST' and c[1] == 'produtos/busca' and 'codigos' in (c[3] or {}))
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
    # Função fora do ar: a página varre o catálogo do comprador e acha as ofertas do mesmo jeito.
    sim.cenario['promocoes'] = 'fora'
    pg.reload(); pg.wait_for_selector('#ofCat')
    checar(ids(pg) == [], f'varredura: comprador 2 viu ofertas do 1: {ids(pg)}')
    ctx.close()
    ctx = br.new_context(viewport={'width': 390, 'height': 900}); pg = ctx.new_page(); pg.route('**/*', sim.rota)
    entrar(pg, U1); antes = len(sim.chamadas)
    pg.locator('#cats [data-ofe]').click()
    pg.wait_for_function("!/procurando|Carregando|Procurando|conferindo/.test(document.getElementById('cnt').innerText + document.getElementById('grid').innerText)", timeout=30000)
    checar(ids(pg) == [106, 107], f'varredura achou: {ids(pg)} · {txt(pg, "#cnt")}')
    checar(sorted(set(ids(pg))) == sorted(ids(pg)), 'cartão repetido na varredura')
    checar(not any('110' == str(i) for i in ids(pg)), 'varredura mostrou produto sem promoção')
    g = sim.ofertas_gravacoes[-1:] 
    checar(g and sorted(g[0]['p_ids']) == [106, 107] and g[0]['p_completa'] is True, f'varredura não gravou a lista compartilhada: {g}')
    # Segunda abertura em menos de 10 min: usa a lista guardada (só ids) e consulta os preços de novo, sem varrer tudo.
    pg.locator('.hb[data-v="cat"]:visible, .tabbar [data-v="cat"]:visible').first.click(); pg.wait_for_selector('#grid .card'); pg.wait_for_timeout(400)
    meio = len(sim.chamadas)
    pg.locator('#cats [data-ofe]').click(); pg.wait_for_selector('#grid .card[data-id="106"]'); pg.wait_for_timeout(600)
    paginas_2a = sum(1 for c in sim.chamadas[meio:] if varredura(c))
    checar(paginas_2a == 0, f'segunda abertura varreu o catálogo de novo ({paginas_2a} páginas)')
    guardado = pg.evaluate("Object.keys(sessionStorage).filter(k => k.includes(':ofertas:')).map(k => sessionStorage.getItem(k)).join('')")
    checar('15.00' not in guardado and 'preco' not in guardado and '106' in guardado, f'guardou mais que os ids: {guardado[:200]}')
    # Tem de dar erro: catálogo fora do ar também → mensagem de erro com "Tentar de novo".
    pg.evaluate("Object.keys(sessionStorage).filter(k => k.includes(':ofertas:')).forEach(k => sessionStorage.removeItem(k))")
    pg.locator('.hb[data-v="cat"]:visible, .tabbar [data-v="cat"]:visible').first.click(); pg.wait_for_selector('#grid .card'); pg.wait_for_timeout(600)
    sim.ofertas_nuvem['em'] = None  # sem lista compartilhada: tem de varrer
    sim.cenario['produtos'] = {'falhar': (503, 'INDISPONIVEL', 'Serviço indisponível. Tente de novo em instantes.', 'tentar_de_novo')}
    pg.locator('#cats [data-ofe]').click(); pg.wait_for_selector('#grid .g360-erro', timeout=20000)
    checar(pg.locator('#grid .g360-erro button, #grid .g360-erro [role=button]').count() >= 1 or 'Tentar' in txt(pg, '#grid'), f'erro sem "Tentar de novo": {txt(pg, "#grid")}')
    ctx.close()
    # Lista compartilhada fresca: outro comprador (e outra aba) não varre o catálogo; confere só os produtos da lista.
    sim.cenario.pop('produtos', None)
    import datetime as _dt
    sim.ofertas_nuvem = {'ids': {106, 107}, 'em': _dt.datetime.now(_dt.timezone.utc).isoformat()}
    import re as _re, time as _t
    loja = _re.search(r'lojas/([a-f0-9]{16})', simulador.API).group(1)
    for quem, esperado in ((U2, []), (U1, [106, 107])):
        ctx = br.new_context(viewport={'width': 1280, 'height': 900})
        # Este comprador já varreu hoje: não varre por trás.
        ctx.add_init_script(f"localStorage.setItem('g360:{loja}:ofertas-varrido:{sim.compradores[quem]['codigo']}', '{int(_t.time()*1000)}')")
        pg = ctx.new_page(); pg.route('**/*', sim.rota)
        entrar(pg, quem); meio = len(sim.chamadas)
        pg.locator('#cats [data-ofe]').click()
        pg.wait_for_function("!/procurando|Carregando|Procurando|conferindo/.test(document.getElementById('cnt').innerText + document.getElementById('grid').innerText)", timeout=20000); pg.wait_for_timeout(400)
        varreu = sum(1 for c in sim.chamadas[meio:] if varredura(c))
        checar(varreu == 0, f'{quem}: varreu o catálogo com a lista fresca ({varreu} páginas)')
        checar(ids(pg) == esperado, f'{quem}: pela lista compartilhada viu {ids(pg)}, esperado {esperado}')
        ctx.close()
    # Oferta só de um comprador que não está na lista compartilhada: a varredura por trás (1 vez por dia) acha.
    sim.ofertas_nuvem['ids'] = set()
    ctx = br.new_context(viewport={'width': 1280, 'height': 900}); pg = ctx.new_page(); pg.route('**/*', sim.rota)
    entrar(pg, U1); pg.locator('#cats [data-ofe]').click()
    pg.wait_for_function("!/procurando|Carregando|Procurando|conferindo/.test(document.getElementById('cnt').innerText + document.getElementById('grid').innerText)", timeout=20000); pg.wait_for_timeout(400)
    checar(ids(pg) == [106, 107], f'varredura por trás não achou as ofertas só do comprador: {ids(pg)}')
    ctx.close()
    # Tem de varrer de novo: lista com mais de 6 horas.
    sim.ofertas_nuvem['em'] = '2026-01-01T00:00:00+00:00'
    ctx = br.new_context(viewport={'width': 1280, 'height': 900}); pg = ctx.new_page(); pg.route('**/*', sim.rota)
    entrar(pg, U2); meio = len(sim.chamadas)
    pg.locator('#cats [data-ofe]').click(); pg.wait_for_selector('#ofCat', timeout=20000)
    checar(sum(1 for c in sim.chamadas[meio:] if varredura(c)) >= 1, 'lista velha e não varreu de novo')
    ctx.close(); br.close()

print('Aba Ofertas: todos os testes passaram.' if not falhas else 'FALHAS:\n- ' + '\n- '.join(falhas))
sys.exit(1 if falhas else 0)
