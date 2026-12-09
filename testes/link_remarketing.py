"""Link do WhatsApp do remarketing (?r=): avisa o clique e limpa a barra; código inválido não chama nada."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
falhas = []
def checar(c, m):
    if not c: falhas.append(m)
with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--no-sandbox'])
    for r, deve in (('44.cf6e1f61754098c2be71', True), ('44.naoehex<script>', False)):
        sim = Sim(); pg = br.new_page(); urls = []
        pg.on('request', lambda q: urls.append(q.url) if 'whatsapp-g360' in q.url else None)
        pg.route('**/*', sim.rota); pg.goto(BASE + '/?r=' + r); pg.wait_for_selector('#grid .card'); pg.wait_for_timeout(500)
        chamou = any(u.endswith('?c=' + r) for u in urls)
        checar(chamou == deve, f'{r}: chamou={chamou} {urls}')
        checar('r=' not in pg.url, f'{r}: código ficou na barra: {pg.url}')
        pg.close()
    br.close()
if falhas: print('FALHAS:'); [print(' -', f) for f in falhas]; sys.exit(1)
print('Link do remarketing: todos os testes passaram.')
