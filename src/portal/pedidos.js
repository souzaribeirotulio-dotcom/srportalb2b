/* Meus Pedidos no layout original: GET pedidos (paginado) e GET pedidos/{id}
   ao abrir "Ver itens". A situação vem do G360. Sem número = aguardando aprovação.
   Embaixo, o andamento da entrega vindo do SR Expedição (NF, saiu, entregue e quem recebeu). */
import { nomeDoItem } from '../catalogo/exibicao.js';
import { listarPedidos, consultarPedido } from '../api/g360.js';
import { sessao } from '../estado/sessao.js';
import { dinheiro, quantidade, dataBr } from '../ui/formato.js';
import { mostrarMensagemErro } from '../ui/mensagem.js';
import { $, esc, toast } from './comum.js';
import { comprarDeNovo } from './lista.js';
import { andamentoDosPedidos } from '../api/entregas.js';
import { pagamentoDisponivel, pagamentosSemPedido, descartarPagamento } from '../api/pagamentos.js';
import { retomarPagamentoPendente } from './checkout.js';
import { abrirRelatorio } from './relatorio.js';

/* Andamento da entrega (SR Expedição): aparece embaixo de cada pedido quando a expedição já vinculou a NF. */
const ICONE = { entregue: '✅', retirado: '✅', em_rota: '🚚', nao_entregue: '⚠️', nova_tentativa: '🔁', aguardando_saida: '📦', aguardando_retirada: '📦', nota_emitida: '🧾' };
const horaDe = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).replace(',', ' às'); };
function htmlAndamento(a) {
  let det = '';
  if (a.etapa === 'entregue' || a.etapa === 'retirado') {
    const q = a.quando ? horaDe(a.quando) : '';
    det = `${q ? ` em ${esc(q)}` : ''}${a.recebedor ? ` · ${a.etapa === 'retirado' ? 'retirado' : 'recebido'} por ${esc(a.recebedor)}` : ''}`;
  } else if (a.etapa === 'em_rota') det = a.hora ? ` às ${esc(a.hora)}` : '';
  else if (a.etapa === 'nao_entregue') det = a.nova_data ? ` · nova tentativa em ${esc(dataBr(a.nova_data))}` : '';
  else if ((a.etapa === 'nova_tentativa' || a.etapa === 'aguardando_saida') && a.data) det = ` · previsto para ${esc(dataBr(a.data))}`;
  return `<div class="m ent-and ent-${esc(a.etapa)}">${ICONE[a.etapa] || '📦'} <b>${esc(a.titulo)}</b>${det}${a.nf ? ` · NF ${esc(a.nf)}` : ''}</div>`;
}
const TIPO_PAG = { bank_transfer: 'Pix', credit_card: 'cartão de crédito', debit_card: 'cartão de débito', account_money: 'saldo do Mercado Pago' };
function htmlPago(g) {
  if (g.status === 'estornado') return '<div class="m ent-and ent-pago-x">↩️ <b>Pagamento devolvido</b> pelo Mercado Pago</div>';
  return `<div class="m ent-and ent-pago">✅ <b>Pago</b> pelo Mercado Pago${TIPO_PAG[g.tipo] ? ` · ${esc(TIPO_PAG[g.tipo])}` : ''}</div>`;
}
async function mostrarAndamento(painel, ids) {
  const and = await andamentoDosPedidos(sessao.token, ids);
  for (const [id, a] of Object.entries(and)) {
    const alvo = painel.querySelector(`.ped[data-id="${Number(id)}"] > div:first-child`);
    if (!alvo || !a) continue;
    alvo.querySelectorAll('.ent-and').forEach((x) => x.remove());
    if (a.titulo) alvo.insertAdjacentHTML('beforeend', htmlAndamento(a));
    if (a.pagamento) alvo.insertAdjacentHTML('beforeend', htmlPago(a.pagamento));
  }
}

const LIMITE = 20;
let pagina = 1;
const detalhes = new Map();

export function limparPedidosTela() { pagina = 1; detalhes.clear(); }

/* "Pagar agora" que ainda não virou pedido (o pedido só vai ao G360 depois de pago):
   aparece em cima da lista para a pessoa pagar, conferir ou refazer pelo carrinho. */
const horaBr = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).replace(',', ' às'); };
const soHora = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }); };
function htmlPagamento(g) {
  const n = (g.itens || []).length;
  const resumo = `<div class="m">${esc(horaBr(g.criado_em))} · ${n} ${n === 1 ? 'item' : 'itens'}</div>`;
  let st; let txt; let bt;
  if (g.status === 'aguardando' && (g.checkout_url || g.pix?.qr_code)) {
    st = '<span class="st sit-pag-aguardando">Aguardando pagamento</span>';
    txt = `O pedido é enviado à Souza Ribeiro assim que o pagamento for aprovado. O link vale até as ${esc(soHora(g.expira_em))}.`;
    bt = '<button type="button" class="btn pri" data-pg="pagar">Pagar agora</button><button type="button" class="tool" data-pg="conferir">Já paguei, conferir</button>';
  } else if (g.status === 'pago' && !g.pedido_erro) {
    st = '<span class="st sit-pag-pago">Pago</span>';
    txt = 'Pagamento aprovado. Falta enviar o pedido à Souza Ribeiro.';
    bt = '<button type="button" class="btn pri" data-pg="concluir">Enviar o pedido</button>';
  } else if (g.status === 'pago' || g.status === 'estornado') {
    st = `<span class="st sit-pag-erro">${g.status === 'estornado' ? 'Pagamento devolvido' : 'Pago, pedido não concluído'}</span>`;
    txt = g.status === 'estornado' ? 'O valor foi devolvido pelo Mercado Pago. Nenhum pedido foi enviado.' : 'A Souza Ribeiro já foi avisada e vai entrar em contato para enviar o pedido ou devolver o valor.';
    bt = '';
  } else {
    st = '<span class="st sit-pag-erro">Pagamento não concluído</span>';
    txt = 'O link de pagamento venceu e nenhum pedido foi enviado. Para comprar, refaça pelo carrinho: o preço é conferido de novo.';
    bt = `${n ? '<button type="button" class="btn pri" data-pg="refazer">Pagar de novo</button>' : ''}<button type="button" class="tool" data-pg="remover">Remover</button>`;
  }
  return `<div class="ped ped-pag" data-pag="${esc(g.id)}"><div><b>Pagamento pelo portal</b> ${st}${resumo}<div class="m">${txt}</div>
    ${bt ? `<div class="act" style="margin-top:8px;display:flex;flex-wrap:wrap;gap:8px">${bt}</div>` : ''}</div>
    <div class="v">${esc(dinheiro(g.valor))}</div></div>`;
}
async function mostrarPagamentos(ctx, painel) {
  let lista = [];
  try {
    if (!(await pagamentoDisponivel(sessao.token)).disponivel) return;
    lista = await pagamentosSemPedido(sessao.token);
  } catch { return; } // sem o servidor de pagamento, Meus pedidos segue como sempre
  if (!lista.length || !painel.isConnected) return;
  painel.querySelector('.pags')?.remove();
  painel.insertAdjacentHTML('afterbegin', `<div class="pags">${lista.map(htmlPagamento).join('')}</div>`);
  painel.querySelectorAll('.ped-pag [data-pg]').forEach((b) => b.addEventListener('click', async () => {
    const g = lista.find((x) => String(x.id) === b.closest('.ped-pag').dataset.pag); if (!g) return;
    const acao = b.dataset.pg;
    if (acao === 'refazer') { comprarDeNovo(ctx, g.itens.map((i) => ({ produto_id: i.produto_id, quantidade: i.quantidade, unidade_id: i.unidade }))); return; }
    if (acao === 'remover') {
      b.disabled = true;
      try { await descartarPagamento(sessao.token, g.id); b.closest('.ped-pag').remove(); toast('Pagamento removido de Meus pedidos.'); }
      catch (e) { b.disabled = false; toast(e.message); }
      return;
    }
    retomarPagamentoPendente(ctx, g, acao);
  }));
}

const numero = (p) => (p.numero ? `Nº ${esc(p.numero)}` : 'Aguardando aprovação');

export async function desenharPedidos(ctx, abrirId = null) {
  const painel = $('pPanel');
  if ($('pRel')) $('pRel').onclick = () => abrirRelatorio();
  painel.innerHTML = '<div class="empty2">Carregando pedidos…</div>';
  try {
    const { dados, paginacao } = await listarPedidos(sessao.token, pagina, LIMITE);
    const paginas = Math.max(1, Math.ceil((paginacao?.total || 0) / LIMITE));
    if (!dados.length) {
      painel.innerHTML = '<div class="empty2">Você ainda não fez pedidos pelo portal.<br><button type="button" class="btn pri" id="pCat" style="margin-top:14px">Ir para o catálogo</button></div>';
      $('pCat').onclick = () => ctx.ir('/catalogo');
      mostrarPagamentos(ctx, painel);
      return;
    }
    painel.innerHTML = dados.map((p) => `<div class="ped" data-id="${Number(p.id)}"><div><b>${numero(p)}</b> <span class="st sit-${esc(p.situacao)}">${esc(p.situacao_nome)}</span>${p.faturado ? ' <span class="st">Com nota fiscal</span>' : ''}
        <div class="m">${esc(dataBr(p.data))}${p.hora ? ` às ${esc(p.hora)}` : ''}</div></div>
      <div class="v">${esc(dinheiro(p.total))}</div>
      <details ${String(p.id) === String(abrirId) ? 'open' : ''}><summary>Ver itens</summary><div class="det" aria-live="polite"></div></details></div>`).join('')
      + (paginas > 1 ? `<div class="ped" style="grid-template-columns:1fr;justify-items:center"><div class="row" style="display:flex;gap:10px;align-items:center">
          <button type="button" class="tool" id="pAnt" ${pagina <= 1 ? 'disabled' : ''}>‹ Anterior</button><span style="color:var(--tx2);font-size:13px">Página ${pagina} de ${paginas}</span>
          <button type="button" class="tool" id="pProx" ${pagina >= paginas ? 'disabled' : ''}>Próxima ›</button></div></div>` : '');
    mostrarAndamento(painel, dados.map((p) => p.id)); // não espera: aparece quando chegar
    if (pagina === 1) mostrarPagamentos(ctx, painel);
    $('pAnt')?.addEventListener('click', () => { pagina -= 1; desenharPedidos(ctx); });
    $('pProx')?.addEventListener('click', () => { pagina += 1; desenharPedidos(ctx); });
    painel.querySelectorAll('.ped[data-id] details').forEach((d) => {
      const carregar = () => detalhe(ctx, d);
      d.addEventListener('toggle', () => { if (d.open) carregar(); });
      if (d.open) { carregar(); d.scrollIntoView({ block: 'center' }); }
    });
  } catch (e) {
    painel.innerHTML = '<div style="padding:16px" id="pErr"></div>';
    mostrarMensagemErro($('pErr'), e, { aoTentarDeNovo: () => desenharPedidos(ctx) });
  }
}

async function detalhe(ctx, d) {
  const id = d.closest('.ped').dataset.id;
  const alvo = d.querySelector('.det');
  alvo.innerHTML = '<div class="m">Carregando…</div>';
  try {
    const p = await consultarPedido(sessao.token, id);
    detalhes.set(id, p);
    const end = p.entrega?.endereco;
    alvo.innerHTML = `<div class="rv">${p.itens.map((i) => `<div><span>${esc(quantidade(i.quantidade))} ${esc(String(i.unidade || '').toLowerCase())} · ${esc(nomeDoItem(i))}<br><small style="color:var(--tx3)">${esc(dinheiro(i.preco_unitario))} cada${i.seu_preco ? ' <span class="tagcg">Seu preço</span>' : ''}</small></span><b>${esc(dinheiro(i.total))}</b></div>`).join('')}</div>
      <div class="rv-tot"><div><span>Subtotal</span><span>${esc(dinheiro(p.subtotal))}</span></div>
        <div><span>Frete</span><span>${p.frete?.situacao === 'a_combinar' ? 'A combinar' : p.frete?.situacao === 'nao_aplicavel' ? '—' : esc(dinheiro(p.frete?.valor || '0.00'))}</span></div>
        ${p.taxa_pagamento && p.taxa_pagamento !== '0.00' ? `<div><span>Taxa de pagamento</span><span>${esc(dinheiro(p.taxa_pagamento))}</span></div>` : ''}
        <div class="rv-final"><span>Total</span><span><b>${esc(dinheiro(p.total))}</b></span></div></div>
      <div class="m">${p.entrega?.modalidade === 'retirada' ? 'Retirada na Souza Ribeiro' : 'Entrega'}${end ? ` · ${esc(end.descricao)} — ${esc(end.endereco)}, ${esc(end.numero)} — ${esc(end.cidade)}` : ''}</div>
      ${p.pagamento?.descricao ? `<div class="m">Pagamento: ${esc(p.pagamento.descricao)}${p.pagamento.parcelas?.length ? ` · ${p.pagamento.parcelas.map((x) => `${x.numero}ª ${esc(dataBr(x.vencimento))} ${esc(dinheiro(x.valor))}`).join(' · ')}` : ''}</div>` : ''}
      ${p.data_prevista ? `<div class="m">Previsão: ${esc(dataBr(p.data_prevista))}</div>` : ''}
      ${p.observacao ? `<div class="m">Obs.: ${esc(p.observacao)}</div>` : ''}
      <button type="button" class="tool" data-rep style="margin-top:8px">↻ Comprar de novo</button> <button type="button" class="tool" data-atu style="margin-top:8px">Atualizar situação</button>`;
    alvo.querySelector('[data-rep]').onclick = () => comprarDeNovo(ctx, p.itens);
    alvo.querySelector('[data-atu]').onclick = () => desenharPedidos(ctx, id);
  } catch (e) {
    alvo.innerHTML = '';
    mostrarMensagemErro(alvo, e, { aoTentarDeNovo: () => detalhe(ctx, d) });
  }
}
