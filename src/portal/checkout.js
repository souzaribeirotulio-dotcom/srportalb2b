/* =====================================================================
   Revisão e envio do pedido no modal original (#mChk).
   - Os totais que valem são os da revisão (POST revisoes).
   - Envio sem duplicar: estado/envio.js (matriz da seção 9).
   - Pendências do fornecedor viram ocorrência (estado/ocorrencias.js).
   ===================================================================== */
import { MSG_ANALISE, clienteEmAnalise } from '../estado/analise.js';
import { registrarPedido } from '../estado/eventos.js';
import { metaEvento } from '../estado/meta.js';
import { nomeDoItem } from '../catalogo/exibicao.js';
import { consultarOpcoes, revisarPedido } from '../api/g360.js';
import { sessao, garantirVinculo } from '../estado/sessao.js';
import { sempreBloqueada } from '../estado/condicoes.js';
import { supabaseComprador } from '../api/supabase.js';
import { itensParaApi, linhasCarrinho, esvaziar, versaoCarrinho } from '../estado/carrinho.js';
import { pendenteDoComprador, prepararEnvio, executarEnvio, atualizarAssinatura, apagarPendente } from '../estado/envio.js';
import { registrarPendenciasFornecedor } from '../estado/ocorrencias.js';
import { mostrarMensagemErro } from '../ui/mensagem.js';
import { dinheiro, quantidade, dataBr } from '../ui/formato.js';
import { $, esc, abrirModal, fecharModal, adiar } from './comum.js';
import { formularioEndereco } from './endereco.js';
import { podeConvidar, montarConvite } from '../ui/oferta-avisos.js';
import { avisarEvento } from '../api/push.js';
import { linhaPromoRevisao, ofertaValendo } from './promocao.js';
import { meuCredito, condicaoAPrazo, bloqueioCredito } from '../estado/credito.js';
import { prepararLimiteOferta, excessosOferta, pedidoFeitoOferta } from '../estado/limite-oferta.js';
import { carregarFeriados, previsaoEntrega, ehUberlandia } from '../estado/previsao.js';
import { pagamentoDisponivel, criarPagamento, situacaoPagamentos, vincularPagamento, falhaPagamento, condicaoPermitePagarAgora } from '../api/pagamentos.js';

const escolha = { modalidade: null, endereco_id: null, condicao_id: null, observacao: '' };
let opcoes = null;
let revisao = null;      // { versao, chave, dados, requestId, corpo }
let credito = null;      // limite e em aberto do comprador (portal_meu_credito); null = não deu para saber
let pendente = null;     // intenção de envio em curso
let ctx = null;
/** Abre a negociação com os itens do carrinho (a loja registra). Só aparece aqui, no fechamento do pedido. */
let negociarCarrinho = null;
export function registrarNegociacaoCarrinho(fn) { negociarCarrinho = fn; }
let ocupado = false;
// Pagamento pelo Mercado Pago: 'entrega' (como sempre) ou 'agora' (o pedido só vai ao G360 depois do pagamento aprovado).
let pagar = 'entrega';
let cfgPag = null; // resposta de pagamentoDisponivel

const ROTULO = { usuario: 'Para você ajustar', fornecedor: 'Depende da Souza Ribeiro', tentar_de_novo: 'Tente de novo em instantes', integracao: 'Erro no portal' };
const FRETE = { definido: 'Frete', gratis: 'Frete grátis', a_combinar: 'Frete a combinar', nao_aplicavel: 'Retirada: sem frete' };
const CREDITO = { liberado: 'Crédito liberado', aviso: 'Atenção ao crédito', aguardando_aprovacao: 'O pedido vai aguardar aprovação de crédito' };

export function limparCheckout() {
  Object.assign(escolha, { modalidade: null, endereco_id: null, condicao_id: null, observacao: '' });
  opcoes = null; revisao = null; credito = null; pendente = null; pagar = 'entrega'; cfgPag = null; retomadaFeita = false;
}

const chaveEscolha = () => JSON.stringify(escolha);
const revisaoValida = () => revisao && revisao.versao === versaoCarrinho() && revisao.chave === chaveEscolha();

function corpoRevisao() {
  const corpo = { itens: itensParaApi(), modalidade: escolha.modalidade };
  if (escolha.modalidade === 'entrega' && escolha.endereco_id) corpo.endereco_id = Number(escolha.endereco_id);
  if (opcoes && opcoes.pagamento.exigido !== 'nenhum' && escolha.condicao_id) corpo.condicao_pagamento_id = Number(escolha.condicao_id);
  const obs = escolha.observacao.trim(); if (obs) corpo.observacao = obs;
  return corpo;
}

function cabecalho() {
  const c = sessao.comprador || {};
  return `<h3>Entrega e pagamento</h3><div class="sub">${esc(c.fantasia || c.nome || '')}${c.documento ? ` · ${esc(c.documento)}` : ''}</div>`;
}

/** Abre a revisão a partir do carrinho. */
export async function abrirCheckout(contexto) {
  ctx = contexto;
  condicaoRefeita = false; avisoCondicao = false;
  if (clienteEmAnalise()) { try { (await import('./comum.js')).toast(MSG_ANALISE); } catch { /* sem toast */ } return; }
  abrirModal('mChk');
  if (sessao.token) metaEvento('checkout', { token: sessao.token });
  const box = $('chkBox');
  const pend = pendenteDoComprador();
  if (pend && !pendente) {
    box.innerHTML = `${cabecalho()}<div class="rv-aviso"><b>Há um envio de pedido sem confirmação.</b><br>Antes de começar outro, vamos conferir se ele foi gravado.</div>
      <div class="act"><button type="button" class="btn sec" id="cX">Voltar</button><button type="button" class="btn pri" id="cConf">Conferir agora</button></div>`;
    $('cX').onclick = fechar;
    $('cConf').onclick = () => { pendente = pend; desenharBase(); rodarEnvio({ consultarPrimeiro: true }); };
    return;
  }
  if (!linhasCarrinho().length) { box.innerHTML = `${cabecalho()}<div class="empty2">Seu carrinho está vazio.</div><div class="act"><button type="button" class="btn sec" id="cX">Voltar</button></div>`; $('cX').onclick = fechar; return; }
  box.innerHTML = `${cabecalho()}<div class="empty2">Carregando as opções de entrega e pagamento…</div>`;
  // "Pagar agora" (Mercado Pago): a consulta corre junto; sem resposta, o pedido segue como sempre.
  carregarFeriados().then(() => { if (revisaoValida() && $('cResumo')) desenharResumo(); });
  pagamentoDisponivel(sessao.token).then((c) => { cfgPag = c; if (revisaoValida() && $('cResumo')) desenharResumo(); });
  meuCredito().then((c) => { credito = c; if (revisaoValida() && $('cResumo')) desenharResumo(); });
  prepararLimiteOferta().then(() => { if (revisaoValida() && $('cResumo')) desenharResumo(); }).catch(() => {});
  try {
    await carregarOpcoes();
    desenharBase();
    revisar();
  } catch (e) {
    box.innerHTML = `${cabecalho()}<div id="cErr"></div><div class="act"><button type="button" class="btn sec" id="cX">Voltar</button></div>`;
    $('cX').onclick = fechar;
    mostrarMensagemErro($('cErr'), e, { aoTentarDeNovo: () => abrirCheckout(ctx) });
  }
}

/** GET opcoes do comprador logado (nunca guardado entre sessões). Tira só as condições que a equipe escondeu no painel;
 *  o G360 continua decidindo o que é liberado (e já filtra o cadastro "só à vista", 04/12/2026). */
async function carregarOpcoes() {
  const dados = await consultarOpcoes(sessao.token);
  const liberadas = dados.pagamento.condicoes;
  const ocultas = await condicoesOcultas(liberadas);
  for (const c of liberadas) if (sempreBloqueada(c)) ocultas.add(Number(c.id));
  dados.pagamento = { ...dados.pagamento, condicoes: liberadas.filter((c) => !ocultas.has(Number(c.id))), escondidasTodas: liberadas.length > 0 && liberadas.every((c) => ocultas.has(Number(c.id))) };
  opcoes = dados;
  if (!dados.modalidades.includes(escolha.modalidade)) escolha.modalidade = dados.modalidades[0] || null;
  if (!dados.enderecos.some((e) => e.id === Number(escolha.endereco_id))) escolha.endereco_id = (dados.enderecos.find((e) => e.principal) || dados.enderecos[0])?.id ?? null;
  const conds = dados.pagamento.condicoes;
  if (!conds.some((c) => c.id === Number(escolha.condicao_id))) escolha.condicao_id = (conds.find((c) => c.padrao) || conds[0])?.id ?? null;
}
/** CONDICAO_INVALIDA (04/12/2026): a condição escolhida saiu da lista do cadastro. Busca as opções de novo,
 *  pede outra escolha e revisa de novo (uma vez por abertura do carrinho, para não repetir sozinho). */
let condicaoRefeita = false; let avisoCondicao = false;
async function condicaoInvalida(alvo) {
  if (condicaoRefeita) return false;
  condicaoRefeita = true;
  const antes = Number(escolha.condicao_id);
  try { await carregarOpcoes(); } catch { return false; }
  if (Number(escolha.condicao_id) === antes) escolha.condicao_id = null;
  avisoCondicao = true; // fica junto da condição de pagamento até a pessoa escolher outra
  if (alvo) alvo.innerHTML = '';
  desenharBase();
  if (escolha.condicao_id) await revisar();
  return true;
}

/** Guarda no Supabase as condições que o G360 liberou para o comprador (a equipe vê na ficha) e devolve as escondidas.
 *  Sem o Supabase agora, não esconde nada: o G360 já só libera o que o cadastro permite. */
async function condicoesOcultas(condicoes) {
  try {
    if (!(await garantirVinculo())) return new Set();
    const sb = supabaseComprador(); if (!sb) return new Set();
    const { data, error } = await sb.rpc('portal_condicoes_sincronizar', { p_condicoes: condicoes.map((c) => ({ id: Number(c.id), descricao: String(c.descricao || '').slice(0, 120) })) });
    if (error) return new Set();
    return new Set((data || []).map(Number));
  } catch { return new Set(); }
}

function fechar() { if (ocupado) return; fecharModal('mChk'); }

/** Estrutura do modal: escolhas do comprador + área do resumo + área do envio. */
function desenharBase() {
  const op = opcoes;
  const box = $('chkBox');
  if (!op) { box.innerHTML = `${cabecalho()}<div id="cResumo"></div><div id="cEnvio" aria-live="polite"></div><div class="act"><button type="button" class="btn sec" id="cX">Voltar</button><button type="button" class="btn pri" id="cOk" disabled>Confirmar pedido</button></div>`; $('cX').onclick = fechar; return; }
  box.innerHTML = `${cabecalho()}
    <div id="cResumo" aria-live="polite"></div>
    <div class="chk-sec"><label>Como receber</label>
      <div class="pay">${op.modalidades.length ? op.modalidades.map((m) => `<label><input type="radio" name="mod" value="${m}" ${escolha.modalidade === m ? 'checked' : ''}><span>${m === 'entrega' ? 'Entrega' : 'Retirada na Souza Ribeiro'}<small>${m === 'entrega' ? 'No endereço escolhido abaixo' : 'Sem frete'}</small></span></label>`).join('')
        : '<div class="rv-aviso bad">Nenhuma forma de recebimento disponível para o seu cadastro. Fale com o seu vendedor.</div>'}</div></div>
    ${escolha.modalidade === 'entrega' ? `<div class="chk-sec"><label>Endereço de entrega</label><div id="cEnd">
        ${op.enderecos.map((x) => `<label class="addr"><input type="radio" name="en" value="${x.id}" ${Number(escolha.endereco_id) === x.id ? 'checked' : ''}><span><b>${esc(x.descricao)}${x.principal ? ' · principal' : ''}</b><small>${esc(x.endereco)}, ${esc(x.numero)}${x.complemento ? ` · ${esc(x.complemento)}` : ''} — ${esc(x.cidade)} · CEP ${esc(x.cep)}</small></span></label>`).join('')}
        ${op.enderecos.length ? '' : '<div class="hint" style="margin-bottom:8px">Nenhum endereço cadastrado ainda.</div>'}
        <button type="button" class="addu" id="qAdd">+ Entregar em outro endereço</button><div id="cNovoEnd"></div></div></div>` : ''}
    ${op.pagamento.exigido !== 'nenhum' ? `<div class="chk-sec"><label>Condição de pagamento</label>
      ${avisoCondicao ? '<div class="rv-aviso bad" id="cCondInv"><b>Essa forma de pagamento não está disponível para o seu cadastro.</b> Escolha outra forma de pagamento.</div>' : ''}
      ${sessao.comprador?.somente_a_vista === true ? '<div class="hint" style="margin:0 0 6px">Para este cadastro, o pagamento é à vista: Pix, cartão ou dinheiro.</div>' : ''}
      <div class="pay">${op.pagamento.condicoes.length ? op.pagamento.condicoes.map((c) => `<label><input type="radio" name="pg" value="${c.id}" ${Number(escolha.condicao_id) === c.id ? 'checked' : ''}><span>${esc(c.descricao)}<small>${c.pedido_minimo ? `Pedido mínimo ${esc(dinheiro(c.pedido_minimo))}` : ''}${c.parcelas > 1 ? `${c.pedido_minimo ? ' · ' : ''}${c.parcelas} parcelas` : ''}</small></span></label>`).join('')
        : op.pagamento.escondidasTodas ? '<div class="rv-aviso bad">Nenhuma condição de pagamento disponível no portal para o seu cadastro. Fale com o seu vendedor da Souza Ribeiro.</div>'
        : '<div class="rv-aviso">Nenhuma condição de pagamento liberada para o seu cadastro. A revisão vai indicar o que fazer.</div>'}</div></div>` : ''}
    <div id="cPagarBox"></div>
    <label for="cObs">Observação (opcional)</label><textarea id="cObs" rows="2" maxlength="400" placeholder="Ex.: entregar pela manhã, falar com João">${esc(escolha.observacao)}</textarea>
    <div class="cont-obs"><span id="cObsN">${escolha.observacao.length}</span>/400</div>
    <div id="cEnvio" aria-live="polite"></div>
    ${negociarCarrinho && sessao.supabaseOk ? '<button type="button" class="btn out" id="cNeg" style="width:100%;margin:12px 0 0">🤝 Quer negociar o preço? Solicitar negociação</button>' : ''}
    <div class="act"><button type="button" class="btn sec" id="cX">Voltar</button><button type="button" class="btn pri" id="cOk" disabled>Confirmar pedido</button></div>`;
  $('cX').onclick = fechar;
  $('cOk').onclick = enviar;
  if ($('cNeg')) $('cNeg').onclick = () => { fecharModal('mChk'); negociarCarrinho(); };
  box.querySelectorAll('input[name=mod]').forEach((r) => r.onchange = () => { escolha.modalidade = r.value; desenharBase(); revisar(); });
  box.querySelectorAll('input[name=en]').forEach((r) => r.onchange = () => { escolha.endereco_id = Number(r.value); revisar(); });
  box.querySelectorAll('input[name=pg]').forEach((r) => r.onchange = () => { escolha.condicao_id = Number(r.value); avisoCondicao = false; $('cCondInv')?.remove(); revisar(); });
  const obs = $('cObs');
  const revisarObs = adiar(revisar, 700);
  obs.addEventListener('input', () => { escolha.observacao = obs.value; $('cObsN').textContent = obs.value.length; marcarDesatualizada(); revisarObs(); });
  $('qAdd')?.addEventListener('click', () => {
    $('qAdd').hidden = true;
    formularioEndereco($('cNovoEnd'), {
      aoCancelar: () => { $('cNovoEnd').innerHTML = ''; $('qAdd').hidden = false; },
      aoSalvar: async (novo) => {
        escolha.endereco_id = novo.id;
        try { opcoes = await consultarOpcoes(sessao.token); } catch { /* segue com a lista atual */ }
        if (!opcoes.enderecos.some((e) => e.id === novo.id)) opcoes.enderecos.push(novo);
        desenharBase(); revisar();
      },
    });
  });
  if (revisaoValida()) desenharResumo();
}

function marcarDesatualizada() {
  const ok = $('cOk'); if (ok) ok.disabled = true;
}

const htmlPendencias = (lista) => (lista || []).map((p) =>
  `<div class="rv-aviso ${p.responsavel === 'fornecedor' ? 'forn' : p.responsavel === 'usuario' ? 'bad' : ''}"><strong class="resp">${esc(ROTULO[p.responsavel] || 'Pendência')}</strong>${esc(p.mensagem)}</div>`).join('');

async function revisar() {
  if (!opcoes || ocupado) return;
  const alvo = $('cResumo'); if (!alvo) return;
  const corpo = corpoRevisao();
  const chave = chaveEscolha(); const versao = versaoCarrinho();
  marcarDesatualizada();
  alvo.innerHTML = '<div class="rv-aviso">Calculando os valores com a Souza Ribeiro…</div>';
  try {
    const { dados, requestId } = await revisarPedido(sessao.token, corpo);
    if (chave !== chaveEscolha() || versao !== versaoCarrinho()) return; // mudou no meio: vale a próxima revisão
    revisao = { versao, chave, dados, requestId, corpo };
    registrarPendenciasFornecedor(dados.pendencias, requestId, 'POST revisoes', true);
    if ((dados.pendencias || []).some((p) => p.codigo === 'CONDICAO_INVALIDA') && await condicaoInvalida()) return;
    desenharResumo();
  } catch (e) {
    alvo.innerHTML = '';
    if (e?.codigo === 'CONDICAO_INVALIDA' && await condicaoInvalida(alvo)) return;
    mostrarMensagemErro(alvo, e, { aoTentarDeNovo: revisar });
  }
}

/** Produtos acima do limite por cliente da oferta (painel → Ofertas). */
function travaOferta() { return excessosOferta(linhasCarrinho()); }

/** Compra a prazo fora do limite do portal (ou com título vencido): o aviso e o motivo, senão null. */
function travaCredito() {
  const r = revisao?.dados; if (!r) return null;
  const cond = (opcoes?.pagamento?.condicoes || []).find((c) => Number(c.id) === Number(r.pagamento?.condicao_id ?? escolha.condicao_id));
  return condicaoAPrazo(cond) ? bloqueioCredito(credito, r.total) : null;
}

function desenharResumo() {
  const r = revisao.dados;
  // Cadastro sem nenhuma forma de pagamento à vista configurada no G360 (04/12/2026).
  const bloqueado = (r.pendencias || []).some((p) => p.codigo === 'SEM_CONDICAO_DE_PAGAMENTO');
  const freteValor = r.frete.situacao === 'definido' ? dinheiro(r.frete.valor) : r.frete.situacao === 'gratis' ? 'Grátis' : r.frete.situacao === 'a_combinar' ? 'A combinar' : '—';
  const soFornecedor = (r.pendencias || []).length && r.pendencias.every((p) => p.responsavel === 'fornecedor');
  // Previsão de entrega: só entrega em Uberlândia (regra da Souza Ribeiro).
  const end = escolha.modalidade === 'entrega' ? (opcoes?.enderecos || []).find((e) => e.id === Number(escolha.endereco_id)) : null;
  const previsao = end && ehUberlandia(end.cidade) ? previsaoEntrega() : null;
  $('cResumo').innerHTML = `${previsao ? `<div class="rv-aviso rv-previsao">🚚 <b>${esc(previsao.texto)}</b><small style="display:block">Entrega em Uberlândia, em dias úteis. Pedidos feitos até as 10h saem no mesmo dia.</small></div>` : ''}
    <div class="rv">${r.itens.map((i) => `<div class="rv-item"><div class="linha1"><span>${esc(quantidade(i.quantidade))} ${esc(String(i.unidade || '').toLowerCase())} · ${esc(nomeDoItem(i))}</span><b>${i.total ? esc(dinheiro(i.total)) : '—'}</b></div>
      <small>${i.preco_unitario ? `${esc(dinheiro(i.preco_unitario))} por ${esc(String(i.unidade || '').toLowerCase())}` : 'Sem preço'}${i.seu_preco && !ofertaValendo(i.promocao) ? ' <span class="tagcg">Seu preço</span>' : ''}</small>
      ${linhaPromoRevisao(i.promocao, i.unidade)}
      ${i.aviso ? `<small class="rv-pend">⚠ ${esc(i.aviso)}</small>` : ''}${i.pendencia ? `<small class="rv-pend">⚠ ${esc(i.pendencia)}</small>` : ''}</div>`).join('')}</div>
    <div class="rv-tot">
      <div><span>Subtotal dos produtos</span><span>${esc(dinheiro(r.subtotal))}</span></div>
      <div><span>${esc(FRETE[r.frete.situacao] || 'Frete')}</span><span>${esc(freteValor)}</span></div>
      ${r.taxa_pagamento && r.taxa_pagamento !== '0.00' ? `<div><span>Taxa de pagamento</span><span>${esc(dinheiro(r.taxa_pagamento))}</span></div>` : ''}
      <div class="rv-final"><span>${r.itens.length} ${r.itens.length === 1 ? 'item' : 'itens'}${r.total_fechado ? '' : ' · total ainda pode mudar'}</span><span>Total <b>${esc(dinheiro(r.total))}</b></span></div>
    </div>
    ${r.pagamento?.parcelas?.length ? `<div class="hint">${r.pagamento.parcelas.map((p) => `${p.numero}ª parcela ${esc(dataBr(p.vencimento))}: ${esc(dinheiro(p.valor))}`).join(' · ')}</div>`
      : r.pagamento?.parcelas_a_definir ? '<div class="hint">Parcelas definidas depois pela Souza Ribeiro.</div>' : ''}
    ${r.credito?.situacao ? `<div class="rv-aviso ${r.credito.situacao === 'liberado' ? '' : 'bad'}"><b>${esc(CREDITO[r.credito.situacao] || '')}</b>${r.credito.mensagem ? ` — ${esc(r.credito.mensagem)}` : ''}</div>` : ''}
    ${travaCredito() ? `<div class="rv-aviso bad"><b>Limite para compra a prazo</b> — ${esc(travaCredito().texto)}</div>` : ''}
    ${travaOferta().map((x) => `<div class="rv-aviso bad lim-oferta"><b>${esc(x.nome || 'Produto em oferta')}</b> — ${esc(x.mensagem)} Ajuste a quantidade no carrinho.</div>`).join('')}
    ${htmlPendencias(r.pendencias)}
    ${bloqueado ? '<div class="rv-aviso bad">Não há forma de pagamento disponível para este cadastro. Fale com a loja.</div>' : ''}
    ${!r.pode_enviar && !bloqueado ? `<div class="hint">${soFornecedor ? 'Essa pendência depende da Souza Ribeiro. Escolha outra opção (por exemplo, Retirada) ou fale com o seu vendedor.' : 'Ajuste o que está indicado acima: a revisão é refeita sozinha.'}</div>` : ''}`;
  const semCondicao = opcoes?.pagamento?.exigido !== 'nenhum' && opcoes?.pagamento?.escondidasTodas === true;
  const podePagar = podePagarAgora();
  if (!podePagar) pagar = 'entrega';
  // Logo abaixo da condição de pagamento: aparece quando a pessoa escolhe Pix, crédito ou débito.
  const caixaPagar = $('cPagarBox');
  if (caixaPagar) caixaPagar.innerHTML = '';
  if (podePagar && caixaPagar) {
    caixaPagar.insertAdjacentHTML('beforeend', `<div class="chk-sec" id="cPagar"><label>Quando pagar</label>
      <div class="pay"><label><input type="radio" name="qp" value="agora" ${pagar === 'agora' ? 'checked' : ''}><span>Pagar agora<small>Pix, cartão de crédito ou débito pelo Mercado Pago. O pedido é enviado assim que o pagamento for aprovado.</small></span></label>
      <label><input type="radio" name="qp" value="entrega" ${pagar === 'entrega' ? 'checked' : ''}><span>Pagar na entrega<small>Você paga quando receber o pedido.</small></span></label></div></div>`);
    caixaPagar.querySelectorAll('input[name=qp]').forEach((x) => x.onchange = () => { pagar = x.value; rotuloBotao(); });
  }
  rotuloBotao();
  const ok = $('cOk'); if (ok) ok.disabled = !(r.pode_enviar && !bloqueado && !semCondicao && revisaoValida() && !travaCredito() && !travaOferta().length);
}

/** "Pagar agora" só com o recurso ligado, total fechado (sem frete a combinar) e condição Pix / crédito / débito à vista. */
function podePagarAgora() {
  const r = revisao?.dados;
  if (!cfgPag?.disponivel || !r || !r.pode_enviar || !r.total_fechado || r.frete?.situacao === 'a_combinar') return false;
  const cond = (opcoes?.pagamento?.condicoes || []).find((c) => Number(c.id) === Number(r.pagamento?.condicao_id ?? escolha.condicao_id));
  return condicaoPermitePagarAgora(cond, cfgPag.condicoes_ids || []);
}
function rotuloBotao() { const ok = $('cOk'); if (ok && !ocupado) ok.textContent = pagar === 'agora' && podePagarAgora() ? 'Ir para o pagamento' : 'Confirmar pedido'; }

/** Pagar agora: a função refaz a revisão no G360 e cria o link com o total dele; o pedido só vai depois do pagamento. */
async function irParaPagamento() {
  const alvo = $('cEnvio'); if (!alvo) return;
  // Pix (04/12/2026): o QR Code aparece aqui no portal, sem abrir o Mercado Pago. Se o Pix não vier, cai no link de sempre.
  const condAtual = (opcoes?.pagamento?.condicoes || []).find((c) => Number(c.id) === Number(revisao?.dados?.pagamento?.condicao_id ?? escolha.condicao_id));
  if (ehCondicaoPix(condAtual)) { pagarComPix(alvo); return; }
  // A aba nova abre já no clique (depois da espera o navegador bloquearia); sem ela, o pagamento abre nesta mesma aba.
  let aba = null;
  try { aba = window.open('', '_blank'); if (aba) { aba.opener = null; aba.document.title = 'Mercado Pago'; aba.document.body.innerHTML = '<p style="font-family:sans-serif;padding:24px">Abrindo o pagamento no Mercado Pago…</p>'; } } catch { aba = null; }
  travar(true);
  alvo.innerHTML = '<div class="rv-aviso">Abrindo o pagamento no Mercado Pago…</div>';
  try {
    const r = await criarPagamento(sessao.token, revisao.corpo);
    if (!r.checkout_url || !/^https:\/\/([a-z0-9-]+\.)*(mercadopago\.com(\.br)?|mercadolivre\.com\.br|mpago\.la)\//.test(r.checkout_url)) throw new Error('Não foi possível abrir o pagamento agora.');
    marcarPagamentoAberto(true);
    if (aba && !aba.closed) {
      aba.location.replace(r.checkout_url);
      ocupado = false;
      esperarOutraAba({ id: r.id, checkout_url: r.checkout_url, valor: r.valor, expira_em: r.expira_em || new Date(Date.now() + 30 * 60_000).toISOString() });
      return;
    }
    alvo.innerHTML = '<div class="rv-aviso">Indo para o Mercado Pago… Depois de pagar, você volta para cá e o pedido é enviado.</div>';
    location.assign(r.checkout_url);
  } catch (e) {
    try { aba?.close(); } catch { /* já fechada */ }
    ocupado = false; travar(false);
    if (e?.status === 401) { alvo.innerHTML = '<div class="rv-aviso bad">Sua sessão terminou. Entre novamente.</div>'; return; }
    alvo.innerHTML = `<div class="rv-aviso bad"><b>O pagamento não abriu.</b> ${esc(e?.message || '')} Você pode tentar de novo ou escolher Pagar na entrega.</div>`;
    if (revisaoValida()) desenharResumo();
  }
}

const URL_MP = /^https:\/\/([a-z0-9-]+\.)*(mercadopago\.com(\.br)?|mercadolivre\.com\.br|mpago\.la)\//;
function ehCondicaoPix(c) {
  if (!c) return false;
  const d = String(c.descricao || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return c.pix === true || /\bpix\b/.test(d);
}
async function pagarComPix(alvo) {
  travar(true);
  alvo.innerHTML = '<div class="rv-aviso">Gerando o Pix…</div>';
  try {
    const r = await criarPagamento(sessao.token, revisao.corpo);
    marcarPagamentoAberto(true);
    ocupado = false;
    if (r.pix?.qr_code) { mostrarPix({ id: r.id, valor: r.valor, expira_em: r.expira_em, pix: r.pix, checkout_url: r.checkout_url }); return; }
    // O Mercado Pago não gerou o Pix (Pix ainda não liberado na conta): abre o pagamento de sempre.
    if (!r.checkout_url || !URL_MP.test(r.checkout_url)) throw new Error('Não foi possível abrir o pagamento agora.');
    if (abrirEmAbaNova(r.checkout_url)) esperarOutraAba({ id: r.id, checkout_url: r.checkout_url, valor: r.valor, expira_em: r.expira_em || new Date(Date.now() + 30 * 60_000).toISOString() });
  } catch (e) {
    ocupado = false; travar(false);
    if (e?.status === 401) { alvo.innerHTML = '<div class="rv-aviso bad">Sua sessão terminou. Entre novamente.</div>'; return; }
    alvo.innerHTML = `<div class="rv-aviso bad"><b>O pagamento não abriu.</b> ${esc(e?.message || '')} Você pode tentar de novo ou escolher Pagar na entrega.</div>`;
    if (revisaoValida()) desenharResumo();
  }
}
/** QR Code e "copia e cola" do Pix na própria tela. Confere o pagamento a cada 5 segundos enquanto a janela estiver aberta. */
function mostrarPix(p) {
  const img = /^[A-Za-z0-9+/=]+$/.test(String(p.pix.qr_code_base64 || '')) ? `<img src="data:image/png;base64,${p.pix.qr_code_base64}" alt="QR Code do Pix" width="220" height="220" style="display:block;margin:8px auto;background:#fff;padding:8px;border-radius:8px">` : '';
  caixaPagamento(`<div class="rv-aviso"><b>Pague com Pix</b> · ${esc(dinheiro(p.valor))}${p.expira_em ? ` · vale até as ${esc(horaCurta(p.expira_em))}` : ''}</div>
    ${img}
    <div class="hint" style="text-align:center">Abra o app do seu banco, escolha Pix e leia o QR Code, ou copie o código abaixo.</div>
    <textarea id="pixCod" readonly rows="3" style="width:100%;font-size:12px" aria-label="Código Pix copia e cola">${esc(p.pix.qr_code)}</textarea>
    <div class="act"><button type="button" class="btn pri" id="pixCopiar" style="min-height:44px">Copiar código Pix</button></div>
    <div class="rv-aviso" id="pgEstado" aria-live="polite">Aguardando o pagamento… Assim que o Pix for aprovado, o seu pedido é enviado aqui.</div>
    <div class="hint">Pode fechar esta janela: o pagamento fica em Meus pedidos, como Aguardando pagamento, até vencer.</div>`);
  $('pixCopiar').onclick = async () => {
    const t = $('pixCod'); let ok = false;
    try { await navigator.clipboard.writeText(t.value); ok = true; } catch { try { t.select(); ok = document.execCommand('copy'); } catch { ok = false; } }
    $('pixCopiar').textContent = ok ? 'Código copiado ✓' : 'Selecione e copie o código';
  };
  const fim = p.expira_em ? Date.parse(p.expira_em) + 60_000 : Date.now() + 31 * 60_000;
  (async () => {
    while (Date.now() < fim) {
      await esperar(5000);
      if (!$('pixCod')?.isConnected || !sessao.ativa) return;
      let atual = null;
      try { atual = (await situacaoPagamentos(sessao.token, p.id))[0]; } catch { atual = null; }
      if (!$('pixCod')?.isConnected) return;
      if (atual?.status === 'pago' && !atual.pedido_id && atual.corpo) { concluirPago(atual); return; }
      if (atual && atual.status !== 'aguardando') { acompanhar(atual); return; }
    }
    if ($('pgEstado')) $('pgEstado').innerHTML = '<b>O Pix venceu sem pagamento.</b> Nenhum pedido foi enviado. Refaça pelo carrinho para gerar outro.';
  })();
}

async function enviar() {
  if (!revisaoValida() || !revisao.dados.pode_enviar || (revisao.dados.pendencias || []).some((p) => p.codigo === 'SEM_CONDICAO_DE_PAGAMENTO') || travaCredito() || travaOferta().length) return;
  if (opcoes?.pagamento?.exigido !== 'nenhum' && opcoes?.pagamento?.escondidasTodas) return;
  if (pagar === 'agora' && podePagarAgora()) { irParaPagamento(); return; }
  const corpo = { ...revisao.corpo, assinatura: revisao.dados.assinatura };
  const semAss = (c) => { const { assinatura, ...resto } = c; void assinatura; return JSON.stringify(resto); };
  // Mesmo carrinho depois de REVISAO_ALTERADA: mesma chave, assinatura nova. Carrinho diferente: chave nova.
  pendente = pendente && pendente.comprador === sessao.comprador.codigo && semAss(pendente.corpo) === semAss(corpo)
    ? atualizarAssinatura(pendente, corpo.assinatura) : prepararEnvio(corpo);
  rodarEnvio();
}

function travar(sim) {
  ocupado = sim;
  $('chkBox').querySelectorAll('input, textarea, #qAdd, #cX').forEach((el) => { el.disabled = sim; });
  const ok = $('cOk'); if (ok) ok.disabled = true;
}

async function rodarEnvio(opcoesEnvio = {}) {
  const alvo = $('cEnvio'); if (!alvo) return;
  travar(true);
  let relogio = null;
  const progresso = (texto, segundos) => {
    if (relogio) clearInterval(relogio);
    let resta = segundos || 0;
    const pintar = () => { alvo.innerHTML = `<div class="rv-aviso">${esc(texto)}${resta > 0 ? ` Nova tentativa em ${resta} s.` : ''}</div>`; };
    pintar();
    if (resta > 0) relogio = setInterval(() => { resta -= 1; if (resta <= 0) clearInterval(relogio); if (alvo.isConnected) pintar(); }, 1000);
  };
  const r = await executarEnvio(pendente, progresso, opcoesEnvio);
  if (relogio) clearInterval(relogio);
  ocupado = false;
  if (r.tipo === 'sessao' || !alvo.isConnected) return;

  if (r.tipo === 'pedido') { pendente = null; revisao = null; esvaziar(); sucesso(r.pedido); return; }
  const destravar = () => travar(false);

  if (r.tipo === 'revisao_alterada') {
    destravar();
    alvo.innerHTML = '';
    await revisar();
    $('cEnvio').innerHTML = `<div class="rv-aviso bad"><b>Os valores mudaram.</b> ${esc(r.erro.message)} Confira o resumo atualizado e clique em Confirmar pedido.</div>`;
    $('cResumo').scrollIntoView({ block: 'nearest' });
    return;
  }
  if (r.erro?.codigo === 'CONDICAO_INVALIDA') {
    pendente = null; revisao = null; destravar();
    if (await condicaoInvalida(alvo)) return;
  }
  if (r.tipo === 'bloqueada') {
    registrarPendenciasFornecedor(r.pendencias, r.erro.requestId, 'POST pedidos');
    pendente = null; revisao = null; destravar();
    alvo.innerHTML = `<div class="rv-aviso bad"><b>O pedido não foi enviado.</b> ${esc(r.erro.message)}</div>${htmlPendencias(r.pendencias)}
      <div class="hint">Código para o suporte: ${esc([r.erro.codigo, r.erro.requestId].filter(Boolean).join(' · '))}</div>`;
    return;
  }
  if (r.tipo === 'sem_conexao') {
    alvo.innerHTML = `<div class="rv-aviso bad"><b>Sem conexão com o servidor.</b> Ainda não sabemos se o pedido foi gravado. Confira a internet e clique em Tentar de novo: primeiro conferimos o pedido e só depois reenviamos.</div>
      <div class="act"><button type="button" class="btn pri" id="cTentar">Tentar de novo</button></div>`;
    $('cTentar').onclick = () => rodarEnvio({ consultarPrimeiro: true });
    return;
  }
  if (r.tipo === 'chave_reutilizada') {
    alvo.innerHTML = '';
    mostrarMensagemErro(alvo, r.erro);
    alvo.insertAdjacentHTML('beforeend', '<div class="hint">Conferimos: nenhum pedido foi gravado com esse envio. Para mandar o carrinho atual, comece um envio novo.</div><div class="act"><button type="button" class="btn pri" id="cNovo">Começar envio novo</button></div>');
    $('cNovo').onclick = () => { apagarPendente(); pendente = null; destravar(); alvo.innerHTML = ''; revisar(); };
    return;
  }
  if (r.podeTentar) {
    alvo.innerHTML = '';
    mostrarMensagemErro(alvo, r.erro, { aoTentarDeNovo: () => rodarEnvio({ consultarPrimeiro: true }) });
  } else {
    pendente = null; destravar(); alvo.innerHTML = '';
    mostrarMensagemErro(alvo, r.erro);
  }
}

function sucesso(p) {
  registrarPedido(p);
  pedidoFeitoOferta();
  // O fechamento é longo e a pessoa rola até o botão Enviar. No iPhone, trocar o conteúdo de uma caixa
  // rolada para baixo por um conteúdo curto deixava a caixa em branco: volta ao topo antes e depois.
  const caixa = $('chkBox'); caixa.scrollTop = 0;
  if (document.activeElement && caixa.contains(document.activeElement)) document.activeElement.blur(); // fecha o teclado
  requestAnimationFrame(() => { caixa.scrollTop = 0; caixa.style.transform = 'translateZ(0)'; requestAnimationFrame(() => { caixa.style.transform = ''; }); });
  if (p?.id && sessao.token) avisarEvento('pedido', { pedido_id: p.id, token: sessao.token }); // aviso para os gestores
  $('chkBox').innerHTML = `<div class="ok"><div class="ic2">✓</div><h3>Pedido enviado!</h3>
    <p>${p.numero ? `Pedido nº <b>${esc(p.numero)}</b>` : '<b>Aguardando aprovação</b>'} · ${esc(p.situacao_nome || '')}<br>Total de <b>${esc(dinheiro(p.total))}</b>${p.data ? `<br>${esc(dataBr(p.data))}${p.hora ? ` às ${esc(p.hora)}` : ''}` : ''}</p></div>
    <div id="okAvisos"></div>
    <div class="act" style="justify-content:center"><button type="button" class="btn sec" id="okP">Ver meus pedidos</button><button type="button" class="btn pri" id="okC">Continuar comprando</button></div>`;
  podeConvidar().then((sim) => {
    const alvo = $('okAvisos');
    if (sim && alvo) montarConvite(alvo, { titulo: 'Quer receber no celular os avisos dos seus pedidos?', texto: 'Mandamos o aviso aqui no celular. Você só precisa permitir uma vez.' });
  }).catch(() => { /* sem convite */ });
  $('okP').onclick = () => { fecharModal('mChk'); ctx.ir(`/pedidos/${p.id}`); };
  $('okC').onclick = () => { fecharModal('mChk'); ctx.ir('/catalogo'); };
}

/* ---------------- volta do Mercado Pago e pagamentos sem pedido ----------------
   Com o pagamento aprovado, o pedido vai ao G360 com o corpo e a chave guardados na criação do pagamento
   (mesma matriz de envio, sem duplicar). Se o cliente fechou a página antes, isso acontece na próxima
   vez que ele abrir o portal. */
let retomadaFeita = false;
const chaveMarca = () => `g360:${String(import.meta.env.VITE_G360_LOJA || '')}:pagamento:${sessao.comprador?.codigo || ''}`;
function pagamentoAberto() { try { return localStorage.getItem(chaveMarca()) === '1'; } catch { return false; } }
function marcarPagamentoAberto(sim) { try { if (sim) localStorage.setItem(chaveMarca(), '1'); else localStorage.removeItem(chaveMarca()); } catch { /* sem storage */ } }
const horaCurta = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }); };
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
const TIPO_PAG = { bank_transfer: 'Pix', credit_card: 'cartão de crédito', debit_card: 'cartão de débito', account_money: 'saldo do Mercado Pago' };

export async function retomarPagamentos(contexto) {
  const u = new URL(location.href);
  const id = u.searchParams.get('pagamento');
  if (id) { u.searchParams.delete('pagamento'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); }
  else if (retomadaFeita) return;
  retomadaFeita = true;
  // Só consulta o servidor de pagamento quando há motivo: voltou do Mercado Pago ou este navegador abriu um pagamento.
  // (Antes, toda abertura do portal consultava, e isso pesava na API do G360 junto com os produtos.)
  if (!sessao.ativa || (!id && !pagamentoAberto())) return;
  if (!(await pagamentoDisponivel(sessao.token)).disponivel) return;
  let lista;
  try { lista = await situacaoPagamentos(sessao.token, id && /^[0-9a-f-]{36}$/i.test(id) ? id : null); } catch { return; }
  if (!id && !lista.length) marcarPagamentoAberto(false); // nada pendente: não consulta mais
  const pago = lista.find((p) => p.status === 'pago' && !p.pedido_id && p.corpo && p.chave);
  if (pago) { ctx = contexto; concluirPago(pago); return; }
  if (!id) return; // sem voltar do Mercado Pago, não abre nada
  const p = lista[0]; if (!p) return;
  ctx = contexto;
  acompanhar(p);
}

/** Meus pedidos → "Aguardando pagamento": pagar (abre o link de novo), conferir ou concluir o pedido já pago. */
export function retomarPagamentoPendente(contexto, p, acao) {
  ctx = contexto;
  if (acao === 'pagar' && p.pix?.qr_code) { mostrarPix(p); return; }
  if (acao === 'pagar' && p.checkout_url) { if (abrirEmAbaNova(p.checkout_url)) esperarOutraAba(p); return; }
  if (p.status === 'pago' && !p.pedido_id && p.corpo && p.chave) { concluirPago(p); return; }
  acompanhar(p, 3); // "Já paguei, conferir": resposta em uns 10 segundos, sem ficar preso na tela
}

function caixaPagamento(html) {
  abrirModal('mChk');
  $('chkBox').innerHTML = `<h3>Pagamento do pedido</h3>${html}`;
}

/** vezes: quantas conferências (a cada 5 s). Voltando do Mercado Pago, até 1 min e meio; no "Já paguei, conferir", 3 (uns 10 s). */
async function acompanhar(p, vezes = 18) {
  if (p.pedido_id) { caixaPagamento(`<div class="rv-aviso"><b>Pagamento aprovado.</b> O pedido já foi enviado.</div><div class="act"><button type="button" class="btn pri" id="pgVer">Ver meus pedidos</button></div>`); $('pgVer').onclick = () => { fecharModal('mChk'); ctx.ir(`/pedidos/${p.pedido_id}`); }; return; }
  if (p.status === 'cancelado' || p.status === 'estornado') {
    caixaPagamento(`<div class="rv-aviso bad"><b>O pagamento não foi concluído.</b> Nenhum pedido foi enviado. Você pode tentar de novo pelo carrinho ou escolher Pagar na entrega.</div><div class="act"><button type="button" class="btn pri" id="pgF">Fechar</button></div>`);
    $('pgF').onclick = () => fecharModal('mChk'); return;
  }
  caixaPagamento(`<div class="rv-aviso" id="pgConf">Conferindo o seu pagamento com o Mercado Pago…</div>
    <div class="act"><button type="button" class="btn sec" id="pgParar">Fechar</button></div>`);
  let parar = false;
  $('pgParar').onclick = () => { parar = true; fecharModal('mChk'); };
  for (let i = 0; i < vezes && !parar; i++) {
    if (i && $('pgConf')) $('pgConf').textContent = `Conferindo o seu pagamento com o Mercado Pago… (${i + 1}ª consulta)`;
    let atual;
    try { atual = (await situacaoPagamentos(sessao.token, p.id))[0]; } catch { atual = null; }
    if (!$('chkBox')?.isConnected || !sessao.ativa) return;
    if (atual?.status === 'pago' && !atual.pedido_id && atual.corpo) { concluirPago(atual); return; }
    if (atual && atual.status !== 'aguardando') { acompanhar(atual); return; }
    if (atual) p = atual;
    if (i < vezes - 1) await esperar(5000);
  }
  if (parar || !$('chkBox')?.isConnected) return;
  caixaPagamento(`<div class="rv-aviso"><b>Ainda não recebemos o pagamento.</b> Se você já pagou, pode levar alguns instantes: assim que for aprovado, o pedido é enviado, mesmo se você fechar o portal (ele segue na próxima vez que você entrar).</div>
    <div class="hint">O pagamento fica em Meus pedidos, como Aguardando pagamento, até vencer${p.expira_em ? `, às ${esc(horaCurta(p.expira_em))}` : ''}.</div>
    <div class="act">${p.pix?.qr_code ? '<button type="button" class="btn sec" id="pgPix">Ver o Pix</button>' : p.checkout_url ? '<button type="button" class="btn sec" id="pgAbrir">Abrir o pagamento</button>' : ''}<button type="button" class="btn pri" id="pgDeNovo">Conferir de novo</button></div>`);
  $('pgDeNovo').onclick = () => acompanhar(p, 3);
  if ($('pgPix')) $('pgPix').onclick = () => mostrarPix(p);
  if ($('pgAbrir')) $('pgAbrir').onclick = () => { if (abrirEmAbaNova(p.checkout_url)) esperarOutraAba(p); };
}

async function concluirPago(p) {
  const forma = TIPO_PAG[p.metodo_tipo] || 'Mercado Pago';
  caixaPagamento(`<div class="rv-aviso"><b>Pagamento aprovado</b> (${esc(forma)}, ${esc(dinheiro(p.valor))}). Enviando o seu pedido…</div><div id="cEnvio" aria-live="polite"></div>`);
  pendente = prepararEnvio(p.corpo, p.chave);
  const r = await executarEnvio(pendente, (texto) => { const a = $('cEnvio'); if (a) a.innerHTML = `<div class="rv-aviso">${esc(texto)}</div>`; }, { consultarPrimeiro: true });
  if (r.tipo === 'sessao') return;
  if (r.tipo === 'pedido') {
    pendente = null;
    // O carrinho é o mesmo do pedido pago: esvazia. Se a pessoa mexeu nele depois, fica como está.
    if (JSON.stringify(itensParaApi()) === JSON.stringify(p.corpo.itens)) esvaziar();
    marcarPagamentoAberto(false);
    await vincularPagamento(sessao.token, p.id, r.pedido.id).catch(() => { /* o Expedição recebe pelo aviso do pedido */ });
    sucesso(r.pedido);
    const ok = document.querySelector('#chkBox .ok p'); if (ok) ok.insertAdjacentHTML('beforeend', `<br><span class="tagcg">Pago pelo Mercado Pago · ${esc(forma)}</span>`);
    return;
  }
  if (r.tipo === 'sem_conexao' || (r.tipo === 'erro' && r.podeTentar)) {
    $('cEnvio').innerHTML = `<div class="rv-aviso bad"><b>O pagamento foi aprovado, mas o pedido ainda não chegou à Souza Ribeiro.</b> Confira a conexão e clique em Tentar de novo. Se fechar o portal, o envio continua na próxima vez que você entrar.</div>
      <div class="act"><button type="button" class="btn pri" id="pgTentar">Tentar de novo</button></div>`;
    $('pgTentar').onclick = () => concluirPago(p);
    return;
  }
  // O G360 recusou (preço mudou, sem estoque, cadastro): avisa a equipe pelo Expedição e não tenta sozinho.
  const e = r.erro || {};
  apagarPendente(); pendente = null;
  await falhaPagamento(sessao.token, p.id, e.codigo || r.tipo, e.message || '').catch(() => {});
  $('cEnvio').innerHTML = `<div class="rv-aviso bad"><b>O pagamento foi aprovado, mas o pedido não pôde ser concluído.</b> ${esc(e.message || '')}
    A Souza Ribeiro já foi avisada e vai entrar em contato para resolver (enviar o pedido ou devolver o valor).</div>
    ${r.pendencias?.length ? htmlPendencias(r.pendencias) : ''}
    <div class="hint">Código para o suporte: ${esc([e.codigo, e.requestId].filter(Boolean).join(' · ') || r.tipo)}</div>
    <div class="act"><button type="button" class="btn pri" id="pgF">Fechar</button></div>`;
  $('pgF').onclick = () => fecharModal('mChk');
}

/* ---------- pagamento na outra aba ----------
   Esta aba fica conferindo o pagamento; quando o Mercado Pago aprova, o pedido segue aqui mesmo.
   A aba do Mercado Pago, ao voltar para o portal, vê que esta aba está esperando e só mostra "pode fechar". */
const chaveEspera = (id) => `g360:pagamento-aba:${id}`;
/** Abre o link do Mercado Pago numa aba nova (com "noopener" o navegador devolve null e parecia bloqueado).
 *  Sem aba (bloqueador de janelas), abre nesta mesma. Devolve true quando abriu a aba nova. */
function abrirEmAbaNova(url) {
  let w = null;
  try { w = window.open(url, '_blank'); if (w) w.opener = null; } catch { w = null; }
  if (!w) { location.assign(url); return false; }
  return true;
}
export function abaEsperandoPagamento(id) {
  try { return Date.now() - Number(localStorage.getItem(chaveEspera(id)) || 0) < 12000; } catch { return false; }
}
function esperarOutraAba(p) {
  const pulso = () => { try { localStorage.setItem(chaveEspera(p.id), String(Date.now())); } catch { /* sem storage */ } };
  pulso();
  const timer = setInterval(pulso, 3000);
  const parar = () => { clearInterval(timer); window.removeEventListener('storage', aoVoltar); try { localStorage.removeItem(chaveEspera(p.id)); } catch { /* nada */ } };
  let conferir = null;
  const aoVoltar = (e) => { if (e.key === `g360:pagamento-volta:${p.id}` && conferir) conferir(); };
  window.addEventListener('storage', aoVoltar);
  caixaPagamento(`<div class="rv-aviso"><b>Pague na aba do Mercado Pago que abriu</b> (${esc(dinheiro(p.valor))}). Assim que o pagamento for aprovado, o seu pedido é enviado aqui, sem você precisar fazer mais nada.</div>
    <div class="rv-aviso" id="pgEstado">Aguardando o pagamento…</div>
    <div class="hint">Pode fechar esta janela: o pagamento fica em Meus pedidos, como Aguardando pagamento, até o link vencer${p.expira_em ? `, às ${esc(horaCurta(p.expira_em))}` : ''}.</div>
    <div class="act"><button type="button" class="btn sec" id="pgAbrir">Abrir o pagamento de novo</button><button type="button" class="btn pri" id="pgDeNovo">Já paguei, conferir</button></div>`);
  $('pgAbrir').onclick = () => abrirEmAbaNova(p.checkout_url);
  const fim = Date.now() + 31 * 60_000;
  let rodando = false;
  conferir = async (manual = false) => {
    if (rodando) return; rodando = true;
    if (manual === true && $('pgEstado')) $('pgEstado').textContent = 'Conferindo com o Mercado Pago…';
    let atual = null;
    try { atual = (await situacaoPagamentos(sessao.token, p.id))[0]; } catch { atual = null; }
    rodando = false;
    if (!$('pgEstado') || !sessao.ativa) { parar(); return; }
    if (atual?.status === 'pago' && !atual.pedido_id && atual.corpo) { parar(); concluirPago(atual); return; }
    if (atual && (atual.pedido_id || atual.status === 'cancelado' || atual.status === 'estornado')) { parar(); acompanhar(atual); return; }
    if (Date.now() > fim) { parar(); $('pgEstado').innerHTML = 'O prazo do pagamento terminou. Nenhum pedido foi enviado: você pode tentar de novo pelo carrinho.'; return; }
    // "Já paguei" e o Mercado Pago ainda não aprovou: diz isso (antes, o clique parecia não fazer nada).
    if (manual === true) $('pgEstado').innerHTML = atual
      ? `<b>Ainda não recebemos a confirmação do pagamento</b> (conferido às ${esc(horaCurta(new Date().toISOString()))}). Se você pagou com Pix, pode levar alguns instantes: esta tela confere sozinha.`
      : 'Não foi possível conferir agora. Confira a conexão e tente de novo.';
  };
  $('pgDeNovo').onclick = () => conferir(true);
  (async () => { while ($('pgEstado') && Date.now() < fim + 5000) { await esperar(4000); if (!$('pgEstado')) break; await conferir(); } parar(); })();
}
