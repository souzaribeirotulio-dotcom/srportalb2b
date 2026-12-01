/* =====================================================================
   Relatório de compras do comprador (pedido da Souza Ribeiro em 01/12/2026).
   Por enquanto só com os pedidos feitos pelo portal (GET pedidos + GET pedidos/{id}):
   compras feitas com o vendedor no G360 não entram (a API não dá o valor delas).
   Valores e quantidades são os que a API devolveu nos pedidos; o portal só soma
   (decimal.js) para mostrar, nada volta para a API. Pedidos cancelados ficam de fora.
   Abre por Meus pedidos e pelo Souzinha; tem Imprimir / Salvar em PDF.
   ===================================================================== */
import Decimal from 'decimal.js';
import { listarPedidos, consultarPedido } from '../api/g360.js';
import { carregarExibicao, nomeDoItem, categoriaExibicao } from '../catalogo/exibicao.js';
import { sessao } from '../estado/sessao.js';
import { dinheiro, quantidade, dataBr } from '../ui/formato.js';
import { mostrarMensagemErro } from '../ui/mensagem.js';
import { $, esc } from './comum.js';

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MESES_NOME = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const detalhes = new Map(); // id do pedido → pedido (por sessão da página)
let tokenDetalhes = null;
let execucao = 0;

function caixa() {
  let m = $('mRel');
  if (!m) {
    m = document.createElement('div'); m.className = 'mod'; m.id = 'mRel';
    m.innerHTML = '<div class="box lg rel-box" role="dialog" aria-modal="true" aria-labelledby="relT"><div id="relCorpo"></div></div>';
    document.body.appendChild(m);
    m.addEventListener('click', (e) => { if (e.target === m) fecharRelatorio(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && m.classList.contains('open')) fecharRelatorio(); });
  }
  return m;
}
export function fecharRelatorio() { execucao++; $('mRel')?.classList.remove('open'); document.body.classList.remove('rel-imprimir'); }

/** Pedidos do ano (não cancelados), do mais novo para o mais antigo. */
async function pedidosDoAno(ano, aoAndar, mes = null) {
  const mm = mes ? String(mes).padStart(2, '0') : null;
  const inicio = mm ? `${ano}-${mm}-01` : `${ano}-01-01`; const fim = mm ? `${ano}-${mm}-31` : `${ano}-12-31`;
  const lista = []; let pagina = 1; let paginas = 1;
  do {
    const { dados, paginacao } = await listarPedidos(sessao.token, pagina, 50);
    paginas = Math.max(1, Math.ceil((paginacao?.total || 0) / 50));
    for (const p of dados) if (p.data >= inicio && p.data <= fim && p.situacao !== 'cancelado') lista.push(p);
    aoAndar?.(`Lendo a lista de pedidos (página ${pagina} de ${paginas})…`);
    // A lista vem do mais novo para o mais antigo: passou do ano, para.
    if (dados.length && dados.every((p) => p.data < inicio)) break;
    pagina += 1;
  } while (pagina <= paginas);
  return lista;
}

async function detalhar(lista, aoAndar, minha) {
  if (tokenDetalhes !== sessao.token) { detalhes.clear(); tokenDetalhes = sessao.token; }
  let feitos = 0;
  const fila = lista.filter((p) => !detalhes.has(p.id));
  const trabalhador = async () => {
    while (fila.length) {
      if (minha !== execucao) return;
      const p = fila.shift();
      detalhes.set(p.id, await consultarPedido(sessao.token, p.id));
      feitos += 1; aoAndar?.(`Lendo os pedidos (${feitos} de ${lista.length})…`);
    }
  };
  await Promise.all([trabalhador(), trabalhador(), trabalhador()]);
  return lista.map((p) => detalhes.get(p.id)).filter(Boolean);
}

function montar(pedidos) {
  const zero = () => new Decimal(0);
  const porMes = Array.from({ length: 12 }, () => zero());
  const meses = Array.from({ length: 12 }, () => ({ pedidos: 0, frete: zero(), prods: new Map(), cats: new Map() }));
  const cats = new Map(); const prods = new Map();
  let produtos = zero(); let frete = zero(); let total = zero();
  for (const p of pedidos) {
    total = total.plus(p.total || 0); frete = frete.plus(p.frete?.valor || 0);
    const mi = Number(String(p.data).slice(5, 7)) - 1; const mes = meses[mi];
    porMes[mi] = porMes[mi].plus(p.total || 0); mes.pedidos += 1; mes.frete = mes.frete.plus(p.frete?.valor || 0);
    for (const i of p.itens || []) {
      const v = new Decimal(i.total || 0); produtos = produtos.plus(v);
      const cat = categoriaExibicao({ id: i.produto_id, codigo: i.codigo, nome: i.nome }) || 'Outros';
      const c = cats.get(cat) || { nome: cat, total: zero(), itens: 0 }; c.total = c.total.plus(v); c.itens += 1; cats.set(cat, c);
      const chave = `${i.produto_id}|${i.unidade || ''}`;
      const r = prods.get(chave) || { nome: nomeDoItem(i), codigo: i.codigo, unidade: i.unidade, categoria: cat, qtd: zero(), total: zero(), pedidos: new Set(), ultima: '' };
      r.qtd = r.qtd.plus(i.quantidade || 0); r.total = r.total.plus(v); r.pedidos.add(p.id); if (p.data > r.ultima) r.ultima = p.data;
      prods.set(chave, r);
      const rm = mes.prods.get(chave) || { nome: r.nome, codigo: i.codigo, unidade: i.unidade, categoria: cat, qtd: zero(), total: zero() };
      rm.qtd = rm.qtd.plus(i.quantidade || 0); rm.total = rm.total.plus(v); mes.prods.set(chave, rm);
      mes.cats.set(cat, (mes.cats.get(cat) || zero()).plus(v));
    }
  }
  return { porMes, meses, total, produtos, frete, cats: [...cats.values()].sort((a, b) => b.total.cmp(a.total)), prods: [...prods.values()].sort((a, b) => b.total.cmp(a.total)), pedidos: pedidos.length };
}

const pct = (parte, todo) => (todo.isZero() ? 0 : parte.div(todo).times(100).toDecimalPlaces(1).toNumber());

function html(ano, r, anos, mes = null) {
  const nome = sessao.comprador?.fantasia || sessao.comprador?.nome || '';
  const maxMes = r.porMes.reduce((m, v) => Decimal.max(m, v), new Decimal(0));
  const ticket = r.pedidos ? r.total.div(r.pedidos) : new Decimal(0);
  const blocos = r.cats.map((c) => {
    const itens = r.prods.filter((p) => p.categoria === c.nome);
    return `<section class="rel-cat"><div class="rel-cat-h"><h4>${esc(c.nome)}</h4><span>${esc(dinheiro(c.total.toFixed(2)))} <small>· ${pct(c.total, r.produtos).toLocaleString('pt-BR')}% das compras</small></span></div>
      <div class="rel-barra"><i style="width:${pct(c.total, r.produtos)}%"></i></div>
      <table class="rel-tab"><thead><tr><th>Produto</th><th class="n">Quantidade</th><th class="n">Pedidos</th><th class="n">Última</th><th class="n">Total</th></tr></thead>
      <tbody>${itens.map((p) => `<tr><td>${esc(p.nome)}<small>Cód. ${esc(p.codigo || '')}</small></td><td class="n">${esc(quantidade(p.qtd.toFixed()))}${p.unidade ? ` ${esc(p.unidade)}` : ''}</td><td class="n">${p.pedidos.size}<span class="m-only"> ${p.pedidos.size === 1 ? 'pedido' : 'pedidos'}</span></td><td class="n"><span class="m-only">última </span>${esc(dataBr(p.ultima))}</td><td class="n"><b>${esc(dinheiro(p.total.toFixed(2)))}</b></td></tr>`).join('')}</tbody></table></section>`;
  }).join('');
  return `<div class="rel">
    <div class="rel-topo"><div><div class="rel-marca">Souza Ribeiro · Portal B2B</div><h3 id="relT">Relatório de compras · ${mes ? `${MESES_NOME[mes - 1]} de ${ano}` : ano}</h3><div class="rel-sub">${esc(nome)}</div></div>
      <div class="rel-acoes nao-imprimir"><label for="relAno" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Ano</label><select id="relAno">${anos.map((a) => `<option ${a === ano ? 'selected' : ''}>${a}</option>`).join('')}</select>
        <label for="relMes" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Período</label><select id="relMes"><option value="">Ano inteiro</option>${MESES_NOME.map((n, i) => (ano < new Date().getFullYear() || i <= new Date().getMonth() ? `<option value="${i + 1}" ${mes === i + 1 ? 'selected' : ''}>${n}</option>` : '')).join('')}</select>
        <button type="button" class="btn sec" id="relPrint">🖨 Imprimir / PDF</button><button type="button" class="fxx" id="relX" title="Fechar" aria-label="Fechar">×</button></div></div>
    ${r.pedidos ? `<div class="rel-kpis">
      <div><span>Total comprado</span><b>${esc(dinheiro(r.total.toFixed(2)))}</b></div>
      <div><span>Pedidos</span><b>${r.pedidos}</b></div>
      <div><span>Valor médio por pedido</span><b>${esc(dinheiro(ticket.toFixed(2)))}</b></div>
      <div><span>Produtos diferentes</span><b>${r.prods.length}</b></div></div>
    ${mes ? '' : `<section class="rel-meses" aria-label="Compras por mês">${r.porMes.map((v, i) => `<div class="rel-mes" title="${MESES[i]}: ${esc(dinheiro(v.toFixed(2)))}">${v.isZero() ? '' : `<em>${esc(dinheiro(v.toFixed(0)).replace(',00', ''))}</em>`}<i style="height:${maxMes.isZero() ? 0 : Math.max(v.isZero() ? 0 : 3, pct(v, maxMes))}%"></i><span>${MESES[i]}</span></div>`).join('')}</section>`}
    <section class="rel-mm"><h4>${mes ? 'Produtos do mês' : 'Mês a mês'}</h4>${r.meses.map((m, i) => ({ m, i })).filter(({ m }) => m.pedidos).reverse().map(({ m, i }) => {
      const itens = [...m.prods.values()].sort((a, b) => a.categoria.localeCompare(b.categoria, 'pt') || b.total.cmp(a.total));
      return `<div class="rel-mm-mes"><div class="rel-cat-h"><h5>${MESES_NOME[i]}</h5><span><b>${esc(dinheiro(r.porMes[i].toFixed(2)))}</b> <small>· ${m.pedidos} ${m.pedidos === 1 ? 'pedido' : 'pedidos'}${m.frete.isZero() ? '' : ` · frete ${esc(dinheiro(m.frete.toFixed(2)))}`}</small></span></div>
        <div class="rel-mm-cats">${[...m.cats.entries()].sort((a, b) => b[1].cmp(a[1])).map(([c, v]) => `<span>${esc(c)} <b>${esc(dinheiro(v.toFixed(2)))}</b></span>`).join('')}</div>
        <table class="rel-tab"><thead><tr><th>Produto</th><th>Departamento</th><th class="n">Quantidade</th><th class="n">Total</th></tr></thead>
        <tbody>${itens.map((p) => `<tr><td>${esc(p.nome)}<small>Cód. ${esc(p.codigo || '')}</small></td><td><span class="m-only">· </span>${esc(p.categoria)}</td><td class="n">${esc(quantidade(p.qtd.toFixed()))}${p.unidade ? ` ${esc(p.unidade)}` : ''}</td><td class="n"><b>${esc(dinheiro(p.total.toFixed(2)))}</b></td></tr>`).join('')}</tbody></table></div>`;
    }).join('')}</section>
    <section class="rel-resumo"><h4>Por departamento</h4>${r.cats.map((c) => `<div class="rel-linha"><span>${esc(c.nome)}</span><div class="rel-barra"><i style="width:${pct(c.total, r.produtos)}%"></i></div><b>${esc(dinheiro(c.total.toFixed(2)))}</b></div>`).join('')}
      ${r.frete.isZero() ? '' : `<div class="rel-linha"><span>Frete</span><div></div><b>${esc(dinheiro(r.frete.toFixed(2)))}</b></div>`}</section>
    ${blocos}` : `<div class="empty2">Você não fez pedidos pelo portal em ${mes ? `${MESES_NOME[mes - 1].toLowerCase()} de ${ano}` : ano}.</div>`}
    <p class="rel-nota">Pedidos feitos pelo portal em ${mes ? `${MESES_NOME[mes - 1].toLowerCase()} de ${ano}` : ano}, sem os cancelados. Compras feitas com o vendedor ainda não entram neste relatório. Gerado em ${esc(new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }))}.</p>
  </div>`;
}

/** Abre o relatório (precisa de sessão do comprador). */
export async function abrirRelatorio(ano = new Date().getFullYear(), mes = null) {
  const m = caixa(); const corpo = $('relCorpo'); const minha = ++execucao;
  m.classList.add('open');
  const andamento = (t) => { if (minha === execucao) corpo.innerHTML = `<div class="empty2" aria-live="polite">📊 ${esc(t)}</div><div class="act"><button type="button" class="btn sec" id="relX">Fechar</button></div>`; $('relX') && ($('relX').onclick = fecharRelatorio); };
  andamento('Preparando o seu relatório…');
  try {
    await carregarExibicao();
    const lista = await pedidosDoAno(ano, andamento, mes);
    const pedidos = await detalhar(lista, andamento, minha);
    if (minha !== execucao) return;
    const atual = new Date().getFullYear();
    const anos = [atual, atual - 1];
    corpo.innerHTML = html(ano, montar(pedidos), anos, mes);
    $('relX').onclick = fecharRelatorio;
    $('relPrint').onclick = () => { document.body.classList.add('rel-imprimir'); window.print(); setTimeout(() => document.body.classList.remove('rel-imprimir'), 500); };
    $('relAno')?.addEventListener('change', (e) => abrirRelatorio(Number(e.target.value), null));
    $('relMes')?.addEventListener('change', (e) => abrirRelatorio(ano, e.target.value ? Number(e.target.value) : null));
    $('relX').focus();
  } catch (e) {
    if (minha !== execucao) return;
    corpo.innerHTML = '<div style="padding:16px" id="relErr"></div><div class="act"><button type="button" class="btn sec" id="relX">Fechar</button></div>';
    $('relX').onclick = fecharRelatorio;
    mostrarMensagemErro($('relErr'), e, { aoTentarDeNovo: () => abrirRelatorio(ano, mes) });
  }
}
