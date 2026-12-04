"""Senha sempre gravada (pedido da Souza Ribeiro em 03/12/2026): quando o G360 ainda não aceita a senha logo depois
de liberar a ficha, a tela do "Quero ser cliente" guarda a senha só na memória e tenta de novo sozinha
(uma vez, depois de 30 s) pela ação concluir_senha; depois, o botão Tentar de novo. Recusa definitiva não
repete; com espera pedida pelo G360, o botão só libera depois dela (04/12/2026). Dados fictícios, simulador.
Roda contra http://localhost:5173 (npm run build && npm run preview)."""
import os, sys, json
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
from cadastro_auto_util import abrir, preencher
falhas = []
def checar(c, m):
    if not c: falhas.append(m)

with sync_playwright() as pw:
    br = pw.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox'])
    for largura in (390, 1280):
        # 1) Primeira tentativa da tela grava: entra logado sem e-mail
        sim = Sim(); sim.cenario.update({'auto': 'criado', 'senha_auto': 'pendente', 'concluir_ok_em': 1})
        ctx, pg, erros = abrir(br, sim, largura, relogio=True)
        pg.click('#heroCadB'); pg.wait_for_selector('#mCad.open #kDoc')
        preencher(pg, '12.ABC.345/01DE-35'); pg.click('#kEnviar')
        pg.wait_for_function("document.querySelector('#cadBox h3')?.textContent.includes('finalizando')", timeout=20000)
        pg.clock.fast_forward('00:31'); pg.wait_for_selector('body.logged', timeout=20000)
        cha = [c for c in sim.chamadas if c[0] == 'CADASTRO_AUTO']
        checar([c[1] for c in cha] == ['cadastrar', 'concluir_senha'] and cha[1][2] == ['acao', 'documento', 'senha'], f'{largura}: chamadas: {cha}')
        checar('Fict12' not in json.dumps(sim.cadastros), f'{largura}: senha foi para o Supabase')
        checar(not erros, f'{largura}: erros: {erros}')
        ctx.close()

        # 2) Tem de dar errado primeiro: a tentativa automática falha, aparece Tentar de novo, e o toque grava
        sim = Sim(); sim.cenario.update({'auto': 'criado', 'senha_auto': 'pendente', 'concluir_ok_em': 2})
        ctx, pg, erros = abrir(br, sim, largura, relogio=True)
        pg.click('#heroCadB'); pg.wait_for_selector('#mCad.open #kDoc')
        preencher(pg, '12.ABC.345/01DE-35'); pg.click('#kEnviar')
        pg.wait_for_function("document.querySelector('#cadBox h3')?.textContent.includes('finalizando')", timeout=20000)
        pg.clock.fast_forward('00:31')
        pg.wait_for_selector('#kTentar', timeout=20000)
        pg.clock.fast_forward('02:00'); pg.wait_for_timeout(500)
        checar(len([c for c in sim.chamadas if c[0] == 'CADASTRO_AUTO' and c[1] == 'concluir_senha']) == 1, f'{largura}: tentou sozinho mais de uma vez: {sim.chamadas}')
        checar(not pg.locator('body.logged').count(), f'{largura}: entrou sem a senha gravada')
        pg.click('#kTentar'); pg.wait_for_selector('body.logged', timeout=20000)
        checar(len([c for c in sim.chamadas if c[0] == 'CADASTRO_AUTO' and c[1] == 'concluir_senha']) == 2, f'{largura}: tentativas: {sim.chamadas}')
        ctx.close()

        # 4) Recusa definitiva: não tenta de novo e mostra "Cadastro recebido"
        sim = Sim(); sim.cenario.update({'auto': 'criado', 'senha_auto': 'pendente', 'concluir_ok_em': 9, 'concluir_definitivo': True})
        ctx, pg, erros = abrir(br, sim, largura, relogio=True)
        pg.click('#heroCadB'); pg.wait_for_selector('#mCad.open #kDoc')
        preencher(pg, '12.ABC.345/01DE-35'); pg.click('#kEnviar')
        pg.wait_for_function("document.querySelector('#cadBox h3')?.textContent.includes('finalizando')", timeout=20000)
        pg.clock.fast_forward('00:31')
        pg.wait_for_function("document.querySelector('#cadBox h3')?.textContent.includes('Cadastro recebido')", timeout=20000)
        checar(not pg.locator('#kTentar').count(), f'{largura}: mostrou Tentar de novo em recusa definitiva')
        ctx.close()

        # 5) O G360 pediu para esperar (Retry-After): botão travado com o tempo; não tenta sozinho
        sim = Sim(); sim.cenario.update({'auto': 'criado', 'senha_auto': 'pendente', 'concluir_ok_em': 2, 'concluir_espera': 120})
        ctx, pg, erros = abrir(br, sim, largura, relogio=True)
        pg.click('#heroCadB'); pg.wait_for_selector('#mCad.open #kDoc')
        preencher(pg, '12.ABC.345/01DE-35'); pg.click('#kEnviar')
        pg.wait_for_function("document.querySelector('#cadBox h3')?.textContent.includes('finalizando')", timeout=20000)
        pg.clock.fast_forward('00:31')
        pg.wait_for_selector('#kTentar', timeout=20000); pg.clock.fast_forward('00:02'); pg.wait_for_timeout(300)
        checar(pg.locator('#kTentar').is_disabled(), f'{largura}: botão livre antes da espera')
        checar('aguardar 2 minutos' in pg.inner_text('#cadBox'), f'{largura}: sem o tempo de espera: {pg.inner_text("#cadBox")[:200]}')
        pg.clock.fast_forward('02:05'); pg.wait_for_timeout(500)
        checar(not pg.locator('#kTentar').is_disabled(), f'{largura}: botão continuou travado depois da espera')
        checar(len([c for c in sim.chamadas if c[0] == 'CADASTRO_AUTO' and c[1] == 'concluir_senha']) == 1, f'{largura}: tentou sozinho durante a espera')
        ctx.close()

        # 3) Fechou a tela: para de tentar (a senha sai da memória)
        sim = Sim(); sim.cenario.update({'auto': 'criado', 'senha_auto': 'pendente', 'concluir_ok_em': 1})
        ctx, pg, erros = abrir(br, sim, largura, relogio=True)
        pg.click('#heroCadB'); pg.wait_for_selector('#mCad.open #kDoc')
        preencher(pg, '12.ABC.345/01DE-35'); pg.click('#kEnviar')
        pg.wait_for_function("document.querySelector('#cadBox h3')?.textContent.includes('finalizando')", timeout=20000)
        pg.keyboard.press('Escape'); pg.evaluate("document.getElementById('mCad')?.classList.remove('open')")
        pg.clock.fast_forward('02:00'); pg.wait_for_timeout(800)
        checar(not [c for c in sim.chamadas if c[0] == 'CADASTRO_AUTO' and c[1] == 'concluir_senha'], f'{largura}: tentou depois de fechar: {sim.chamadas}')
        ctx.close()
    br.close()

if falhas:
    print('FALHOU:'); [print(' -', f) for f in falhas]; sys.exit(1)
print('Senha pendente no cadastro: todos os testes passaram.')
