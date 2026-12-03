/* Painel → Clientes → "Carteira do portal" (pré-cadastro em lote, decisão da Souza Ribeiro em 27/11/2026).
 *
 * 1. Importar: a equipe escolhe os dois arquivos do lote (Clientes_para_Cadastro.csv e
 *    Minha_Lista_e_Precos_Congelados.csv). Eles são lidos aqui no navegador e vão para o Supabase
 *    pela função precadastro-g360: lista de clientes, Minha Lista e os preços que vão ser congelados.
 * 2. Congelar no G360: com o login do operador, o painel grava cada preço com
 *    POST operadores/clientes/{cliente}/precos-congelados (o G360 confere cada um), no ritmo do limite da API.
 *    O andamento fica no Supabase, então dá para pausar, fechar e continuar depois.
 * 3. O cliente da lista cria a senha no "Quero ser cliente" (ou "Pedir acesso") e entra na hora
 *    (função cadastro-g360). Quem já entrou no portal aparece como "Entrou".
 */
import { buscarProdutosOperador, consultarPrecosOperador, incluirPrecoCongelado, alterarPrecoCongelado, encerrarPrecoCongelado, listarPrecosCongelados, interpretarErro, ErroApi } from '../api/g360.js';
import { comEspera } from './lotesfotos.js';
import { dinheiro, numeroPainel } from '../ui/formato.js';
import { $, esc, toast } from './comum.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const semAcento = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const dataBr = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '—');
const isoDeBr = (t) => { const m = String(t || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
const valorPonto = (t) => String(t || '').trim().replace(/\./g, '').replace(',', '.');
const POR_PAGINA = 50;
const RITMO_MS = 400; // ≈150 gravações por minuto: sobra limite da API (240/min) para o resto da equipe

/** CSV com ";" (o Excel do Brasil), com aspas. Devolve linhas como objetos pelo cabeçalho. */
export function lerCsv(texto) {
  const t = texto.replace(/^﻿/, '');
  const linhas = []; let campo = ''; let linha = []; let aspas = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (aspas) {
      if (c === '"' && t[i + 1] === '"') { campo += '"'; i++; } else if (c === '"') aspas = false; else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === ';') { linha.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      linha.push(campo); campo = ''; if (linha.some((x) => x !== '')) linhas.push(linha); linha = [];
    } else campo += c;
  }
  if (campo || linha.length) { linha.push(campo); if (linha.some((x) => x !== '')) linhas.push(linha); }
  const [cab, ...resto] = linhas;
  if (!cab) return [];
  const nomes = cab.map((n) => n.trim());
  return resto.map((l) => Object.fromEntries(nomes.map((n, i) => [n, (l[i] ?? '').trim()])));
}

/** Arquivo em UTF-8 ou no padrão do Excel/G360 (Windows-1252, com acentos). */
async function textoArquivo(f) {
  const buf = await f.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); }
}
const chaveCol = (n) => semAcento(n).replace(/[^a-z0-9]/g, '');
/** Exportação de clientes do G360 (Código; CPF/CNPJ; Nome; …; Cidade; …) no formato do arquivo 1 do lote. null = não é. */
export function clientesDoG360(linhas) {
  if (!linhas.length) return null;
  const mapa = Object.fromEntries(Object.keys(linhas[0]).map((k) => [chaveCol(k), k]));
  const k = (n) => mapa[n];
  if (!k('codigo') || !k('cpfcnpj') || !k('nome')) return null;
  return linhas.map((r) => ({
    cod_cliente: r[k('codigo')] ?? '', cnpj_cpf: r[k('cpfcnpj')] ?? '', cliente: r[k('nomefantasia')] || r[k('nome')] || '',
    cidade: r[k('cidade')] ?? '', bairro: r[k('bairro')] ?? '', ultima_compra: '',
    vendedores: [r[k('vendedor')], r[k('vendedor2')]].filter((v) => v && v.trim()).join(', '),
  }));
}
/** Linha de cliente que dá para importar: código numérico e CPF (11) ou CNPJ (14), letras e números. */
export function clienteValido(r) {
  const doc = String(r.cnpj_cpf || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[1-9]\d*$/.test(String(r.cod_cliente || '').trim()) && (doc.length === 11 || doc.length === 14);
}

/**
 * o: { alvo, pre(acao, dados) (função precadastro-g360), token(), limiteMargem(), montarLista(cliente), painelCondicoes(alvo, codigo), aoSessaoEncerrada(e) }
 */
export function desenharPreCadastro(o) {
  const alvo = o.alvo;
  const st = { lista: null, sem: [], aba: 'meus', q: '', filtro: '', curva: '', tipo: '', pagina: 1, cfg: null, rodando: false, pausar: false, vendRef: null };

  async function carregar() {
    alvo.innerHTML = '<div class="empty2">Carregando a carteira…</div>';
    try {
      const [r, c] = await Promise.all([o.pre('pre_listar'), o.pre('pre_config_ler').catch(() => null)]);
      st.lista = r.dados || []; st.cfg = c?.dados || null; st.recorte = r.recorte || null; st.sem = r.sem_vendedor || []; st.credito = r.credito || null;
    } catch (e) { alvo.innerHTML = `<div class="empty2">${esc(e.message)}</div>`; return; }
    pintar();
  }

  const situacao = (c) => (c.pedidos ? 'comprou' : c.entrou_em || c.senha_criada_em ? 'entrou' : 'nao');
  const ROTULO = { comprou: ['Comprou pelo portal', 'var(--lima)'], entrou: ['Entrou no portal', '#7fd3ff'], nao: ['Ainda não entrou', 'var(--tx3)'] };

  /** CPF/CNPJ com mais de uma ficha na carteira: no cadastro o portal não sabe qual usar e manda para a equipe. */
  function repetidos() {
    const por = new Map();
    for (const c of st.lista || []) { const d = String(c.documento || ''); if (!d) continue; if (!por.has(d)) por.set(d, []); por.get(d).push(c); }
    return [...por.entries()].filter(([, v]) => v.length > 1).sort((a, b) => String(a[1][0].nome).localeCompare(String(b[1][0].nome)));
  }
  const tipoDoc = (c) => c.tipo || (String(c.documento || '').length === 11 ? 'CPF' : 'CNPJ');
  const docFmt = (d) => (d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : d);

  function painelRepetidos() {
    const box = $('preBox');
    if (box.dataset.tipo === 'dup' && box.innerHTML) { box.innerHTML = ''; box.dataset.tipo = ''; return; }
    box.dataset.tipo = 'dup';
    const g = repetidos();
    if (!g.length) { box.innerHTML = '<div class="okmsg" style="margin-top:10px">Nenhum CPF/CNPJ repetido na carteira.</div>'; return; }
    box.innerHTML = `<div class="panel" style="margin:12px 0 0;padding:12px 14px">
      <b>⚠ Documentos repetidos (${g.length})</b>
      <small class="hint" style="display:block;margin:2px 0 8px">Estes CPFs/CNPJs têm mais de uma ficha. No cadastro, o portal não sabe qual usar e o pedido cai para a equipe. E o G360 só libera a senha quando o documento tem <b>uma única ficha ativa</b>. Para cada um: no G360, deixe ativa só a ficha certa e inative as outras; depois toque em <b>✓ Esta é a certa</b> aqui. As outras fichas saem da carteira do portal e o cliente passa a entrar direto.</small>
      <button class="btn sec" id="preDupCsv" type="button" style="height:36px;margin-bottom:8px">⬇ Baixar lista (Excel)</button>
      ${g.map(([doc, fs]) => `<div style="border-top:1px solid var(--ln, rgba(255,255,255,.08));padding:8px 0">
        <div><b>${esc(docFmt(doc))}</b> <small class="hint">· ${fs.length} fichas</small></div>
        ${fs.map((c) => `<div class="row" style="gap:8px;align-items:center;flex-wrap:wrap;margin:4px 0">
          <span style="min-width:70px"><b>${esc(String(c.comprador_codigo))}</b></span>
          <span style="flex:1;min-width:160px">${esc(c.nome || '')}<small class="hint" style="display:block">${esc(c.cidade || '')}${situacao(c) !== 'nao' ? ' · <b style="color:var(--lima)">já entrou no portal</b>' : ''}</small></span>
          <button class="btn sec" type="button" style="min-height:44px" data-certa="${esc(String(c.comprador_codigo))}" data-doc="${esc(doc)}">✓ Esta é a certa</button></div>`).join('')}
      </div>`).join('')}
      <div id="preDupRes" aria-live="polite"></div></div>`;
    $('preDupCsv').onclick = () => {
      const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const linhasCsv = ['CPF/CNPJ;Código da ficha;Nome;Cidade;Já entrou no portal'];
      g.forEach(([doc, fs]) => fs.forEach((c) => linhasCsv.push([q(docFmt(doc)), c.comprador_codigo, q(c.nome), q(c.cidade), situacao(c) !== 'nao' ? 'Sim' : 'Não'].join(';'))));
      const url = URL.createObjectURL(new Blob(['\ufeff' + linhasCsv.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a'); a.href = url; a.download = 'documentos_repetidos.csv'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    box.querySelectorAll('[data-certa]').forEach((b) => {
      b.onclick = async () => {
        if (b.dataset.conf !== '1') { b.dataset.conf = '1'; b.textContent = 'Toque de novo para confirmar'; setTimeout(() => { if (b.isConnected && b.dataset.conf === '1') { b.dataset.conf = ''; b.textContent = '✓ Esta é a certa'; } }, 5000); return; }
        b.disabled = true; b.textContent = 'Gravando…';
        try {
          const r = await o.pre('pre_ficha_certa', { documento: b.dataset.doc, comprador: Number(b.dataset.certa) });
          toast(`Ficha ${b.dataset.certa} mantida; ${r.removidas} ${r.removidas === 1 ? 'ficha saiu' : 'fichas saíram'} da carteira ✓`);
          await carregar();
          if ($('preBox')) { $('preBox').dataset.tipo = ''; painelRepetidos(); }
        } catch (e) { b.disabled = false; b.dataset.conf = ''; b.textContent = '✓ Esta é a certa'; $('preDupRes').innerHTML = `<div class="okmsg bad">${esc(e.message)}</div>`; }
      };
    });
  }

  function pintar() {
    const l = st.lista || [];
    const nDup = !st.recorte ? repetidos().length : 0;
    const soma = (k) => l.reduce((s, c) => s + Number(c[k] || 0), 0);
    const nEntrou = l.filter((c) => situacao(c) !== 'nao').length;
    const pend = soma('cong_pendentes'); const grav = soma('cong_gravados'); const fora = soma('cong_fora');
    // Vendedor (não é administrador do painel): a função já mandou só os clientes da carteira dele no G360.
    const rec = st.recorte; const adm = !rec;
    const notaRecorte = rec ? `<div class="hint" style="margin:6px 0 0">${rec.carteira?.length
      ? `Em <b>Meus clientes</b> ficam os clientes de <b>${esc(rec.carteira.map((v) => v.nome).join(', '))}</b>. Em <b>Sem vendedor</b>, procure os seus clientes e toque em <b>🙋 Sou o vendedor</b>: eles passam para a sua carteira e o faturamento deles entra no seu Painel de vendas.`
      : 'Seu usuário não está ligado a nenhum vendedor no G360, então não dá para marcar clientes. Peça ao administrador para ligar o seu usuário ao seu vendedor no G360.'}</div>
      <div class="ltabs" style="margin:10px 0 0"><button type="button" data-pre-aba="meus" class="${st.aba === 'meus' ? 'on' : ''}">Meus clientes (${(st.lista || []).length})</button><button type="button" data-pre-aba="sem" class="${st.aba === 'sem' ? 'on' : ''}">Sem vendedor (${st.sem.length})</button></div>` : '';
    alvo.innerHTML = `<div class="panel" style="margin:12px 16px;padding:14px 16px">
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b style="font-size:16px">👥 Carteira do portal</b>
          <span class="hint" style="margin:0">${l.length} cliente${l.length === 1 ? '' : 's'} · <b style="color:var(--lima)">${nEntrou} já entraram</b> · ${l.length - nEntrou} ainda não</span>
          <span style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap">
            ${grav && adm ? '<button class="tool ab" id="preMg" type="button">📉 Margem dos congelados</button>' : ''}
            ${grav && adm ? '<button class="tool ab" id="preLimpa" type="button">🧹 Congelados iguais ou abaixo da tabela</button>' : ''}
            ${nDup ? `<button class="tool ab" id="preDup" type="button">⚠ Repetidos (${nDup})</button>` : ''}
            ${adm ? '<button class="tool ab" id="preImp" type="button">📥 Importar lote</button>' : ''}
            ${pend && adm ? `<button class="btn pri" id="preCong" type="button" style="height:36px">❄ Congelar no G360 (${pend.toLocaleString('pt-BR')} pendentes)</button>` : ''}</span></div>
        ${l.length ? `<div class="hint" style="margin:6px 0 0">Preços do lote: <b style="color:var(--lima)">${grav.toLocaleString('pt-BR')} congelados no G360</b> · ${pend.toLocaleString('pt-BR')} pendentes${fora ? ` · ${fora.toLocaleString('pt-BR')} ficaram de fora (veja em ❄ Preços do cliente)` : ''}</div>` : ''}
        ${notaRecorte}
        ${adm ? `<label class="isen" style="margin-top:8px"><input type="checkbox" id="preTrava" ${st.cfg?.pre_conferir_contato ? 'checked' : ''}> No "Quero ser cliente", só criar a senha se o WhatsApp ou o e-mail digitado for o da ficha no G360</label>` : ''}
        <div class="hint" style="margin:2px 0 0">Quem está nesta lista cria a senha no próprio formulário ("Quero ser cliente" ou "Pedir acesso") e já entra vendo a Produtos recorrentes e os preços dele, sem e-mail e sem aprovação.</div>
        <div id="preBox" aria-live="polite"></div></div>
      ${rec && st.aba === 'sem' ? `<div class="afil" style="padding:0 16px"><div class="search"><input id="preQ" type="search" placeholder="Buscar cliente sem vendedor (nome, código, CNPJ/CPF ou cidade)…" value="${esc(st.q)}" aria-label="Buscar cliente sem vendedor"></div></div><div id="preLinhas"></div>`
      : l.length ? `<div class="afil" style="padding:0 16px"><div class="search"><input id="preQ" type="search" placeholder="Buscar por nome, código, CNPJ/CPF, cidade ou vendedor…" value="${esc(st.q)}" aria-label="Buscar cliente da carteira"></div>
        <select id="preF" aria-label="Situação"><option value="">Todos</option><option value="nao" ${st.filtro === 'nao' ? 'selected' : ''}>Ainda não entraram</option><option value="entrou" ${st.filtro === 'entrou' ? 'selected' : ''}>Entraram</option><option value="comprou" ${st.filtro === 'comprou' ? 'selected' : ''}>Compraram pelo portal</option><option value="pend" ${st.filtro === 'pend' ? 'selected' : ''}>Com preço pendente</option>${adm ? `<option value="semv" ${st.filtro === 'semv' ? 'selected' : ''}>Sem vendedor</option>` : ''}</select>
        <select id="preCv" aria-label="Curva do cliente"><option value="">Todas as curvas</option>${['A', 'B', 'C'].map((k) => `<option value="${k}" ${st.curva === k ? 'selected' : ''}>Curva ${k} (${l.filter((c) => c.curva === k).length})</option>`).join('')}</select>
        <select id="preTp" aria-label="CPF ou CNPJ"><option value="">CPF e CNPJ</option>${['CPF', 'CNPJ'].map((k) => `<option value="${k}" ${st.tipo === k ? 'selected' : ''}>Só ${k} (${l.filter((c) => tipoDoc(c) === k).length})</option>`).join('')}</select></div>
        <div id="preLinhas"></div>` : (adm ? '<div class="empty2" style="margin:0 16px 16px">Nenhum cliente na carteira ainda. Clique em "📥 Importar lote" e escolha os dois arquivos do lote.</div>' : '<div class="empty2" style="margin:0 16px 16px">Nenhum cliente da sua carteira está nesta lista.</div>')}`;
    $('preImp')?.addEventListener('click', abrirImportar);
    $('preDup')?.addEventListener('click', painelRepetidos);
    $('preMg')?.addEventListener('click', painelMargem);
    $('preLimpa')?.addEventListener('click', painelLimpeza);
    $('preCong')?.addEventListener('click', abrirCongelar);
    if ($('preTrava')) $('preTrava').onchange = async (e) => {
      const v = e.target.checked; e.target.disabled = true;
      try { st.cfg = (await o.pre('pre_config_salvar', { pre_conferir_contato: v })).dados; toast(v ? 'Trava ligada: o formulário confere o WhatsApp ou o e-mail' : 'Trava desligada'); }
      catch (er) { e.target.checked = !v; toast(er.message); } finally { e.target.disabled = false; }
    };
    alvo.querySelectorAll('[data-pre-aba]').forEach((b) => { b.onclick = () => { st.aba = b.dataset.preAba; st.q = ''; st.pagina = 1; pintar(); }; });
    if (rec && st.aba === 'sem') { $('preQ').addEventListener('input', () => { st.q = $('preQ').value; st.pagina = 1; linhasSem(); }); linhasSem(); return; }
    if (!l.length) return;
    $('preQ').addEventListener('input', () => { st.q = $('preQ').value; st.pagina = 1; linhas(); });
    $('preF').onchange = () => { st.filtro = $('preF').value; st.pagina = 1; linhas(); };
    $('preCv').onchange = () => { st.curva = $('preCv').value; st.pagina = 1; linhas(); };
    $('preTp').onchange = () => { st.tipo = $('preTp').value; st.pagina = 1; linhas(); };
    linhas();
  }

  function filtrados() {
    const q = semAcento(st.q.trim()); const qd = q.replace(/[^a-z0-9]/g, '');
    const l = (st.lista || []).filter((c) => {
      if (st.curva && c.curva !== st.curva) return false;
      if (st.tipo && tipoDoc(c) !== st.tipo) return false;
      if (st.filtro === 'semv') { if (c.vendedor_codigo) return false; } else if (st.filtro === 'pend' ? !Number(c.cong_pendentes) : st.filtro && situacao(c) !== st.filtro) return false;
      if (!q) return true;
      return semAcento(`${c.nome} ${c.cidade || ''} ${c.vendedor_nome || ''} ${c.comprador_codigo}`).includes(q) || (qd.length >= 4 && String(c.documento || '').toLowerCase().includes(qd));
    });
    // Filtrando por curva: do cliente que mais comprou para o que menos comprou.
    return st.curva ? l.sort((a, b) => Number(b.faturamento || 0) - Number(a.faturamento || 0)) : l;
  }

  function linhas() {
    const f = filtrados(); const paginas = Math.max(1, Math.ceil(f.length / POR_PAGINA));
    st.pagina = Math.min(st.pagina, paginas);
    const pag = f.slice((st.pagina - 1) * POR_PAGINA, st.pagina * POR_PAGINA);
    const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    $('preLinhas').innerHTML = `<div class="crow2 h"><div>Cliente (${f.length})</div><div>Cód. G360</div><div>Situação</div><div>Lista e preços</div><div></div></div>`
      + (pag.length ? pag.map((c) => {
        const [rot, cor] = ROTULO[situacao(c)];
        return `<div class="crow2" data-cod="${esc(c.comprador_codigo)}"><div class="nm"><b>${c.curva ? `<span class="mk" style="background:${c.curva === 'A' ? 'rgba(178,224,74,.22);color:var(--lima)' : 'rgba(255,255,255,.08)'};margin-right:6px">${esc(c.curva)}</span>` : ''}${esc(c.nome)}</b><small>${esc(c.tipo)} ${esc(c.documento || '')} · ${esc(c.cidade || '—')} · ${c.vendedor_codigo ? `Vendedor: <b>${esc(c.vendedor_nome || `cód. ${c.vendedor_codigo}`)}</b>` : '<b style="color:#ffb5ac">sem vendedor</b>'} · última compra ${esc(dataBr(c.ultima_compra))}${c.faturamento ? ` · comprou ${esc(brl(c.faturamento))} no período` : ''}</small></div>
          <div class="sm sm2">${esc(c.comprador_codigo)}</div>
          <div class="sm"><b style="color:${cor}">${esc(rot)}</b>${c.ultimo_acesso ? `<small style="display:block">último acesso ${esc(new Date(c.ultimo_acesso).toLocaleDateString('pt-BR'))}</small>` : ''}${c.pedidos ? `<small style="display:block">${c.pedidos} pedido${c.pedidos === 1 ? '' : 's'} · ${esc(brl(c.valor))}</small>` : ''}</div>
          <div class="sm">${Number(c.itens_lista)} na lista<small style="display:block">❄ ${Number(c.cong_gravados)} congelados${Number(c.cong_pendentes) ? ` · ${Number(c.cong_pendentes)} pendentes` : ''}</small>${htmlCredito(c)}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap"><button class="tool ab" data-fi type="button">📋 Ficha</button>${st.recorte ? '' : '<button class="tool ab" data-vd type="button">👤 Vendedor</button><button class="tool ab" data-lc type="button">💳 Limite</button>'}<button class="tool ab" data-ml type="button">🔁 Produtos recorrentes</button><button class="tool ab" data-pr type="button">❄ Preços</button><button class="tool ab" data-pg type="button">💳 Pagamento</button></div></div>
          <div data-det="${esc(c.comprador_codigo)}" hidden style="padding:0 16px 12px"></div>`;
      }).join('') : '<div class="empty2">Nenhum cliente com esse filtro.</div>')
      + (paginas > 1 ? `<div class="row" style="justify-content:center;gap:8px;padding:12px"><button class="tool" id="preAnt" ${st.pagina === 1 ? 'disabled' : ''}>‹ Anterior</button><span class="hint" style="margin:0">Página ${st.pagina} de ${paginas}</span><button class="tool" id="preProx" ${st.pagina === paginas ? 'disabled' : ''}>Próxima ›</button></div>` : '');
    $('preAnt')?.addEventListener('click', () => { st.pagina--; linhas(); });
    $('preProx')?.addEventListener('click', () => { st.pagina++; linhas(); });
    $('preLinhas').querySelectorAll('.crow2[data-cod]').forEach((row) => {
      const cod = Number(row.dataset.cod); const c = (st.lista || []).find((x) => Number(x.comprador_codigo) === cod);
      const det = $('preLinhas').querySelector(`[data-det="${cod}"]`);
      const alternar = (tipo, fn) => { if (!det.hidden && det.dataset.tipo === tipo) { det.hidden = true; det.innerHTML = ''; return; } det.hidden = false; det.dataset.tipo = tipo; fn(); };
      row.querySelector('[data-ml]').onclick = () => { o.montarLista({ codigo: cod, nome: c.nome }); };
      row.querySelector('[data-fi]').onclick = () => o.abrirFicha?.(cod);
      if (row.querySelector('[data-vd]')) row.querySelector('[data-vd]').onclick = () => alternar('vd', () => escolherVendedor(det, c));
      if (row.querySelector('[data-lc]')) row.querySelector('[data-lc]').onclick = () => alternar('lc', () => editarLimite(det, c));
      row.querySelector('[data-pr]').onclick = () => alternar('pr', () => precosDoCliente(det, c));
      row.querySelector('[data-pg]').onclick = () => alternar('pg', () => {
        det.innerHTML = '<div class="panel" style="margin:0;padding:12px 14px"><b>Formas de pagamento no portal</b><small class="hint" style="display:block;margin:2px 0 8px">Desmarque para esconder deste cliente. Para esconder de todos, use Configurações.</small><div data-cond-box></div></div>';
        o.painelCondicoes(det.querySelector('[data-cond-box]'), cod);
      });
    });
  }

  /** Vendedor: clientes sem vendedor, só para achar e assumir (sem preços nem lista). */
  function linhasSem() {
    const q = semAcento(st.q.trim()); const qd = q.replace(/[^a-z0-9]/g, '');
    const f = st.sem.filter((c) => !q || semAcento(`${c.nome} ${c.cidade || ''} ${c.comprador_codigo}`).includes(q) || (qd.length >= 4 && String(c.documento || '').toLowerCase().includes(qd)));
    const paginas = Math.max(1, Math.ceil(f.length / POR_PAGINA)); st.pagina = Math.min(st.pagina, paginas);
    const pag = f.slice((st.pagina - 1) * POR_PAGINA, st.pagina * POR_PAGINA);
    const cart = st.recorte?.carteira || [];
    $('preLinhas').innerHTML = `<div class="crow2 h"><div>Cliente sem vendedor (${f.length})</div><div>Cód. G360</div><div></div></div>`
      + (pag.length ? pag.map((c) => `<div class="crow2" data-sem="${esc(c.comprador_codigo)}"><div class="nm"><b>${c.curva ? `<span class="mk" style="margin-right:6px">${esc(c.curva)}</span>` : ''}${esc(c.nome)}</b><small>${esc(String(c.documento || '').length === 11 ? 'CPF' : 'CNPJ')} ${esc(c.documento || '')} · ${esc(c.cidade || '—')}</small></div>
          <div class="sm sm2">${esc(c.comprador_codigo)}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">${cart.length > 1 ? `<select class="inp" data-qual aria-label="Qual vendedor" style="height:36px">${cart.map((v) => `<option value="${esc(v.codigo)}">${esc(v.nome)}</option>`).join('')}</select>` : ''}
            <button class="btn pri" data-assumir type="button" style="height:36px" ${cart.length ? '' : 'disabled'}>🙋 Sou o vendedor</button></div></div>`).join('')
        : `<div class="empty2">${st.sem.length ? 'Nenhum cliente sem vendedor com essa busca.' : 'Todos os clientes da carteira já têm vendedor.'}</div>`)
      + (paginas > 1 ? `<div class="row" style="justify-content:center;gap:8px;padding:12px"><button class="tool" id="preAnt" ${st.pagina === 1 ? 'disabled' : ''}>‹ Anterior</button><span class="hint" style="margin:0">Página ${st.pagina} de ${paginas}</span><button class="tool" id="preProx" ${st.pagina === paginas ? 'disabled' : ''}>Próxima ›</button></div>` : '');
    $('preAnt')?.addEventListener('click', () => { st.pagina--; linhasSem(); });
    $('preProx')?.addEventListener('click', () => { st.pagina++; linhasSem(); });
    $('preLinhas').querySelectorAll('[data-sem]').forEach((row) => {
      row.querySelector('[data-assumir]').onclick = async (ev) => {
        const b = ev.currentTarget; const cod = Number(row.dataset.sem); const sel = row.querySelector('[data-qual]');
        b.disabled = true; b.textContent = 'Marcando…';
        try {
          await o.pre('pre_assumir', { comprador: cod, ...(sel ? { vendedor: Number(sel.value) } : {}) });
          toast('Cliente na sua carteira ✓');
          await carregar(); // recarrega: o cliente sai de "Sem vendedor" e entra em "Meus clientes", com tudo dele
        } catch (e) {
          if (e.status === 401) { o.aoSessaoEncerrada?.(e); return; }
          toast(e.message); b.disabled = false; b.textContent = '🙋 Sou o vendedor';
          if (e.status === 409) carregar();
        }
      };
    });
  }

  /** Crédito do portal na linha: em aberto (Contas a Receber do G360) contra o limite; vencido em vermelho. */
  function htmlCredito(c) {
    if (c.credito_limite === undefined) return '';
    const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const venc = Number(c.credito_vencido) > 0; const estourou = Number(c.credito_em_aberto) >= Number(c.credito_limite);
    return `<small style="display:block;color:${venc || estourou ? '#ff8a8a' : 'var(--tx3)'}">💳 ${esc(brl(c.credito_em_aberto))} em aberto de ${esc(brl(c.credito_limite))}${c.credito_limite_padrao ? ' (padrão)' : ''}${venc ? ` · <b>${esc(brl(c.credito_vencido))} vencido</b>` : ''}${c.credito_vencido_liberado ? ' · <b style="color:var(--lima)">a prazo liberado com vencido</b>' : ''}</small>`;
  }

  /** Administrador: limite de crédito do portal deste cliente (vazio = volta para o padrão). */
  function editarLimite(det, c) {
    const padrao = st.credito?.padrao ?? 2500;
    det.innerHTML = `<div class="panel" style="margin:0;padding:12px 14px"><b>Limite para compra a prazo no portal</b>
      <small class="hint" style="display:block;margin:2px 0 8px">Boleto e prazo só dentro do limite e sem título vencido; Pix e cartão à vista continuam liberados. Deixe vazio para usar o padrão (${esc(Number(padrao).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))}). Em aberto atualizado de hora em hora pelo Contas a Receber do G360${st.credito?.sinc_em ? ` (último: ${esc(new Date(st.credito.sinc_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }))})` : ''}.</small>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><input class="inp" data-lv inputmode="decimal" placeholder="${esc(String(padrao))}" value="${c.credito_limite_padrao ? '' : esc(String(c.credito_limite).replace('.', ','))}" style="max-width:180px" aria-label="Limite em reais">
      <button class="btn pri" data-lok type="button" style="height:38px">Salvar</button></div>
      <label class="kchk" style="display:flex;gap:8px;align-items:center;margin-top:12px"><input type="checkbox" data-vlib ${c.credito_vencido_liberado ? 'checked' : ''}> <span><b>Liberar a prazo mesmo com vencido</b><small class="hint" style="display:block;margin:0">O cliente compra no boleto ou a prazo mesmo com título vencido. O limite acima continua valendo. Vale até você desmarcar.</small></span></label></div>`;
    det.querySelector('[data-vlib]').onchange = async (ev) => {
      const chk = ev.currentTarget; const liberar = chk.checked; chk.disabled = true;
      try {
        await o.pre('pre_vencido_liberar', { comprador: Number(c.comprador_codigo), liberar });
        c.credito_vencido_liberado = liberar;
        toast(liberar ? 'A prazo liberado mesmo com vencido ✓' : 'Voltou a travar a prazo com vencido ✓'); linhas();
      } catch (e) { if (e.status === 401) { o.aoSessaoEncerrada?.(e); return; } toast(e.message); chk.checked = !liberar; chk.disabled = false; }
    };
    det.querySelector('[data-lok]').onclick = async (ev) => {
      const b = ev.currentTarget; const v = det.querySelector('[data-lv]').value.trim().replace(/\./g, '').replace(',', '.');
      b.disabled = true;
      try {
        await o.pre('pre_limite_definir', { comprador: Number(c.comprador_codigo), limite: v === '' ? null : v });
        c.credito_limite = v === '' ? padrao : Number(v); c.credito_limite_padrao = v === '';
        toast('Limite salvo ✓'); linhas();
      } catch (e) { if (e.status === 401) { o.aoSessaoEncerrada?.(e); return; } toast(e.message); b.disabled = false; }
    };
  }

  /** Administrador: escolhe, troca ou tira o vendedor do cliente (lista de vendedores do G360). */
  async function escolherVendedor(det, c) {
    det.innerHTML = '<div class="empty2">Carregando os vendedores do G360…</div>';
    try { if (!st.vendRef) st.vendRef = (await o.vendedoresG360()) || []; }
    catch (e) { det.innerHTML = `<div class="empty2">${esc(e.message)}</div>`; return; }
    det.innerHTML = `<div class="panel" style="margin:0;padding:12px 14px"><b>Vendedor deste cliente no portal</b>
      <small class="hint" style="display:block;margin:2px 0 8px">Vale só no portal (carteira e Painel de vendas do vendedor). O cadastro no G360 não muda.</small>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><select class="inp" data-vsel style="max-width:320px"><option value="0">Sem vendedor</option>${st.vendRef.map((v) => `<option value="${esc(v.id)}" ${Number(v.id) === Number(c.vendedor_codigo) ? 'selected' : ''}>${esc(v.nome)}</option>`).join('')}</select>
      <button class="btn pri" data-vok type="button" style="height:38px">Salvar</button></div></div>`;
    det.querySelector('[data-vok]').onclick = async (ev) => {
      const b = ev.currentTarget; const sel = det.querySelector('[data-vsel]'); const v = Number(sel.value);
      b.disabled = true;
      try {
        await o.pre('pre_vendedor_definir', { comprador: Number(c.comprador_codigo), vendedor: v, vendedor_nome: v ? sel.options[sel.selectedIndex].text : null });
        c.vendedor_codigo = v || null; c.vendedor_nome = v ? sel.options[sel.selectedIndex].text : null;
        toast('Vendedor salvo ✓'); linhas();
      } catch (e) { if (e.status === 401) { o.aoSessaoEncerrada?.(e); return; } toast(e.message); b.disabled = false; }
    };
  }

  async function precosDoCliente(det, c) {
    det.innerHTML = '<div class="empty2">Carregando os preços do lote…</div>';
    let l;
    try { l = (await o.pre('pre_congelados_cliente', { comprador: Number(c.comprador_codigo) })).dados || []; }
    catch (e) { det.innerHTML = `<div class="empty2">${esc(e.message)}</div>`; return; }
    const SIT = { gravado: '✓ Congelado no G360', pendente: 'Pendente', recusado: 'Recusado pelo G360', ignorado: 'Ficou de fora' };
    det.innerHTML = l.length ? `<div class="panel" style="margin:0"><div style="max-height:360px;overflow:auto" data-rolar><table class="ivtab"><thead><tr><th>Produto</th><th>Preço</th><th>Validade</th><th>Última venda</th><th>Situação</th></tr></thead><tbody>
      ${l.map((p) => `<tr><td><b>Cód. ${esc(p.sku)}</b><small>${esc(p.unidade_venda)}</small></td><td>${esc(dinheiro(p.valor))}</td><td><small>${esc(dataBr(p.inicio))} a ${esc(dataBr(p.fim))}</small></td>
        <td><small>${esc(dataBr(p.data_venda))}${p.nf_origem ? ` · NF ${esc(p.nf_origem)}` : ''}</small></td><td><small class="${p.situacao === 'gravado' ? 'okmsg' : p.situacao === 'pendente' ? '' : 'ruim'}">${esc(SIT[p.situacao] || p.situacao)}${p.obs ? ` — ${esc(p.obs)}` : ''}</small></td></tr>`).join('')}
      </tbody></table></div></div>` : '<div class="empty2">Este cliente não tem preço para congelar no lote (só comprou antes de outubro).</div>';
  }

  /* ---------- 1. Importar os arquivos do lote ---------- */
  function abrirImportar() {
    const box = $('preBox');
    if (box.dataset.tipo === 'imp' && box.innerHTML) { box.innerHTML = ''; box.dataset.tipo = ''; return; }
    box.dataset.tipo = 'imp';
    const hoje = new Date().toISOString().slice(0, 10); const f = new Date(); f.setDate(f.getDate() + 60);
    box.innerHTML = `<div class="panel" style="margin:12px 0 0;padding:12px 14px">
      <b>📥 Importar lote</b><small class="hint" style="display:block;margin:2px 0 8px">Os arquivos são lidos aqui no navegador. Importar de novo não duplica nada e não desfaz o que já foi congelado. Com a exportação de clientes do G360, só entram os clientes que ainda não estão na carteira; os que já estão não mudam.</small>
      <div class="row" style="gap:10px;flex-wrap:wrap">
        <label class="btn sec" style="height:40px;display:inline-flex;align-items:center;cursor:pointer">1. Clientes (lote ou exportação do G360)<input type="file" id="preArqC" accept=".csv,text/csv" hidden></label>
        <label class="btn sec" style="height:40px;display:inline-flex;align-items:center;cursor:pointer">2. Minha_Lista_e_Precos_Congelados.csv (opcional)<input type="file" id="preArqL" accept=".csv,text/csv" hidden></label></div>
      <div class="hint" id="preArqs" style="margin:6px 0"></div>
      <div class="row" style="align-items:flex-end;gap:12px;flex-wrap:wrap">
        <label class="hint" style="margin:0">Preço congelado de <input type="date" id="preIni" value="${hoje}"></label>
        <label class="hint" style="margin:0">até <input type="date" id="preFim" value="${f.toISOString().slice(0, 10)}" min="${hoje}"></label>
        <button class="btn pri" id="preImpOk" type="button" disabled style="margin-left:auto">Importar</button></div>
      <div id="preImpRes" aria-live="polite"></div></div>`;
    const arqs = { c: null, l: null };
    const ver = () => {
      $('preArqs').innerHTML = [arqs.c ? `✓ ${arqs.c.linhas.length.toLocaleString('pt-BR')} clientes${arqs.c.g360 ? ' (exportação do G360)' : ''}${arqs.c.fora ? ` · ${arqs.c.fora.toLocaleString('pt-BR')} sem CPF/CNPJ válido ficam de fora` : ''}` : '', arqs.l ? `✓ ${arqs.l.linhas.length.toLocaleString('pt-BR')} itens de Produtos recorrentes` : ''].filter(Boolean).join(' · ');
      $('preImpOk').disabled = !arqs.c;
    };
    const ler = (id, tipo, colunas) => $(id).addEventListener('change', async (e) => {
      const f2 = e.target.files?.[0]; e.target.value = ''; if (!f2) return;
      let linhas = lerCsv(await textoArquivo(f2));
      const g360 = tipo === 'c' ? clientesDoG360(linhas) : null;
      if (g360) linhas = g360;
      const faltam = colunas.filter((k) => !(linhas[0] && k in linhas[0]));
      if (!linhas.length || faltam.length) { $('preImpRes').innerHTML = `<div class="okmsg bad">Este não é o arquivo ${tipo === 'c' ? '1 (clientes)' : '2 (Produtos recorrentes e preços)'}${faltam.length ? `: faltam as colunas ${esc(faltam.join(', '))}` : ''}.</div>`; return; }
      $('preImpRes').innerHTML = '';
      if (tipo === 'c') {
        const ok = linhas.filter(clienteValido);
        if (!ok.length) { $('preImpRes').innerHTML = '<div class="okmsg bad">Nenhum cliente com código e CPF/CNPJ válidos neste arquivo.</div>'; return; }
        arqs.c = { linhas: ok, g360: !!g360, fora: linhas.length - ok.length };
      } else arqs[tipo] = { linhas };
      ver();
    });
    ler('preArqC', 'c', ['cod_cliente', 'cliente', 'cnpj_cpf', 'cidade', 'ultima_compra']);
    ler('preArqL', 'l', ['cod_cliente', 'produto_id_portal', 'sku', 'unidade', 'congelar', 'preco_congelado', 'data_ultima_venda']);
    $('preImpOk').onclick = async () => {
      const inicio = $('preIni').value; const fim = $('preFim').value; const res = $('preImpRes');
      if (!inicio || !fim || fim < inicio) { res.innerHTML = '<div class="okmsg bad">A data final precisa ser igual ou depois da inicial.</div>'; return; }
      const b = $('preImpOk'); b.disabled = true;
      const itens = (arqs.l?.linhas || []).filter((r) => /^\d+$/.test(r.produto_id_portal)).map((r) => ({
        codigo: Number(r.cod_cliente), produto_id: Number(r.produto_id_portal), sku: r.sku, unidade: r.unidade,
        congelar: r.congelar === 'SIM', valor: valorPonto(r.preco_congelado), nf: r.nf_ultima_venda, data: isoDeBr(r.data_ultima_venda),
      }));
      const porCli = new Map();
      itens.forEach((i) => { const r = porCli.get(i.codigo) || { lista: 0, cong: 0 }; r.lista++; if (i.congelar) r.cong++; porCli.set(i.codigo, r); });
      const clientes = arqs.c.linhas.map((r) => ({
        codigo: Number(r.cod_cliente), documento: r.cnpj_cpf, nome: r.cliente, cidade: r.cidade, bairro: r.bairro, vendedores: r.vendedores,
        ultima_compra: isoDeBr(r.ultima_compra), curva: r.curva || '', faturamento: r.faturamento_periodo ? valorPonto(r.faturamento_periodo) : '', itens_lista: porCli.get(Number(r.cod_cliente))?.lista || 0, itens_congelados: porCli.get(Number(r.cod_cliente))?.cong || 0,
      }));
      const codigos = new Set(clientes.map((c) => c.codigo));
      const semCliente = itens.filter((i) => !codigos.has(i.codigo)).length;
      let novos = 0; let outraFicha = 0;
      try {
        for (let i = 0; i < clientes.length; i += 500) {
          b.textContent = `Clientes ${Math.min(i + 500, clientes.length)} de ${clientes.length}…`;
          const r = await o.pre('pre_importar_clientes', arqs.c.g360
            ? { lote: `g360_${inicio}`, so_novos: true, clientes: clientes.slice(i, i + 500) }
            : { lote: `lote_${inicio}`, clientes: clientes.slice(i, i + 500) });
          novos += Number(r?.novos ?? 0); outraFicha += Number(r?.outra_ficha ?? 0);
        }
        const validos = itens.filter((i) => codigos.has(i.codigo));
        for (let i = 0; i < validos.length; i += 1200) {
          b.textContent = `Itens ${Math.min(i + 1200, validos.length).toLocaleString('pt-BR')} de ${validos.length.toLocaleString('pt-BR')}…`;
          await o.pre('pre_importar_itens', { inicio, fim, itens: validos.slice(i, i + 1200) });
        }
      } catch (e) { b.disabled = false; b.textContent = 'Importar'; res.innerHTML = `<div class="okmsg bad">Parou no meio: ${esc(e.message)}. Pode importar de novo: o que já entrou não duplica.</div>`; return; }
      toast(arqs.c.g360 ? 'Clientes importados ✓' : 'Lote importado ✓');
      box.innerHTML = ''; box.dataset.tipo = '';
      await carregar();
      if (arqs.c.g360) {
        $('preBox').innerHTML = `<div class="okmsg">Exportação do G360: ${novos.toLocaleString('pt-BR')} clientes novos entraram na carteira; ${(clientes.length - novos - outraFicha).toLocaleString('pt-BR')} já estavam e não mudaram${outraFicha ? `; ${outraFicha.toLocaleString('pt-BR')} ficaram de fora porque o CPF/CNPJ já está na carteira com outra ficha` : ''}${arqs.c.fora ? `; ${arqs.c.fora.toLocaleString('pt-BR')} sem CPF/CNPJ válido ficaram de fora` : ''}${itens.length ? `. ${itens.length.toLocaleString('pt-BR')} itens de Produtos recorrentes importados` : ''}.</div>`;
        return;
      }
      $('preBox').innerHTML = `<div class="okmsg">Importado: ${clientes.length.toLocaleString('pt-BR')} clientes e ${itens.length.toLocaleString('pt-BR')} itens de Produtos recorrentes${semCliente ? ` (${semCliente} itens sem cliente no arquivo 1 ficaram de fora)` : ''}. Agora clique em "❄ Congelar no G360".</div>`;
    };
  }

  /* ---------- 2. Congelar no G360 ---------- */
  async function abrirCongelar() {
    const box = $('preBox');
    if (st.rodando) return;
    box.dataset.tipo = 'cong';
    box.innerHTML = '<div class="empty2">Conferindo os produtos no G360 (unidade, custo e margem)…</div>';
    let pend; const prods = new Map();
    try {
      const ids = (await o.pre('pre_congelados_produtos')).dados || [];
      for (let i = 0; i < ids.length; i += 50) {
        box.innerHTML = `<div class="empty2">Conferindo os produtos no G360… ${Math.min(i + 50, ids.length)} de ${ids.length}</div>`;
        const { dados } = await comEspera(() => buscarProdutosOperador(o.token(), { ids: ids.slice(i, i + 50), limite: 50 }));
        (dados || []).forEach((p) => prods.set(Number(p.id), p));
      }
      pend = [];
      for (let de = 0; ; ) {
        const r = await o.pre('pre_congelados_pendentes', { limite: 500, de });
        pend.push(...(r.dados || [])); de += (r.dados || []).length;
        box.innerHTML = `<div class="empty2">Lendo os preços pendentes… ${pend.length.toLocaleString('pt-BR')}</div>`;
        if (!(r.dados || []).length || (r.dados || []).length < 500) break;
      }
    } catch (e) { erro(box, e); return; }
    const lim = o.limiteMargem();
    const margem = (p, valor) => (p?.custo_visivel && p.custo !== null && p.custo !== undefined && Number(valor) > 0 ? ((Number(valor) - Number(p.custo)) / Number(valor)) * 100 : null);
    const grupos = { ok: [], unidade: [], sem: [], margem: [] };
    for (const k of pend) {
      const p = prods.get(Number(k.produto_id));
      if (!p) grupos.sem.push(k);
      else if (String(p.unidade || '').toUpperCase() !== String(k.unidade_venda).toUpperCase()) grupos.unidade.push(k);
      else { const m = margem(p, k.valor); if (m !== null && m < lim) grupos.margem.push({ ...k, m }); else grupos.ok.push(k); }
    }
    const n = (x) => x.toLocaleString('pt-BR');
    box.innerHTML = `<div class="panel" style="margin:12px 0 0;padding:12px 14px">
      <b>❄ Congelar no G360</b>
      <ul class="hint" style="margin:6px 0 8px 18px;padding:0">
        <li><b style="color:var(--lima)">${n(grupos.ok.length)} prontos para congelar</b></li>
        ${grupos.margem.length ? `<li><b style="color:#ffc400">${n(grupos.margem.length)} com margem abaixo de ${esc(numeroPainel(lim, 0))}%</b> pelo custo de hoje <button class="tool" id="preVerMg" type="button" style="height:28px">ver</button></li>` : ''}
        ${grupos.unidade.length ? `<li>${n(grupos.unidade.length)} vendidos em outra embalagem (ex.: caixa): ficam de fora, congele pela aba Preços congelados</li>` : ''}
        ${grupos.sem.length ? `<li>${n(grupos.sem.length)} produtos não encontrados no G360 (inativos): ficam de fora</li>` : ''}</ul>
      <div id="preMgLista" hidden></div>
      ${grupos.margem.length ? `<label class="isen"><input type="checkbox" id="preMgTb"> Congelar também os ${n(grupos.margem.length)} com margem abaixo do mínimo</label>` : ''}
      <div class="hint" style="margin:4px 0 8px">Leva uns ${Math.max(1, Math.ceil(((grupos.ok.length + grupos.margem.length) * RITMO_MS) / 60000))} minutos. Deixe esta aba aberta; se fechar ou pausar, é só clicar de novo que continua de onde parou.</div>
      <div class="row" style="gap:8px"><button class="btn pri" id="preIr" type="button">Começar</button><button class="btn sec" id="prePausa" type="button" hidden>Pausar</button><span class="hint" id="preAnd" style="margin:0 0 0 8px" aria-live="polite"></span></div>
      <div id="preCongRes"></div></div>`;
    $('preVerMg')?.addEventListener('click', () => {
      const el = $('preMgLista'); el.hidden = !el.hidden;
      el.innerHTML = `<div style="max-height:260px;overflow:auto;margin-bottom:8px" data-rolar><table class="ivtab"><thead><tr><th>Cliente</th><th>Produto</th><th>Preço</th><th>Margem</th></tr></thead><tbody>${grupos.margem.slice(0, 500).map((k) => {
        const c = (st.lista || []).find((x) => Number(x.comprador_codigo) === Number(k.comprador_codigo));
        const p = prods.get(Number(k.produto_id));
        return `<tr><td><small>${esc(c?.nome || k.comprador_codigo)}</small></td><td><small>${esc(p?.nome || k.sku)} · cód. ${esc(k.sku)}</small></td><td>${esc(dinheiro(k.valor))}</td><td><b class="mg bad">${esc(numeroPainel(k.m, 1))}%</b></td></tr>`;
      }).join('')}</tbody></table></div>${grupos.margem.length > 500 ? `<div class="hint">Mostrando 500 de ${n(grupos.margem.length)}.</div>` : ''}`;
    });
    $('preIr').onclick = async () => {
      const comMargem = $('preMgTb')?.checked === true;
      const fila = comMargem ? [...grupos.ok, ...grupos.margem] : grupos.ok;
      // Os de fora ficam marcados com o motivo (aparecem em ❄ Preços do cliente).
      const fora = [
        ...grupos.unidade.map((k) => ({ comprador: k.comprador_codigo, produto_id: k.produto_id, situacao: 'ignorado', obs: `Vendido em ${k.unidade_venda}; a unidade do produto é ${prods.get(Number(k.produto_id))?.unidade || '—'}. Congele pela aba Preços congelados.` })),
        ...grupos.sem.map((k) => ({ comprador: k.comprador_codigo, produto_id: k.produto_id, situacao: 'ignorado', obs: 'Produto não encontrado no G360 (inativo ou fora da venda).' })),
      ];
      await rodar(fila, fora);
    };
  }

  async function rodar(fila, fora) {
    st.rodando = true; st.pausar = false;
    const b = $('preIr'); const pa = $('prePausa'); const and = $('preAnd'); const res = $('preCongRes');
    b.disabled = true; pa.hidden = false; pa.onclick = () => { st.pausar = true; pa.disabled = true; pa.textContent = 'Pausando…'; };
    const marcas = [];
    const enviarMarcas = async (todas = false) => {
      while (marcas.length >= 50 || (todas && marcas.length)) await o.pre('pre_congelados_marcar', { itens: marcas.splice(0, 50) });
    };
    let ok = 0; let ja = 0; let recusados = 0; let parou = '';
    try {
      for (let i = 0; i < fora.length; i += 50) await o.pre('pre_congelados_marcar', { itens: fora.slice(i, i + 50) });
      for (const [i, k] of fila.entries()) {
        if (st.pausar) { parou = 'Pausado. Clique em "❄ Congelar no G360" para continuar.'; break; }
        and.textContent = `${n2(i + 1)} de ${n2(fila.length)} · ${n2(ok)} congelados${ja ? ` · ${n2(ja)} já tinham preço` : ''}${recusados ? ` · ${n2(recusados)} recusados` : ''}`;
        const inicio = Date.now();
        try {
          const r = await comEspera(() => incluirPrecoCongelado(o.token(), Number(k.comprador_codigo), { produto: Number(k.produto_id), unidade_id: null, valor: String(k.valor), inicio: k.inicio, fim: k.fim }));
          marcas.push({ comprador: k.comprador_codigo, produto_id: k.produto_id, situacao: 'gravado', preco_id: r?.id ?? null }); ok++;
        } catch (e) {
          if (e instanceof ErroApi && e.status === 401) { await enviarMarcas(true).catch(() => {}); o.aoSessaoEncerrada?.(e); return; }
          const info = e instanceof ErroApi ? interpretarErro(e) : { mensagem: e.message };
          if (e instanceof ErroApi && (e.status === 403 || e.status === 423 || e.tipo === 'rede' || e.tipo === 'tempo')) { parou = `${info.mensagem}${info.suporte ? ` (Código para o suporte: ${info.suporte})` : ''}`; break; }
          if (e instanceof ErroApi && e.codigo === 'VIGENCIA_SOBREPOSTA') { marcas.push({ comprador: k.comprador_codigo, produto_id: k.produto_id, situacao: 'ignorado', obs: 'Já tinha preço congelado neste período no G360 (ficou o que já estava).' }); ja++; }
          else { marcas.push({ comprador: k.comprador_codigo, produto_id: k.produto_id, situacao: 'recusado', obs: `${info.mensagem}${info.suporte ? ` (${info.suporte})` : ''}` }); recusados++; }
        }
        await enviarMarcas();
        const falta = RITMO_MS - (Date.now() - inicio); if (falta > 0) await sleep(falta);
      }
      await enviarMarcas(true);
    } catch (e) { parou = `O andamento não foi salvo: ${e.message}. Clique de novo para continuar.`; }
    finally { st.rodando = false; }
    res.innerHTML = `<div class="${parou || recusados ? 'rv-aviso' : 'okmsg'}">${n2(ok)} preço${ok === 1 ? '' : 's'} congelado${ok === 1 ? '' : 's'} no G360${ja ? ` · ${n2(ja)} já tinham preço` : ''}${recusados ? ` · <b>${n2(recusados)} recusados</b> (motivo em ❄ Preços do cliente)` : ''}${fora.length ? ` · ${n2(fora.length)} ficaram de fora` : ''}.${parou ? `<br><b>${esc(parou)}</b>` : ''}</div>`;
    toast(`${n2(ok)} preços congelados ✓`);
    pa.hidden = true;
    try { st.lista = (await o.pre('pre_listar')).dados || []; } catch { /* mantém a lista */ }
    const salvo = $('preBox').innerHTML; pintar(); $('preBox').innerHTML = salvo;
    $('preIr')?.remove(); $('prePausa')?.remove();
  }

  /* ---------- 4. Tirar os congelados do lote iguais ou abaixo da tabela (decisão da Souza Ribeiro em 01/12/2026) ----------
     Só ficam congelados os preços acima da tabela. A tabela é conferida na hora, por cliente, com
     POST operadores/produtos/precos (o campo preco é a tabela; preco_congelado vem à parte). Produto
     sem preço ou com preço de promoção fica como está. Tira com DELETE precos-congelados/{preco}. */
  const escala = (t) => { const m = String(t ?? '').match(/^(\d+)(?:\.(\d+))?$/); return m ? BigInt(m[1]) * 10000000n + BigInt(((m[2] || '') + '0000000').slice(0, 7)) : null; };
  async function painelLimpeza() {
    const box = $('preBox');
    if (st.rodando) return;
    if (box.dataset.tipo === 'limpa' && box.innerHTML) { box.innerHTML = ''; box.dataset.tipo = ''; return; }
    box.dataset.tipo = 'limpa';
    box.innerHTML = '<div class="empty2">Lendo os preços congelados do lote…</div>';
    const hoje = new Date().toISOString().slice(0, 10);
    let grav;
    try { grav = ((await o.pre('pre_congelados_gravados')).dados || []).filter((g) => g.fim >= hoje && g.preco_id); } catch (e) { erro(box, e); return; }
    const n = (x) => x.toLocaleString('pt-BR');
    const porCliente = new Map();
    for (const g of grav) { const c = Number(g.comprador_codigo); if (!porCliente.has(c)) porCliente.set(c, []); porCliente.get(c).push(g); }
    box.innerHTML = `<div class="panel" style="margin:12px 0 0;padding:12px 14px"><b>🧹 Congelados iguais ou abaixo da tabela</b>
      <div class="hint" style="margin:6px 0 8px">Ficam congelados só os preços do lote <b>acima</b> da tabela. Os iguais ou abaixo saem do G360 e o cliente passa a pagar a tabela, no portal e no G360. Primeiro o painel confere a tabela de hoje de cada cliente (${n(porCliente.size)} clientes, ${n(grav.length)} preços, uns ${Math.max(1, Math.ceil((grav.length / 50 + porCliente.size) * RITMO_MS / 60000))} minutos). Nada é tirado sem você confirmar.</div>
      <div class="row" style="gap:8px"><button class="btn pri" id="lpConf" type="button">Conferir a tabela</button><button class="btn sec" id="lpPausa" type="button" hidden>Pausar</button><span class="hint" id="lpAnd" style="margin:0 0 0 8px" aria-live="polite"></span></div>
      <div id="lpRes"></div></div>`;
    const and = $('lpAnd'); const res = $('lpRes'); const pa = $('lpPausa');
    $('lpConf').onclick = async (ev) => {
      ev.currentTarget.disabled = true; st.rodando = true; st.pausar = false;
      pa.hidden = false; pa.disabled = false; pa.textContent = 'Pausar'; pa.onclick = () => { st.pausar = true; pa.disabled = true; pa.textContent = 'Pausando…'; };
      const tirar = []; let fica = 0; let semTabela = 0; let feitos = 0; let parou = ''; const naoConferidos = new Set();
      try {
        for (const [c, lista] of porCliente) {
          if (st.pausar) { parou = 'Conferência pausada. Clique em 🧹 de novo para recomeçar.'; break; }
          for (let i = 0; i < lista.length; i += 50) {
            const parte = lista.slice(i, i + 50); const inicio = Date.now();
            let dados = null;
            // Falha num cliente não para a conferência: tenta 3 vezes e, se não der, esse cliente fica como está.
            for (let t = 0; t < 3 && dados === null; t++) {
              try { dados = (await comEspera(() => consultarPrecosOperador(o.token(), c, parte.map((g) => Number(g.produto_id))))) || []; }
              catch (e) {
                if (e instanceof ErroApi && e.status === 401) { o.aoSessaoEncerrada?.(e); return; }
                if (e instanceof ErroApi && (e.status === 403 || e.status === 423)) throw e; // sem acesso ou sem licença: para tudo
                if (e instanceof ErroApi && (e.status === 404 || e.status === 422)) break; // cliente fora do recorte, inativo ou recusado
                await sleep(3000 * (t + 1));
              }
            }
            if (dados === null) { semTabela += parte.length; naoConferidos.add(c); feitos += parte.length; continue; }
            const prods = new Map((dados || []).map((p) => [Number(p.id), p]));
            for (const g of parte) {
              const p = prods.get(Number(g.produto_id));
              const t = p && p.origem_preco !== 'promocao' ? escala(p.preco) : null; const v = escala(g.valor);
              if (t === null || v === null) semTabela++;
              else if (v <= t) tirar.push({ g, tabela: p.preco, nome: p.nome, codigo: p.codigo });
              else fica++;
            }
            feitos += parte.length;
            and.textContent = `Conferidos ${n(feitos)} de ${n(grav.length)} · ${n(tirar.length)} iguais ou abaixo`;
            const falta = RITMO_MS - (Date.now() - inicio); if (falta > 0) await sleep(falta);
          }
        }
      } catch (e) { const info = e instanceof ErroApi ? interpretarErro(e) : { mensagem: e.message }; parou = `${info.mensagem}${info.suporte ? ` (Código para o suporte: ${info.suporte})` : ''}`; }
      finally { st.rodando = false; pa.hidden = true; }
      if (parou) { res.innerHTML = `<div class="rv-aviso">${esc(parou)}</div>`; return; }
      const cli = new Map((st.lista || []).map((x) => [Number(x.comprador_codigo), x]));
      const abaixo = tirar.filter((x) => escala(x.g.valor) < escala(x.tabela)).length;
      res.innerHTML = `<ul class="hint" style="margin:10px 0 8px 18px;padding:0">
          <li><b style="color:#ffc400">${n(tirar.length)} saem</b>: ${n(tirar.length - abaixo)} iguais à tabela e ${n(abaixo)} abaixo (esses clientes passam a pagar a tabela)</li>
          <li><b style="color:var(--lima)">${n(fica)} ficam</b> congelados, acima da tabela</li>
          ${semTabela ? `<li>${n(semTabela)} ficam como estão: produto sem preço, em promoção ou cliente que a API não respondeu${naoConferidos.size ? ` (${n(naoConferidos.size)} cliente${naoConferidos.size === 1 ? '' : 's'}: ${esc([...naoConferidos].slice(0, 20).join(', '))}${naoConferidos.size > 20 ? '…' : ''})` : ''}</li>` : ''}</ul>
        ${tirar.length ? `<div style="max-height:320px;overflow:auto;margin-bottom:8px" data-rolar><table class="ivtab"><thead><tr><th>Cliente</th><th>Produto</th><th>Congelado</th><th>Tabela hoje</th></tr></thead><tbody>${tirar.slice(0, 500).map((x) => `<tr><td><small>${esc(cli.get(Number(x.g.comprador_codigo))?.nome || x.g.comprador_codigo)}</small></td><td><small>${esc(x.nome || x.g.sku)} · cód. ${esc(x.codigo || x.g.sku)}</small></td><td>${esc(dinheiro(x.g.valor))}</td><td>${esc(dinheiro(x.tabela))}</td></tr>`).join('')}</tbody></table></div>${tirar.length > 500 ? `<div class="hint">Mostrando 500 de ${n(tirar.length)}.</div>` : ''}
        <div class="row" style="gap:8px"><button class="btn pri" id="lpIr" type="button">Tirar ${n(tirar.length)} do G360</button><button class="btn sec" id="lpPausa2" type="button" hidden>Pausar</button><span class="hint" id="lpAnd2" style="margin:0 0 0 8px" aria-live="polite"></span></div><div id="lpFim"></div>` : ''}`;
      $('lpIr')?.addEventListener('click', async (e2) => {
        const b = e2.currentTarget;
        if (b.dataset.conf !== '1') { b.dataset.conf = '1'; b.textContent = `Confirmar: tirar ${n(tirar.length)} preços congelados (não tem volta automática)`; return; }
        b.disabled = true; st.rodando = true; st.pausar = false;
        const p2 = $('lpPausa2'); p2.hidden = false; p2.onclick = () => { st.pausar = true; p2.disabled = true; p2.textContent = 'Pausando…'; };
        let ok = 0; let falhas = 0; let parou2 = '';
        try {
          for (const [i, x] of tirar.entries()) {
            if (st.pausar) { parou2 = 'Pausado. Clique em 🧹 de novo: o que já saiu não volta para a lista.'; break; }
            $('lpAnd2').textContent = `${n(i + 1)} de ${n(tirar.length)} · ${n(ok)} tirados${falhas ? ` · ${n(falhas)} com erro` : ''}`;
            const inicio = Date.now();
            try { await comEspera(() => encerrarPrecoCongelado(o.token(), Number(x.g.comprador_codigo), Number(x.g.preco_id))); }
            catch (e) {
              if (e instanceof ErroApi && e.status === 401) { o.aoSessaoEncerrada?.(e); return; }
              if (!(e instanceof ErroApi && e.status === 404)) { // 404: já não estava no G360
                if (e instanceof ErroApi && (e.status === 403 || e.status === 423 || e.tipo === 'rede' || e.tipo === 'tempo')) { const info = interpretarErro(e); parou2 = `${info.mensagem}${info.suporte ? ` (Código para o suporte: ${info.suporte})` : ''}`; break; }
                falhas++; continue;
              }
            }
            await o.pre('pre_congelado_atualizar', { comprador: Number(x.g.comprador_codigo), produto_id: Number(x.g.produto_id), encerrado: true });
            ok++;
            const falta = RITMO_MS - (Date.now() - inicio); if (falta > 0) await sleep(falta);
          }
        } catch (e) { parou2 = `O andamento parou: ${e.message}. Clique em 🧹 de novo para continuar.`; }
        finally { st.rodando = false; p2.hidden = true; }
        $('lpFim').innerHTML = `<div class="${parou2 || falhas ? 'rv-aviso' : 'okmsg'}">${n(ok)} preço${ok === 1 ? '' : 's'} congelado${ok === 1 ? '' : 's'} tirado${ok === 1 ? '' : 's'} do G360${falhas ? ` · <b>${n(falhas)} com erro</b> (ficaram congelados)` : ''}.${parou2 ? `<br><b>${esc(parou2)}</b>` : ''}</div>`;
        toast(`${n(ok)} congelados tirados ✓`);
      });
    };
  }

  /* ---------- 3. Margem dos congelados ----------
     Custo de hoje (busca do operador) contra cada preço congelado do controle: mostra os que ficaram
     abaixo da margem mínima (Configurações) para reajustar rápido no G360. */
  async function painelMargem() {
    const box = $('preBox');
    if (box.dataset.tipo === 'mg' && box.innerHTML) { box.innerHTML = ''; box.dataset.tipo = ''; return; }
    box.dataset.tipo = 'mg';
    box.innerHTML = '<div class="empty2">Lendo os preços congelados…</div>';
    let grav; const prods = new Map();
    try {
      grav = (await o.pre('pre_congelados_gravados')).dados || [];
      const ids = [...new Set(grav.map((g) => Number(g.produto_id)))];
      for (let i = 0; i < ids.length; i += 50) {
        box.innerHTML = `<div class="empty2">Conferindo o custo de hoje no G360… ${Math.min(i + 50, ids.length)} de ${ids.length} produtos</div>`;
        const { dados } = await comEspera(() => buscarProdutosOperador(o.token(), { ids: ids.slice(i, i + 50), limite: 50 }));
        (dados || []).forEach((p) => prods.set(Number(p.id), p));
      }
    } catch (e) { erro(box, e); return; }
    if ([...prods.values()].length && ![...prods.values()].some((p) => p.custo_visivel)) { box.innerHTML = '<div class="rv-aviso bad">O seu usuário do G360 não tem acesso ao custo (permissão 01110), então não dá para calcular a margem.</div>'; return; }
    const lim = o.limiteMargem(); const hoje = new Date().toISOString().slice(0, 10);
    const cli = new Map((st.lista || []).map((c) => [Number(c.comprador_codigo), c]));
    const linhasMg = [];
    for (const g of grav) {
      if (g.fim < hoje) continue;
      const p = prods.get(Number(g.produto_id));
      if (!p?.custo_visivel || p.custo === null || p.custo === undefined) continue;
      const v = Number(g.valor); const custo = Number(p.custo);
      const m = v > 0 ? ((v - custo) / v) * 100 : -100;
      if (m >= lim) continue;
      const sugerido = (Math.ceil((custo / (1 - lim / 100)) * 100) / 100).toFixed(2);
      linhasMg.push({ g, p, m, custo, sugerido, c: cli.get(Number(g.comprador_codigo)) });
    }
    linhasMg.sort((a, b) => a.m - b.m);
    const n = (x) => x.toLocaleString('pt-BR');
    const tela = (v) => String(v).replace('.', ',');
    box.innerHTML = `<div class="panel" style="margin:12px 0 0;padding:12px 14px">
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b>📉 Congelados abaixo de ${esc(numeroPainel(lim, 0))}% de margem</b>
        <span class="hint" style="margin:0">${linhasMg.length ? `<b style="color:#ff8a8a">${n(linhasMg.length)}</b> de ${n(grav.length)} preços congelados, pelo custo de hoje no G360` : `✓ Nenhum dos ${n(grav.length)} preços congelados está abaixo da margem mínima`}</span>
        <button class="tool" id="mgAtual" type="button" style="margin-left:auto">↻ Conferir de novo</button></div>
      ${linhasMg.length ? `<div class="hint" style="margin:6px 0 8px">O preço sugerido é o menor que volta à margem mínima com o custo de hoje. Reajustar troca o valor no G360 e mantém a validade.</div>
      <div class="row" style="gap:8px;margin-bottom:8px"><button class="btn pri" id="mgTodos" type="button" style="height:36px">Reajustar todos para o sugerido</button><span class="hint" id="mgAnd" style="margin:0" aria-live="polite"></span></div>
      <div style="max-height:480px;overflow:auto" data-rolar><table class="ivtab"><thead><tr><th>Cliente</th><th>Produto</th><th>Congelado</th><th>Custo hoje</th><th>Margem</th><th>Novo preço</th><th></th></tr></thead><tbody>
      ${linhasMg.map((l, i) => `<tr data-i="${i}"><td><small>${esc(l.c?.nome || l.g.comprador_codigo)}${l.c?.curva ? ` · curva ${esc(l.c.curva)}` : ''}</small></td>
        <td><b>${esc(l.p.nome || l.g.sku)}</b><small>Cód. ${esc(l.p.codigo || l.g.sku)} · até ${esc(dataBr(l.g.fim))}</small></td>
        <td>${esc(dinheiro(l.g.valor))}</td><td>${esc(dinheiro(String(l.custo)))}</td>
        <td><b class="mg bad">${esc(numeroPainel(l.m, 1))}%</b></td>
        <td><div class="pin" style="width:110px"><span>R$</span><input data-nv inputmode="decimal" value="${esc(tela(l.sugerido))}" aria-label="Novo preço"></div></td>
        <td style="white-space:nowrap"><button class="tool ab" data-rj type="button">Reajustar</button> <button class="tool" data-tf type="button" title="Tirar o congelado: o cliente volta ao preço da tabela">Tirar</button><small data-st style="display:block"></small></td></tr>`).join('')}
      </tbody></table></div>` : ''}</div>`;
    $('mgAtual').onclick = () => { box.innerHTML = ''; box.dataset.tipo = ''; painelMargem(); };
    if (!linhasMg.length) return;
    const tb = box.querySelector('tbody');
    const idDoPreco = async (g) => {
      if (g.preco_id) return Number(g.preco_id);
      let apos; let d;
      do {
        d = await listarPrecosCongelados(o.token(), Number(g.comprador_codigo), apos); if (!d.disponivel) return null;
        const r = d.itens.find((x) => Number(x.produto) === Number(g.produto_id) && !x.unidade_id && x.situacao === 'ativo' && x.fim >= hoje);
        if (r) return Number(r.id);
        apos = d.proximo;
      } while (apos);
      return null;
    };
    const reajustar = async (i) => {
      const l = linhasMg[i]; const tr = tb.querySelector(`tr[data-i="${i}"]`); const stt = tr.querySelector('[data-st]');
      const valor = valorPonto(tr.querySelector('[data-nv]').value);
      if (!/^(?:0|[1-9][0-9]{0,10})(?:\.[0-9]{1,7})?$/.test(valor) || Number(valor) <= 0) { stt.innerHTML = '<span class="ruim">Confira o preço</span>'; return false; }
      tr.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      try {
        const id = await idDoPreco(l.g);
        if (!id) { stt.innerHTML = '<span class="ruim">Não achei no G360</span>'; return false; }
        await comEspera(() => alterarPrecoCongelado(o.token(), Number(l.g.comprador_codigo), id, { valor, inicio: l.g.inicio, fim: l.g.fim }));
        await o.pre('pre_congelado_atualizar', { comprador: Number(l.g.comprador_codigo), produto_id: Number(l.g.produto_id), valor, inicio: l.g.inicio, fim: l.g.fim, preco_id: id });
        const m = ((Number(valor) - l.custo) / Number(valor)) * 100;
        tr.children[2].textContent = dinheiro(valor);
        tr.children[4].innerHTML = `<b class="mg ${m < lim ? 'bad' : 'ok'}">${esc(numeroPainel(m, 1))}%</b>`;
        stt.innerHTML = '<span class="okmsg">✓ Reajustado</span>'; l.feito = true; return true;
      } catch (e) {
        if (e instanceof ErroApi && e.status === 401) { o.aoSessaoEncerrada?.(e); return false; }
        const info = e instanceof ErroApi ? interpretarErro(e) : { mensagem: e.message };
        stt.innerHTML = `<span class="ruim">${esc(info.mensagem)}</span>`; tr.querySelectorAll('button').forEach((b) => { b.disabled = false; }); return false;
      }
    };
    tb.addEventListener('click', async (ev) => {
      const tr = ev.target.closest('tr[data-i]'); if (!tr) return; const i = Number(tr.dataset.i); const l = linhasMg[i];
      if (ev.target.matches('[data-rj]')) { if (await reajustar(i)) toast('Preço reajustado no G360 ✓'); }
      if (ev.target.matches('[data-tf]')) {
        const b = ev.target; const stt = tr.querySelector('[data-st]');
        if (b.dataset.conf !== '1') { b.dataset.conf = '1'; b.textContent = 'Confirmar'; return; }
        tr.querySelectorAll('button').forEach((x) => { x.disabled = true; });
        try {
          const id = await idDoPreco(l.g);
          if (id) await encerrarPrecoCongelado(o.token(), Number(l.g.comprador_codigo), id);
          await o.pre('pre_congelado_atualizar', { comprador: Number(l.g.comprador_codigo), produto_id: Number(l.g.produto_id), encerrado: true });
          stt.innerHTML = '<span class="okmsg">✓ Tirado: volta ao preço da tabela</span>'; l.feito = true;
        } catch (e) {
          if (e instanceof ErroApi && e.status === 401) { o.aoSessaoEncerrada?.(e); return; }
          const info = e instanceof ErroApi ? interpretarErro(e) : { mensagem: e.message };
          stt.innerHTML = `<span class="ruim">${esc(info.mensagem)}</span>`; tr.querySelectorAll('button').forEach((x) => { x.disabled = false; });
        }
      }
    });
    $('mgTodos').onclick = async (ev) => {
      const b = ev.currentTarget;
      if (b.dataset.conf !== '1') { b.dataset.conf = '1'; b.textContent = `Confirmar: reajustar ${n(linhasMg.filter((l) => !l.feito).length)} preços`; return; }
      b.disabled = true; let ok = 0;
      for (const [i, l] of linhasMg.entries()) {
        if (l.feito) continue;
        $('mgAnd').textContent = `${n(i + 1)} de ${n(linhasMg.length)}…`;
        if (await reajustar(i)) ok++;
        await sleep(RITMO_MS);
      }
      $('mgAnd').textContent = `${n(ok)} reajustados ✓`; b.textContent = 'Reajustar todos para o sugerido';
    };
  }

  const n2 = (x) => Number(x).toLocaleString('pt-BR');
  function erro(box, e) {
    if (e instanceof ErroApi && e.status === 401) { o.aoSessaoEncerrada?.(e); return; }
    const i = e instanceof ErroApi ? interpretarErro(e) : { mensagem: e.message };
    box.innerHTML = `<div class="rv-aviso bad">${esc(i.mensagem)}${i.suporte ? ` <small>(Código para o suporte: ${esc(i.suporte)})</small>` : ''}</div>`;
  }

  carregar();
}
