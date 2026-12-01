"""Remarketing pelo WhatsApp (Zaper): com a chave cadastrada, o painel lista os modelos aprovados, mostra como
a mensagem sai ({{1}} nome, {{2}} link, {{3}} empresa) e não deixa mandar em massa sem modelo (caso que tem de
dar erro). Dados fictícios."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    for w in (390, 1280):
        sim = Sim(); sim.wpp_provedor = True
        sim.wpp_modelos = [{'name': 'ofertas_semana', 'language': 'pt_BR', 'body': 'Olá, [nome], tudo bem? Aqui é da [empresa]. Ofertas no portal: {{3}}', 'params': 3, 'header_params': 0, 'category': 'MARKETING'}]
        sim.cadastros.append({'id': 'c1', 'documento': '11111111000111', 'razao_social': 'Empresa Fictícia LTDA', 'whats': '34999990000', 'email': 'compras@example.invalid', 'aceita_whatsapp': True, 'status': 'aprovado', 'codigo_g360': 77, 'criado_em': '2026-11-25T10:00:00Z'})
        ctx = br.new_context(viewport={'width': w, 'height': 900}); pg = ctx.new_page(); pg.route('**/*', sim.rota); erros = []
        pg.on('pageerror', lambda e: erros.append(str(e)))
        pg.goto(BASE + '/painel'); pg.wait_for_selector('#aUsu'); pg.fill('#aUsu', 'operador'); pg.fill('#aSen', 'senha1'); pg.click('#aOk')
        pg.wait_for_selector('#vAdm [data-at="ini"].on', state='attached'); pg.wait_for_selector('#vAdm [data-at="wpp"]:not([hidden])', state='attached')
        pg.eval_on_selector('#vAdm [data-at="wpp"]', 'b => b.click()'); pg.wait_for_selector('#wmCanal', timeout=20000)
        pg.select_option('#wmCanal', 'whatsapp'); pg.wait_for_selector('#wmMod:visible', timeout=5000)
        pg.wait_for_function("document.querySelector('[data-dica-modelo=\"manual\"]')?.textContent.includes('1 modelo aprovado')", timeout=10000)
        checar(pg.locator('#wpModelos option[value="ofertas_semana"]').count() == 1, f'{w}: modelo não veio nas sugestões')
        pg.fill('#wmMod', 'ofertas_semana')
        dica = pg.inner_text('[data-dica-modelo="manual"]')
        checar('[primeiro nome do cliente]' in dica and '[empresa do cliente]' in dica and '[link do portal]' in dica, f'{w}: prévia do modelo: {dica}')
        pg.fill('#wmTxt', 'Olá, {nome}! Ofertas da semana: {portal}')
        # sem modelo não manda em massa (tem de dar erro)
        pg.fill('#wmMod', ''); pg.dispatch_event('#wmMod', 'change')
        pg.click('#wmEnviar'); pg.wait_for_function("document.querySelector('#wmRes')?.textContent.includes('Toque de novo')", timeout=10000)
        pg.click('#wmEnviar'); pg.wait_for_function("document.querySelector('#wmRes')?.textContent.includes('modelo aprovado')", timeout=10000)
        checar(not erros, f'{w}: erros {erros}')
        checar(pg.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'{w}: rolagem horizontal')
        ctx.close()
    br.close()
print('FALHAS:', falhas) if falhas else print('WhatsApp pela Zaper: todos os testes passaram.')
