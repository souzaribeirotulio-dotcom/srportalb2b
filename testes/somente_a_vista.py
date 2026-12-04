"""Restrição financeira na API 2026.12.03: cliente entra e compra só à vista; CONDICAO_INVALIDA e SEM_CONDICAO_DE_PAGAMENTO.
Roda contra http://localhost:5173 (npm run build && npm run preview), com o simulador (dados fictícios)."""
import json
import os, re, json, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(__file__))
from simulador import Sim, BASE

OUT = 'testes/capturas'; os.makedirs(OUT, exist_ok=True)
CHROME = os.environ.get('CHROME') or None
U1, S1 = '11.111.111/0001-11', 'Teste12'
U2, S2 = '22.222.222/0001-22', 'Teste34'
UB, SB = '33.333.333/0001-33', 'Teste56'
falhas = []; etapa = ['']
def ir_dep(pg, nome):
    """Abre um departamento pelo menu ☰ Departamentos (a barra agora só tem o menu e os atalhos de seção)."""
    pg.click('#cats [data-deps]'); pg.wait_for_selector('#mDeps .dm-item')
    pg.click('#mDeps button[data-dep]:has-text("%s")' % nome); pg.wait_for_timeout(300)
    # no computador, o departamento já aberto vai direto no clique; nos outros casos, "Ver tudo em ..."
    if pg.locator('#mDeps').count(): pg.click('#mDeps .dm-secs .dm-tudo')
    pg.wait_for_function("document.getElementById('depTit')?.textContent === %r" % nome)

def checar(c, m):
    if not c: falhas.append(f'[{etapa[0]}] {m}')

class N:
    def __init__(self, pw, sim, caminho='/', largura=390, relogio=False):
        self.br = pw.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        self.pg = self.br.new_page(viewport={'width': largura, 'height': 900}); self.sim = sim
        self.erros, self.console = [], []
        self.pg.on('pageerror', lambda e: self.erros.append(str(e)))
        self.pg.on('console', lambda m: self.console.append(m.text))
        if relogio: self.pg.clock.install()
        self.pg.route('**/*', sim.rota)
        self.pg.goto(BASE + caminho)
        self.pg.wait_for_selector('#grid .card, #grid .empty, #aForm, #g360Conteudo, #g360Estado')
    def abrir_login(self):
        if not self.pg.locator('#mLogin.open').count():
            self.pg.click('#tbConta')
        self.pg.wait_for_selector('#mLogin.open')
    def entrar(self, u, s, esperar=True):
        self.abrir_login()
        self.pg.fill('#lgC', u); self.pg.fill('#lgS', s); self.pg.click('#lgOk')
        if esperar: self.pg.wait_for_selector('body.logged #grid .card')
    def tc(self, sel): return self.pg.text_content(sel) or ''
    def ir(self, v): self.pg.click(f'.tabbar [data-v="{v}"]')
    def toast(self): return self.tc('#toast')
    def segredos_ok(self, extras=()):
        # Pacote 18/11 tarde: o token pode ficar só no sessionStorage, na chave própria dele. Fora dela, nada.
        armaz = self.pg.evaluate("JSON.stringify(localStorage)+JSON.stringify(Object.fromEntries(Object.entries(sessionStorage).filter(([k]) => !/^sr-g360-(comprador|operador)-/.test(k))))+document.cookie")
        tudo = self.pg.evaluate('JSON.stringify(localStorage)+JSON.stringify(sessionStorage)+document.cookie')
        toks = list(self.sim.tokens.keys())
        return not any(t in armaz for t in toks) and not any(x in tudo for x in extras) and not any(any(t in c for t in toks) for c in self.console)
    def sem_rolagem(self, nome):
        for w in (360, 390, 768, 1280, 1920):
            self.pg.set_viewport_size({'width': w, 'height': 900}); self.pg.wait_for_timeout(150)
            checar(self.pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), f'rolagem horizontal em {w}px ({nome})')
        self.pg.set_viewport_size({'width': 390, 'height': 900})
    def abrir_checkout(self):
        self.pg.click('#cartBtn'); self.pg.wait_for_selector('#drawer.open'); self.pg.click('#dGo')
        self.pg.wait_for_selector('#mChk.open input[name=mod]')
    def esperar_resumo(self):
        self.pg.wait_for_function("document.querySelector('#cResumo') && !/Calculando/.test(document.querySelector('#cResumo').innerText) && document.querySelector('#cResumo').innerText.length > 5")
    def fechar(self):
        checar(not self.erros, f'erros de script: {self.erros}')
        self.br.close()


with sync_playwright() as pw:
    etapa[0] = 'Só à vista'
    sim = Sim()
    n = N(pw, sim)
    n.entrar(UB, SB); n.pg.locator('.card[data-id="110"] .add').click()
    checar('Compras bloqueadas' not in n.tc('#g360Avisos'), 'aviso de compras bloqueadas')
    n.abrir_checkout(); n.pg.check('input[name=mod][value=retirada]'); n.esperar_resumo()
    t = n.tc('#chkBox'); checar('pagamento é à vista' in t and 'bloqueado para compras' not in t, f'aviso de só à vista: {t[max(0, t.lower().find("bloque") - 100):t.lower().find("bloque") + 60]}')
    checar(n.pg.locator('input[name=pg]').count() == 1 and not n.pg.locator('#cOk').is_disabled(), f'só à vista com envio liberado: {n.pg.locator("input[name=pg]").count()} {n.pg.locator("#cOk").is_disabled()}')
    n.fechar()
    etapa[0] = 'Sem restrição'
    sim = Sim()
    n = N(pw, sim)
    n.entrar(U1, S1); n.pg.locator('.card[data-id="110"] .add').click()
    n.abrir_checkout(); n.pg.check('input[name=mod][value=retirada]'); n.esperar_resumo()
    checar('pagamento é à vista' not in n.tc('#chkBox') and n.pg.locator('input[name=pg]').count() >= 2, 'cadastro sem restrição: lista completa, sem aviso')
    n.fechar()
    etapa[0] = 'CONDICAO_INVALIDA'
    sim = Sim(); sim.cenario['condicao_invalida_uma_vez'] = True
    n = N(pw, sim)
    n.entrar(U1, S1); n.pg.locator('.card[data-id="110"] .add').click()
    n.abrir_checkout(); n.pg.check('input[name=mod][value=retirada]'); n.pg.wait_for_timeout(2500)
    checar(sim.opcoes_n >= 2 and 'não está disponível para o seu cadastro' in n.tc('#chkBox'), f'CONDICAO_INVALIDA: {sim.opcoes_n} {n.tc("#chkBox")[:300]}')
    n.fechar()
    etapa[0] = 'SEM_CONDICAO'
    sim = Sim(); sim.cenario['sem_condicao'] = True
    n = N(pw, sim)
    n.entrar(U1, S1); n.pg.locator('.card[data-id="110"] .add').click()
    n.abrir_checkout(); n.pg.check('input[name=mod][value=retirada]'); n.esperar_resumo()
    checar('Não há forma de pagamento disponível para este cadastro' in n.tc('#cResumo') and n.pg.locator('#cOk').is_disabled(), 'SEM_CONDICAO_DE_PAGAMENTO')
    n.fechar()

if falhas:
    print('FALHOU:'); [print(' -', f) for f in falhas]; sys.exit(1)
print('Só à vista e condições: todos os testes passaram.')
