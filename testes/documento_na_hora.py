"""CPF/CNPJ com dígito errado (12/12/2026): o aviso aparece ao terminar de digitar e o resto do formulário trava.
Corrigiu o número, destrava. Números fictícios."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
CHROME = os.environ.get('CHROME') or None
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
oculto = lambda pg, sel: pg.evaluate(f"(() => {{ const e = document.querySelector('{sel}'); return !e || e.classList.contains('kja-oculto') || e.offsetParent === null; }})()")

with sync_playwright() as pw:
    br = pw.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    sim = Sim(); ctx = br.new_context(viewport={'width': 390, 'height': 850}); pg = ctx.new_page(); erros = []
    pg.on('pageerror', lambda e: erros.append(str(e))); pg.route('**/*', sim.rota)
    pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
    pg.click('#heroCadB'); pg.wait_for_selector('#mCad.open #kDoc')
    # Tem que falhar: CNPJ com os 2 últimos errados.
    pg.fill('#kDoc', ''); pg.type('#kDoc', '11222333000155'); pg.wait_for_timeout(600)
    checar('não existe' in pg.inner_text('#kDocErr'), f'CNPJ errado sem aviso: {pg.inner_text("#kDocErr")!r}')
    checar(pg.get_attribute('#kDoc', 'aria-invalid') == 'true', 'campo não ficou marcado')
    checar(pg.is_disabled('#kEnviar'), 'botão Enviar continuou liberado')
    checar(oculto(pg, '#kEmpresa') and oculto(pg, '#kResumo'), 'o resto do formulário continuou aberto')
    # CPF errado também.
    pg.fill('#kDoc', ''); pg.type('#kDoc', '52998224724'); pg.wait_for_timeout(600)
    checar('CPF não existe' in pg.inner_text('#kDocErr'), f'CPF errado sem aviso: {pg.inner_text("#kDocErr")!r}')
    # Corrigiu: destrava.
    pg.fill('#kDoc', ''); pg.type('#kDoc', '11222333000181'); pg.wait_for_timeout(1500)
    checar(pg.inner_text('#kDocErr').strip() == '', f'aviso ficou depois de corrigir: {pg.inner_text("#kDocErr")!r}')
    checar(not pg.is_disabled('#kEnviar'), 'botão Enviar não destravou depois de corrigir')
    checar(not oculto(pg, '#kEnviar'), 'formulário não voltou depois de corrigir')
    checar(not erros, f'erros na página: {erros[:2]}')
    br.close()
print('\n'.join(falhas) if falhas else 'ok'); sys.exit(1 if falhas else 0)
