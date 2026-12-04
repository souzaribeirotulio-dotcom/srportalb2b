/* Painel: aba Pedidos do WhatsApp (em teste desde 04/12/2026, só para os usuários liberados na função).
   O vendedor escolhe o cliente e cola a mensagem do WhatsApp. A IA (/api/pedido-whatsapp) separa os itens
   e escolhe os produtos entre candidatos que o painel buscou (Produtos recorrentes do cliente + busca do
   portal + busca do G360). Preço e disponível vêm do G360 (POST operadores/produtos/precos), nunca da IA.
   A API não tem rota de pedido pelo operador (pendência no PENDENCIAS_MOVIMENTO.md). Então a lista vai
   para o carrinho do cliente no portal (função carrinho-g360), e ele só confirma;
   ou é copiada para lançar no G360. A lista em si vive só nesta tela. */
import Decimal from 'decimal.js';
import { chamarPedidosZap, mandarParaCarrinho, situacaoPedidosZap } from '../api/pedidoszap.js';
import { buscarProdutosOperador, consultarPrecosOperador, consultarClienteOperador, consultarFichaClienteOperador } from '../api/g360.js';
import { carregarExibicao, nomeExibicao } from '../catalogo/exibicao.js';
import { buscarLocal } from '../catalogo/busca.js';
import { dinheiro } from '../ui/formato.js';
import { esc, toast } from './comum.js';

let alvo = null; let ctx = null;
let cliente = null;          // { codigo, nome }
let clientesPortal = null;   // cache de clientes_listar
let linhas = [];             // { texto, descricao, unidadePedida, quantidade, candidatos:[produto], id, confianca, nota, duvida }
let precos = new Map();      // id -> produto do G360 com preço do cliente
let observacoes = '';
let ocupado = false;

const token = () => ctx.token();
const CONF = { alta: ['Confere', 'zp-ok'], media: ['Provável', 'zp-med'], baixa: ['Conferir', 'zp-bx'] };
const qtdTela = (n) => String(n).replace('.', ',');
const qtdTexto = (v) => { const s = String(v ?? '').trim().replace(',', '.'); return /^[0-9]{1,7}(\.[0-9]{1,4})?$/.test(s) && Number(s) > 0 ? s : null; };
const nomeP = (p) => { try { return nomeExibicao(p) || p.nome || ''; } catch { return p?.nome || ''; } };

async function g360(fn) {
  try { return await fn(); } catch (e) { if (e.status === 401) ctx.aoSessaoEncerrada(e); throw e; }
}
async function ia(acao, dados) {
  try { return await chamarPedidosZap(token(), acao, dados); } catch (e) { if (e.status === 401) ctx.aoSessaoEncerrada(e); throw e; }
}


/* ---------- cliente ---------- */
async function procurarCliente() {
  const q = alvo.querySelector('#zpCli').value.trim();
  const res = alvo.querySelector('#zpCliRes');
  if (q.length < 2) { res.innerHTML = '<div class="hint">Digite o código do G360, o CNPJ/CPF ou parte do nome.</div>'; return; }
  res.innerHTML = '<div class="hint">Procurando…</div>';
  try {
    const so = q.replace(/[.\-/\s]/g, '');
    if (/^[0-9]{1,8}$/.test(so) && so.length <= 8 && !/^[0-9]{11}$/.test(so)) {
      const f = await g360(() => consultarFichaClienteOperador(token(), Number(so)));
      return escolherCliente({ codigo: Number(so), nome: f?.fantasia || f?.nome || `Cliente ${so}` });
    }
    if (/^[0-9A-Za-z]{11}$|^[0-9A-Za-z]{14}$/.test(so)) {
      const c = await g360(() => consultarClienteOperador(token(), so));
      return escolherCliente({ codigo: Number(c.codigo), nome: c.nome || `Cliente ${c.codigo}` });
    }
    if (!clientesPortal) clientesPortal = (await ctx.painel('clientes_listar')).dados || [];
    const n = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const achados = clientesPortal.filter((c) => n(c.nome).includes(n(q))).slice(0, 12);
    res.innerHTML = achados.length ? achados.map((c) => `<button type="button" class="of-res" data-c="${esc(c.codigo)}" data-n="${esc(c.nome || '')}"><b>${esc(c.codigo)}</b> ${esc(c.nome || '')}</button>`).join('')
      + '<div class="hint">A busca por nome olha só quem já entrou no portal. Para os outros, use o código do G360 ou o CNPJ/CPF.</div>'
      : '<div class="hint">Ninguém com esse nome entre os clientes que já entraram no portal. Use o código do G360 ou o CNPJ/CPF.</div>';
    res.querySelectorAll('[data-c]').forEach((b) => { b.onclick = () => escolherCliente({ codigo: Number(b.dataset.c), nome: b.dataset.n }); });
  } catch (e) { if (e.status !== 401) res.innerHTML = `<div class="rv-aviso bad">${esc(e.message)}</div>`; }
}
function escolherCliente(c) {
  cliente = c; precos = new Map();
  alvo.querySelector('#zpCliRes').innerHTML = '';
  alvo.querySelector('#zpCliSel').innerHTML = `Cliente: <b>${esc(c.codigo)}</b> · ${esc(c.nome)} <button type="button" class="tool" id="zpTroca">Trocar</button>`;
  alvo.querySelector('#zpCliBox').hidden = true;
  alvo.querySelector('#zpTroca').onclick = () => { cliente = null; alvo.querySelector('#zpCliSel').innerHTML = ''; alvo.querySelector('#zpCliBox').hidden = false; alvo.querySelector('#zpCli').focus(); };
  if (linhas.length) atualizarPrecos().then(desenharLinhas).catch((e) => toast(e.message));
}

/* ---------- montar ---------- */
async function recorrentesDoCliente() {
  let ids = [];
  try { ids = ((await ctx.painel('lista_ler', { comprador: cliente.codigo })).dados || []).map(Number).filter(Boolean); } catch { return []; }
  const out = [];
  for (let i = 0; i < Math.min(ids.length, 200); i += 50) {
    const { dados } = await g360(() => buscarProdutosOperador(token(), { ids: ids.slice(i, i + 50), limite: 50 }));
    out.push(...(dados || []));
  }
  return out;
}
const palavras = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1);

async function montar() {
  if (ocupado) return;
  const texto = alvo.querySelector('#zpTxt').value.trim();
  const st = alvo.querySelector('#zpSt');
  if (!cliente) { st.innerHTML = '<span class="zp-err">Escolha o cliente primeiro.</span>'; alvo.querySelector('#zpCli').focus(); return; }
  if (texto.length < 2) { st.innerHTML = '<span class="zp-err">Cole a mensagem do cliente.</span>'; return; }
  ocupado = true; const b = alvo.querySelector('#zpMontar'); b.disabled = true;
  try {
    st.textContent = '1/4 · A IA está lendo a mensagem…';
    const lido = await ia('extrair', { texto });
    observacoes = lido.observacoes || '';
    if (!(lido.itens || []).length) { linhas = []; st.innerHTML = '<span class="zp-err">A IA não achou nenhum item de pedido nessa mensagem.</span>'; desenharLinhas(); return; }

    st.textContent = '2/4 · Buscando os produtos no catálogo…';
    await carregarExibicao();
    const recorrentes = await recorrentesDoCliente();
    const idsRec = new Set(recorrentes.map((p) => Number(p.id)));
    const porCodigo = new Map(recorrentes.map((p) => [String(p.codigo), p]));
    const codigosItem = lido.itens.map((it) => {
      const set = new Set();
      for (const termo of it.busca.length ? it.busca : [it.descricao]) for (const r of buscarLocal(termo, { max: 8 })) { if (set.size < 10) set.add(String(r.codigo)); }
      return set;
    });
    const faltam = [...new Set(codigosItem.flatMap((s) => [...s]))].filter((c) => !porCodigo.has(c));
    for (let i = 0; i < faltam.length; i += 50) {
      const { dados } = await g360(() => buscarProdutosOperador(token(), { codigos: faltam.slice(i, i + 50), limite: 50 }));
      (dados || []).forEach((p) => porCodigo.set(String(p.codigo), p));
    }
    const itens = [];
    for (let n = 0; n < lido.itens.length; n += 1) {
      const it = lido.itens[n];
      let cand = [...codigosItem[n]].map((c) => porCodigo.get(c)).filter(Boolean);
      if (!cand.length && it.busca[0]) { // nada na busca do portal: tenta a do G360
        try { cand = (await g360(() => buscarProdutosOperador(token(), { q: it.busca[0], limite: 8 }))).dados || []; } catch (e) { if (e.status === 401) return; }
      }
      // Recorrentes do cliente que se parecem com o item entram como candidatos (com prioridade).
      const pw = new Set(palavras(`${it.descricao} ${it.busca.join(' ')}`));
      const rec = recorrentes.map((p) => ({ p, s: palavras(`${p.nome} ${nomeP(p)}`).filter((w) => pw.has(w)).length })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 5).map((x) => x.p);
      const vistos = new Set(); cand = [...rec, ...cand].filter((p) => !vistos.has(p.id) && vistos.add(p.id)).slice(0, 12);
      itens.push({ ...it, candidatos: cand });
    }

    st.textContent = '3/4 · A IA está escolhendo os produtos…';
    const { escolhas } = await ia('escolher', { itens: itens.map((i) => ({ descricao: i.descricao, texto: i.texto, quantidade: i.quantidade, unidade: i.unidade, candidatos: i.candidatos.map((p) => ({ id: p.id, codigo: p.codigo, nome: nomeP(p), unidade: p.unidade || '', recorrente: idsRec.has(Number(p.id)) })) })) });
    linhas = itens.map((i, n) => {
      const e = escolhas.find((x) => x.item === n) || {};
      return { texto: i.texto, descricao: i.descricao, unidadePedida: i.unidade, duvida: i.duvida, candidatos: i.candidatos, recorrentes: idsRec,
        id: e.id ?? null, quantidade: qtdTexto(e.quantidade ?? i.quantidade) || '1', confianca: e.id ? e.confianca : 'baixa', nota: e.nota || (i.candidatos.length ? '' : 'Nenhum produto parecido no catálogo. Use “Buscar outro”.') };
    });

    st.textContent = '4/4 · Consultando preço e estoque do cliente no G360…';
    await atualizarPrecos();
    st.textContent = '';
    desenharLinhas();
  } catch (e) { if (e.status !== 401) st.innerHTML = `<span class="zp-err">${esc(e.message)}</span>`; }
  finally { ocupado = false; b.disabled = false; }
}

async function atualizarPrecos() {
  if (!cliente) return;
  const ids = [...new Set(linhas.map((l) => l.id).filter(Boolean))].filter((id) => !precos.has(id));
  for (let i = 0; i < ids.length; i += 50) {
    const dados = await g360(() => consultarPrecosOperador(token(), cliente.codigo, ids.slice(i, i + 50)));
    (dados || []).forEach((p) => precos.set(Number(p.id), p));
  }
}

/* ---------- tela da lista ---------- */
function precoDe(p) { return p ? (p.preco_congelado ?? p.preco ?? null) : null; }
function subtotal(l) {
  const p = precos.get(l.id); const v = precoDe(p);
  if (!v || !l.quantidade) return null;
  try { return new Decimal(v).times(l.quantidade); } catch { return null; }
}

function desenharLinhas() {
  const el = alvo.querySelector('#zpLista');
  if (!linhas.length) { el.innerHTML = ''; return; }
  let total = new Decimal(0); let semPreco = 0;
  const html = linhas.map((l, n) => {
    const p = precos.get(l.id) || l.candidatos.find((c) => c.id === l.id) || null;
    const st = subtotal(l); if (st) total = total.plus(st); else if (l.id) semPreco += 1;
    const [cTxt, cCls] = l.id ? CONF[l.confianca] || CONF.baixa : ['Sem produto', 'zp-bx'];
    const disp = p?.quantidade_disponivel; const falta = disp != null && l.quantidade && Number(l.quantidade) > Number(disp);
    const ops = l.candidatos.map((c) => `<option value="${c.id}" ${c.id === l.id ? 'selected' : ''}>${esc(c.codigo)} · ${esc(nomeP(c))}${c.unidade ? ` (${esc(c.unidade)})` : ''}${l.recorrentes?.has(Number(c.id)) ? ' ★' : ''}</option>`).join('');
    return `<div class="zp-lin" data-n="${n}">
      <div class="zp-orig">“${esc(l.texto || l.descricao)}”${l.unidadePedida ? ` <small>(${esc(l.unidadePedida)})</small>` : ''} <span class="zp-tag ${cCls}">${cTxt}</span></div>
      <div class="zp-row">
        <select class="inp zp-sel" data-sel aria-label="Produto"><option value="">— escolha o produto —</option>${ops}</select>
        <input class="inp zp-q" data-q inputmode="decimal" maxlength="12" value="${esc(qtdTela(l.quantidade))}" aria-label="Quantidade">
        <span class="zp-un">${esc(p?.unidade || '')}</span>
        <span class="zp-pr">${p && precoDe(p) ? `${esc(dinheiro(precoDe(p)))}${p.preco_congelado ? ' <small class="zp-cg">congelado</small>' : ''}` : '—'}</span>
        <span class="zp-st"><b>${st ? esc(dinheiro(st.toFixed(2))) : '—'}</b></span>
        <button type="button" class="tool" data-outro>Buscar outro</button><button type="button" class="rm" data-rm title="Tirar item" aria-label="Tirar item">×</button>
      </div>
      ${p ? `<div class="zp-info"><small>Cód. <b>${esc(p.codigo)}</b>${disp != null ? ` · Disponível: ${esc(qtdTela(disp))}` : ''}${falta ? ' · <b class="zp-err">acima do disponível</b>' : ''}</small></div>` : ''}
      ${l.nota || l.duvida ? `<div class="zp-nota">💬 ${esc([l.nota, l.duvida].filter(Boolean).join(' · '))}</div>` : ''}
      <div class="zp-busca" hidden><div class="afil"><input class="inp" data-bq type="search" placeholder="Nome ou código do produto" maxlength="60"><button class="btn pri" type="button" data-bok style="height:40px">Buscar</button></div><div data-bres class="of-resl"></div></div>
    </div>`;
  }).join('');
  const prontas = linhas.filter((l) => l.id).length;
  el.innerHTML = `<h3 class="eq-tit">Pedido montado · ${prontas} de ${linhas.length} ite${linhas.length === 1 ? 'm' : 'ns'} com produto</h3>${html}
    <div class="afil" style="margin-top:8px"><button class="btn sec" type="button" id="zpAdd">+ Adicionar item</button></div>
    ${observacoes ? `<div class="zp-obs"><b>Observações da mensagem:</b> ${esc(observacoes)}</div>` : ''}
    <div class="zp-tot">Total estimado: <b>${esc(dinheiro(total.toFixed(2)))}</b>${semPreco ? ` <small>(${semPreco} sem preço)</small>` : ''}<small>Estimativa com o preço do cliente (congelado quando houver). O valor final é o do G360.</small></div>
    <div class="afil"><button class="btn pri" type="button" id="zpCarrinho">🛒 Mandar para o carrinho do cliente</button><button class="btn sec" type="button" id="zpCopiar">📋 Copiar para lançar no G360</button><button class="btn sec" type="button" id="zpCopiar2">Copiar lista para o WhatsApp</button><button class="btn sec" type="button" id="zpLimpar">Limpar</button></div>
    <div id="zpCarSt" aria-live="polite"></div>
    <p class="hint"><b>Mandar para o carrinho</b> soma os itens ao carrinho do cliente no portal; ele entra, confere e confirma, e o pedido cai no G360 pelo caminho normal (com preço, estoque e crédito conferidos na hora). “Copiar para lançar” copia código, quantidade e preço de cada linha, separados por tabulação (cola direto numa planilha ou serve de guia no G360). Itens sem produto ficam de fora.</p>`;
  ligarLinhas(el);
}

function ligarLinhas(el) {
  el.querySelectorAll('.zp-lin').forEach((row) => {
    const l = linhas[Number(row.dataset.n)];
    row.querySelector('[data-sel]').onchange = async (e) => {
      l.id = e.target.value ? Number(e.target.value) : null; l.confianca = 'alta'; l.nota = '';
      try { await atualizarPrecos(); } catch (err) { toast(err.message); }
      desenharLinhas();
    };
    row.querySelector('[data-q]').onchange = (e) => {
      const v = qtdTexto(e.target.value);
      if (!v) { toast('Quantidade inválida.'); e.target.value = qtdTela(l.quantidade); return; }
      l.quantidade = v; desenharLinhas();
    };
    row.querySelector('[data-rm]').onclick = () => { linhas.splice(Number(row.dataset.n), 1); desenharLinhas(); };
    const caixa = row.querySelector('.zp-busca');
    row.querySelector('[data-outro]').onclick = () => { caixa.hidden = !caixa.hidden; if (!caixa.hidden) { caixa.querySelector('[data-bq]').value = l.descricao || ''; caixa.querySelector('[data-bq]').focus(); } };
    const buscar = async () => {
      const q = caixa.querySelector('[data-bq]').value.trim(); const res = caixa.querySelector('[data-bres]');
      if (q.length < 2) return;
      res.innerHTML = '<div class="hint">Buscando…</div>';
      try {
        await carregarExibicao();
        const locais = buscarLocal(q, { max: 15 });
        const { dados } = locais.length ? await g360(() => buscarProdutosOperador(token(), { codigos: locais.map((x) => String(x.codigo)), limite: 15 }))
          : await g360(() => buscarProdutosOperador(token(), { q, limite: 15 }));
        res.innerHTML = (dados || []).length ? dados.map((p) => `<button type="button" class="of-res" data-id="${p.id}"><b>${esc(p.codigo)}</b> ${esc(nomeP(p))} <small>${esc(p.unidade || '')}</small></button>`).join('') : '<div class="hint">Nenhum produto encontrado.</div>';
        res.querySelectorAll('[data-id]').forEach((b) => { b.onclick = async () => {
          const p = dados.find((x) => String(x.id) === b.dataset.id);
          if (!l.candidatos.some((c) => c.id === p.id)) l.candidatos.unshift(p);
          l.id = p.id; l.confianca = 'alta'; l.nota = '';
          try { await atualizarPrecos(); } catch (err) { toast(err.message); }
          desenharLinhas();
        }; });
      } catch (e) { if (e.status !== 401) res.innerHTML = `<div class="rv-aviso bad">${esc(e.message)}</div>`; }
    };
    caixa.querySelector('[data-bok]').onclick = buscar;
    caixa.querySelector('[data-bq]').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); buscar(); } });
  });
  el.querySelector('#zpAdd').onclick = () => {
    linhas.push({ texto: '', descricao: '', unidadePedida: '', duvida: '', candidatos: [], recorrentes: new Set(), id: null, quantidade: '1', confianca: 'baixa', nota: 'Item incluído à mão: use “Buscar outro”.' });
    desenharLinhas();
    const ult = el.querySelectorAll('.zp-lin'); const r = ult[ult.length - 1]; r?.querySelector('[data-outro]')?.click();
  };
  el.querySelector('#zpCopiar').onclick = () => copiar(linhas.filter((l) => l.id).map((l) => { const p = precos.get(l.id) || {}; return [p.codigo || '', qtdTela(l.quantidade), precoDe(p) ? qtdTela(precoDe(p)) : '', nomeP(p)].join('\t'); }).join('\n'), 'Lista copiada. Cole no G360 ou numa planilha.');
  el.querySelector('#zpCopiar2').onclick = () => {
    const ls = linhas.filter((l) => l.id).map((l) => { const p = precos.get(l.id) || {}; const s = subtotal(l); return `• ${qtdTela(l.quantidade)} ${p.unidade || ''} ${nomeP(p)}${s ? ` — ${dinheiro(s.toFixed(2))}` : ''}`.replace(/\s+/g, ' '); });
    let tot = new Decimal(0); linhas.forEach((l) => { const s = subtotal(l); if (s) tot = tot.plus(s); });
    copiar(`Seu pedido:\n${ls.join('\n')}\n\nTotal: ${dinheiro(tot.toFixed(2))}`, 'Resumo copiado. Cole na conversa do cliente para confirmar.');
  };
  el.querySelector('#zpCarrinho').onclick = mandarCarrinho;
  el.querySelector('#zpLimpar').onclick = () => { linhas = []; observacoes = ''; alvo.querySelector('#zpTxt').value = ''; desenharLinhas(); };
}

async function mandarCarrinho() {
  const st = alvo.querySelector('#zpCarSt');
  if (!cliente) { toast('Escolha o cliente primeiro.'); return; }
  const itens = linhas.filter((l) => l.id).map((l) => { const p = precos.get(l.id) || l.candidatos.find((c) => c.id === l.id) || {}; return { produto_id: l.id, quantidade: l.quantidade, nome: nomeP(p), codigo: String(p.codigo || ''), unidadeNome: p.unidade || 'UN' }; });
  if (!itens.length) { toast('Nenhum item com produto para mandar.'); return; }
  const semProd = linhas.length - itens.length;
  if (!confirm(`Pôr ${itens.length} ite${itens.length === 1 ? 'm' : 'ns'} no carrinho de ${cliente.nome}?${semProd ? `\n${semProd} sem produto ficam de fora.` : ''}\nSe já houver itens no carrinho dele, as quantidades são somadas.`)) return;
  const b = alvo.querySelector('#zpCarrinho'); b.disabled = true; st.innerHTML = '<div class="hint">Mandando…</div>';
  try {
    try { await mandarParaCarrinho(token(), cliente.codigo, itens); } catch (e) { if (e.status === 401) { ctx.aoSessaoEncerrada(e); return; } throw e; }
    if (!clientesPortal) { try { clientesPortal = (await ctx.painel('clientes_listar')).dados || []; } catch { clientesPortal = null; } }
    const jaEntrou = !clientesPortal || clientesPortal.some((c) => Number(c.codigo) === Number(cliente.codigo));
    const msg = `Olá! Montei o seu pedido no portal da Souza Ribeiro. É só entrar, conferir e confirmar: https://portal.souzaribeiro.net/carrinho${jaEntrou ? '' : '\nSe for o seu primeiro acesso, clique em "Quero ser cliente" para criar a sua senha.'}`;
    st.innerHTML = `<div class="zp-obs">✅ Itens no carrinho do cliente. Mande para ele confirmar:<textarea class="inp zp-txt" rows="3" readonly>${esc(msg)}</textarea><button class="btn sec" type="button" id="zpCopMsg">Copiar mensagem</button>${jaEntrou ? '' : '<br><small class="zp-err">Este cliente ainda não entrou no portal: ele precisa criar a senha antes de ver o carrinho.</small>'}</div>`;
    st.querySelector('#zpCopMsg').onclick = () => copiar(msg, 'Mensagem copiada. Cole na conversa do cliente.');
  } catch (e) { st.innerHTML = `<div class="rv-aviso bad">${esc(e.message)}</div>`; }
  finally { b.disabled = false; }
}

async function copiar(texto, ok) {
  if (!texto.trim()) { toast('Nenhum item com produto para copiar.'); return; }
  try { await navigator.clipboard.writeText(texto); toast(ok); }
  catch { const t = document.createElement('textarea'); t.value = texto; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); toast(ok); } catch { toast('Não deu para copiar. Selecione e copie à mão.'); } t.remove(); }
}

export function desenharPedidosZapPainel(el, contexto) {
  alvo = el; ctx = contexto;
  if (el.dataset.ok) return;
  el.dataset.ok = '1';
  el.innerHTML = `<h3 style="margin-top:0">🟢 Pedidos do WhatsApp <span class="zp-tag zp-med">teste</span></h3>
    <p class="hint">Cole a mensagem que o cliente mandou no WhatsApp. A IA separa os itens e acha os produtos (primeiro os <b>Produtos recorrentes</b> do cliente, marcados com ★). Preço e disponível vêm do G360. Confira cada linha antes de lançar.</p>
    <div id="zpCliBox"><div class="afil"><div class="search" style="max-width:420px"><svg class="ic" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input id="zpCli" type="search" placeholder="Cliente: código do G360, CNPJ/CPF ou nome" maxlength="80" autocomplete="off"></div>
      <button class="btn pri" id="zpCliOk" type="button" style="height:36px">Procurar</button></div>
      <div id="zpCliRes" class="of-resl"></div></div>
    <div id="zpCliSel" class="zp-cli"></div>
    <label class="zp-lbl" for="zpTxt">Mensagem do cliente</label>
    <textarea id="zpTxt" class="inp zp-txt" rows="6" maxlength="6000" placeholder="Ex.: Bom dia! Manda 2 fardos de papel toalha, 1 cx de copo 200ml e 3 pacotes de saco de lixo 100L preto"></textarea>
    <div class="afil"><button class="btn pri" id="zpMontar" type="button">✨ Montar pedido</button><span class="hint" id="zpSt" aria-live="polite" style="margin:0"></span></div>
    <div id="zpLista"><p class="hint">Depois de montar, aparecem aqui a lista e os botões <b>🛒 Mandar para o carrinho do cliente</b> e <b>📋 Copiar para lançar no G360</b>.</p></div>
    <style>
      .zp-txt{width:100%;min-height:120px;resize:vertical;margin:4px 0 10px;padding:10px;font:inherit;box-sizing:border-box}
      .zp-lbl{display:block;margin-top:12px;font-size:13px;font-weight:600}
      .zp-cli{margin:8px 0}.zp-cli .tool{margin-left:8px}
      .zp-lin{padding:10px 0;border-bottom:1px solid rgba(255,255,255,.08)}
      .zp-orig{font-size:13px;opacity:.85;margin-bottom:6px}
      .zp-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
      .zp-sel{flex:1 1 300px;min-height:44px;min-width:0;max-width:100%}
      .zp-q{width:80px;min-height:44px;text-align:center}
      .zp-un{min-width:30px;font-size:13px}.zp-pr{min-width:110px;font-size:14px}.zp-st{min-width:100px;text-align:right}
      .zp-row .tool,.zp-row .rm{min-height:44px}
      .zp-info,.zp-nota{margin-top:4px;font-size:12.5px}.zp-nota{opacity:.85}
      .zp-busca{margin-top:8px}
      .zp-tag{display:inline-block;font-size:11px;padding:2px 8px;border-radius:99px;font-weight:700;vertical-align:middle}
      .zp-ok{background:rgba(80,200,120,.18);color:#5fd98c}.zp-med{background:rgba(255,190,60,.18);color:#ffc54d}.zp-bx{background:rgba(255,107,107,.16);color:#ff8a8a}
      .zp-cg{color:#7fc8ff}.zp-err{color:#ff8a8a}
      .zp-obs{margin:10px 0;padding:10px;border-radius:8px;background:rgba(255,255,255,.05);font-size:13.5px}
      .zp-tot{margin:12px 0;font-size:16px}.zp-tot small{display:block;font-size:12px;opacity:.75;margin-top:2px}
      @media (max-width:600px){.zp-pr,.zp-st{min-width:0}.zp-sel{flex-basis:100%}}
    </style>`;
  el.querySelector('#zpCliOk').onclick = procurarCliente;
  el.querySelector('#zpCli').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); procurarCliente(); } });
  el.querySelector('#zpMontar').onclick = montar;
  conferirAcesso();
}

async function conferirAcesso() {
  const st = alvo.querySelector('#zpSt');
  const r = await situacaoPedidosZap(token());
  if (r.status === 401) { ctx.aoSessaoEncerrada(new Error(r.mensagem)); return; }
  if (!r.liberado) { st.innerHTML = `<span class="zp-err">${esc(r.mensagem)}</span>`; alvo.querySelector('#zpMontar').disabled = true; }
}
