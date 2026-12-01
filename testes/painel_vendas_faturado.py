"""Painel de vendas: só pedidos com nota fiscal; os sem nota aparecem à parte. Dados fictícios."""
import sys, json; import os; sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
sim=Sim(); sim.perms_painel=['vendas','prod']; D={'dados':{'dias':30,'inicio':'2026-11-01T03:00:00Z','recorte':None,'valor':300,'pedidos':1,'ticket':300,'clientes':1,'clientes_entraram':2,'anterior':{'valor':0,'pedidos':0,'clientes':0},'cancelados':{'pedidos':1,'valor':100},'aguardando_nota':{'pedidos':2,'valor':600},'margem':None,'custo_visivel':False,'por_dia':[{'dia':'2026-11-30','valor':300,'pedidos':1}],'produtos':[],'clientes_lista':[],'ultimos':[]}}
with sync_playwright() as pw:
    br=pw.chromium.launch(args=['--no-sandbox']); pg=br.new_page(viewport={'width':1280,'height':900}); pg.route('**/*', sim.rota)
    pg.route('**/functions/v1/dashboard-g360', lambda r,*a: r.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin':'*'}, body=json.dumps(D)))
    pg.goto(BASE+'/painel?aba=vendas'); pg.wait_for_selector('#aUsu',state='visible'); pg.fill('#aUsu','operador'); pg.fill('#aSen','senha1'); pg.click('#aOk'); pg.wait_for_timeout(3000)
    if 'Faturado' not in pg.inner_text('body'): pg.evaluate("()=>document.querySelector('#vAdm [data-at=\"vendas\"]')?.click()"); pg.wait_for_timeout(2500)
    t=pg.inner_text('body')
    ok = 'Faturado' in t and 'nota fiscal emitida' in t and '2 pedidos do período' in t and 'aguardam a nota' in t
    print('OK' if ok else 'FALHOU', [l for l in t.split('\n') if 'nota' in l.lower()][:4])
