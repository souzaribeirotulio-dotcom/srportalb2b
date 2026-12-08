"""Painel → Produtos → 🖼 Fotos: colar a imagem (Ctrl+V e botão "Colar imagem") envia ao G360 como as fotos enviadas
por arquivo. Dados fictícios. Roda contra http://localhost:5173 (npm run build && npm run preview), com o simulador."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)

PNG = "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC"
sim = Sim()
def fotos_enviadas(): return [c for c in sim.chamadas if c[0] == 'POST' and isinstance(c[1], str) and c[1] == 'operadores/produtos/104/fotos']

with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    ctx = br.new_context(viewport={'width': 1280, 'height': 900}, permissions=['clipboard-read', 'clipboard-write'])
    pg = ctx.new_page(); erros = []; pg.on('pageerror', lambda e: erros.append(str(e))); pg.route('**/*', sim.rota)
    pg.goto(BASE + '/painel'); pg.wait_for_selector('#aForm')
    pg.fill('#aUsu', 'operador'); pg.fill('#aSen', 'senha1'); pg.click('#aOk'); pg.wait_for_selector('#vAdm [data-at="ini"].on')
    pg.click('[data-at="prod"]'); pg.fill('#aQ', 'P-104'); pg.press('#aQ', 'Enter'); pg.wait_for_selector('.arow[data-id="104"]')
    pg.click('.arow[data-id="104"] [data-ed]'); pg.wait_for_selector('#mod.open #fxColar')
    pg.wait_for_function("!document.getElementById('fxTh').textContent.includes('Carregando')")
    antes = len(fotos_enviadas())
    # Ctrl+V com uma imagem copiada
    pg.evaluate("""(b64) => { const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); const dt = new DataTransfer();
      dt.items.add(new File([bin], 'image.png', { type: 'image/png' }));
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }""", PNG)
    pg.wait_for_timeout(1500)
    checar(len(fotos_enviadas()) == antes + 1, f'Ctrl+V não enviou a foto ({len(fotos_enviadas()) - antes})')
    # Tem de avisar (e não enviar): colou o endereço da imagem, não a imagem.
    n = len(fotos_enviadas())
    pg.evaluate("""() => { const dt = new DataTransfer(); dt.setData('text/plain', 'https://exemplo.invalid/foto.jpg');
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }""")
    pg.wait_for_timeout(400)
    checar(len(fotos_enviadas()) == n and 'Copiar imagem' in (pg.text_content('#fxRes') or ''), f'colar link: {pg.text_content("#fxRes")}')
    # Botão "Colar imagem" lendo a área de transferência
    pg.evaluate("""async (b64) => { const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([bin], { type: 'image/png' }) })]); }""", PNG)
    pg.click('#fxColar'); pg.wait_for_timeout(1500)
    checar(len(fotos_enviadas()) == n + 1, f'botão Colar imagem não enviou ({len(fotos_enviadas()) - n})')
    # Janela fechada: colar não envia nada.
    pg.click('#mOk'); pg.wait_for_timeout(300); n = len(fotos_enviadas())
    pg.evaluate("""(b64) => { const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); const dt = new DataTransfer();
      dt.items.add(new File([bin], 'image.png', { type: 'image/png' }));
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }""", PNG)
    pg.wait_for_timeout(800)
    checar(len(fotos_enviadas()) == n, 'colou com a janela de fotos fechada')
    checar(not erros, f'erros na página: {erros[:2]}')
    br.close()

print('Colar foto no painel: todos os testes passaram.' if not falhas else 'FALHAS:\n- ' + '\n- '.join(falhas))
sys.exit(1 if falhas else 0)
