/* Painel: aba Remarketing (WhatsApp e e-mail).
   Liga e desliga cada gatilho, escolhe os canais, ajusta prazo e textos, roda agora (simulação ou envio)
   e mostra os últimos envios. Cada canal só envia de verdade quando está pronto e ligado:
   WhatsApp pela Zaper (chave da conexão no segredo WHATSAPP_CHAVE, modelos aprovados pela Meta); e-mail com o Resend (o mesmo dos e-mails de senha).
   Fora disso, o canal fica em simulação: o painel mostra quem receberia, mas nada sai. */
import { chamarWhatsapp } from '../api/whatsapp.js';
import { esc, toast } from './comum.js';

const ROT = { cadastro_sem_senha: 'Cadastrou e não criou a senha', sem_primeira_compra: 'Entrou e ainda não comprou', carrinho_abandonado: 'Deixou itens no carrinho', manual: 'Envio manual' };
const MODO = { simulado: 'Simulação', enviado: 'Enviado', erro: 'Erro' };
const ICONE = { whatsapp: '💬', email: '✉️' };
const quando = (iso) => { try { return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (a, b) => (b > 0 ? `${Math.round((a / b) * 1000) / 10}`.replace('.', ',') + '%' : '—');
const contatoDe = (x) => (x.canal === 'email' ? (x.email_mascara || 'e-mail') : `final ${x.telefone_final || '----'}`);

const novaCampanha = () => (crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`).toLowerCase();
let rascunho = null;

export async function desenharWhatsappPainel(alvo, { token, aoEncerrar }) {
  let cfg = null; let envios = null; let saidas = null; let erro = ''; let ultimaRodada = null; let erroGatilho = '';
  let removendo = ''; // gatilho esperando o segundo toque em "Remover"
  let pendente = false; // adicionou ou removeu e ainda não salvou
  let res = null; let resDias = 30; let resErro = '';
  let modelos = null; let modelosErro = ''; // modelos do WhatsApp aprovados pela Meta (Zaper)
  // Envio manual: o rascunho fica no módulo, para não se perder quando a aba é desenhada de novo.
  if (!rascunho) rascunho = { canal: 'email', publico: 'todos', cidade: '', assunto: '', texto: '', modelo: '', para: '', id: novaCampanha(), total: null, msg: '', msgErro: false, confirmando: false };
  const manual = rascunho;
  const chamar = async (acao, dados) => {
    try { return await chamarWhatsapp(token, acao, dados); } catch (e) { if (e.status === 401) aoEncerrar?.(e.message); throw e; }
  };
  const carregar = async () => {
    try {
      const [c, e, s] = await Promise.all([chamar('config_ler'), chamar('envios_listar'), chamar('saidas_listar')]);
      cfg = c.dados; envios = e.dados; saidas = s.dados; erro = '';
    } catch (e) { erro = e.message; }
    pintar();
    carregarResultados();
    carregarModelos();
  };
  const carregarModelos = async () => {
    if (!cfg?.provedor_pronto) return;
    try { modelos = (await chamar('modelos_listar')).dados?.modelos || []; modelosErro = ''; } catch (e) { modelos = []; modelosErro = e.message; }
    // Só a lista de sugestões e as dicas: redesenhar tudo apagaria o que está sendo digitado.
    const dl = alvo.querySelector('#wpModelos'); if (dl) dl.innerHTML = opcoesModelos();
    alvo.querySelectorAll('[data-dica-modelo]').forEach((el) => { el.innerHTML = dicaModelo(el.dataset.dicaModelo === 'manual' ? manual.modelo : el.closest('[data-g]')?.querySelector('[data-modelo]')?.value || ''); });
  };
  const opcoesModelos = () => (modelos || []).map((m) => `<option value="${esc(m.name)}">${esc(m.body.slice(0, 80))}</option>`).join('');
  /** Texto do modelo escolhido, com o que o portal põe em cada variável. */
  const dicaModelo = (nome) => {
    if (!cfg?.provedor_pronto) return '';
    if (modelosErro) return `<span class="okmsg bad">${esc(modelosErro)}</span>`;
    if (!modelos) return 'Carregando os modelos aprovados…';
    if (!nome) return modelos.length ? `${modelos.length} modelo${modelos.length === 1 ? '' : 's'} aprovado${modelos.length === 1 ? '' : 's'}: toque no campo para escolher. No modelo, [nome] (ou {{1}}) vira o primeiro nome, [empresa] (ou {{2}}) a empresa e [link] (ou {{3}}) o link do portal.` : 'Nenhum modelo aprovado na Zaper ainda. Crie e aprove o modelo na Zaper (Templates) e volte aqui.';
    const m = modelos.find((x) => x.name === nome);
    if (!m) return `<span class="okmsg bad">O modelo "${esc(nome)}" não está aprovado na Zaper.</span>`;
    const papel = { 1: 'nome', 2: 'empresa', 3: 'link', nome: 'nome', primeiro_nome: 'nome', cliente: 'nome', contato: 'nome', empresa: 'empresa', razao_social: 'empresa', fantasia: 'empresa', loja: 'empresa', link: 'link', portal: 'link', url: 'link', site: 'link' };
    const rot = { nome: '[primeiro nome do cliente]', empresa: '[empresa do cliente]', link: '[link do portal]' };
    let ruim = !!m.header_params;
    const txt = m.body.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}|\[([A-Za-z_]+)\]/g, (t, a, b) => { const p = papel[String(a ?? b).toLowerCase()]; if (!p) { ruim = true; return t; } return rot[p]; });
    return `<b>Vai assim:</b> ${esc(txt)}${ruim ? ' <span class="okmsg bad">Este modelo tem variáveis que o portal não preenche (use nome, empresa ou link).</span>' : ''}`;
  };
  const carregarResultados = async () => {
    try { res = (await chamar('resultados', { dias: resDias })).dados; resErro = ''; } catch (e) { resErro = e.message; }
    // Só o quadro: redesenhar a tela toda apagaria o que a pessoa está digitando.
    const box = alvo.querySelector('#wpResBox'); if (box) box.innerHTML = quadroResultados();
  };
  /** Quadro Resultados: por gatilho (somando os canais), do envio até o pedido com nota. */
  const quadroResultados = () => {
    if (resErro) return `<div class="okmsg bad">${esc(resErro)}</div>`;
    if (!res) return '<div class="hint">Carregando os resultados…</div>';
    if (!res.grupos.length) return '<div class="hint">Nenhuma mensagem enviada de verdade neste período. Os resultados aparecem aqui depois dos primeiros envios.</div>';
    const porG = new Map();
    for (const g of res.grupos) {
      const t = porG.get(g.gatilho) || { gatilho: g.gatilho, enviados: 0, entregues: 0, abertos: 0, cliques: 0, devolvidos: 0, spam: 0, pedidos: 0, faturamento: 0, aguardando_nota: 0, email: 0 };
      for (const k of ['enviados', 'entregues', 'abertos', 'cliques', 'devolvidos', 'spam', 'pedidos', 'faturamento', 'aguardando_nota']) t[k] += Number(g[k] || 0);
      if (g.canal === 'email') t.email += Number(g.enviados || 0);
      porG.set(g.gatilho, t);
    }
    const linhas = [...porG.values()];
    const tot = linhas.reduce((a, t) => { for (const k of Object.keys(t)) if (typeof t[k] === 'number') a[k] = (a[k] || 0) + t[k]; return a; }, { gatilho: 'total' });
    const linha = (t, forte) => `<tr${forte ? ' class="wpp-tot"' : ''}><td>${esc(forte ? 'Total' : rotulo(t.gatilho))}</td><td>${t.enviados}</td><td>${t.email ? pct(t.abertos, t.email) : '—'}</td><td>${pct(t.cliques, t.enviados)}</td><td><b>${t.pedidos}</b>${t.aguardando_nota ? ` <small class="hint">+${t.aguardando_nota} sem nota</small>` : ''}</td><td><b>${brl(t.faturamento)}</b></td><td>${t.devolvidos + t.spam ? `${t.devolvidos} / ${t.spam}` : '—'}</td></tr>`;
    return `<div class="wpp-res"><table class="wpp-tab"><thead><tr><th>Gatilho</th><th>Enviadas</th><th>Abertura</th><th>Clique</th><th>Pedidos</th><th>Faturamento</th><th>Devolvido / spam</th></tr></thead>
      <tbody>${linhas.map((t) => linha(t, false)).join('')}${linhas.length > 1 ? linha(tot, true) : ''}</tbody></table></div>
      <small class="hint" style="display:block;margin-top:6px">Pedido conta quando o cliente compra pelo portal em até 7 dias depois da mensagem (vale a mensagem mais recente), só com nota fiscal emitida e sem cancelado. Abertura só nos e-mails; alguns programas de e-mail bloqueiam a imagem que conta a abertura, então o número real costuma ser maior.${res.nota_conferida ? '' : ' <b>Não foi possível conferir as notas agora:</b> os pedidos podem incluir algum sem nota.'}${res.saidas ? ` ${res.saidas} pessoa${res.saidas === 1 ? '' : 's'} saiu${res.saidas === 1 ? '' : 'ram'} da lista no período.` : ''}${res.webhook_resend ? '' : ' Entregue, devolvido e spam aparecem quando o aviso do Resend (webhook) estiver ligado.'}</small>`;
  };

  const situacao = (pronto, ligado, nome, falta) => (!pronto ? `<li><b>${nome}:</b> 🧪 simulação — ${falta}</li>`
    : ligado ? `<li><b>${nome}:</b> 🟢 enviando de verdade</li>` : `<li><b>${nome}:</b> 🧪 simulação — pronto, falta ligar abaixo</li>`);

  const rotulo = (k) => cfg?.definicoes?.[k]?.rotulo || ROT[k] || cfg?.tipos?.[String(k).replace(/_\d+$/, '')]?.rotulo || k;
  const cartaoGatilho = (k) => {
    const g = cfg.gatilhos[k]; const d = cfg.definicoes[k]; const cx = g.canais || {};
    const tipo = d.tipo || g.tipo || k; const base = cfg.tipos?.[tipo]?.rotulo || d.rotulo;
    return `<div class="wpp-g${g.ativo ? ' on' : ''}" data-g="${esc(k)}" data-tipo="${esc(tipo)}">
      <div class="row" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <label class="wpp-liga"><input type="checkbox" data-ativo ${g.ativo ? 'checked' : ''}> <b>${esc(d.rotulo)}</b></label>
        <button class="tool${removendo === k ? ' perigo' : ''}" type="button" data-remover="${esc(k)}">${removendo === k ? 'Toque de novo para remover' : '🗑️ Remover'}</button>
      </div>
      ${d.descricao ? `<small class="hint" style="display:block;margin:2px 0 6px">${esc(d.descricao)}</small>` : ''}
      ${erroGatilho === k && erro ? `<div class="okmsg bad" style="margin:6px 0">${esc(erro)}</div>` : ''}
      <div class="row wpp-canais" style="gap:14px;flex-wrap:wrap">
        <label class="wpp-liga"><input type="checkbox" data-canal="whatsapp" ${cx.whatsapp ? 'checked' : ''}> 💬 WhatsApp</label>
        <label class="wpp-liga"><input type="checkbox" data-canal="email" ${cx.email ? 'checked' : ''}> ✉️ E-mail</label>
      </div>
      <div class="fgrid">
        <div><label>Nome no painel (opcional)</label><input class="inp" data-nome maxlength="60" value="${esc(g.nome || '')}" placeholder="${esc(base)}"></div>
        <div><label>${tipo === 'recompra' ? 'Folga depois do intervalo médio' : tipo === 'sem_comprar' ? 'Sem comprar há' : 'Mandar depois de'}</label><div class="row" style="gap:6px;align-items:center"><input class="inp" data-espera type="number" min="0" step="1" inputmode="numeric" value="${Number(g.espera)}" style="max-width:90px"> <select class="inp" data-unidade style="max-width:110px" aria-label="Horas ou dias"><option value="horas" ${(g.unidade || d.unidade) === 'horas' ? 'selected' : ''}>horas</option><option value="dias" ${(g.unidade || d.unidade) === 'dias' ? 'selected' : ''}>dias</option></select></div>${d.min_h != null ? `<small class="hint" style="display:block;margin-top:3px">De ${d.min_h} hora${d.min_h === 1 ? '' : 's'} até ${d.max_h % 24 === 0 ? `${d.max_h / 24} dias` : `${d.max_h} horas`}.</small>` : ''}</div>
      </div>
      <div class="wpp-bloco" data-bloco="whatsapp" ${cx.whatsapp ? '' : 'hidden'}>
        <div class="fgrid">
          <div><label>Nome do modelo aprovado na Meta</label><input class="inp" data-modelo list="wpModelos" maxlength="80" value="${esc(g.modelo || '')}" placeholder="ex.: acesso_pronto" spellcheck="false" autocapitalize="off"><small class="hint" data-dica-modelo="g" style="display:block;margin-top:4px">${dicaModelo(g.modelo || '')}</small></div>
          <div class="full"><label>Mensagem do WhatsApp</label><textarea class="inp" data-texto rows="3" maxlength="700">${esc(g.texto)}</textarea></div>
        </div>
      </div>
      <div class="wpp-bloco" data-bloco="email" ${cx.email ? '' : 'hidden'}>
        <div class="fgrid">
          <div class="full"><label>Assunto do e-mail</label><input class="inp" data-assunto maxlength="120" value="${esc(g.assunto || '')}"></div>
          <div class="full"><label>Texto do e-mail</label><textarea class="inp" data-email-texto rows="5" maxlength="2000">${esc(g.email_texto || '')}</textarea>
            <small class="hint" style="display:block;margin-top:4px">O e-mail sai com o visual do portal, o botão "Entrar no portal" e o link "Não quero mais receber". Deixe uma linha em branco entre os parágrafos.</small></div>
        </div>
      </div>
      <small class="hint" style="display:block;margin-top:6px">Use {nome} (primeiro nome do responsável), {empresa} e {portal} (endereço do portal).${tipo === 'carrinho_abandonado' ? ' {itens} põe a lista dos produtos do carrinho (no e-mail, com foto).' : ''}</small>
    </div>`;
  };

  function pintar() {
    if (!cfg) { alvo.innerHTML = `<div class="hint">${erro ? `<span class="okmsg bad">${esc(erro)}</span>` : 'Carregando…'}</div>`; return; }
    const realW = cfg.provedor_pronto && cfg.envio_ligado; const realE = cfg.email_pronto && cfg.email_ligado;
    alvo.innerHTML = `
      <div class="wpp-topo ${realW || realE ? 'real' : 'sim'}">
        <b>📣 Remarketing</b>
        <ul class="wpp-sit">
          ${situacao(cfg.provedor_pronto, cfg.envio_ligado, 'WhatsApp', 'falta a chave da Zaper (segredo WHATSAPP_CHAVE)')}
          ${situacao(cfg.email_pronto, cfg.email_ligado, 'E-mail', 'o Resend não está configurado nos segredos')}
        </ul>
        <small>${cfg.com_aceite} cliente${cfg.com_aceite === 1 ? '' : 's'} cadastrado${cfg.com_aceite === 1 ? '' : 's'} pelo portal entra${cfg.com_aceite === 1 ? '' : 'm'} no remarketing.${cfg.email_pronto ? ` E-mails saem como ${esc(cfg.remetente || '')}.` : ''}</small>
      </div>
      ${erro ? `<div class="okmsg bad">${esc(erro)}</div>` : ''}
      <div class="row" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 0 8px">
        <h3 class="wpp-h" style="margin:0">📈 Resultados</h3>
        <select class="inp" id="wpResDias" style="max-width:170px" aria-label="Período dos resultados">${[7, 30, 90].map((d) => `<option value="${d}"${d === resDias ? ' selected' : ''}>Últimos ${d} dias</option>`).join('')}</select>
      </div>
      <div id="wpResBox">${quadroResultados()}</div>
      <h3 class="wpp-h">⚙️ Envios automáticos</h3>
      <div class="wpp-gs">${Object.keys(cfg.definicoes).map(cartaoGatilho).join('') || '<div class="hint">Nenhum gatilho. Adicione um abaixo.</div>'}</div>
      ${cfg.tipos ? `<div class="row" style="gap:6px;flex-wrap:wrap;align-items:flex-end;margin-top:10px">
        <div style="flex:1 1 220px"><label for="wpNovoTipo">Adicionar gatilho</label><select class="inp" id="wpNovoTipo">${Object.entries(cfg.tipos).map(([t, v]) => `<option value="${esc(t)}">${esc(v.rotulo)}</option>`).join('')}</select></div>
        <button class="tool" id="wpAdd" type="button" ${Object.keys(cfg.gatilhos).length >= (cfg.max_gatilhos || 12) ? 'disabled' : ''}>+ Adicionar</button>
      </div>
      <small class="hint" style="display:block;margin-top:4px">O gatilho novo entra desligado. Revise os textos, ligue e toque em Salvar.</small>` : ''}
      ${pendente ? '<div class="wpp-pend" style="margin-top:8px;padding:8px 10px;border-radius:8px;background:#fff6db;color:#7a5a00;font-size:13px">Você adicionou ou removeu gatilhos. Toque em Salvar para valer.</div>' : ''}
      <div class="fgrid" style="margin-top:12px">
        <div><label for="wpInt">Intervalo mínimo entre mensagens para a mesma pessoa (em cada canal)</label><div class="row" style="gap:6px;align-items:center"><input class="inp" id="wpInt" type="number" min="1" max="30" value="${Number(cfg.intervalo_dias)}" style="max-width:90px"> <span class="hint" style="margin:0">dias</span></div></div>
        <div style="display:grid;gap:2px;align-content:end">
          <label class="wpp-liga"><input type="checkbox" id="wpLigEmail" ${cfg.email_ligado ? 'checked' : ''} ${cfg.email_pronto ? '' : 'disabled'}> <b>✉️ E-mail ligado</b></label>
          <label class="wpp-liga"><input type="checkbox" id="wpLig" ${cfg.envio_ligado ? 'checked' : ''} ${cfg.provedor_pronto ? '' : 'disabled'}> <b>💬 WhatsApp ligado</b> ${cfg.provedor_pronto ? '' : '<small class="hint">(depende da chave da Zaper)</small>'}</label>
        </div>
      </div>
      ${erro ? `<div class="okmsg bad" id="wpErroSalvar" style="margin-top:12px">${esc(erro)}</div>` : ''}
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:12px">
        <button class="btn pri" id="wpSalvar" type="button">Salvar</button>
        <button class="tool" id="wpSim" type="button">🧪 Simular agora</button>
        ${realW || realE ? '<button class="tool" id="wpReal" type="button">📤 Enviar agora</button>' : ''}
      </div>
      <div id="wpRes" class="okmsg" aria-live="polite">${ultimaRodada ? esc(ultimaRodada) : ''}</div>
      ${cfg.atualizado_em ? `<small class="hint">Última alteração: ${esc(quando(cfg.atualizado_em))}${cfg.atualizado_por ? ` por ${esc(cfg.atualizado_por)}` : ''}</small>` : ''}

      <h3 class="wpp-h">✍️ Envio manual</h3>
      <div class="wpp-g on" id="wmBox">
        <div class="fgrid">
          <div><label for="wmCanal">Canal</label><select class="inp" id="wmCanal"><option value="email"${manual.canal === 'email' ? ' selected' : ''}>✉️ E-mail</option><option value="whatsapp"${manual.canal === 'whatsapp' ? ' selected' : ''}>💬 WhatsApp</option></select></div>
          <div><label for="wmPub">Quem recebe</label><select class="inp" id="wmPub">
            <option value="todos"${manual.publico === 'todos' ? ' selected' : ''}>Todos os cadastrados pelo portal</option>
            <option value="aprovados"${manual.publico === 'aprovados' ? ' selected' : ''}>Só os aprovados (já são clientes)</option>
            <option value="pendentes"${manual.publico === 'pendentes' ? ' selected' : ''}>Só os pendentes (ainda não aprovados)</option></select></div>
          <div><label for="wmCid">Cidade (opcional)</label><input class="inp" id="wmCid" maxlength="60" value="${esc(manual.cidade)}" placeholder="Ex.: Uberlândia"></div>
          <div class="full" ${manual.canal === 'email' ? '' : 'hidden'}><label for="wmAss">Assunto</label><input class="inp" id="wmAss" maxlength="120" value="${esc(manual.assunto)}" placeholder="Ex.: {nome}, ofertas da semana na Souza Ribeiro"></div>
          <div ${manual.canal === 'whatsapp' ? '' : 'hidden'}><label for="wmMod">Nome do modelo aprovado na Meta</label><input class="inp" id="wmMod" list="wpModelos" maxlength="80" value="${esc(manual.modelo)}" spellcheck="false" autocapitalize="off" placeholder="Obrigatório para mandar a várias pessoas"><small class="hint" data-dica-modelo="manual" style="display:block;margin-top:4px">${dicaModelo(manual.modelo)}</small></div>
          <div class="full"><label for="wmTxt">Mensagem</label><textarea class="inp" id="wmTxt" rows="5" maxlength="2000" placeholder="Use {nome}, {empresa} e {portal}.">${esc(manual.texto)}</textarea></div>
        </div>
        <div class="row" style="gap:6px;flex-wrap:wrap;align-items:flex-end;margin-top:10px">
          <div style="flex:1 1 200px"><label for="wmPara">Mandar um teste para</label><input class="inp" id="wmPara" maxlength="160" value="${esc(manual.para)}" placeholder="${manual.canal === 'email' ? 'seu@email.com' : '(34) 99999-0000'}" autocapitalize="off" spellcheck="false"></div>
          <button class="tool" id="wmTeste" type="button">Mandar teste</button>
        </div>
        <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:10px">
          <button class="tool" id="wmContar" type="button">Ver quantos recebem</button>
          <button class="btn ${manual.confirmando ? 'perigo' : 'pri'}" id="wmEnviar" type="button">${!manual.total ? 'Enviar para todos' : manual.confirmando ? `Toque de novo para enviar a ${Math.min(manual.total, 100)}` : `Enviar para ${Math.min(manual.total, 100)}${manual.total > 100 ? ` (de ${manual.total})` : ''}`}</button>
          <button class="tool" id="wmNova" type="button">Nova mensagem</button>
        </div>
        <div id="wmRes" class="okmsg${manual.msgErro ? ' bad' : ''}" aria-live="polite">${esc(manual.msg)}</div>
        <small class="hint" style="display:block">Quem saiu da lista não recebe. O envio vai em lotes de até 100; se sobrar gente, toque de novo para mandar o próximo lote, sem repetir quem já recebeu.</small>
      </div>

      <h3 class="wpp-h">Últimos envios</h3>
      ${envios?.length ? `<div class="wpp-lista">${envios.map((e) => `<div class="wpp-l"><span><b>${ICONE[e.canal] || ''} ${esc(e.empresa || 'Cliente')}</b><small>${esc(rotulo(e.gatilho))} · ${esc(contatoDe(e))} · ${esc(quando(e.criado_em))}</small></span><span class="wpp-m ${esc(e.modo)}" title="${esc(e.detalhe || '')}">${esc(MODO[e.modo] || e.modo)}</span></div>`).join('')}</div>`
        : '<div class="hint">Nenhum envio ainda. Ligue um gatilho, salve e toque em "Simular agora".</div>'}

      <h3 class="wpp-h">Não mandar mais para</h3>
      <div class="row" style="gap:6px;flex-wrap:wrap;align-items:flex-end">
        <div style="flex:1 1 200px"><label for="wpSaiTel">Celular com DDD ou e-mail</label><input class="inp" id="wpSaiTel" maxlength="160" placeholder="(34) 99999-0000 ou nome@empresa.com" autocapitalize="off" spellcheck="false"></div>
        <button class="tool" id="wpSaiOk" type="button">Não mandar mais</button>
      </div>
      <small class="hint" style="display:block;margin-top:4px">Use quando o cliente pedir para sair. Pelo e-mail, ele mesmo sai tocando em "Não quero mais receber".</small>
      ${saidas?.length ? `<div class="wpp-lista" style="margin-top:8px">${saidas.map((s) => `<div class="wpp-l"><span>${ICONE[s.canal] || ''} ${esc(s.canal === 'email' ? (s.email_mascara || 'E-mail (pelo link)') : `Final ${s.telefone_final || '----'}`)}<small>${esc(s.motivo || '')} · ${esc(quando(s.criado_em))}</small></span></div>`).join('')}</div>` : ''}`;

    alvo.querySelector('#wpResDias').onchange = (ev) => { resDias = Number(ev.currentTarget.value); res = null; alvo.querySelector('#wpResBox').innerHTML = quadroResultados(); carregarResultados(); };
    alvo.querySelectorAll('[data-ativo]').forEach((c) => c.addEventListener('change', () => c.closest('.wpp-g').classList.toggle('on', c.checked)));
    alvo.querySelectorAll('[data-canal]').forEach((c) => c.addEventListener('change', () => { c.closest('.wpp-g').querySelector(`[data-bloco="${c.dataset.canal}"]`).hidden = !c.checked; }));
    const lerForm = () => {
      const gatilhos = {};
      alvo.querySelectorAll('.wpp-g[data-g]').forEach((el) => {
        gatilhos[el.dataset.g] = {
          tipo: el.dataset.tipo, nome: el.querySelector('[data-nome]')?.value.trim() || '',
          ativo: el.querySelector('[data-ativo]').checked, espera: Number(el.querySelector('[data-espera]').value), unidade: el.querySelector('[data-unidade]')?.value || undefined,
          canais: { whatsapp: el.querySelector('[data-canal="whatsapp"]').checked, email: el.querySelector('[data-canal="email"]').checked },
          modelo: el.querySelector('[data-modelo]').value.trim(), texto: el.querySelector('[data-texto]').value.trim(),
          assunto: el.querySelector('[data-assunto]').value.trim(), email_texto: el.querySelector('[data-email-texto]').value.trim(),
        };
      });
      return { gatilhos, intervalo_dias: Number(alvo.querySelector('#wpInt').value), envio_ligado: alvo.querySelector('#wpLig').checked, email_ligado: alvo.querySelector('#wpLigEmail').checked };
    };
    // Recusa ao salvar (09/12/2026): o que foi marcado na tela continua marcado, e o aviso aparece no próprio gatilho
    // e ao lado do Salvar (antes a tela voltava ao que estava salvo e a marcação "sumia").
    const manterNaTela = (f) => {
      const definicoes = {};
      for (const [k, g] of Object.entries(f.gatilhos)) { const t = cfg.tipos?.[g.tipo] || cfg.definicoes[k] || {}; definicoes[k] = { ...(cfg.definicoes[k] || {}), tipo: g.tipo, rotulo: g.nome || t.rotulo || 'Gatilho', descricao: t.descricao, unidade: t.unidade, min: t.min, max: t.max, min_h: t.min_h, max_h: t.max_h }; }
      cfg = { ...cfg, intervalo_dias: f.intervalo_dias, envio_ligado: f.envio_ligado, email_ligado: f.email_ligado, gatilhos: f.gatilhos, definicoes };
    };
    alvo.querySelector('#wpAdd')?.addEventListener('click', () => {
      const f = lerForm(); const tipo = alvo.querySelector('#wpNovoTipo').value; const t = cfg.tipos[tipo]; if (!t) return;
      let id = tipo; for (let n = 2; f.gatilhos[id]; n++) id = `${tipo}_${n}`;
      f.gatilhos[id] = { ...JSON.parse(JSON.stringify(t.padrao)), tipo, nome: '', ativo: false };
      manterNaTela(f); removendo = ''; pendente = true; erro = ''; erroGatilho = ''; pintar();
      alvo.querySelector(`.wpp-g[data-g="${id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
    alvo.querySelectorAll('[data-remover]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.remover; const f = lerForm();
      if (removendo !== k) { removendo = k; manterNaTela(f); pintar(); return; }
      delete f.gatilhos[k]; removendo = ''; pendente = true; if (erroGatilho === k) { erro = ''; erroGatilho = ''; }
      manterNaTela(f); pintar();
    }));
    const irParaErro = () => { const el = alvo.querySelector(erroGatilho ? `.wpp-g[data-g="${erroGatilho}"]` : '#wpErroSalvar'); el?.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
    alvo.querySelector('#wpSalvar').onclick = async (ev) => {
      const f = lerForm();
      const semModelo = f.envio_ligado && Object.entries(f.gatilhos).find(([, g]) => g.ativo && g.canais.whatsapp && !g.modelo);
      if (semModelo) {
        manterNaTela(f); erroGatilho = semModelo[0];
        erro = `${cfg.definicoes[semModelo[0]]?.rotulo || 'Gatilho'}: escolha o modelo aprovado do WhatsApp ou desmarque o WhatsApp neste gatilho para mandar só o e-mail. Nada foi salvo ainda.`;
        pintar(); irParaErro(); return;
      }
      const b = ev.currentTarget; b.disabled = true; b.textContent = 'Salvando…';
      try { cfg = { ...cfg, ...(await chamar('config_salvar', f)).dados }; erro = ''; erroGatilho = ''; pendente = false; removendo = ''; toast('Remarketing salvo ✓'); }
      catch (e) {
        manterNaTela(f); erro = `${e.message} Nada foi salvo ainda.`;
        const g = e.corpo?.gatilho;
        erroGatilho = (g && cfg.gatilhos[g] ? g : Object.entries(cfg.definicoes || {}).find(([, d]) => d?.rotulo && e.message.startsWith(d.rotulo))?.[0]) || '';
      }
      pintar(); if (erro) irParaErro();
    };
    const rodar = async (simular, b) => {
      b.disabled = true; const antes = b.textContent; b.textContent = simular ? 'Simulando…' : 'Enviando…';
      try {
        const r = (await chamar('rodar', { simular })).dados;
        const partes = [];
        if (r.simulados) partes.push(`${r.simulados} simulada${r.simulados === 1 ? '' : 's'}`);
        if (r.enviados) partes.push(`${r.enviados} enviada${r.enviados === 1 ? '' : 's'}`);
        if (r.erros) partes.push(`${r.erros} com erro`);
        if (r.pulados) partes.push(`${r.pulados} pulada${r.pulados === 1 ? '' : 's'} (já recebeu, saiu da lista ou dentro do intervalo)`);
        ultimaRodada = r.candidatos === 0 ? 'Ninguém se encaixa nos gatilhos ligados agora.' : `${r.candidatos} cliente${r.candidatos === 1 ? '' : 's'} na fila — mensagens: ${partes.join(' · ') || 'nenhuma'}.`;
        envios = (await chamar('envios_listar')).dados; erro = '';
      } catch (e) { erro = e.message; }
      b.textContent = antes; pintar();
    };
    alvo.querySelector('#wpSim').onclick = (ev) => rodar(true, ev.currentTarget);
    alvo.querySelector('#wpReal')?.addEventListener('click', (ev) => rodar(false, ev.currentTarget));
    // ---- envio manual ----
    const lerManual = () => {
      const antes = JSON.stringify([manual.canal, manual.publico, manual.cidade, manual.assunto, manual.texto, manual.modelo]);
      manual.canal = alvo.querySelector('#wmCanal').value; manual.publico = alvo.querySelector('#wmPub').value;
      manual.cidade = alvo.querySelector('#wmCid').value.trim(); manual.assunto = alvo.querySelector('#wmAss').value.trim();
      manual.texto = alvo.querySelector('#wmTxt').value.trim(); manual.modelo = alvo.querySelector('#wmMod').value.trim(); manual.para = alvo.querySelector('#wmPara').value.trim();
      // Mudou a mensagem ou o público: é outra campanha (o próximo lote não mistura com a anterior).
      if (antes !== JSON.stringify([manual.canal, manual.publico, manual.cidade, manual.assunto, manual.texto, manual.modelo])) { manual.total = null; manual.confirmando = false; }
    };
    const dadosManual = () => ({ canal: manual.canal, publico: manual.publico, cidade: manual.cidade, assunto: manual.assunto, texto: manual.texto, modelo: manual.modelo, campanha: manual.id });
    ['#wmCanal', '#wmPub', '#wmCid', '#wmAss', '#wmTxt', '#wmMod', '#wmPara'].forEach((sel) => alvo.querySelector(sel).addEventListener('change', () => {
      const canalAntes = manual.canal; lerManual();
      // Mudou canal, público ou cidade: a contagem anterior não vale (o Enviar volta a contar antes).
      const mudouPublico = ['#wmCanal', '#wmPub', '#wmCid'].includes(sel) && manual.total;
      if (mudouPublico) { manual.total = null; manual.confirmando = false; }
      if ((sel === '#wmCanal' && canalAntes !== manual.canal) || mudouPublico) pintar();
    }));
    alvo.insertAdjacentHTML('beforeend', `<datalist id="wpModelos">${opcoesModelos()}</datalist>`);
    // Escolheu ou digitou o modelo: mostra como a mensagem vai sair.
    alvo.querySelectorAll('[data-modelo], #wmMod').forEach((inp) => inp.addEventListener('input', () => {
      const dica = inp.parentElement.querySelector('[data-dica-modelo]'); if (dica) dica.innerHTML = dicaModelo(inp.value.trim());
    }));
    // A cada tecla também: se a aba for desenhada de novo, o que foi digitado continua lá.
    ['#wmCid', '#wmAss', '#wmTxt', '#wmMod', '#wmPara'].forEach((sel) => alvo.querySelector(sel).addEventListener('input', lerManual));
    const avisar = (t, ruim = false) => { manual.msg = t; manual.msgErro = ruim; };
    alvo.querySelector('#wmContar').onclick = async (ev) => {
      lerManual(); const b = ev.currentTarget; b.disabled = true;
      try {
        const r = (await chamar('manual_contar', dadosManual())).dados; manual.total = r.total; manual.confirmando = false;
        avisar(r.total ? `${r.total} pessoa${r.total === 1 ? '' : 's'} vai${r.total === 1 ? '' : 'o'} receber${r.ja_enviados ? ` (${r.ja_enviados} já receberam esta mensagem)` : ''}.${r.pronto ? '' : ' Atenção: este canal ainda não está pronto para enviar.'}` : (r.ja_enviados ? 'Todos desse público já receberam esta mensagem.' : 'Ninguém para receber com esse público.'));
      } catch (e) { manual.total = null; avisar(e.message, true); }
      pintar();
    };
    alvo.querySelector('#wmTeste').onclick = async (ev) => {
      lerManual(); const b = ev.currentTarget; b.disabled = true; b.textContent = 'Mandando…';
      try { avisar((await chamar('manual_teste', { ...dadosManual(), para: manual.para })).mensagem || 'Teste enviado.'); } catch (e) { avisar(e.message, true); }
      pintar();
    };
    alvo.querySelector('#wmEnviar')?.addEventListener('click', async (ev) => {
      lerManual();
      // Sem contagem ainda: conta primeiro e pede o segundo toque (ninguém recebe sem confirmar o número).
      if (!manual.total) {
        const b0 = ev.currentTarget; b0.disabled = true; b0.textContent = 'Contando…';
        try {
          const r = (await chamar('manual_contar', dadosManual())).dados; manual.total = r.total || null;
          manual.confirmando = !!r.total;
          avisar(r.total ? `${r.total} pessoa${r.total === 1 ? '' : 's'} vai${r.total === 1 ? '' : 'o'} receber. Toque de novo para enviar.` : (r.ja_enviados ? 'Todos desse público já receberam esta mensagem.' : 'Ninguém para receber com esse público. Confira a cidade (como o cliente escreveu) ou escolha "Todos".'), !r.total);
        } catch (e) { manual.total = null; avisar(e.message, true); }
        pintar(); return;
      }
      if (!manual.confirmando) { manual.confirmando = true; pintar(); return; }
      const b = ev.currentTarget; b.disabled = true; b.textContent = 'Enviando… não feche a página';
      try {
        const r = (await chamar('manual_enviar', { ...dadosManual(), confirmar: true })).dados;
        manual.total = r.restantes || null; manual.confirmando = false;
        avisar(`${r.enviados} enviada${r.enviados === 1 ? '' : 's'}${r.erros ? ` · ${r.erros} com erro` : ''}.${r.restantes ? ` Faltam ${r.restantes}: toque em "Enviar" de novo para o próximo lote.` : ' Pronto, todos receberam.'}`, r.erros > 0 && !r.enviados);
        envios = (await chamar('envios_listar')).dados;
      } catch (e) { manual.confirmando = false; avisar(e.message, true); }
      pintar();
    });
    alvo.querySelector('#wmNova').onclick = () => { Object.assign(manual, { assunto: '', texto: '', modelo: '', id: novaCampanha(), total: null, msg: '', msgErro: false, confirmando: false }); pintar(); };

    alvo.querySelector('#wpSaiOk').onclick = async (ev) => {
      const contato = alvo.querySelector('#wpSaiTel').value.trim();
      const b = ev.currentTarget; b.disabled = true;
      try { await chamar('saida_adicionar', { contato }); saidas = (await chamar('saidas_listar')).dados; erro = ''; toast('Esse contato não recebe mais ✓'); }
      catch (e) { erro = e.message; }
      pintar();
    };
  }

  pintar();
  await carregar();
}
