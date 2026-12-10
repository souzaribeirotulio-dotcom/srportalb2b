"""WhatsApp (remarketing): caixa de aceite no Quero ser cliente e aba WhatsApp no painel (modo simulação).
Roda contra http://localhost:5173 (npm run build && npm run preview), com o simulador (dados fictícios)."""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from simulador import Sim, BASE
CHROME = os.environ.get('CHROME') or None
falhas = []
def checar(c, m):
    if not c: falhas.append(m)

def preencher(pg, doc):
    pg.fill('#kCep', '38400000'); pg.wait_for_timeout(600)  # a busca do CEP preenche campos sozinha: espera antes dos demais
    for i, v in [('kDoc', doc), ('kRazao', 'Empresa Fictícia LTDA'), ('kResp', 'Pessoa Fictícia'), ('kWhats', '(34) 99999-0000'),
                 ('kEmail', 'compras@example.invalid'), ('kRua', 'Rua Exemplo'), ('kNum', '10'), ('kCidade', 'Cidade Exemplo'), ('kBairro', 'Centro')]:
        pg.fill('#' + i, v)
    pg.select_option('#kSeg', 'Escritório')
    if pg.locator('#kOrigem').is_visible(): pg.select_option('#kOrigem', 'Instagram')
    if pg.locator('#kSenha').count(): pg.fill('#kSenha', 'Fict12'); pg.fill('#kSenha2', 'Fict12')  # senha no próprio cadastro (26/11)
    if len(''.join(ch for ch in pg.input_value('#kCep') if ch.isdigit())) != 8: pg.fill('#kCep', '38400000')  # o CEP às vezes é limpo ao abrir o formulário

with sync_playwright() as pw:
    br = pw.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    for largura in (390, 1280):
        # 1) Cadastro: todo cadastro entra no remarketing
        erros = []
        sim = Sim()
        ctx = br.new_context(viewport={'width': largura, 'height': 900}); pg = ctx.new_page()
        pg.on('pageerror', lambda e: erros.append(str(e)))
        pg.route('**/*', sim.rota)
        for h in ('publica.cnpj.ws', 'open.cnpja.com', 'brasilapi.com.br', 'viacep.com.br'):
            pg.route(f'**/{h}/**', lambda r: r.fulfill(status=404, headers={'Access-Control-Allow-Origin': '*'}, body='{}'))
        pg.goto(BASE + '/'); pg.wait_for_selector('#grid .card')
        pg.click('#heroCadB'); pg.wait_for_selector('#mCad.open #kDoc')
        preencher(pg, '529.982.247-25'); pg.click('#kEnviar')
        for _ in range(80):  # com senha no cadastro (26/11) o cliente já entra logado; espera o pedido chegar ao "Supabase"
            if sim.cadastros: break
            if _ == 40 and pg.locator('#kEnviar').is_enabled(): pg.click('#kEnviar')  # clique perdido durante a validação
            pg.wait_for_timeout(250)
        if not sim.cadastros:
            print('DEBUG', pg.evaluate("[...document.querySelectorAll('#mCad .erro, #mCad [role=alert], #mCad .msg, #kMsg, .toast')].map(e=>e.id+':'+e.textContent.trim()).filter(t=>t.length>2)"), pg.locator('#kEnviar').is_enabled(), pg.locator('#mCad.open').count())
            pg.screenshot(path='/tmp/falha.png', full_page=True)
        checar(sim.cadastros and sim.cadastros[-1].get('aceita_whatsapp') is True, f'{largura}: não gravou o aceite: {[(c.get("documento"), c.get("aceita_whatsapp")) for c in sim.cadastros]}')
        checar(not erros, f'{largura}: erros: {erros}')
        ctx.close()

    # 2) Painel: aba WhatsApp em simulação, salvar, simular, erro de prazo, não mandar mais
    sim = Sim()
    sim.cadastros.append({'id': 'c1', 'documento': '11111111000111', 'razao_social': 'Empresa Fictícia LTDA', 'whats': '34999990000', 'email': 'compras@example.invalid', 'aceita_whatsapp': True, 'status': 'aprovado', 'codigo_g360': 77, 'criado_em': '2026-11-25T10:00:00Z'})
    for largura in (390, 1280):
        sim.wpp_testes = []
        ctx = br.new_context(viewport={'width': largura, 'height': 900}); pg = ctx.new_page(); erros = []
        pg.on('pageerror', lambda e: erros.append(str(e)))
        pg.route('**/*', sim.rota); pg.goto(BASE + '/painel'); pg.wait_for_selector('#aUsu')
        pg.fill('#aUsu', 'operador'); pg.fill('#aSen', 'senha1'); pg.click('#aOk'); pg.wait_for_selector('#vAdm [data-at="ini"].on', state='attached'); pg.wait_for_selector('#vAdm [data-at="wpp"]:not([hidden])', state='attached')
        pg.eval_on_selector('#vAdm [data-at="wpp"]', 'b => b.click()'); pg.wait_for_selector('#wppPanel .wpp-topo')
        t = pg.inner_text('#wppPanel')
        checar('Remarketing' in t and 'WhatsApp: 🧪 simulação' in t and '1 cliente cadastrado' in t, f'{largura}: topo da aba: {t[:200]}')
        checar(pg.is_disabled('#wpLig') and not pg.is_disabled('#wpLigEmail'), f'{largura}: chaves de ligar WhatsApp/e-mail erradas')
        # tem de dar erro: prazo fora do limite
        g = pg.locator('.wpp-g[data-g="cadastro_sem_senha"]')
        g.locator('[data-ativo]').check(); g.locator('[data-espera]').fill('999')
        pg.click('#wpSalvar'); pg.wait_for_selector('#wppPanel .okmsg.bad')
        checar('prazo vai de 1 a 168' in pg.inner_text('#wppPanel'), f'{largura}: erro do prazo não apareceu')
        g = pg.locator('.wpp-g[data-g="cadastro_sem_senha"]')
        g.locator('[data-ativo]').check(); g.locator('[data-espera]').fill('24'); pg.click('#wpSalvar')
        try: pg.wait_for_function("!document.querySelector('#wppPanel .okmsg.bad')", timeout=10000)
        except Exception: print('ERRO NA TELA:', pg.locator('#wppPanel .okmsg.bad').first.inner_text()); raise
        checar(sim.wpp_cfg['gatilhos']['cadastro_sem_senha']['ativo'] is True and sim.wpp_cfg['gatilhos']['cadastro_sem_senha']['espera'] == 24, f'{largura}: não salvou o gatilho')
        # tem de dar erro: gatilho ligado sem canal
        g = pg.locator('.wpp-g[data-g="cadastro_sem_senha"]')
        g.locator('[data-canal="whatsapp"]').uncheck(); g.locator('[data-canal="email"]').uncheck(); pg.click('#wpSalvar'); pg.wait_for_selector('#wppPanel .okmsg.bad')
        checar('escolha WhatsApp, e-mail' in pg.inner_text('#wppPanel'), f'{largura}: salvou gatilho sem canal')
        g = pg.locator('.wpp-g[data-g="cadastro_sem_senha"]')
        g.locator('[data-canal="whatsapp"]').check(); g.locator('[data-canal="email"]').check()
        checar(g.locator('[data-assunto]').is_visible(), f'{largura}: campos do e-mail não aparecem')
        pg.click('#wpSalvar'); pg.wait_for_function("!document.querySelector('#wppPanel .okmsg.bad')", timeout=10000)
        # Recusa do servidor: a marcação do gatilho continua na tela e o aviso aparece no próprio gatilho.
        sim.cenario['wpp_recusa_gatilho'] = 'Entrou e ainda não comprou: escolha o modelo aprovado do WhatsApp (teste).'
        g2 = pg.locator('.wpp-g[data-g="sem_primeira_compra"]'); g2.locator('[data-ativo]').check(); pg.click('#wpSalvar'); pg.wait_for_selector('#wppPanel .okmsg.bad')
        g2 = pg.locator('.wpp-g[data-g="sem_primeira_compra"]')
        checar(g2.locator('[data-ativo]').is_checked(), f'{largura}: marcação do gatilho sumiu depois da recusa')
        checar(g2.locator('.okmsg.bad').count() == 1 and 'Nada foi salvo' in g2.inner_text(), f'{largura}: aviso não apareceu no gatilho recusado')
        sim.cenario.pop('wpp_recusa_gatilho', None)
        g2.locator('[data-ativo]').uncheck(); pg.click('#wpSalvar'); pg.wait_for_function("!document.querySelector('#wppPanel .okmsg.bad')", timeout=10000)

        # Adicionar gatilho: entra desligado, com o texto padrão; edição feita antes continua na tela.
        pg.locator('.wpp-g[data-g="carrinho_abandonado"] [data-espera]').fill('5')
        pg.select_option('#wpNovoTipo', 'sem_comprar'); pg.click('#wpAdd')
        novo = pg.locator('.wpp-g[data-g="sem_comprar"]'); novo.wait_for()
        checar(not novo.locator('[data-ativo]').is_checked(), f'{largura}: gatilho novo entrou ligado')
        checar(pg.locator('.wpp-g[data-g="carrinho_abandonado"] [data-espera]').input_value() == '5', f'{largura}: adicionar apagou o que estava digitado')
        checar(pg.locator('.wpp-pend').count() == 1, f'{largura}: sem aviso de alteração pendente')
        checar('sem_comprar' not in sim.wpp_cfg['gatilhos'], f'{largura}: adicionou sem salvar')
        pg.select_option('#wpNovoTipo', 'sem_comprar'); pg.click('#wpAdd'); pg.locator('.wpp-g[data-g="sem_comprar_2"]').wait_for()
        # Caso que precisa falhar: prazo fora da faixa do tipo novo (7 a 180 dias).
        novo.locator('[data-espera]').fill('200'); novo.locator('[data-ativo]').check(); pg.click('#wpSalvar'); pg.wait_for_selector('#wppPanel .okmsg.bad')
        checar('1 a 180 dias' in pg.locator('.wpp-g[data-g="sem_comprar"]').inner_text(), f'{largura}: aceitou prazo fora da faixa no gatilho novo')
        checar('sem_comprar' not in sim.wpp_cfg['gatilhos'], f'{largura}: salvou gatilho com prazo errado')
        pg.locator('.wpp-g[data-g="sem_comprar"] [data-espera]').fill('45'); pg.locator('.wpp-g[data-g="sem_comprar_2"] [data-espera]').fill('200'); pg.click('#wpSalvar')
        pg.wait_for_function("document.querySelector('.wpp-g[data-g=\"sem_comprar_2\"] .okmsg.bad')", timeout=10000)
        checar(pg.locator('.wpp-g[data-g="sem_comprar"] .okmsg.bad').count() == 0, f'{largura}: erro caiu no gatilho errado (mesmo nome)')
        pg.locator('.wpp-g[data-g="sem_comprar_2"] [data-nome]').fill('Sumido há 90 dias')
        pg.locator('.wpp-g[data-g="sem_comprar_2"] [data-espera]').fill('90')
        pg.click('#wpSalvar'); pg.wait_for_function("!document.querySelector('#wppPanel .okmsg.bad')", timeout=10000)
        gs = sim.wpp_cfg['gatilhos']
        # Horas num gatilho que era em dias (10/12/2026): 36 horas "Entrou e ainda não comprou" vale; 900 horas não.
        g2 = pg.locator('.wpp-g[data-g="sem_primeira_compra"]')
        g2.locator('[data-unidade]').select_option('horas'); g2.locator('[data-espera]').fill('900'); pg.click('#wpSalvar'); pg.wait_for_selector('.wpp-g[data-g="sem_primeira_compra"] .okmsg.bad')
        checar('1 a 720 horas' in g2.inner_text(), f'{largura}: aceitou 900 horas')
        g2.locator('[data-espera]').fill('36'); pg.click('#wpSalvar'); pg.wait_for_function("!document.querySelector('#wppPanel .okmsg.bad')", timeout=10000)
        checar(sim.wpp_cfg['gatilhos']['sem_primeira_compra'].get('unidade') == 'horas' and sim.wpp_cfg['gatilhos']['sem_primeira_compra']['espera'] == 36, f'{largura}: horas não salvaram')
        checar(pg.locator('.wpp-g[data-g="sem_primeira_compra"] [data-unidade]').input_value() == 'horas', f'{largura}: unidade voltou para dias na tela')
        gs = sim.wpp_cfg['gatilhos']
        checar(gs['sem_comprar']['ativo'] is True and gs['sem_comprar']['espera'] == 45 and gs['sem_comprar_2']['tipo'] == 'sem_comprar' and gs['sem_comprar_2']['ativo'] is False, f'{largura}: gatilhos novos não salvaram certo')
        checar('Sumido há 90 dias' in pg.inner_text('#wppPanel'), f'{largura}: nome do gatilho não apareceu')
        # Remover: precisa de dois toques; um toque só não remove.
        pg.click('[data-remover="carrinho_abandonado"]')
        checar(pg.locator('.wpp-g[data-g="carrinho_abandonado"]').count() == 1, f'{largura}: removeu com um toque só')
        pg.click('[data-remover="carrinho_abandonado"]')
        checar(pg.locator('.wpp-g[data-g="carrinho_abandonado"]').count() == 0, f'{largura}: não removeu no segundo toque')
        checar('carrinho_abandonado' in sim.wpp_cfg['gatilhos'], f'{largura}: removeu sem salvar')
        pg.click('#wpSalvar'); pg.wait_for_function("!document.querySelector('#wppPanel .okmsg.bad')", timeout=10000)
        checar('carrinho_abandonado' not in sim.wpp_cfg['gatilhos'] and 'sem_comprar_2' in sim.wpp_cfg['gatilhos'], f'{largura}: remoção não salvou')
        pg.click('[data-remover="sem_comprar"]'); pg.click('[data-remover="sem_comprar"]'); pg.click('[data-remover="sem_comprar_2"]'); pg.click('[data-remover="sem_comprar_2"]')
        pg.select_option('#wpNovoTipo', 'carrinho_abandonado'); pg.click('#wpAdd'); pg.locator('.wpp-g[data-g="carrinho_abandonado"]').wait_for()
        pg.click('#wpSalvar'); pg.wait_for_function("!document.querySelector('#wppPanel .okmsg.bad')", timeout=10000)
        checar(sorted(sim.wpp_cfg['gatilhos']) == ['cadastro_sem_senha', 'carrinho_abandonado', 'sem_primeira_compra'], f'{largura}: não voltou aos três gatilhos')
        pg.click('#wpSim'); pg.wait_for_function("document.querySelector('#wpRes')?.textContent.includes('simulada')", timeout=15000)
        tp = pg.inner_text('#wppPanel')
        checar('Empresa Fictícia LTDA' in tp and 'final 0000' in tp and 'co***@example.invalid' in tp, f'{largura}: envios simulados (WhatsApp e e-mail) não apareceram')
        checar('compras@example.invalid' not in tp, f'{largura}: e-mail completo na tela')
        checar('34999990000' not in pg.inner_text('#wppPanel'), f'{largura}: telefone completo na tela')
        # não mandar mais: celular inválido dá erro; válido entra na lista
        pg.fill('#wpSaiTel', '123'); pg.click('#wpSaiOk'); pg.wait_for_selector('#wppPanel .okmsg.bad')
        checar('DDD ou o e-mail' in pg.inner_text('#wppPanel'), f'{largura}: contato inválido aceito')
        pg.fill('#wpSaiTel', 'sai@example.invalid'); pg.click('#wpSaiOk'); pg.wait_for_function("document.querySelector('#wppPanel').innerText.includes('sa***@example.invalid')", timeout=10000)
        pg.fill('#wpSaiTel', '(34) 98888-1234'); pg.click('#wpSaiOk'); pg.wait_for_function("document.querySelector('#wppPanel').innerText.includes('Final 1234')", timeout=10000)
        # envio manual: sem assunto dá erro; teste; contar; enviar com confirmação (2 toques); não repete na mesma campanha
        pg.fill('#wmTxt', 'Olá, {nome}! Ofertas da semana no portal: {portal}'); pg.click('#wmContar'); pg.wait_for_selector('#wmRes.bad')
        checar('assunto' in pg.inner_text('#wmRes'), f'{largura}: contou sem assunto')
        pg.fill('#wmAss', '{nome}, ofertas da semana'); pg.fill('#wmPara', 'teste@example.invalid'); pg.click('#wmTeste')
        try: pg.wait_for_function("document.querySelector('#wmRes')?.textContent.includes('Teste enviado')", timeout=10000)
        except Exception: print('WMRES:', repr(pg.inner_text('#wmRes')), 'ASS:', repr(pg.input_value('#wmAss')), 'PARA:', repr(pg.input_value('#wmPara'))); raise
        checar(sim.wpp_testes == ['teste@example.invalid'], f'{largura}: teste não saiu para o e-mail digitado')
        # "Enviar" sem contar antes: só conta e pede o segundo toque (não envia)
        antes0 = sum(1 for c in sim.chamadas if c[0] == 'WPP' and c[1] == 'manual_enviar')
        pg.click('#wmEnviar'); pg.wait_for_function("document.querySelector('#wmRes')?.textContent.includes('Toque de novo para enviar')", timeout=10000)
        checar(sum(1 for c in sim.chamadas if c[0] == 'WPP' and c[1] == 'manual_enviar') == antes0, f'{largura}: enviou sem confirmar a contagem')
        pg.click('#wmNova'); pg.fill('#wmAss', '{nome}, ofertas da semana'); pg.fill('#wmTxt', 'Olá, {nome}! Ofertas da semana no portal: {portal}')
        pg.click('#wmContar'); pg.wait_for_function("document.querySelector('#wmRes')?.textContent.includes('vai receber')", timeout=10000)
        checar('1 pessoa vai receber' in pg.inner_text('#wmRes'), f'{largura}: contagem: {pg.inner_text("#wmRes")}')
        antes = sum(1 for c in sim.chamadas if c[0] == 'WPP' and c[1] == 'manual_enviar')
        pg.click('#wmEnviar'); pg.wait_for_function("document.querySelector('#wmEnviar')?.textContent.includes('Toque de novo')", timeout=5000)
        checar(sum(1 for c in sim.chamadas if c[0] == 'WPP' and c[1] == 'manual_enviar') == antes, f'{largura}: enviou no primeiro toque')
        pg.click('#wmEnviar'); pg.wait_for_function("document.querySelector('#wmRes')?.textContent.includes('todos receberam')", timeout=15000)
        checar('Envio manual' in pg.inner_text('#wppPanel'), f'{largura}: envio manual não apareceu em Últimos envios')
        pg.click('#wmContar'); pg.wait_for_function("document.querySelector('#wmRes')?.textContent.includes('já receberam')", timeout=10000)
        n0 = sum(1 for c in sim.chamadas if c[0] == 'WPP' and c[1] == 'manual_enviar')
        pg.click('#wmEnviar'); pg.wait_for_timeout(1500); pg.click('#wmEnviar'); pg.wait_for_timeout(1500)
        checar(sum(1 for c in sim.chamadas if c[0] == 'WPP' and c[1] == 'manual_enviar') == n0, f'{largura}: dava para reenviar a mesma campanha')
        checar(pg.evaluate('document.documentElement.scrollWidth') <= largura, f'{largura}: rolagem horizontal')
        if largura == 390: pg.screenshot(path='/tmp/wpp390.png', full_page=True)
        checar(not erros, f'{largura}: erros: {erros}')
        ctx.close()

    # 3) Página "Não quero mais receber": link válido sai; link quebrado dá erro
    for largura in (390, 1280):
        sim = Sim()
        ctx = br.new_context(viewport={'width': largura, 'height': 900}); pg = ctx.new_page(); erros = []
        pg.on('pageerror', lambda e: erros.append(str(e))); pg.route('**/*', sim.rota)
        pg.goto(BASE + '/sair-emails#t=' + 'a' * 64 + '.' + 'b' * 32); pg.wait_for_selector('#g360Sair')
        checar('#t=' not in pg.url, f'{largura}: token ficou no endereço')
        checar(not any(c[1] == 'sair_email' for c in sim.chamadas if c[0] == 'WPP'), f'{largura}: saiu sem tocar no botão')
        pg.click('#g360Sair'); pg.wait_for_selector('#g360SairRes .g360-msg')
        checar('não vai mais receber' in pg.inner_text('#g360SairRes') and sim.wpp_saidas, f'{largura}: não saiu pelo link')
        ctx.close()
        sim = Sim()
        ctx = br.new_context(viewport={'width': largura, 'height': 900}); pg = ctx.new_page(); pg.route('**/*', sim.rota)
        pg.goto(BASE + '/sair-emails#t=quebrado'); pg.wait_for_selector('#g360Sair')
        pg.click('#g360Sair'); pg.wait_for_selector('#g360SairRes .g360-msg-corrigir')
        checar('não é válido' in pg.inner_text('#g360SairRes'), f'{largura}: link quebrado não deu erro')
        checar(not erros, f'{largura}: erros: {erros}')
        ctx.close()
    br.close()

if falhas:
    print('FALHAS:'); [print(' -', f) for f in falhas]; sys.exit(1)
print('WhatsApp: todos os testes passaram.')
