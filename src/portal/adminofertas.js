/* Painel: aba Ofertas — limite por cliente nas ofertas (decisão da Souza Ribeiro em 30/11/2026).
   A equipe busca o produto no G360, digita o máximo por cliente (na unidade base) e o período.
   Quem grava é a função ofertas-g360 (confere o operador e a permissão de Produtos).
   A promoção em si (preço e quantidade total) continua cadastrada no G360. */
import { chamarOfertas } from '../api/painel.js';
import { buscarProdutosOperador } from '../api/g360.js';
import { esc, toast } from './comum.js';
import { dataBr } from '../ui/formato.js';

let alvo = null; let ctx = null; let lista = []; let hoje = '';

const qtd = (v) => String(Number(v)).replace('.', ',');
function situacao(l) {
  if (l.fim < hoje) return '<span class="tagcg" style="opacity:.6">Terminou</span>';
  if (l.inicio > hoje) return '<span class="tagcg">Agendada</span>';
  return '<span class="tagcg" style="background:rgba(80,200,120,.18)">Valendo</span>';
}

async function chamar(acao, dados) {
  try { return await chamarOfertas(ctx.token(), acao, dados); }
  catch (e) { if (e.status === 401) ctx.aoSessaoEncerrada(e); throw e; }
}

async function carregar() {
  alvo.querySelector('#ofLista').innerHTML = '<div class="hint">Carregando…</div>';
  try {
    const r = await chamar('listar');
    lista = r.dados || []; hoje = r.hoje || new Date().toISOString().slice(0, 10);
    desenharLista();
  } catch (e) { alvo.querySelector('#ofLista').innerHTML = `<div class="rv-aviso bad">${esc(e.message)} <button class="btn sec" id="ofDeNovo" type="button">Tentar de novo</button></div>`; alvo.querySelector('#ofDeNovo').onclick = carregar; }
}

function desenharLista() {
  const el = alvo.querySelector('#ofLista');
  if (!lista.length) { el.innerHTML = '<div class="empty2">Nenhum limite cadastrado. Busque um produto acima para colocar o primeiro.</div>'; return; }
  el.innerHTML = `<div class="of-tab">${lista.map((l) => `<div class="of-lin" data-p="${l.produto_id}">
      <div class="of-n"><b>${esc(l.codigo || String(l.produto_id))}</b> · ${esc(l.nome || '')}<small>${esc(dataBr(l.inicio))} a ${esc(dataBr(l.fim))} ${situacao(l)}</small></div>
      <div class="of-m"><b>${esc(qtd(l.maximo))}</b><small>por cliente</small></div>
      <div class="of-a"><button class="btn sec" type="button" data-ed>Alterar</button><button class="btn sec" type="button" data-rm>Tirar</button></div></div>`).join('')}</div>`;
  el.querySelectorAll('.of-lin').forEach((row) => {
    const l = lista.find((x) => String(x.produto_id) === row.dataset.p);
    row.querySelector('[data-ed]').onclick = () => preencher({ id: l.produto_id, codigo: l.codigo, nome: l.nome }, l);
    row.querySelector('[data-rm]').onclick = async (ev) => {
      const b = ev.currentTarget; b.disabled = true;
      try { await chamar('remover', { produto_id: l.produto_id }); toast('Limite retirado.'); await carregar(); } catch (e) { toast(e.message); b.disabled = false; }
    };
  });
}

let escolhido = null;
function preencher(p, l = null) {
  escolhido = p;
  const f = alvo.querySelector('#ofForm');
  f.hidden = false;
  f.querySelector('#ofProd').innerHTML = `<b>${esc(p.codigo || String(p.id))}</b> · ${esc(p.nome || '')}`;
  f.querySelector('#ofMax').value = l ? qtd(l.maximo) : '';
  f.querySelector('#ofIni').value = l?.inicio || hoje;
  f.querySelector('#ofFim').value = l?.fim || '';
  f.querySelector('#ofErr').textContent = '';
  f.querySelector('#ofMax').focus();
}

async function buscar() {
  const q = alvo.querySelector('#ofQ').value.trim();
  const res = alvo.querySelector('#ofRes');
  if (q.length < 2) { res.innerHTML = '<div class="hint">Digite pelo menos 2 letras ou o código.</div>'; return; }
  res.innerHTML = '<div class="hint">Buscando no G360…</div>';
  try {
    const { dados } = await buscarProdutosOperador(ctx.token(), { q, limite: 10 });
    res.innerHTML = (dados || []).length ? dados.map((p) => `<button type="button" class="of-res" data-id="${p.id}"><b>${esc(p.codigo || '')}</b> ${esc(p.nome || '')}</button>`).join('') : '<div class="hint">Nenhum produto encontrado.</div>';
    res.querySelectorAll('.of-res').forEach((b) => { b.onclick = () => { const p = dados.find((x) => String(x.id) === b.dataset.id); res.innerHTML = ''; preencher(p, lista.find((x) => x.produto_id === p.id)); }; });
  } catch (e) { if (e.status === 401) { ctx.aoSessaoEncerrada(e); return; } res.innerHTML = `<div class="rv-aviso bad">${esc(e.message)}</div>`; }
}

async function salvar() {
  const f = alvo.querySelector('#ofForm'); const err = f.querySelector('#ofErr');
  const maximo = f.querySelector('#ofMax').value.trim().replace(',', '.');
  const inicio = f.querySelector('#ofIni').value; const fim = f.querySelector('#ofFim').value;
  if (!/^[0-9]{1,7}(\.[0-9]{1,4})?$/.test(maximo) || Number(maximo) <= 0) { err.textContent = 'Digite o máximo por cliente (um número maior que zero).'; return; }
  if (!inicio || !fim) { err.textContent = 'Escolha as datas de início e fim.'; return; }
  if (fim < inicio) { err.textContent = 'A data de fim tem de ser depois do início.'; return; }
  const b = f.querySelector('#ofSalvar'); b.disabled = true; err.textContent = '';
  try {
    await chamar('salvar', { produto_id: escolhido.id, codigo: escolhido.codigo || '', nome: escolhido.nome || '', maximo, inicio, fim });
    toast('Limite salvo. Vale no portal em até 2 minutos.');
    f.hidden = true; alvo.querySelector('#ofQ').value = '';
    await carregar();
  } catch (e) { err.textContent = e.message; } finally { b.disabled = false; }
}

export function desenharOfertasPainel(el, contexto) {
  alvo = el; ctx = contexto;
  if (!el.dataset.ok) {
    el.dataset.ok = '1';
    el.innerHTML = `<h3 style="margin-top:0">🏷️ Limite por cliente nas ofertas</h3>
      <p class="hint">Defina quanto cada cliente pode levar de um produto no período. O portal soma o que está no carrinho com o que o cliente já pediu pelo portal nesse período (pedidos cancelados não contam) e não deixa passar do limite. A conta é na unidade do produto: uma caixa com 12 conta como 12.<br>
      O preço da oferta e a quantidade total da promoção continuam no cadastro da promoção no G360. Pedido lançado direto no G360 não entra na conta.</p>
      <div class="afil"><div class="search" style="max-width:420px"><svg class="ic" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input id="ofQ" type="search" placeholder="Buscar produto por nome ou código" maxlength="60"></div>
        <button class="btn pri" id="ofBuscar" type="button" style="height:36px">Buscar</button></div>
      <div id="ofRes" class="of-resl"></div>
      <div id="ofForm" class="panel" hidden style="margin:10px 0">
        <div id="ofProd" style="margin-bottom:8px"></div>
        <div class="afil" style="align-items:flex-end">
          <label class="fld">Máximo por cliente<input id="ofMax" type="text" inputmode="decimal" maxlength="12" placeholder="Ex.: 10"></label>
          <label class="fld">De<input id="ofIni" type="date"></label>
          <label class="fld">Até<input id="ofFim" type="date"></label>
          <button class="btn pri" id="ofSalvar" type="button" style="height:44px">Salvar limite</button>
          <button class="btn sec" id="ofCancelar" type="button" style="height:44px">Cancelar</button></div>
        <p class="hint" style="color:#ff8a8a" id="ofErr" aria-live="polite"></p></div>
      <div id="ofLista"></div>
      <style>.of-lin{display:flex;gap:12px;align-items:center;padding:10px 0;border-bottom:1px solid rgba(255,255,255,.08);flex-wrap:wrap}
        .of-n{flex:1 1 240px}.of-n small{display:block;margin-top:2px}.of-m{text-align:center;min-width:80px}.of-m small{display:block}
        .of-a{display:flex;gap:6px}.of-a .btn{min-height:44px}.of-resl{display:flex;flex-direction:column;gap:4px;margin:6px 0}
        .of-res{text-align:left;min-height:44px;padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.12);background:transparent;color:inherit;cursor:pointer}
        .fld{display:flex;flex-direction:column;gap:4px;font-size:13px}.fld input{min-height:44px}</style>`;
    el.querySelector('#ofBuscar').onclick = buscar;
    el.querySelector('#ofQ').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); buscar(); } });
    el.querySelector('#ofSalvar').onclick = salvar;
    el.querySelector('#ofCancelar').onclick = () => { el.querySelector('#ofForm').hidden = true; };
  }
  carregar();
}
