/* Painel: aba Kits (decisão da Souza Ribeiro em 02/12/2026).
   A equipe monta o kit no portal: nome, foto, departamento, seção, descrição e as peças (produtos do G360).
   - Kit do portal (sem cadastro no G360): id negativo, aparece no catálogo, na busca e na Minha Lista.
   - Kit do G360: usa o produto kit do G360 só para nome, foto e lugar no catálogo (os 10 marmitex).
   Nos dois, o preço é a soma das peças para cada cliente e, no pedido, o G360 recebe só as peças.
   Quem grava é a função ofertas-g360 (confere o operador e a permissão de Produtos). */
import Decimal from 'decimal.js';
import { chamarOfertas } from '../api/painel.js';
import { buscarProdutosOperador } from '../api/g360.js';
import { supabaseComprador } from '../api/supabase.js';
import { carregarExibicao, categorias, secoesDe } from '../catalogo/exibicao.js';
import { carregarKits, urlFotoKit } from '../catalogo/kits.js';
import { dinheiro } from '../ui/formato.js';
import { esc, toast } from './comum.js';

let alvo = null; let ctx = null; let lista = []; let ed = null;

async function chamar(acao, dados) {
  try { return await chamarOfertas(ctx.token(), acao, dados); }
  catch (e) { if (e.status === 401) ctx.aoSessaoEncerrada(e); throw e; }
}

export async function desenharKitsPainel(el, contexto) {
  alvo = el; ctx = contexto;
  alvo.innerHTML = `<div class="sh"><h3>🧩 Kits</h3><button class="btn pri" id="kNovo" type="button">+ Novo kit</button></div>
    <p class="hint">Monte kits juntando produtos do G360 (ex.: base + tampa, kit limpeza de escritório). Para o cliente aparece um produto só;
    o preço é a <b>soma das peças para ele</b> (com o preço congelado de cada peça) e, no pedido, o G360 recebe <b>só as peças</b>.
    Se uma peça ficar sem estoque, o kit fica indisponível.</p>
    <div id="kEd"></div><div id="kLista"><div class="hint">Carregando…</div></div>`;
  alvo.querySelector('#kNovo').onclick = () => abrirEditor(null);
  await carregarExibicao().catch(() => {});
  await carregar();
}

async function carregar() {
  const box = alvo.querySelector('#kLista');
  try { lista = (await chamar('kits_listar')).dados || []; }
  catch (e) { box.innerHTML = `<div class="rv-aviso bad">${esc(e.message)} <button class="btn sec" id="kDeNovo" type="button">Tentar de novo</button></div>`; box.querySelector('#kDeNovo').onclick = carregar; return; }
  if (!lista.length) { box.innerHTML = '<div class="empty2">Nenhum kit ainda. Toque em <b>+ Novo kit</b>.</div>'; return; }
  box.innerHTML = lista.map((k) => `<div class="crow" data-k="${k.kit_produto_id}" style="${k.ativo ? '' : 'opacity:.6'}">
      <div class="g360-mini">${k.foto ? `<img src="${esc(urlFotoKit(k.foto))}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover;border-radius:8px">` : '<span>🧩</span>'}</div>
      <div class="nm">${esc(k.nome)}<small>Cód. ${esc(k.kit_codigo)} · ${k.kit_produto_id < 0 ? `kit do portal${k.categoria ? ` · ${esc(k.categoria)}${k.secao ? ` › ${esc(k.secao)}` : ''}` : ''}` : 'kit do G360'}${k.ativo ? '' : ' · <b style="color:#ff8a8a">desligado</b>'}</small>
        <small>${(k.pecas || []).map((p) => `${p.quantidade === '1' ? '' : `${esc(p.quantidade)} × `}${esc(p.nome || p.codigo)}`).join(' + ')}</small></div>
      <div></div><div></div>
      <button class="tool ab" data-edit type="button">Editar</button><div></div></div>`).join('');
  box.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => abrirEditor(lista.find((k) => String(k.kit_produto_id) === b.closest('[data-k]').dataset.k)));
}

function opcoesSecao(cat, atual) {
  const secs = cat ? secoesDe(cat) : [];
  return `<option value="">Automática</option>${secs.map((s) => `<option ${s.nome === atual ? 'selected' : ''}>${esc(s.nome)}</option>`).join('')}`;
}

function abrirEditor(k) {
  const doG360 = k ? k.kit_produto_id > 0 : false;
  ed = { k, doG360, pecas: (k?.pecas || []).map((p) => ({ ...p })), foto: k?.foto || null, precos: new Map() };
  const box = alvo.querySelector('#kEd');
  const cats = categorias();
  box.innerHTML = `<div class="panel" style="margin:0 0 14px;padding:14px">
    <h4 style="margin:0 0 10px">${k ? 'Editar kit' : 'Novo kit do portal'}</h4>
    ${doG360 ? `<p class="hint">Kit do G360 (${esc(k.kit_codigo)}): nome, foto e departamento vêm do cadastro dele. Aqui você muda só as peças.</p>` : ''}
    <div class="fgrid" style="display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">
      <label class="fld">Nome do kit<input id="kNome" maxlength="160" value="${esc(k?.nome || '')}" ${doG360 ? '' : 'placeholder="Ex.: Kit Marmitex 3D Ultra (base + tampa) 100 un"'}></label>
      ${doG360 ? '' : `<label class="fld">Código no portal<input id="kCod" maxlength="39" value="${esc(k?.kit_codigo || '')}" placeholder="Deixe vazio para criar"></label>
      <label class="fld">Departamento<select id="kCat"><option value="">Escolha…</option>${cats.map((c) => `<option ${c === k?.categoria ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
      <label class="fld">Seção<select id="kSec">${opcoesSecao(k?.categoria, k?.secao)}</select></label>`}
    </div>
    ${doG360 ? '' : `<label class="fld" style="margin-top:10px">Descrição (opcional)<textarea id="kDesc" maxlength="1500" rows="3">${esc(k?.descricao || '')}</textarea></label>
    <div style="display:flex;gap:12px;align-items:center;margin-top:10px;flex-wrap:wrap">
      <div id="kFotoV" class="g360-mini" style="width:88px;height:88px">${ed.foto ? `<img src="${esc(urlFotoKit(ed.foto))}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:8px">` : '<span>Sem foto</span>'}</div>
      <label class="btn sec" style="cursor:pointer">📷 ${ed.foto ? 'Trocar foto' : 'Enviar foto'}<input id="kFoto" type="file" accept="image/jpeg,image/png,image/webp" hidden></label>
      <span class="hint" id="kFotoMsg" style="margin:0">JPG, PNG ou WebP. A foto é ajustada para até 1000 px.</span>
    </div>`}
    <h4 style="margin:16px 0 6px">Peças <small class="hint">(produtos do G360 que vão no pedido)</small></h4>
    <div id="kPecas"></div>
    <div style="display:flex;gap:8px;margin-top:8px"><input id="kBusca" placeholder="Buscar produto do G360 (nome ou código)" style="flex:1;min-height:44px"><button class="btn sec" id="kBuscar" type="button">Buscar</button></div>
    <div id="kAchados"></div>
    <div id="kSoma" class="hint" style="margin-top:8px"></div>
    <label style="display:flex;gap:8px;align-items:center;margin-top:10px"><input type="checkbox" id="kAtivo" ${k?.ativo === false ? '' : 'checked'}> Kit ligado (aparece no portal)</label>
    <div id="kMsg"></div>
    <div class="act" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
      <button class="btn pri" id="kSalvar" type="button">Salvar kit</button>
      <button class="btn sec" id="kCancelar" type="button">Cancelar</button>
      ${k ? '<button class="btn sec" id="kApagar" type="button" style="margin-left:auto">Apagar kit</button>' : ''}
    </div></div>`;
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  box.querySelector('#kCat')?.addEventListener('change', (e) => { box.querySelector('#kSec').innerHTML = opcoesSecao(e.target.value, ''); });
  box.querySelector('#kCancelar').onclick = () => { box.innerHTML = ''; ed = null; };
  box.querySelector('#kBuscar').onclick = buscar;
  box.querySelector('#kBusca').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); buscar(); } };
  box.querySelector('#kFoto')?.addEventListener('change', enviarFoto);
  box.querySelector('#kSalvar').onclick = salvar;
  box.querySelector('#kApagar')?.addEventListener('click', apagar);
  desenharPecas();
  if (ed.pecas.length) atualizarPrecos();
}

function desenharPecas() {
  const box = alvo.querySelector('#kPecas');
  if (!ed.pecas.length) { box.innerHTML = '<div class="hint">Nenhuma peça ainda. Busque abaixo e toque em <b>+ Adicionar</b>.</div>'; desenharSoma(); return; }
  box.innerHTML = ed.pecas.map((p, i) => {
    const q = ed.precos.get(Number(p.produto_id));
    return `<div class="crow" data-i="${i}"><div></div><div class="nm">${esc(p.nome || p.codigo)}<small>Cód. ${esc(p.codigo)}${q ? ` · tabela ${esc(dinheiro(q.preco))} · disponível ${esc(String(q.quantidade_disponivel ?? '—'))}` : ''}</small></div>
      <label class="g">Qtd.<input type="number" min="1" max="9999" step="1" inputmode="numeric" value="${esc(p.quantidade)}" data-q style="width:80px;min-height:40px"></label><div></div>
      <button class="rm" data-rm type="button" title="Tirar peça" aria-label="Tirar peça">×</button><div></div></div>`;
  }).join('');
  box.querySelectorAll('[data-q]').forEach((inp) => inp.oninput = () => { const i = Number(inp.closest('[data-i]').dataset.i); ed.pecas[i].quantidade = String(Math.max(1, Math.min(9999, parseInt(inp.value, 10) || 1))); desenharSoma(); });
  box.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => { ed.pecas.splice(Number(b.closest('[data-i]').dataset.i), 1); desenharPecas(); });
  desenharSoma();
}

function desenharSoma() {
  const el = alvo.querySelector('#kSoma'); if (!el) return;
  if (!ed.pecas.length) { el.textContent = ''; return; }
  const faltam = ed.pecas.some((p) => !ed.precos.get(Number(p.produto_id))?.preco);
  if (faltam) { el.textContent = 'Consultando o preço de tabela das peças…'; return; }
  const soma = ed.pecas.reduce((t, p) => t.plus(new Decimal(String(ed.precos.get(Number(p.produto_id)).preco)).times(Number(p.quantidade))), new Decimal(0));
  const cabe = ed.pecas.map((p) => { const d = ed.precos.get(Number(p.produto_id)).quantidade_disponivel; return d == null ? null : Math.floor(Number(d) / Number(p.quantidade)); }).filter((x) => x !== null);
  el.innerHTML = `Preço de tabela do kit (soma das peças): <b>${esc(dinheiro(soma.toFixed(2)))}</b>${cabe.length ? ` · dá para montar <b>${Math.max(0, Math.min(...cabe))}</b>` : ''}. Cliente com preço congelado nas peças paga a soma dos congelados dele.`;
}

async function atualizarPrecos() {
  const faltam = ed.pecas.map((p) => String(p.codigo)).filter((c, i) => c && !ed.precos.has(Number(ed.pecas[i].produto_id)));
  if (!faltam.length) { desenharPecas(); return; }
  try {
    const { dados } = await buscarProdutosOperador(ctx.token(), { codigos: faltam.slice(0, 50), limite: 50 });
    (dados || []).forEach((p) => ed.precos.set(Number(p.id), p));
  } catch (e) { if (e.status === 401) ctx.aoSessaoEncerrada(e); }
  if (ed) desenharPecas();
}

async function buscar() {
  const q = alvo.querySelector('#kBusca').value.trim();
  const box = alvo.querySelector('#kAchados');
  if (q.length < 2) { box.innerHTML = '<div class="hint">Digite pelo menos 2 letras.</div>'; return; }
  box.innerHTML = '<div class="hint">Buscando…</div>';
  try {
    const { dados } = await buscarProdutosOperador(ctx.token(), { q, limite: 20 });
    if (!dados?.length) { box.innerHTML = '<div class="hint">Nada encontrado no G360.</div>'; return; }
    box.innerHTML = dados.map((p) => `<div class="crow" data-id="${p.id}"><div></div><div class="nm">${esc(p.nome)}<small>Cód. ${esc(p.codigo)} · tabela ${esc(dinheiro(p.preco))} · disponível ${esc(String(p.quantidade_disponivel ?? '—'))}</small></div><div></div><div></div><button class="tool ab" data-add type="button">+ Adicionar</button><div></div></div>`).join('');
    box.querySelectorAll('[data-add]').forEach((b) => b.onclick = () => {
      const p = dados.find((x) => String(x.id) === b.closest('[data-id]').dataset.id);
      if (ed.k && ed.k.kit_produto_id === Number(p.id)) { toast('O kit não pode ser peça dele mesmo.'); return; }
      const ja = ed.pecas.find((x) => Number(x.produto_id) === Number(p.id));
      if (ja) ja.quantidade = String(Number(ja.quantidade) + 1);
      else if (ed.pecas.length >= 10) { toast('O kit pode ter até 10 peças.'); return; }
      else ed.pecas.push({ produto_id: Number(p.id), codigo: String(p.codigo), nome: p.nome, quantidade: '1' });
      ed.precos.set(Number(p.id), p);
      desenharPecas(); toast('Peça adicionada');
    });
  } catch (e) { if (e.status === 401) { ctx.aoSessaoEncerrada(e); return; } box.innerHTML = `<div class="rv-aviso bad">${esc(e.message)}</div>`; }
}

function carregarImagem(arq) {
  return new Promise((ok, falha) => { const u = URL.createObjectURL(arq); const img = new Image(); img.onload = () => { URL.revokeObjectURL(u); ok(img); }; img.onerror = () => { URL.revokeObjectURL(u); falha(new Error('Não deu para abrir essa imagem.')); }; img.src = u; });
}
async function enviarFoto(ev) {
  const arq = ev.target.files?.[0]; if (!arq) return;
  const msg = alvo.querySelector('#kFotoMsg'); msg.textContent = 'Enviando…';
  try {
    const img = await carregarImagem(arq);
    let w = img.naturalWidth; let h = img.naturalHeight; const max = 1000;
    if (Math.max(w, h) > max) { const f = max / Math.max(w, h); w = Math.round(w * f); h = Math.round(h * f); }
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const c2 = cv.getContext('2d'); c2.fillStyle = '#ffffff'; c2.fillRect(0, 0, w, h); c2.drawImage(img, 0, 0, w, h);
    const blob = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.86));
    if (!blob || blob.size > 3 * 1024 * 1024) throw new Error('A foto ficou grande demais. Use uma imagem menor.');
    const up = (await chamar('kits_foto_url', { tipo: 'image/jpeg', tamanho: blob.size })).dados;
    const { error } = await supabaseComprador().storage.from('portal-kits').uploadToSignedUrl(up.caminho, up.token, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
    if (error) throw new Error('Não foi possível enviar a foto agora. Tente de novo em instantes.');
    ed.foto = up.caminho;
    alvo.querySelector('#kFotoV').innerHTML = `<img src="${esc(urlFotoKit(ed.foto))}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:8px">`;
    msg.textContent = 'Foto pronta. Toque em Salvar kit.';
  } catch (e) { msg.textContent = e.message; }
  finally { ev.target.value = ''; }
}

async function salvar() {
  const b = alvo.querySelector('#kSalvar'); const msg = alvo.querySelector('#kMsg');
  const k = ed.k;
  const dados = {
    kit_produto_id: k?.kit_produto_id ?? null,
    kit_codigo: ed.doG360 ? k.kit_codigo : (alvo.querySelector('#kCod')?.value || '').trim(),
    nome: alvo.querySelector('#kNome').value.trim(),
    categoria: alvo.querySelector('#kCat')?.value || null,
    secao: alvo.querySelector('#kSec')?.value || null,
    descricao: alvo.querySelector('#kDesc')?.value.trim() || null,
    foto: ed.foto, ativo: alvo.querySelector('#kAtivo').checked,
    pecas: ed.pecas.map((p) => ({ produto_id: Number(p.produto_id), codigo: p.codigo, nome: p.nome, quantidade: String(p.quantidade) })),
  };
  b.disabled = true; msg.innerHTML = '';
  try {
    await chamar('kits_salvar', dados);
    toast('Kit salvo ✓');
    alvo.querySelector('#kEd').innerHTML = ''; ed = null;
    await carregarKits(true);
    await carregar();
  } catch (e) { msg.innerHTML = `<div class="rv-aviso bad" style="margin-top:10px">${esc(e.message)}</div>`; }
  finally { b.disabled = false; }
}

async function apagar(ev) {
  const b = ev.currentTarget;
  if (b.dataset.conf !== '1') { b.dataset.conf = '1'; b.textContent = 'Confirmar: apagar o kit'; return; }
  b.disabled = true;
  try {
    await chamar('kits_apagar', { kit_produto_id: ed.k.kit_produto_id });
    toast('Kit apagado');
    alvo.querySelector('#kEd').innerHTML = ''; ed = null;
    await carregarKits(true); await carregar();
  } catch (e) { b.disabled = false; alvo.querySelector('#kMsg').innerHTML = `<div class="rv-aviso bad">${esc(e.message)}</div>`; }
}
