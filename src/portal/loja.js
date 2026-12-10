/* =====================================================================
   Portal no layout original: topo, faixa de categorias, página inicial,
   catálogo, carrinho lateral, login e Minha conta nos modais originais.
   A lógica (API, sessão, envio, Minha Lista, ocorrências) vem dos módulos
   já testados; aqui só a tela.
   ===================================================================== */
import { MSG_ANALISE } from '../estado/analise.js';
import { carregarOcultosComprador, carregarOcultosVisitante } from '../estado/ocultos.js';
import Decimal from 'decimal.js';
import { registrarBusca, registrarAcesso, limparEventosSessao } from '../estado/eventos.js';
import { desenho } from './desenhos.js';
import { carregarExibicao, categorias as categoriasPortal, codigosDaCategoria, codigosDoFiltro, secoesDe, caminhoDoFiltro, secaoPorId, codigosDaSecao, filtroDoEndereco, enderecoDoFiltro, apresentar, pesoCurva, compararPorTipo, oculto, soEstoque, abaixoDoMinimo, estoqueMinimoAtual, codigosAtivosPublicos, departamentoPrincipal, codigosDaInicial } from '../catalogo/exibicao.js';

import { buscarLocal, temEstoque, variacoes, corrigirBusca, nomeBate, variacoesMedida } from '../catalogo/busca.js';
import { listarProdutos, buscarProdutos, listarMarcas, produtosPorIds, listarVitrine } from '../api/g360.js';
import { listarPromocoes } from '../api/promocoes.js';
import { lerOfertasGuardadas, gravarOfertasGuardadas } from '../estado/ofertas-nuvem.js';
import { sessao, entrar, sair, trocarSenha, vinculoEmAndamento } from '../estado/sessao.js';
import { iniciarCarrinhoNuvem, sincronizarCarrinho } from '../estado/carrinho-nuvem.js';
import { adicionar, linhasCarrinho, alterarQuantidade, remover, aoMudarCarrinho, quantidadeLinhas, linhasSemPrecoAtual, atualizarLinha, avisoOferta } from '../estado/carrinho.js';
import { conferirOferta, excessosOferta, prepararLimiteOferta } from '../estado/limite-oferta.js';
import { carregarIds, incluirNaLista, removerDaLista, idsCarregados } from '../estado/minha-lista.js';
import { normalizarQuantidade, dinheiro, estimar } from '../ui/formato.js';
import { ligarTrocaFotos, ligarFotos, liberarFotosDaTela, htmlFoto } from '../ui/fotos.js';
import { mostrarMensagemErro } from '../ui/mensagem.js';
import { FORMATO_SENHA, REGRA_SENHA as REGRA, htmlRegraSenha, ligarRegraSenha } from '../ui/regra-senha.js';
import { $, esc, toast, abrirModal, fecharModal, saudacao, passoQuantidade, adiar } from './comum.js';
import { htmlCartao, htmlPreco, unidadeEscolhida, linhaCarrinho } from './cartao.js';
import { abrirDetalhe, ligarDetalhe } from './detalhe.js';
import { iniciarSouzinha } from './souzinha.js';
import { resultadoPublico, htmlCartaoPublico, marcasPublicas, limparVisitante } from './visitante.js';
import { abrirCheckout, retomarPagamentos, registrarNegociacaoCarrinho } from './checkout.js';
import { desenharMinhaLista } from './lista.js';
import { desenharPedidos } from './pedidos.js';
import { desenharClips, ligarClips, pausarClips, carregarClips, clipDoProduto, urlClip } from './clips.js';
import { abrirNegociacao, desenharMinhasNegociacoes } from './negociacao.js';
import { htmlDisponivel, conferir, somar } from './estoque.js';
import { abrirCadastro, cadastroEmAnalise, esquecerCadastroEmAnalise } from './cadastro.js';
import { situacaoAvisos, ativarAvisos, desativarAvisos, testarAviso } from '../estado/avisos.js';
import { convidarNoRodape } from '../ui/oferta-avisos.js';
import { desenharBanners, pausarBanners } from './banners.js';

const filtros = { q: '', grupo: '', secao: '', marca: '', pagina: 1 };
let classificacoes = null;
let produtosDaTela = new Map();
let ctx = null;          // { loja, ir }
let montado = false;
let buscaN = 0;

export function limparLoja() {
  esquecerBuscasRecentes();
  limparVisitante();
  Object.assign(filtros, { q: '', grupo: '', secao: '', marca: '', pagina: 1 });
  classificacoes = null;
  vitrine = null; busca = null;
  produtosDaTela = new Map();
  const q = $('q'); if (q) q.value = '';
}

/* ---------------- montagem única ---------------- */

function montar() {
  if (montado) return;
  montado = true;
  document.body.classList.add('g360-legado');
  // O que ainda não está ligado à API fica escondido (volta na fase dos recursos do portal antigo).
  $('ord').addEventListener('change', () => { filtros.pagina = 1; desenharCatalogo(); });

  document.querySelectorAll('.hb[data-v],.tabbar [data-v]').forEach((b) => b.addEventListener('click', () => {
    const v = b.dataset.v;
    if (v === 'cat') ctx.ir('/catalogo');
    else if (v === 'lista') exigirLogin(() => ctx.ir('/minha-lista'));
    else if (v === 'ped') exigirLogin(() => ctx.ir('/pedidos'));
    else if (v === 'adm') ctx.ir('/painel');
    else if (v === 'clips') ctx.ir('/clips');
  }));
  // Logo no topo: volta para a página inicial do catálogo (sem departamento, busca nem filtro), de qualquer tela.
  document.querySelector('header .logo')?.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return; // abrir em outra aba continua funcionando
    e.preventDefault();
    fecharCarrinho();
    // Só zera os filtros: a vitrine e as fotos já carregadas continuam guardadas, então a página inicial volta na hora
    // (antes, o limparLoja apagava tudo e a página inicial era pedida de novo à API).
    Object.assign(filtros, { q: '', grupo: '', secao: '', marca: '', pagina: 1 });
    $('q').value = ''; $('marca').value = '';
    ctx.ir('/');
    window.scrollTo({ top: 0, behavior: 'auto' });
  });
  $('tbConta').addEventListener('click', () => (sessao.ativa ? abrirConta() : abrirLogin()));
  $('heroCadB').addEventListener('click', () => abrirCadastro(ctxCadastro()));
  // "Ver também N de outros departamentos" (busca que mudou de departamento): a mesma busca no catálogo inteiro.
  $('cnt')?.addEventListener('click', (e) => {
    if (!e.target.closest('[data-busca-tudo]')) return;
    filtros.grupo = ''; filtros.secao = ''; filtros.pagina = 1; marcarEndereco(); desenharChips(); desenharCatalogo();
  });
  $('heroEntrar').addEventListener('click', () => abrirLogin());
  $('heroAcesso').addEventListener('click', () => abrirCadastro(ctxCadastro(), { jaCliente: true }));
  window.addEventListener('g360:cadastro-enviado', pintarChamadaCadastro);
  agendarConviteCadastro();
  // Link direto para o formulário (03/12/2026): ?cadastro=ja-sou-cliente abre "Pedir acesso ao portal";
  // ?cadastro (qualquer outro valor) abre "Quero ser cliente". Quem já entrou não vê o formulário.
  {
    const u = new URL(location.href); const c = u.searchParams.get('cadastro');
    if (c !== null) {
      u.searchParams.delete('cadastro'); history.replaceState(history.state, '', u.pathname + u.search + u.hash);
      setTimeout(() => { if (!sessao.ativa) abrirCadastro(ctxCadastro(), { jaCliente: /^ja[-_]?sou[-_]?cliente$|^acesso$/i.test(c) }); }, 600);
    }
  }
  $('cartBtn').addEventListener('click', () => exigirLogin(abrirCarrinho));
  $('dClose').addEventListener('click', fecharCarrinho);
  $('shade').addEventListener('click', fecharCarrinho);
  // Negociação só no fechamento do pedido (decisão da Souza Ribeiro em 02/12/2026): o botão fica no checkout.
  const negociarCarrinho = () => exigirLogin(() => {
    const itens = linhasCarrinho().map((l) => ({ produto: { id: l.produto_id, codigo: l.codigo, nome: l.nome, unidade: l.unidadeNome, preco: l.precoTexto, unidades: [] },
      op: { id: l.unidade || '', nome: l.unidadeNome || 'UN', preco: l.precoTexto }, quantidade: l.quantidade }));
    abrirNegociacao(itens);
  });
  $('dGo').addEventListener('click', () => { fecharCarrinho(); abrirCheckout(ctx); });
  registrarNegociacaoCarrinho(negociarCarrinho);
  ligarClips();
  carregarClips().catch(() => { /* sem clips: sem botão */ });

  // Busca do topo: a API procura por nome, código e aplicação.
  const q = $('q');
  // Só busca de novo quando o texto mudou de verdade (evita redesenhar a grade à toa).
  const buscar = adiar(() => { const v = q.value.trim(); if (v === filtros.q) return; filtros.q = v; filtros.pagina = 1; if (ctx.rota === 'cat') desenharCatalogo(); else ctx.ir('/catalogo'); }, 250);
  // Visitante (vitrine pública): espera mais a digitação, porque a vitrine aceita 30 chamadas por minuto.
  const buscarPublico = adiar(() => { const v = q.value.trim(); if (v === filtros.q) return; filtros.q = v; filtros.pagina = 1; if (ctx.rota === 'cat') desenharCatalogo(); else ctx.ir('/catalogo'); }, 700);
  q.addEventListener('input', () => { if (sessao.ativa) buscar(); else buscarPublico(); });
  // Como no portal antigo: ao começar a digitar, rola até os resultados (uma vez por busca), sem tirar o foco do campo.
  let rolou = false; let tRolar = null;
  q.addEventListener('input', () => {
    clearTimeout(tRolar);
    if (!q.value.trim()) { rolou = false; return; }
    if (rolou) return;
    tRolar = setTimeout(() => {
      if (rolou || !q.value.trim() || $('vCat').hidden) return;
      const topo = (document.querySelector('header')?.getBoundingClientRect().height || 0) + 12;
      const destino = Math.max(0, window.scrollY + $('grid').getBoundingClientRect().top - topo - 60);
      if (destino > window.scrollY + 40) window.scrollTo({ top: destino, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      rolou = true;
    }, 120);
  });
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (q.value.trim() === filtros.q && ctx.rota === 'cat') return; filtros.q = q.value.trim(); filtros.pagina = 1; if (ctx.rota === 'cat') desenharCatalogo(); else ctx.ir('/catalogo'); } });
  $('marca').addEventListener('change', () => { filtros.marca = $('marca').value; filtros.pagina = 1; desenharCatalogo(); });
  $('cats').addEventListener('click', (e) => { if (e.target.closest('[data-deps]')) abrirDepartamentos(); else if (e.target.closest('[data-ofe]')) ctx.ir('/ofertas'); });

  $('grid').addEventListener('click', cliqueCartao);
  $('grid').addEventListener('click', abrirDepartamentoDaFaixa);
  ligarDetalhe();
  iniciarSouzinha({
    ir: (c) => ctx.ir(c),
    exigirLogin,
    buscar: (texto) => exigirLogin(() => { $('q').value = texto; filtros.q = texto; filtros.pagina = 1; if (ctx.rota === 'cat') desenharCatalogo(); else ctx.ir('/catalogo'); }),
    abrirDetalhe: (p) => abrirDetalheLoja(p),
    abrirCarrinho: () => exigirLogin(abrirCarrinho),
    abrirCadastro: () => abrirCadastro(ctxCadastro()),
  });
  $('grid').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.qty input')) { e.preventDefault(); e.target.closest('.card').querySelector('.add')?.click(); } });
  $('dBody').addEventListener('click', cliqueCarrinho);
  $('dBody').addEventListener('change', mudancaCarrinho);
  iniciarCarrinhoNuvem();
  aoMudarCarrinho((origem) => {
    $('cartN').textContent = quantidadeLinhas() || '';
    if (origem === 'nuvem') atualizarCarrinhoGuardado(); // veio de outro navegador: busca preço e estoque do momento
    if ($('drawer').classList.contains('open')) desenharCarrinho();
  });

  ligarLogin();
  // Paginação abaixo da grade.
  if (!$('g360Pag')) $('grid').insertAdjacentHTML('afterend', '<nav class="g360-pag" id="g360Pag" aria-label="Páginas do catálogo"></nav>');
  // Aviso de compra bloqueada / Minha Lista fora do ar, logo abaixo do topo.
  if (!$('g360Avisos')) document.querySelector('header').insertAdjacentHTML('afterend', '<div id="g360Avisos" class="g360-avisos" aria-live="polite"></div>');
}

export function exigirLogin(fn) { if (sessao.ativa) fn(); else abrirLogin(fn); }

/* ---------------- topo ---------------- */

function desenharTopo() {
  const c = sessao.comprador;
  document.querySelector('.logo b').textContent = ctx.loja.nome || 'Souza Ribeiro';
  $('user').innerHTML = c
    ? `<b id="uName" style="cursor:pointer" title="Minha conta">${esc(c.fantasia || c.nome)}</b><a id="sair">Sair</a>`
    : '<a id="entrar">Entrar</a>';
  if (c) { $('sair').onclick = () => sair(); $('uName').onclick = abrirConta; } else $('entrar').onclick = () => abrirLogin();
  $('tbContaT').textContent = c ? (c.fantasia || c.nome || 'Conta').split(' ')[0] : 'Entrar';
  $('cartN').textContent = quantidadeLinhas() || '';
  document.querySelectorAll('.hb[data-v],.tabbar [data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === ctx.rota));
  const avisos = [];
  if (c && !sessao.supabaseOk && !vinculoEmAndamento()) avisos.push('<div class="rv-aviso">Os Produtos recorrentes estão indisponíveis no momento. O resto do portal funciona normalmente.</div>');
  if (!c && sessao.falhaRestaurar) avisos.push('<div class="rv-aviso bad"><b>Não conseguimos confirmar o seu login agora.</b> O servidor demorou a responder; você continua conectado. <button type="button" class="link-aviso" id="avRestaurar">Tentar de novo</button></div>');
  $('g360Avisos').innerHTML = avisos.join('');
  $('avRestaurar')?.addEventListener('click', () => location.reload());
}

/** Topo do layout original sem tela de compra (usado pelo painel do administrador). */
export function prepararCasca(contexto) {
  ctx = { ...contexto, rota: 'adm' };
  montar();
  liberarFotosDaTela();
  desenharTopo();
}

/** Mostra a tela pedida no layout original. rota: cat | lista | ped. */
export function mostrarLoja(contexto, rota, params = [], estado = {}) {
  ctx = { ...contexto, rota };
  modoOfertas = rota === 'cat' && !!estado.ofertas;
  document.body.classList.toggle('ofertasmode', modoOfertas);
  if (modoOfertas) { filtros.q = ''; filtros.grupo = ''; filtros.secao = ''; filtros.pagina = 1; const q = $('q'); if (q) q.value = ''; }
  pintarChamadaCadastro();
  montar();
  liberarFotosDaTela();
  document.querySelectorAll('.view').forEach((el) => { el.hidden = el.id !== { cat: 'vCat', lista: 'vLista', ped: 'vPed', clips: 'vClips' }[rota]; });
  document.body.classList.toggle('clipsmode', rota === 'clips');
  if (rota !== 'clips') pausarClips();
  if (rota !== 'cat') pausarBanners();
  document.querySelector('header nav').style.display = rota === 'cat' ? '' : 'none';
  if (rota !== 'cat') document.body.classList.remove('com-dep');
  desenharTopo();
  if (sessao.ativa) prepararLimiteOferta().then(() => { if ($('drawer')?.classList.contains('open')) desenharCarrinho(); }).catch(() => {});
  atualizarCarrinhoGuardado(); // F5 em qualquer página (Produtos recorrentes, Pedidos…): carrinho guardado ganha preço e foto do momento
  window.scrollTo(0, 0);
  if (estado.aviso === 'sessao_encerrada' || estado.aviso === 'entre') {
    abrirLogin(null, estado.aviso === 'entre' ? 'Entre para continuar.' : (estado.mensagem || 'Sua sessão terminou. Entre novamente.'));
  } else if (estado.aviso === 'senha_definida') {
    abrirLogin(null, null, 'Senha definida. Agora é só entrar com o seu CPF ou CNPJ e a senha nova.');
  } else if (estado.aviso === 'saiu') toast('Você saiu da conta');
  else if (estado.aviso === 'entrou_senha_nova' && sessao.ativa) {
    // Entrou pela página de senha nova: mesmos passos do login comum.
    pintarChamadaCadastro(); limparEventosSessao(); registrarAcesso();
    toast(`Senha criada. Bem-vindo, ${sessao.comprador?.fantasia || sessao.comprador?.nome || ''}!`);
  }
  if (rota === 'cat') {
    desenharHero();
    lerEndereco().then(() => { if (ctx.rota === 'cat') { desenharChips(); desenharCatalogo(); } });
  }
  if (rota === 'lista') desenharMinhaLista(ctx);
  if (rota === 'ped') { desenharPedidos(ctx, params[0]); desenharMinhasNegociacoes(); }
  // Volta do Mercado Pago (?pagamento=) ou pagamento aprovado sem pedido: conclui o envio.
  if (sessao.ativa) retomarPagamentos(ctx);
  if (rota === 'clips') desenharClips(estado.clip || null, opcoesClips());
  if (estado.abrirCarrinho) exigirLogin(abrirCarrinho);
  if (estado.abrirConta && sessao.ativa) abrirConta();
}

/* ---------------- página inicial e filtros ---------------- */

function desenharHero() {
  $('hi').innerHTML = `${saudacao()}<em>Seus suprimentos</em>num só lugar.`;
  // Versão curta da saudação: no celular, com banner no topo, ela substitui o título grande.
  const nome = sessao.ativa ? String(sessao.comprador?.fantasia || sessao.comprador?.nome || '').trim() : '';
  $('hiCurto').textContent = `${saudacao().replace('.', '')}${nome ? `, ${nome}` : ''}! 👋`;
  if (!sessao.ativa) { $('nMarcas').textContent = '—'; }
}

// A lista de marcas (só para o filtro) espera os primeiros produtos chegarem: a API do G360 fica mais lenta
// com chamadas em paralelo, e os produtos são o que a pessoa está esperando ver.
let avisarProdutosNaTela = null;
const produtosNaTela = new Promise((ok) => { avisarProdutosNaTela = ok; });
async function carregarClassificacoes() {
  if (classificacoes && classificacoes.token === sessao.token) return classificacoes;
  await Promise.race([produtosNaTela, new Promise((ok) => setTimeout(ok, 4000))]);
  const [marcas] = await Promise.all([listarMarcas(sessao.token), carregarExibicao()]);
  // Categorias definidas pela equipe no painel (não vêm do G360). O número de cada uma conta só o que aparece no
  // portal (com estoque e não tirado pela equipe), igual ao "Mostrando X de Y" e à tela de quem não entrou.
  const ativos = await codigosAtivosPublicos(); const set = ativos ? new Set(ativos) : null;
  const grupos = categoriasPortal().map((nome) => ({ codigo: nome, nome, quantidade: codigosDaCategoria(nome, Infinity).filter((c) => !set || set.has(String(c))).length || '' }));
  classificacoes = { token: sessao.token, grupos, marcas, total: ativos ? ativos.length : null };
  $('marca').innerHTML = '<option value="">Marca: todas</option>' + marcas.map((m) => `<option value="${Number(m.codigo)}">${esc(m.nome)}</option>`).join('');
  $('marca').value = filtros.marca;
  $('nMarcas').textContent = marcas.length;
  return classificacoes;
}

/** Topo da página para quem não entrou: botão de cadastro (ou "em análise", se já mandou daqui). */
function pintarChamadaCadastro() {
  const box = $('heroCad'); if (!box) return;
  if (sessao.ativa) { box.hidden = true; esquecerCadastroEmAnalise(); return; }
  const enviado = cadastroEmAnalise();
  box.hidden = false; box.classList.toggle('analise', !!enviado);
  $('heroAcesso').hidden = !!enviado || ctx?.loja?.troca_senha !== true;
  $('heroCadB').textContent = enviado ? 'Ver meu cadastro' : 'Quero ser cliente';
  $('heroCadT').textContent = enviado
    ? `Recebemos o seu cadastro em ${enviado.split('-').reverse().join('/')}. O link para criar a senha chega por e-mail; se não chegar, a equipe fala com você.`
    : 'Cadastro em 2 minutos: digite o CNPJ e a gente preenche o resto.';
}


/** Barra do catálogo: só o ☰ Departamentos (a busca fica no topo) e a dica de onde procurar. */
function desenharChips() {
  pintarChamadaCadastro();
  const el = $('cats');
  el.innerHTML = BOTAO_DEPS + (OFERTAS_LIGADA ? `<button type="button" class="chip ofe${modoOfertas ? ' on' : ''}" data-ofe${modoOfertas ? ' aria-current="page"' : ''}><span aria-hidden="true">🔥</span> Ofertas</button>` : '')
    + '<span class="cats-dica">Encontre por departamento ou busque acima</span>';
  desenharDepartamento();
  if (!sessao.ativa) {
    marcasPublicas().then((ms) => {
      if (sessao.ativa) return;
      $('marca').innerHTML = '<option value="">Marca: todas</option>' + ms.map((m) => `<option value="${Number(m.codigo)}">${esc(m.nome)}</option>`).join('');
      $('marca').value = filtros.marca; $('nMarcas').textContent = ms.length;
    }).catch(() => {});
  } else if (!classificacoes) { carregarClassificacoes().then(desenharChips).catch(() => {}); }
}

/* ---------------- árvore: departamento → seção ---------------- */

/** O endereço manda no departamento/seção: /limpeza/sacos-de-lixo → filtros. Início e /catalogo = sem departamento. */
/** A busca também fica no endereço (?busca=fibra): dá para salvar, mandar o link e o F5 mantém a pesquisa.
 *  Aceita ?search= também, para links feitos no padrão de outros sites. */
function buscaDoEndereco() {
  const p = new URLSearchParams(location.search);
  const v = p.get('busca') ?? p.get('search');
  return v == null ? null : v.trim().slice(0, 100);
}
function gravarBuscaNoEndereco() {
  const u = new URL(location.href);
  const antes = u.search;
  u.searchParams.delete('search');
  if (filtros.q) u.searchParams.set('busca', filtros.q); else u.searchParams.delete('busca');
  // replaceState: cada letra digitada não vira uma página a mais no Voltar do navegador.
  if (u.search !== antes) history.replaceState(history.state, '', u.pathname + u.search + u.hash);
}
async function lerEndereco() {
  await lerCaminho();
  const b = buscaDoEndereco();
  if (b != null && b !== filtros.q) { filtros.q = b; filtros.pagina = 1; const q = $('q'); if (q) q.value = b; }
}
async function lerCaminho() {
  const c = location.pathname.replace(/\/+$/, '') || '/';
  if (c === '/ofertas') return;
  if (c === '/' || c === '/catalogo' || c === '/carrinho' || c === '/minha-conta') {
    if (c === '/' || c === '/catalogo') { filtros.grupo = ''; filtros.secao = ''; }
    tituloDaPagina(); return;
  }
  await carregarExibicao();
  const f = filtroDoEndereco(c);
  if (!f) { history.replaceState(null, '', '/'); filtros.grupo = ''; filtros.secao = ''; tituloDaPagina(); return; }
  if (f.grupo !== filtros.grupo || f.secao !== filtros.secao) { filtros.grupo = f.grupo; filtros.secao = f.secao; filtros.q = ''; filtros.pagina = 1; const q = $('q'); if (q) q.value = ''; }
  if (f.incompleto) history.replaceState(null, '', enderecoDoFiltro(filtros)); // seção que mudou de nome: fica no que existe
  tituloDaPagina();
}
/** Grava o departamento/seção escolhido no endereço (dá para compartilhar o link e usar o Voltar do navegador). */
function marcarEndereco() {
  sairDeOfertas();
  const destino = enderecoDoFiltro(filtros) || '/';
  if ((location.pathname.replace(/\/+$/, '') || '/') !== destino) history.pushState(null, '', destino);
  tituloDaPagina();
}
/* Ícone de cada departamento (pelo nome; o que não reconhecer fica com o carrinho). */
/* Desenho de cada departamento e seção (pelo nome; vale também para seções que a equipe criar no painel).
   Os mais específicos vêm primeiro; seção sem desenho fica com o do departamento. */
const DES_DEP = [[/limp/, 'desinfetante'], [/descart/, 'copo'], [/embal/, 'caixa'], [/copa|aliment|caf|snack/, 'cafe'], [/bebid/, 'bebida'], [/higien/, 'papel'],
  [/epi|utens|segur/, 'luva'], [/papel|escrit|escol/, 'caneta'], [/domest|casa|utilid/, 'casa'], [/eletr|inform|tecno/, 'plugue'], [/festa|brinq/, 'balao']];
const DES_SEC = [[/lixeira/, 'lixo'], [/lixo/, 'lixo'], [/lavanderia|roupa/, 'lavanderia'], [/detergente|sabo(es|ao)/, 'detergente'], [/sanitiz/, 'sanitizacao'],
  [/desinfet|limpador|limpeza geral/, 'desinfetante'], [/pano|flanela/, 'panos'], [/rodo|vassoura|utensilios de limpeza/, 'vassoura'], [/esponja|fibra/, 'esponja'],
  [/mop|balde/, 'balde'], [/cera|lustra/, 'cera'], [/odoriz|aromat/, 'odorizador'], [/inset/, 'inseto'], [/desentup|escovas/, 'escova'],
  [/copo/, 'copo'], [/pote|tampa/, 'pote'], [/marmit|bandeja/, 'marmita'], [/prato/, 'prato'], [/talher/, 'talher'], [/canudo|mexedor/, 'canudo'],
  [/guardanapo/, 'guardanapo'], [/papel higien|papel toalha|toalhas de papel/, 'papel'], [/palito|espeto/, 'palito'], [/saco|sacola/, 'sacola'],
  [/bobina|filme/, 'bobina'], [/fita/, 'fita'], [/caixa|contentor/, 'caixa'], [/lacre/, 'lacre'], [/cafe|cha\b/, 'cafe'], [/acucar|adocante/, 'acucar'],
  [/biscoito|doce/, 'biscoito'], [/bebida|refriger|suco/, 'bebida'], [/agua/, 'agua'], [/mercearia/, 'mercearia'], [/gelatina|sobremesa/, 'sobremesa'],
  [/laticin|leite/, 'leite'], [/sabonete/, 'sabonete'], [/alcool|antissep/, 'alcool'], [/fralda/, 'fralda'], [/lenco/, 'lenco'], [/cuidados/, 'cuidados'],
  [/luva/, 'luva'], [/dispenser|secador/, 'dispenser'], [/epi|protecao|seguranca|vestimenta/, 'epi'], [/borrifad|pulveriz/, 'desinfetante'],
  [/espanador/, 'espanador'], [/caneta|lapis|marcador/, 'caneta'], [/pape(is|l)|bloco|caderno/, 'caderno'], [/pasta|arquivo/, 'pasta'],
  [/envelope/, 'envelope'], [/etiqueta/, 'etiqueta'], [/cola|corretivo/, 'cola'], [/grampe|clips/, 'clipe'], [/quadro|placa/, 'quadro'],
  [/tesoura|estilete/, 'tesoura'], [/tinta|almofada|carimbo/, 'tinta'], [/organiza/, 'organizacao'], [/garrafa|jarra/, 'jarra'], [/filtro|refi/, 'filtro'],
  [/pilha|bateria/, 'pilha'], [/informatica|periferic/, 'computador'], [/balanca/, 'balanca'], [/balao|baloes|decoracao/, 'balao'],
  [/brinquedo/, 'brinquedo'], [/kit/, 'kit']];
const semAcento = (t) => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const chaveDep = (nome) => (DES_DEP.find(([re]) => re.test(semAcento(nome))) || [0, 'carrinho'])[1];
const chaveSecao = (nome, grupo) => (DES_SEC.find(([re]) => re.test(semAcento(nome))) || [0, chaveDep(grupo)])[1];

/** Página do departamento (como nos atacados online): cartão com o nome, a quantidade e o caminho
 *  "Início › Limpeza › Sacos de lixo"; seções numa coluna à esquerda (computador) ou no botão Seções (celular). */
async function desenharDepartamento() {
  const cab = $('depCab'); const lado = $('depLado'); if (!cab || !lado) return;
  const ativo = !!filtros.grupo && ctx?.rota === 'cat';
  document.body.classList.toggle('com-dep', ativo);
  if (!ativo) { cab.hidden = true; lado.hidden = true; cab.innerHTML = ''; lado.innerHTML = ''; return; }
  const grupo = filtros.grupo;
  await carregarExibicao();
  await ocultosDaTela(() => desenharDepartamento());
  const conta = await contadorAtivos();
  if (grupo !== filtros.grupo) return; // trocou no meio
  const secs = secoesDe(grupo).map((s) => ({ ...s, n: conta(codigosDaSecao(s.id)) })).filter((s) => s.n);
  const total = conta(codigosDaCategoria(grupo, Infinity));
  const atual = filtros.secao ? secaoPorId(filtros.secao) : null;
  const n = atual ? (secs.find((s) => s.id === atual.id)?.n ?? 0) : total;
  const trilha = [['Início', null, null], [grupo, grupo, '']].concat(atual ? [[atual.nome, grupo, atual.id]] : []);
  cab.innerHTML = `<div class="dep-cab-in">
      <span class="dep-ic" aria-hidden="true" data-desenho="${atual ? chaveSecao(atual.nome, grupo) : chaveDep(grupo)}">${desenho(atual ? chaveSecao(atual.nome, grupo) : chaveDep(grupo))}</span>
      <div class="dep-tx"><h1 id="depTit">${esc(atual ? atual.nome : grupo)}</h1>
        <p>${n.toLocaleString('pt-BR')} produto${n === 1 ? '' : 's'}${atual ? ` em ${esc(grupo)}` : (secs.length ? ` · ${secs.length} seções` : '')}</p></div>
      <nav class="dep-trilha" aria-label="Você está em">${trilha.map(([nome, g, sid], i) => (i === trilha.length - 1
        ? `<span aria-current="page">${esc(nome)}</span>` : `<button type="button" data-ir-g="${esc(g ?? '')}" data-ir-s="${esc(sid ?? '')}" ${g === null ? 'data-inicio' : ''}>${esc(nome)}</button>`)).join('<span class="sep" aria-hidden="true">›</span>')}</nav>
      ${secs.length ? `<button type="button" class="dep-filtrar" id="depFiltrar" aria-haspopup="dialog"><span aria-hidden="true">☰</span> Seções<small>${esc(atual ? atual.nome : 'Todas')}</small></button>` : ''}
    </div>`;
  cab.hidden = false;
  const lista = () => `<ul role="list">${[{ id: '', nome: `Tudo em ${grupo}`, n: total }, ...secs].map((s) => `<li><button type="button" class="dep-sec ${(filtros.secao || '') === s.id ? 'on' : ''}" data-sec="${esc(s.id)}" ${(filtros.secao || '') === s.id ? 'aria-current="true"' : ''}><span>${esc(s.nome)}</span><small>${s.n}</small></button></li>`).join('')}</ul>`;
  lado.innerHTML = secs.length ? `<b class="dep-lado-t">Seções</b>${lista()}` : '';
  lado.hidden = !secs.length;
  const escolher = (sid) => { filtros.secao = sid; filtros.pagina = 1; marcarEndereco(); desenharChips(); desenharCatalogo(); };
  lado.onclick = (e) => { const b = e.target.closest('[data-sec]'); if (b) escolher(b.dataset.sec); };
  cab.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'depFiltrar') { abrirSecoesCelular(grupo, lista(), escolher); return; }
    if (b.hasAttribute('data-inicio')) { filtros.grupo = ''; filtros.secao = ''; filtros.pagina = 1; marcarEndereco(); desenharChips(); desenharCatalogo(); return; }
    if (b.dataset.irG !== undefined) escolher(b.dataset.irS || '');
  };
  const cat = $('cats')?.querySelector('.chip.on'); if (cat) { const f = cat.parentElement; f.scrollLeft = cat.offsetLeft - (f.clientWidth - cat.offsetWidth) / 2; }
}

/** Celular: lista de seções subindo de baixo (como o "Filtrar" dos atacados online). */
function abrirSecoesCelular(grupo, html, escolher) {
  document.getElementById('mSecs')?.remove();
  const m = document.createElement('div');
  m.id = 'mSecs'; m.className = 'sec-fundo'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', `Seções de ${grupo}`);
  m.innerHTML = `<div class="sec-folha"><div class="sec-topo"><b>${esc(grupo)}</b><button type="button" class="dm-x" aria-label="Fechar">✕</button></div>${html}</div>`;
  const fechar = () => { m.remove(); document.removeEventListener('keydown', tecla); $('depFiltrar')?.focus(); };
  function tecla(e) { if (e.key === 'Escape') fechar(); }
  document.addEventListener('keydown', tecla);
  m.addEventListener('click', (e) => {
    if (e.target === m || e.target.closest('.dm-x')) { fechar(); return; }
    const b = e.target.closest('[data-sec]'); if (b) { fechar(); escolher(b.dataset.sec); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  });
  document.body.appendChild(m);
  (m.querySelector('.dep-sec.on') || m.querySelector('.dep-sec'))?.focus();
}
function tituloDaPagina() {
  const nome = ctx?.loja?.nome || 'Souza Ribeiro';
  const partes = caminhoDoFiltro(filtros);
  document.title = partes.length ? `${partes.reverse().join(' | ')} | ${nome}` : nome;
}
const BOTAO_DEPS = '<button type="button" class="chip deps" data-deps aria-haspopup="dialog"><span aria-hidden="true">☰</span> Departamentos</button>';

/** Produtos escondidos pelo executivo (cliente dele logado, ou visitante do link ?oc=1): antes de contar
 *  departamentos e seções, para a seção que só tem escondidos (ex.: Sacos de lixo) sumir do menu e da página. */
function ocultosDaTela(depois) {
  return sessao.ativa ? carregarOcultosComprador(depois) : carregarOcultosVisitante(depois);
}

/** Contagem do que aparece no portal (mesma regra dos números dos departamentos). */
async function contadorAtivos() {
  const ativos = await codigosAtivosPublicos(); const set = ativos ? new Set(ativos) : null;
  return (cods) => cods.filter((c) => !set || set.has(String(c))).length;
}

/** Menu "Departamentos" (como nos grandes atacados online), dois níveis: departamento → seção.
 *  computador = lista de departamentos à esquerda e as seções abrindo ao lado;
 *  celular = tela cheia que entra de nível em nível, com "‹ Voltar" e "Ver tudo em…". */
async function abrirDepartamentos() {
  await carregarExibicao();
  await ocultosDaTela(() => { if (document.getElementById('mDeps')) abrirDepartamentos(); });
  const conta = await contadorAtivos();
  const deps = categoriasPortal().map((nome) => ({ nome, n: conta(codigosDaCategoria(nome, Infinity)),
    secoes: secoesDe(nome).map((s) => ({ ...s, n: conta(codigosDaSecao(s.id)), linhas: [] })).filter((s) => s.n) })).filter((d) => d.n);
  document.getElementById('mDeps')?.remove();
  const largo = window.matchMedia('(min-width: 900px)').matches;
  const seta = '<svg class="dm-seta" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
  const m = document.createElement('div');
  m.id = 'mDeps'; m.className = `dm-fundo ${largo ? 'largo' : 'cel'}`;
  m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', 'Departamentos');
  // estado: dep (índice) e sec (índice) abertos; no celular, o nível mostrado
  let dep = Math.max(0, deps.findIndex((d) => d.nome === filtros.grupo)); let sec = -1;
  if (!largo) dep = -1; // celular começa sempre pela lista de departamentos
  const ir = (g, s) => {
    filtros.grupo = g; filtros.secao = s || ''; filtros.q = ''; filtros.pagina = 1;
    const q = $('q'); if (q) q.value = '';
    fechar();
    if (ctx.rota === 'cat') { marcarEndereco(); desenharChips(); desenharCatalogo(); } else ctx.ir(enderecoDoFiltro(filtros) || '/catalogo');
    document.querySelector('.bar')?.scrollIntoView({ behavior: 'smooth' });
  };
  const item = (attrs, texto, n, on, temFilhos) => `<li><button type="button" class="dm-item ${on ? 'on' : ''}" ${attrs}><span>${esc(texto)}${n ? ` <small>${n}</small>` : ''}</span>${temFilhos ? seta : ''}</button></li>`;
  const colDeps = () => `<ul class="dm-col dm-deps" role="list">${deps.map((d, i) => item(`data-dep="${i}"`, d.nome, 0, i === dep, true)).join('')}</ul>`;
  const colSecs = (d) => `<ul class="dm-col dm-secs" role="list"><li><button type="button" class="dm-tudo" data-ir-dep="${dep}">Ver tudo em ${esc(d.nome)} <small>${d.n}</small>${seta}</button></li>
    ${d.secoes.map((s, j) => item(`data-sec="${j}"`, s.nome, s.n, j === sec, s.linhas.length > 0)).join('') || '<li class="dm-vazio">Ainda sem seções.</li>'}</ul>`;
  const colLins = (d, s) => `<ul class="dm-col dm-lins" role="list"><li><button type="button" class="dm-tudo" data-ir-sec="${sec}">Ver tudo em ${esc(s.nome)} <small>${s.n}</small>${seta}</button></li>
    ${s.linhas.map((l) => item(`data-lin="${esc(l.id)}"`, l.nome, l.n, filtros.secao === l.id, false)).join('')}</ul>`;
  function pintar() {
    const d = deps[dep]; const s = d && sec >= 0 ? d.secoes[sec] : null;
    let corpo;
    if (largo) corpo = colDeps() + (d ? colSecs(d) : '') + (s && s.linhas.length ? colLins(d, s) : '');
    else if (s && s.linhas.length) corpo = `<button type="button" class="dm-voltar" data-voltar="sec">‹ Voltar</button><p class="dm-onde">${esc(d.nome)}</p>${colLins(d, s)}`;
    else if (d) corpo = `<button type="button" class="dm-voltar" data-voltar="dep">‹ Voltar</button>${colSecs(d)}`;
    else corpo = colDeps();
    m.innerHTML = `<div class="dm-caixa"><div class="dm-topo"><b>Departamentos</b><button type="button" class="dm-x" aria-label="Fechar">✕</button></div><div class="dm-corpo">${corpo}</div></div>`;
    if (largo) { const b = $('cats')?.querySelector('[data-deps]'); const r = b?.getBoundingClientRect(); const cx = m.querySelector('.dm-caixa'); if (r) { cx.style.top = `${Math.round(r.bottom + 6)}px`; cx.style.left = `${Math.max(12, Math.round(r.left))}px`; } }
  }
  const fechar = () => { m.remove(); document.removeEventListener('keydown', tecla); $('cats')?.querySelector('[data-deps]')?.focus(); };
  function tecla(e) { if (e.key === 'Escape') fechar(); }
  document.addEventListener('keydown', tecla);
  m.addEventListener('click', (e) => {
    if (e.target === m || e.target.closest('.dm-x')) { fechar(); return; }
    const b = e.target.closest('button'); if (!b) return;
    const d = deps[dep];
    if (b.dataset.voltar === 'sec') { sec = -1; pintar(); return; }
    if (b.dataset.voltar === 'dep') { dep = -1; sec = -1; pintar(); return; }
    if (b.dataset.dep !== undefined) {
      const i = Number(b.dataset.dep);
      if (largo && i === dep) { ir(deps[i].nome, ''); return; } // segundo clique no mesmo departamento: abre tudo dele
      dep = i; sec = -1; pintar(); m.querySelector('.dm-secs .dm-tudo')?.focus(); return;
    }
    if (b.dataset.irDep !== undefined) { ir(d.nome, ''); return; }
    if (b.dataset.sec !== undefined) {
      const j = Number(b.dataset.sec); const s = d.secoes[j];
      if (!s.linhas.length || (largo && j === sec)) { ir(d.nome, s.id); return; }
      sec = j; pintar(); m.querySelector('.dm-lins .dm-tudo')?.focus(); return;
    }
    if (b.dataset.irSec !== undefined) { ir(d.nome, d.secoes[Number(b.dataset.irSec)].id); return; }
    if (b.dataset.lin) ir(d.nome, b.dataset.lin);
  });
  // Computador: passar o mouse abre o departamento e a seção (sem precisar clicar).
  if (largo) {
    let espera = null;
    m.addEventListener('mouseover', (e) => {
      const b = e.target.closest('button[data-dep], button[data-sec]'); if (!b) return;
      clearTimeout(espera);
      espera = setTimeout(() => {
        if (b.dataset.dep !== undefined && Number(b.dataset.dep) !== dep) { dep = Number(b.dataset.dep); sec = -1; pintar(); }
        else if (b.dataset.sec !== undefined && Number(b.dataset.sec) !== sec) { sec = Number(b.dataset.sec); pintar(); }
      }, 120);
    });
  }
  pintar();
  document.body.appendChild(m);
  (m.querySelector('.dm-item.on') || m.querySelector('.dm-item'))?.focus();
}

/* ---------------- catálogo ---------------- */

/** "Mostrando 24 de 1.600 produtos". Sem o total (filtro por marca), só "Mostrando 24 produtos". */
/** "Você quis dizer" e "nada nesta categoria": avisa acima da contagem por que os resultados são outros. */
export function htmlAviso(aviso) {
  if (!aviso) return '';
  const partes = [];
  if (aviso.corrigida) partes.push(`Você quis dizer <b>“${esc(aviso.corrigida)}”</b>? Mostrando os resultados.`);
  if (aviso.grupo) partes.push(aviso.para ? `Nada em ${esc(aviso.grupo)}: mostrando em <b>${esc(aviso.para)}</b>.${aviso.fora ? ` <button type="button" class="link-aviso" data-busca-tudo>Ver também ${aviso.fora === 1 ? '1 de outro departamento' : `${aviso.fora} de outros departamentos`}</button>` : ''}` : `Nada em ${esc(aviso.grupo)}: mostrando de todo o catálogo.`);
  return `<span class="g360-aviso-busca">${partes.join(' ')}</span> `;
}

function mostrando(vistos, total, q = '') {
  const pal = q ? (n) => (n === 1 ? 'resultado' : 'resultados') : (n) => (n === 1 ? 'produto' : 'produtos');
  const fim = q ? ` para “${esc(q)}”` : (filtros.grupo ? ` em ${esc(caminhoDoFiltro(filtros).join(' › '))}` : '');
  if (total == null) return `Mostrando <b>${vistos.toLocaleString('pt-BR')}</b> ${pal(vistos)}${fim}`;
  const t = Math.max(total, vistos);
  return `Mostrando <b>${vistos.toLocaleString('pt-BR')} de ${t.toLocaleString('pt-BR')}</b> ${pal(t)}${fim}`;
}

/** Quantos produtos estão ativos no portal (lista pronta no Supabase, uma consulta rápida).
 *  Com categoria, só os dela. Com marca, não dá para saber sem ler o catálogo: null. */
async function totalNoPortal() {
  if (filtros.marca) return null;
  const cods = await codigosAtivosPublicos();
  if (!cods) return null;
  if (!filtros.grupo) return cods.length;
  const ativos = new Set(cods);
  return codigosDoFiltro(filtros).filter((c) => ativos.has(String(c))).length;
}

/* ---------- vitrine (sem busca): só produtos com estoque ---------- */
const POR_PAGINA = 24;
let vitrine = null;   // { chave, apiPagina, apiPaginas, itens, fim }
const VITRINE_MS = 180_000;
const vitrines = new Map(); // chave → vitrine (as últimas 8)
let busca = null;     // { chave, itens, semEstoque }

/** Ordem escolhida em "Ordenar": por tipo (num departamento, a ordem da árvore: as águas sanitárias juntas, depois
   os detergentes...), por nome no catálogo inteiro, ou pelo preço que a API mandou (só para exibir; com estoque primeiro). */
function ordenar(lista, posicao) {
  const o = $('ord').value;
  if (o === 'nome' && posicao) return lista.sort((a, b) => (posicao.get(String(a.codigo)) ?? 1e9) - (posicao.get(String(b.codigo)) ?? 1e9));
  const preco = (p) => { try { return new Decimal(p.preco ?? (o === 'menor' ? '1e15' : '-1')); } catch { return new Decimal(0); } };
  lista.sort((a, b) => (temEstoque(b) - temEstoque(a))
    || (o === 'menor' ? preco(a).cmp(preco(b)) : o === 'maior' ? preco(b).cmp(preco(a)) : (pesoCurva(a) - pesoCurva(b)) || a.nome.localeCompare(b.nome, 'pt')));
  return lista;
}

/** Lê o catálogo em blocos de 50 e guarda só o que tem estoque, até encher a página pedida. */
/* Páginas da vitrine já pedidas à API (a promessa, para quem chegar antes da resposta usar a mesma).
   A página seguinte sai junto com a primeira, e as duas saem antes da lista de escondidos e da Minha Lista
   (que esperam o vínculo do Supabase): antes, as páginas iam uma depois da outra, só depois do vínculo. */
const PAGINA_MS = 60_000;
const paginasPedidas = new Map(); // chave → { pr, t }
function blocosDoFiltro() {
  // Página inicial sem marca, na ordem padrão: a lista variada do dia (departamentos e tipos misturados).
  const codigos = codigosDoFiltro(filtros) ?? (!filtros.marca && $('ord').value === 'nome' ? codigosDaInicial() : null);
  return { codigos, blocos: codigos ? Array.from({ length: Math.ceil(codigos.length / 50) }, (_, i) => codigos.slice(i * 50, i * 50 + 50)) : [null] };
}
function pedirPagina(blocos, bloco, pagina) {
  const marca = filtros.marca ? Number(filtros.marca) : undefined;
  const b = blocos[bloco];
  if (b === undefined) return null;
  const chave = `${sessao.token}|${marca || ''}|${b ? b.join(',') : '*'}|${pagina}`;
  const guardada = paginasPedidas.get(chave);
  if (guardada && Date.now() - guardada.t < PAGINA_MS) return guardada.pr;
  const pr = b ? buscarProdutos(sessao.token, { codigos: b, marca, pagina, limite: 50 }) : listarProdutos(sessao.token, { marca, pagina, limite: 50 });
  pr.catch(() => paginasPedidas.delete(chave)); // falha não fica guardada
  paginasPedidas.set(chave, { pr, t: Date.now() });
  if (paginasPedidas.size > 40) paginasPedidas.delete(paginasPedidas.keys().next().value);
  return pr;
}
/** Primeiras páginas da vitrine (a 1 e a seguinte), já pedidas em paralelo. Erros ficam para quem usar a página. */
function adiantarVitrine() {
  if (!sessao.ativa || filtros.q || filtros.pagina !== 1) return;
  const { codigos, blocos } = blocosDoFiltro();
  if (codigos && !codigos.length) return;
  pedirPagina(blocos, 0, 1)?.catch(() => {});
  (blocos.length > 1 ? pedirPagina(blocos, 1, 1) : pedirPagina(blocos, 0, 2))?.catch(() => {});
}

async function resultadoVitrine() {
  const chave = `${sessao.token}|${filtros.grupo}|${filtros.secao}|${filtros.marca}|${$('ord').value}`;
  // fixos = quantos itens já apareceram em alguma página: eles não mudam mais de lugar quando chegam produtos novos
  // da API (antes, a reordenação jogava produtos da página anterior para a seguinte e alguns nunca apareciam).
  if (!vitrine || vitrine.chave !== chave) {
    // A vitrine de cada filtro fica guardada por 3 minutos: voltar da busca ou de um departamento não pede tudo de novo.
    const guardada = vitrines.get(chave);
    vitrine = guardada && Date.now() - guardada.t < VITRINE_MS ? guardada : { chave, t: Date.now(), apiPagina: 0, apiPaginas: 1, itens: [], ids: new Set(), fixos: 0, fim: false };
    vitrines.delete(chave); vitrines.set(chave, vitrine);
    if (vitrines.size > 8) vitrines.delete(vitrines.keys().next().value);
  }
  const precisa = filtros.pagina * POR_PAGINA + 1;
  // Departamento/seção do portal: os códigos já vêm na ordem por tipo; vão em blocos de 50 (uma página da API cada),
  // na mesma ordem, para a página 2 continuar de onde a 1 parou (blocos grandes voltavam na ordem da API e misturavam).
  const { codigos, blocos } = blocosDoFiltro();
  const posicao = codigos ? new Map(codigos.map((c, i) => [String(c), i])) : null;
  if (codigos && !codigos.length) vitrine.fim = true;
  vitrine.bloco ??= 0;
  let lidas = 0;
  while (!vitrine.fim && vitrine.itens.length < precisa && lidas < 8) {
    const pagina = vitrine.apiPagina + 1;
    // A seguinte já sai agora (se for preciso, chega junto); a primeira página já pode ter sido adiantada.
    const atual = pedirPagina(blocos, vitrine.bloco, pagina);
    const porCodigos = blocos[0] !== null;
    if (porCodigos ? pagina < vitrine.apiPaginas : (pagina < vitrine.apiPaginas || vitrine.apiPagina === 0)) pedirPagina(blocos, vitrine.bloco, pagina + 1)?.catch(() => {});
    else if (porCodigos) pedirPagina(blocos, vitrine.bloco + 1, 1)?.catch(() => {});
    const { dados, paginacao } = await atual;
    vitrine.apiPagina = pagina; lidas += 1;
    // Páginas pelo limite que a API devolveu (se ela entregar menos que 50 por página, continua lendo).
    vitrine.apiPaginas = Math.max(1, Math.ceil((paginacao?.total || 0) / (Number(paginacao?.limite) || 50)));
    // Sem repetir: o mesmo produto em duas páginas da API (ou em dois blocos) entra uma vez só.
    for (const p of dados.map(apresentar)) {
      if (vitrine.ids.has(Number(p.id)) || !temEstoque(p) || oculto(p) || abaixoDoMinimo(p)) continue;
      vitrine.ids.add(Number(p.id)); vitrine.itens.push(p);
    }
    if (pagina >= vitrine.apiPaginas) {
      if (vitrine.bloco + 1 < blocos.length) { vitrine.bloco += 1; vitrine.apiPagina = 0; } else vitrine.fim = true;
    }
  }
  // Só reordena o que ainda não foi mostrado; as páginas já vistas ficam como estavam.
  const novos = vitrine.itens.splice(vitrine.fixos); ordenar(novos, posicao); vitrine.itens.push(...novos);
  const ini = (filtros.pagina - 1) * POR_PAGINA;
  const itens = vitrine.itens.slice(ini, ini + POR_PAGINA);
  vitrine.fixos = Math.max(vitrine.fixos, Math.min(vitrine.itens.length, ini + POR_PAGINA));
  const temMais = !vitrine.fim || vitrine.itens.length > ini + POR_PAGINA;
  return { itens, total: vitrine.itens.length, temMais, aindaLendo: !vitrine.fim, paginas: temMais ? filtros.pagina + 1 : filtros.pagina };
}

/* ---------- convite para cadastrar (10/12/2026) ----------
   Quem não entrou e fica 15 s com o portal aberto (contando só com a aba na frente) vê um convite pequeno:
   "Quero me cadastrar" abre o formulário; "Já sou cliente" abre o Entrar. Uma vez por visita; "Agora não" ou ✕
   esconde por 3 dias. Quem abriu o cadastro ou o Entrar antes não vê o convite nesta visita.
   Não aparece por cima de outra janela aberta, nem para quem já mandou cadastro em análise. */
const CONVITE_S = 15; const CONVITE_PAUSA = 3 * 86_400_000; const CHAVE_CONVITE = `g360:${String(import.meta.env.VITE_G360_LOJA || '').trim()}:convite-cadastro`;
function agendarConviteCadastro() {
  let visto = 0; let jaFoi = false;
  try { jaFoi = sessionStorage.getItem(CHAVE_CONVITE) === '1' || Date.now() - Number(localStorage.getItem(CHAVE_CONVITE) || 0) < CONVITE_PAUSA; } catch { /* sem armazenamento */ }
  if (jaFoi) return;
  const t = setInterval(() => {
    if (sessao.ativa || cadastroEmAnalise() || location.pathname.startsWith('/painel')) { clearInterval(t); return; }
    // Abriu o cadastro ou o Entrar por conta própria: nesta visita o convite não aparece mais.
    if ($('mCad')?.classList.contains('open') || $('mLogin')?.classList.contains('open')) {
      clearInterval(t); try { sessionStorage.setItem(CHAVE_CONVITE, '1'); } catch { /* sem armazenamento */ } return;
    }
    if (document.visibilityState !== 'visible') return;
    if (++visto < CONVITE_S) return;
    // Espera fechar qualquer janela ou o carrinho; não interrompe quem está digitando.
    if (document.querySelector('.mod.open') || document.body.classList.contains('drawer-open') || $('drawer')?.classList.contains('open')) return;
    const foco = document.activeElement; if (foco && /^(INPUT|TEXTAREA|SELECT)$/.test(foco.tagName) && foco.value) return;
    clearInterval(t); mostrarConvite();
  }, 1000);
}
function mostrarConvite() {
  try { sessionStorage.setItem(CHAVE_CONVITE, '1'); } catch { /* sem armazenamento */ }
  const m = $('mConvite'); if (!m) return;
  const depois = () => { try { localStorage.setItem(CHAVE_CONVITE, String(Date.now())); } catch { /* sem armazenamento */ } fecharModal('mConvite'); };
  $('cvCad').onclick = () => { fecharModal('mConvite'); abrirCadastro(ctxCadastro()); };
  $('cvEntrar').onclick = () => { fecharModal('mConvite'); abrirLogin(); };
  $('cvDepois').onclick = depois; $('cvX').onclick = depois;
  m.onclick = (e) => { if (e.target === m) depois(); };
  const tecla = (e) => { if (e.key === 'Escape' && m.classList.contains('open')) { depois(); document.removeEventListener('keydown', tecla); } };
  document.addEventListener('keydown', tecla);
  abrirModal('mConvite'); $('cvCad').focus();
}

/* ---------- faixas da página inicial (09/12/2026) ----------
   5 departamentos com 12 produtos cada (rolagem para o lado) e "Ver tudo" para o departamento.
   Limpeza sempre primeiro; os outros 4 mudam a cada dia. Só produto com estoque (visitante: os da lista do portal).
   Os produtos vêm da lista variada do dia (mais vendidos primeiro, tipos misturados). */
const PRAT_DEPS = 5; const PRAT_ITENS = 12; const PRAT_MS = 180_000;
const ICONE_DEP = { Limpeza: '🧽', 'Coleta de Resíduos': '🗑️', Descartáveis: '🥤', Embalagens: '📦', 'Copa & Alimentos': '☕', Higiene: '🧴', 'Utensílios & EPI': '🧤', Papelaria: '📎' };
let prateleiras = null; // { chave, t, pr }
function departamentosDoDia() {
  const cats = categoriasPortal().filter((c) => c !== 'Outros');
  const resto = cats.filter((c) => c !== 'Limpeza');
  const dia = Number(new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }).replaceAll('-', ''));
  const k = resto.length ? dia % resto.length : 0;
  return [...(cats.includes('Limpeza') ? ['Limpeza'] : []), ...resto.slice(k), ...resto.slice(0, k)].slice(0, PRAT_DEPS);
}
const naInicial = () => !modoOfertas && !filtros.q && !filtros.grupo && !filtros.marca && filtros.pagina === 1 && $('ord').value === 'nome';
function carregarPrateleiras() {
  const publico = !sessao.ativa; const deps = departamentosDoDia();
  const chave = `${publico ? 'pub' : sessao.token}|${deps.join(',')}`;
  if (prateleiras?.chave === chave && Date.now() - prateleiras.t < PRAT_MS) return prateleiras.pr;
  const pr = (async () => {
    const ativos = await codigosAtivosPublicos(); const set = ativos ? new Set(ativos) : null;
    return Promise.all(deps.map(async (dep) => {
      try {
        const cods = (codigosDaInicial(dep) || []).filter((c) => !set || set.has(c)).slice(0, publico ? 24 : 36);
        if (!cods.length) return { dep, itens: [] };
        const { dados } = publico ? await listarVitrine({ codigos: cods, limite: 50 }) : await buscarProdutos(sessao.token, { codigos: cods, limite: 50 });
        const pos = new Map(cods.map((c, i) => [String(c), i]));
        const itens = (dados || []).map(apresentar).filter((p) => !oculto(p) && (publico || (temEstoque(p) && !abaixoDoMinimo(p))))
          .sort((a, b) => (pos.get(String(a.codigo)) ?? 999) - (pos.get(String(b.codigo)) ?? 999)).slice(0, PRAT_ITENS);
        return { dep, itens };
      } catch { return { dep, itens: [] }; }
    }));
  })();
  pr.catch(() => { prateleiras = null; });
  prateleiras = { chave, t: Date.now(), pr };
  return pr;
}
/** Põe as faixas no começo da grade (depois que os produtos da lista já apareceram, para não atrasar a tela). */
async function mostrarPrateleiras(grid, meu) {
  if (!naInicial()) return;
  const lista = (await carregarPrateleiras()).filter((x) => x.itens.length >= 4);
  if (meu !== buscaN || !naInicial() || !lista.length || grid.querySelector('.prat')) return;
  const publico = !sessao.ativa; const ids = idsCarregados();
  if (!publico) for (const x of lista) for (const p of x.itens) if (!produtosDaTela.has(Number(p.id))) produtosDaTela.set(Number(p.id), p);
  const cartao = (p) => (publico ? htmlCartaoPublico(p) : htmlCartao(p, { naLista: ids ? ids.has(Number(p.id)) : null }));
  grid.insertAdjacentHTML('afterbegin', lista.map((x) => `<section class="prat" aria-label="${esc(x.dep)}">
      <div class="prat-t"><h2><span class="prat-ic" aria-hidden="true">${ICONE_DEP[x.dep] || '🛒'}</span><span>${esc(x.dep)}<small>${x.itens.length} produtos<span class="prat-dica"> · arraste →</span></small></span></h2><button type="button" class="prat-ver" data-prat-dep="${esc(x.dep)}" aria-label="Ver tudo de ${esc(x.dep)}">Ver tudo ›</button></div>
      <div class="prat-c"><div class="prat-l">${x.itens.map(cartao).join('')}</div><div class="prat-seta" aria-hidden="true"><span>›</span></div></div>
    </section>`).join('') + '<h2 class="prat-mais">Todos os produtos</h2>');
  if (publico) ligarTrocaFotos(grid); else ligarFotos(grid);
  // Seta no canto direito enquanto houver mais produtos para o lado; some no fim da faixa.
  grid.querySelectorAll('.prat-c').forEach((c) => {
    const l = c.querySelector('.prat-l');
    const ver = () => c.classList.toggle('fim', l.scrollLeft + l.clientWidth >= l.scrollWidth - 8);
    l.addEventListener('scroll', ver, { passive: true }); ver();
  });
}
function abrirDepartamentoDaFaixa(e) {
  const b = e.target.closest('[data-prat-dep]'); if (!b) return;
  filtros.grupo = b.dataset.pratDep; filtros.secao = ''; filtros.q = ''; filtros.pagina = 1;
  const q = $('q'); if (q) q.value = '';
  marcarEndereco(); desenharChips(); desenharCatalogo();
  document.querySelector('.bar')?.scrollIntoView({ behavior: 'smooth' });
}

/* A lista do que aparece no portal (visitante e filtros do painel) é gravada pelo painel,
   no botão "Atualizar produtos do portal". O navegador do cliente só lê a página que está vendo. */

/* Busca rápida: todas as consultas da busca saem juntas (em paralelo), e produto já consultado há pouco
   não é pedido de novo. Os preços e o estoque desta lista servem para mostrar; quem decide é a revisão. */
const RECENTE_MS = 90_000;
const produtosRecentes = new Map(); // codigo → { p, t } (resposta da API, já apresentada)
const buscasRecentes = new Map();   // chave da busca → { itens, semEstoque, t }
// A chave leva o token: preço é do comprador logado, nunca passa para outro.
function guardarRecente(p) { produtosRecentes.set(`${sessao.token}|${p.codigo}`, { p, t: Date.now() }); }
function recente(codigo) { const r = produtosRecentes.get(`${sessao.token}|${codigo}`); return r && Date.now() - r.t < RECENTE_MS ? r.p : null; }
export function esquecerBuscasRecentes() { produtosRecentes.clear(); buscasRecentes.clear(); paginasPedidas.clear(); vitrines.clear(); }

/** Uma rodada da busca (nomes do portal + API) numa categoria ('' = catálogo inteiro). */
async function buscarItens(q, grupo) {
  const marca = filtros.marca ? Number(filtros.marca) : undefined;
  const locais = buscarLocal(q, { categoria: grupo, max: 150 });
  const pontos = new Map(locais.map((l) => [l.codigo, l.pontos]));
  // Faixa de relevância: o que bate bem com a busca vem antes do que só bate de leve (ex.: só o começo de uma palavra).
  const maxPontos = Math.max(1, ...locais.map((l) => l.pontos));
  const faixa = (p) => { const v = pontos.get(String(p.codigo)) || 0; return v >= maxPontos * 0.8 ? 2 : v >= maxPontos * 0.5 ? 1 : 0; };
  const achados = new Map();
  // 1) Os mais relevantes pelo nome do portal: o que já foi consultado há pouco não vai de novo à API.
  const faltam = [];
  for (const l of locais) { const r = !marca && recente(l.codigo); if (r) achados.set(Number(r.id), r); else faltam.push(l.codigo); }
  const blocos = [];
  for (let i = 0; i < faltam.length; i += 50) blocos.push(faltam.slice(i, i + 50));
  // 2) A busca do G360 (pega código de barras, aplicação e o que ainda não tem nome no portal).
  //    Termos alternativos: a busca digitada e as variações pelos sinônimos (basta um bater).
  const vs = variacoes(q);
  // O que o G360 acha só entra se bater no nome. Exceções: busca com número (código, código de barras) e busca
  // que não achou nada pelos nomes do portal (aí vale a aplicação do G360). Antes, uma palavra só aceitava tudo
  // e a busca do G360 achava pedaço de palavra ("cha" em "Chave").
  const umaPalavra = q.trim().split(/\s+/).length === 1 && (/\d/.test(q) || !locais.length);
  const pedidos = [
    ...blocos.map((b) => buscarProdutos(sessao.token, { codigos: b, marca, limite: 50 })),
    listarProdutos(sessao.token, termosG360(q, vs) ? { termos: termosG360(q, vs), marca, limite: 50 } : { q: q, marca, limite: 50 }),
  ];
  const res = await Promise.allSettled(pedidos);
  res.slice(0, blocos.length).forEach((r) => { if (r.status === 'fulfilled') r.value.dados.forEach((p) => { const a = apresentar(p); guardarRecente(a); achados.set(Number(p.id), a); }); });
  const api = res[res.length - 1];
  if (api.status === 'fulfilled') {
    // A busca do G360 acha palavra solta em qualquer lugar ("5" e "litros" no Removedor 5L): só entra o que tem
    // todas as palavras da busca no nome (ou numa das variações pelos sinônimos).
    api.value.dados.map(apresentar).filter((p) => (!grupo || p.categoria === grupo) && (pontos.has(String(p.codigo)) || umaPalavra || vs.some((v) => nomeBate(v, `${p.nome} ${p.nome_g360 || ''} ${p.codigo}`))))
      .forEach((p) => { guardarRecente(p); if (!achados.has(Number(p.id))) { achados.set(Number(p.id), p); if (!pontos.has(String(p.codigo))) pontos.set(String(p.codigo), maxPontos * 0.6); } });
  }
  const falha = res.find((r) => r.status === 'rejected');
  if (falha && (!achados.size || falha.reason?.status === 401)) throw falha.reason;
  // Ordem: com estoque primeiro; depois o que mais bate com a busca; na mesma faixa, por tipo (seção → medida → nome:
  // os detergentes de 500ml juntos, depois os de 5L).
  const naSecao = filtros.secao && grupo ? new Set(codigosDoFiltro(filtros) || []) : null;
  const todos = [...achados.values()].filter((p) => !oculto(p) && !abaixoDoMinimo(p) && (!soEstoque() || temEstoque(p)) && (!naSecao || naSecao.has(String(p.codigo)))).sort((a, b) => (temEstoque(b) - temEstoque(a)) || (faixa(b) - faixa(a))
    || compararPorTipo(a, b) || (pesoCurva(a) - pesoCurva(b)) || ((pontos.get(String(b.codigo)) || 0) - (pontos.get(String(a.codigo)) || 0)) || a.nome.localeCompare(b.nome, 'pt'));
  return { todos, falha };
}

/** A busca não achou nada no departamento aberto, mas achou no catálogo: a tela vai para o departamento dos
 *  resultados (ou para o catálogo inteiro, se são de vários), em vez de ficar com o título e as seções do antigo. */
function irParaDepartamentoDaBusca(dep) {
  filtros.grupo = dep || ''; filtros.secao = '';
  const destino = enderecoDoFiltro(filtros) || '/';
  if ((location.pathname.replace(/\/+$/, '') || '/') !== destino) history.replaceState(history.state, '', destino + location.search + location.hash);
  tituloDaPagina(); desenharChips();
}

/** Busca: nomes do portal (tolerante) + busca da API (código, EAN, aplicação); com estoque primeiro. */
async function resultadoBusca() {
  let chave = `${sessao.token}|${filtros.q}|${filtros.grupo}|${filtros.secao}|${filtros.marca}`;
  if (!busca || busca.chave !== chave) {
    const guardada = buscasRecentes.get(chave);
    if (guardada && Date.now() - guardada.t < RECENTE_MS) busca = { chave, itens: [...guardada.itens], semEstoque: guardada.semEstoque, aviso: guardada.aviso, ordem: '' };
  }
  if (!busca || busca.chave !== chave) {
    // 1) Na categoria escolhida. 2) Nada lá: no catálogo inteiro. 3) Ainda nada: corrige a palavra ("liva" → "luva").
    let r = await buscarItens(filtros.q, filtros.grupo);
    let aviso = null;
    // As rodadas extras não derrubam a tela: se falharem (fora a sessão encerrada), fica o "nada encontrado".
    const tentar = async (q, g) => { try { return await buscarItens(q, g); } catch (e) { if (e?.status === 401) throw e; return { todos: [], falha: e }; } };
    const ondeEstava = caminhoDoFiltro(filtros).slice(-1)[0] || filtros.grupo;
    if (!r.todos.length && filtros.grupo) { const t = await tentar(filtros.q, ''); if (t.todos.length) { r = t; aviso = { grupo: ondeEstava }; } }
    if (!r.todos.length) {
      const certo = corrigirBusca(filtros.q);
      if (certo) {
        let t = await tentar(certo, filtros.grupo); let g = null;
        if (!t.todos.length && filtros.grupo) { t = await tentar(certo, ''); g = ondeEstava; }
        if (t.todos.length) { r = t; aviso = { corrigida: certo, grupo: g }; }
      }
    }
    let todos = r.todos;
    // Nada no departamento aberto, mas achou no catálogo: a tela muda para o departamento dos resultados
    // (todos de um só, como os copos em Descartáveis) ou para o catálogo inteiro, em vez de ficar com o título errado.
    if (aviso?.grupo) {
      aviso.para = departamentoPrincipal(todos);
      if (aviso.para) { const fora = todos.filter((p) => p.categoria !== aviso.para).length; todos = todos.filter((p) => p.categoria === aviso.para); aviso.fora = fora; }
      irParaDepartamentoDaBusca(aviso.para);
      chave = `${sessao.token}|${filtros.q}|${filtros.grupo}|${filtros.secao}|${filtros.marca}`;
    }
    busca = { chave, itens: todos, semEstoque: todos.filter((p) => !temEstoque(p)).length, ordem: '', aviso };
    if (!r.falha) {
      buscasRecentes.set(chave, { itens: [...todos], semEstoque: busca.semEstoque, aviso, t: Date.now() });
      if (buscasRecentes.size > 30) buscasRecentes.delete(buscasRecentes.keys().next().value);
    }
    registrarBusca(filtros.q, todos.length);
  }
  if (busca.ordem !== $('ord').value) { busca.ordem = $('ord').value; if (busca.ordem !== 'nome') ordenar(busca.itens); }
  const ini = (filtros.pagina - 1) * POR_PAGINA;
  return { itens: busca.itens.slice(ini, ini + POR_PAGINA), total: busca.itens.length, semEstoque: busca.semEstoque, aviso: busca.aviso, temMais: false, paginas: Math.max(1, Math.ceil(busca.itens.length / POR_PAGINA)) };
}

function conviteEntrar(grid, extra = '') {
  grid.innerHTML = `<div class="empty g360-convite">${extra}<b>Entre para ver o catálogo e os seus preços.</b>
    <p>O portal é exclusivo para empresas clientes da Souza Ribeiro.</p>
    <div class="act" style="justify-content:center"><button type="button" class="btn pri" id="gEntrar">Entrar</button><button type="button" class="btn out" id="gCadastro">Quero ser cliente</button></div></div>`;
  $('gCadastro').onclick = () => abrirCadastro(ctxCadastro());
  $('gEntrar').onclick = () => abrirLogin();
}

/** Visitante: catálogo aberto (vitrine) com "Entre para ver os preços". Vitrine fechada → convite para entrar. */
async function desenharCatalogoPublico(grid, pag) {
  const meu = ++buscaN;
  grid.innerHTML = '<div class="empty">Carregando produtos…</div>';
  try {
    // Visitante que veio pelo link de um executivo: os produtos que os clientes dele não veem já ficam de fora.
    await carregarExibicao();
    if (await carregarOcultosVisitante(() => { limparVisitante(); desenharCatalogo(); })) limparVisitante();
    const r = await resultadoPublico(filtros);
    if (meu !== buscaN || sessao.ativa) return;
    if (r.aviso?.grupo) irParaDepartamentoDaBusca(r.aviso.para);
    $('cnt').innerHTML = htmlAviso(r.aviso) + mostrando((filtros.pagina - 1) * POR_PAGINA + r.itens.length, r.total, r.aviso?.corrigida || filtros.q) + ' · entre para ver os preços';
    grid.innerHTML = r.itens.length ? r.itens.map(htmlCartaoPublico).join('')
      : `<div class="empty">${filtros.q ? `Nada encontrado para “${esc(filtros.q)}”. Tente outra palavra ou o código do produto.` : 'Nenhum produto nesta seleção.'}</div>`;
    ligarTrocaFotos(grid);
    if (r.itens.length) mostrarPrateleiras(grid, meu).catch(() => {});
    if (r.paginas > 1) {
      pag.innerHTML = `<button type="button" class="tool" id="gAnt" ${filtros.pagina <= 1 ? 'disabled' : ''}>‹ Anterior</button><span>Página <b>${filtros.pagina}</b> de ${r.paginas}</span><button type="button" class="tool" id="gProx" ${filtros.pagina >= r.paginas ? 'disabled' : ''}>Próxima ›</button>`;
      const mudar = (d) => { filtros.pagina += d; desenharCatalogo(); document.querySelector('.bar')?.scrollIntoView({ behavior: 'smooth' }); };
      $('gAnt').onclick = () => mudar(-1); $('gProx').onclick = () => mudar(1);
    }
  } catch {
    if (meu !== buscaN || sessao.ativa) return;
    // Vitrine fechada ou indisponível (às vezes aparece como erro de CORS): oferece o login.
    $('cnt').innerHTML = '';
    document.querySelector('.bar').style.display = 'none';
    conviteEntrar(grid);
  }
}

/** Carrinho guardado (F5 ou novo login): busca preço, selo e estoque do momento na API (filtro ids, de uma vez). */
let atualizandoCarrinho = null;
function atualizarCarrinhoGuardado() {
  if (!sessao.ativa || atualizandoCarrinho || !linhasSemPrecoAtual().length) return;
  const token = sessao.token;
  atualizandoCarrinho = (async () => {
    try {
      await carregarExibicao();
      const achados = await produtosPorIds(token, linhasSemPrecoAtual().map((l) => l.produto_id));
      if (sessao.token !== token) return;
      for (const l of linhasSemPrecoAtual()) {
        const p = achados.get(Number(l.produto_id));
        if (!p) { atualizarLinha(l.produto_id, l.unidade, { precoTexto: null }); continue; }
        const n = linhaCarrinho(apresentar(p), l.unidade || '', l.quantidade);
        atualizarLinha(l.produto_id, l.unidade, { nome: n.nome, codigo: n.codigo, unidadeNome: n.unidadeNome, precoTexto: n.precoTexto, seu_preco: n.seu_preco, disponivel: n.disponivel, fotos: n.fotos });
      }
    } catch { /* sem preço agora: a revisão do pedido confere tudo */ } finally { atualizandoCarrinho = null; }
  })();
}

/* ---------------- banners ---------------- */

// Banners só na vitrine principal: some durante uma busca ou com categoria escolhida.
function atualizarBanners() {
  const el = $('banners'); if (!el) return;
  if (ctx?.rota !== 'cat' || filtros.q || filtros.grupo) { el.hidden = true; pausarBanners(); return; }
  desenharBanners(el, abrirDestinoBanner);
}

function rolarParaGrade() {
  setTimeout(() => {
    const topo = (document.querySelector('header')?.getBoundingClientRect().height || 0) + 12;
    window.scrollTo({ top: Math.max(0, window.scrollY + $('grid').getBoundingClientRect().top - topo - 60), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, 80);
}

async function abrirDestinoBanner(b) {
  const v = String(b.destino_valor || '');
  if (b.destino_tipo === 'categoria' || b.destino_tipo === 'busca') {
    filtros.grupo = b.destino_tipo === 'categoria' ? v : '';
    filtros.q = b.destino_tipo === 'busca' ? v : ''; $('q').value = filtros.q;
    filtros.pagina = 1; desenharChips(); desenharCatalogo(); rolarParaGrade();
  } else if (b.destino_tipo === 'produto') {
    if (!sessao.ativa) { filtros.grupo = ''; filtros.q = v; $('q').value = v; filtros.pagina = 1; desenharChips(); desenharCatalogo(); rolarParaGrade(); return; }
    try {
      const { dados } = await buscarProdutos(sessao.token, { codigos: [v], limite: 1 });
      if (dados[0]) abrirDetalheLoja(apresentar(dados[0])); else toast('Este produto não está disponível no momento.');
    } catch (e) { toast(e.message); }
  } else if (b.destino_tipo === 'lista') exigirLogin(() => ctx.ir('/minha-lista'));
  else if (b.destino_tipo === 'cadastro') abrirCadastro(ctxCadastro());
}

/* ---------------- aba Ofertas (07/12/2026) ----------------
   A função promocoes-g360 diz quais produtos estão em promoção para este comprador; o preço vem do catálogo
   pelo filtro ids (todas as páginas). Só entra o produto que voltar com o bloco promocao (no produto ou na
   embalagem da promoção). O portal não calcula nem guarda preço de oferta. */
let modoOfertas = false;
/* Botão "Ofertas" ao lado de Departamentos: aparece com VITE_OFERTAS_LIGADA=1 (depois dos segredos da API das
   integrações). O endereço /ofertas funciona sempre, para a equipe testar antes de ligar. */
const OFERTAS_LIGADA = import.meta.env.VITE_OFERTAS_LIGADA === '1';
/** Escolheu departamento ou buscou estando em Ofertas: volta ao catálogo normal. */
function sairDeOfertas() {
  if (!modoOfertas) return;
  modoOfertas = false;
  document.body.classList.remove('ofertasmode');
  $('cats')?.querySelector('[data-ofe]')?.classList.remove('on');
  if ((location.pathname.replace(/\/+$/, '') || '/') === '/ofertas') history.replaceState(null, '', '/catalogo');
}
/** Produtos com o bloco promocao (no produto ou numa embalagem), sem os escondidos e sem kits. */
function emOferta(p) { return Number(p?.id) > 0 && !oculto(p) && (p.promocao || (p.unidades || []).some((u) => u.promocao)); }
function unidadeComOferta(p) { return p.promocao ? null : ((p.unidades || []).find((u) => u.promocao)?.id ?? null); }
function fimDaOferta(p) { return p.promocao?.fim || (p.unidades || []).find((u) => u.promocao)?.promocao?.fim || null; }

/* Reserva enquanto a função promocoes-g360 não responde:
   1. cópia desta aba (10 min, só ids, deste comprador);
   2. lista compartilhada do Supabase (só ids), se alguém varreu o catálogo nas últimas 6 horas. Mostra na hora
      e, se este comprador não varreu nas últimas 24 horas, varre por trás para achar ofertas só dele;
   3. varredura: percorre GET produtos do comprador em blocos de 50, 4 páginas por vez, fica com os que
      vierem com o bloco promocao e grava a lista compartilhada para os próximos.
   Em todos os casos, o que aparece é o que o catálogo deste comprador devolve com promoção, com o preço dele. */
const LOJA_OF = String(import.meta.env.VITE_G360_LOJA || '').trim();
const MAX_PAGINAS_OFERTAS = 80;
const VALIDADE_LISTA_OFERTAS = 6 * 3600_000; // lista compartilhada vale 6 horas; depois, a próxima abertura varre de novo
const INTERVALO_VARREDURA_PROPRIA = 24 * 3600_000; // cada comprador varre por trás no máximo 1 vez por dia
function codigoOf() { return Number(sessao.comprador?.codigo) || 0; }
function chaveOfertas() { return `g360:${LOJA_OF}:ofertas:${codigoOf()}`; }
function chaveVarrido() { return `g360:${LOJA_OF}:ofertas-varrido:${codigoOf()}`; } // só a hora, sem produto nem preço
function varridoHa() { try { return Date.now() - (Number(localStorage.getItem(chaveVarrido())) || 0); } catch { return 0; } }
function guardarNaAba(ids) { try { sessionStorage.setItem(chaveOfertas(), JSON.stringify({ t: Date.now(), ids })); } catch { /* sem espaço */ } }

/** Produtos em oferta + de onde veio a lista: 'aba', 'nuvem' ou 'varredura'. null = tela mudou. */
async function obterOfertas(meu, aoAchar) {
  try {
    const g = JSON.parse(sessionStorage.getItem(chaveOfertas()) || 'null');
    if (g && Date.now() - g.t < 600_000 && Array.isArray(g.ids)) {
      const achados = g.ids.length ? await produtosPorIds(sessao.token, g.ids) : new Map();
      return { lista: [...achados.values()].filter(emOferta), fonte: 'aba' };
    }
  } catch { /* sem cópia nesta aba */ }
  const nuvem = await lerOfertasGuardadas();
  if (meu !== buscaN) return null;
  if (nuvem && nuvem.varridoEm && Date.now() - nuvem.varridoEm < VALIDADE_LISTA_OFERTAS) {
    const achados = nuvem.ids.length ? await produtosPorIds(sessao.token, nuvem.ids) : new Map();
    const lista = [...achados.values()].filter(emOferta);
    guardarNaAba(lista.map((p) => Number(p.id)));
    return { lista, fonte: 'nuvem' };
  }
  const lista = await varrerCatalogo(meu, aoAchar);
  return lista === null ? null : { lista, fonte: 'varredura' };
}

/* Varre os produtos que aparecem no portal (lista de códigos com estoque, a mesma da vitrine), em blocos de
   500 códigos e páginas de 50, 4 consultas por vez. Sem essa lista, percorre o catálogo inteiro (até 80 páginas). */
async function varrerCatalogo(meu, aoAchar) {
  const achados = new Map();
  const guardar = (r) => { for (const p of r.dados || []) if (emOferta(p)) achados.set(Number(p.id), p); return r; };
  const codigos = await codigosAtivosPublicos().catch(() => null);
  if (meu !== buscaN) return null;
  let tarefas;
  if (codigos?.length) {
    tarefas = [];
    for (let i = 0; i < codigos.length; i += 500) {
      const bloco = codigos.slice(i, i + 500);
      for (let pg = 1; pg <= Math.ceil(bloco.length / 50); pg += 1) tarefas.push(() => buscarProdutos(sessao.token, { codigos: bloco, pagina: pg, limite: 50 }).then(guardar));
    }
  } else {
    const r1 = guardar(await listarProdutos(sessao.token, { pagina: 1, limite: 50, segundoPlano: true }));
    const paginas = Math.min(MAX_PAGINAS_OFERTAS, Math.max(1, Math.ceil((r1.paginacao?.total || 0) / 50)));
    tarefas = [];
    for (let n = 2; n <= paginas; n += 1) tarefas.push(() => listarProdutos(sessao.token, { pagina: n, limite: 50, segundoPlano: true }).then(guardar));
  }
  const total = Math.max(1, tarefas.length);
  aoAchar([...achados.values()], 0, total);
  for (let i = 0; i < tarefas.length; i += 4) {
    if (meu !== buscaN) return null;
    await Promise.all(tarefas.slice(i, i + 4).map((t) => t()));
    aoAchar([...achados.values()], Math.min(total, i + 4), total);
  }
  guardarNaAba([...achados.keys()]);
  try { localStorage.setItem(chaveVarrido(), String(Date.now())); } catch { /* */ }
  gravarOfertasGuardadas([...achados.keys()], true);
  return [...achados.values()];
}

async function desenharOfertas() {
  const grid = $('grid'); const pag = $('g360Pag');
  pag.innerHTML = '';
  const meu = ++buscaN;
  grid.classList.remove('buscando');
  $('cnt').innerHTML = '<span class="of-tit">Ofertas</span>';
  if (!sessao.ativa) {
    produtosDaTela = new Map();
    grid.innerHTML = '<div class="empty">As ofertas são do seu cadastro: cada cliente vê as dele.<br><button type="button" class="btn pri" id="ofEntrar" style="margin-top:14px">Entre para ver as ofertas</button></div>';
    $('ofEntrar').onclick = () => abrirLogin();
    return;
  }
  grid.innerHTML = '<div class="empty">Carregando ofertas…</div>';
  const unidadeDaOferta = new Map(); const termino = new Map();
  const pintar = (lista, procurando = '') => {
    if (meu !== buscaN) return;
    const dados = [...lista].sort((a, b) => String(termino.get(Number(a.id))?.data || '9').localeCompare(String(termino.get(Number(b.id))?.data || '9')));
    produtosDaTela = new Map(dados.map((p) => [Number(p.id), p]));
    $('cnt').innerHTML = `<span class="of-tit">Ofertas</span>${dados.length ? ` · ${dados.length} ${dados.length === 1 ? 'produto' : 'produtos'} com preço especial para você` : ''}${procurando ? ` · <span class="of-proc">${esc(procurando)}</span>` : ''}`;
    if (!dados.length && procurando) { grid.innerHTML = `<div class="empty">Procurando as suas ofertas no catálogo… ${esc(procurando)}</div>`; return; }
    const lista2 = idsCarregados();
    // Cartões já na tela continuam (quantidade digitada não se perde); só entram os novos.
    const naTela = new Set([...grid.querySelectorAll('.card')].map((c) => Number(c.dataset.id)));
    const mesmos = dados.length > 0 && dados.length === naTela.size && dados.every((p) => naTela.has(Number(p.id)));
    if (!mesmos) {
      grid.innerHTML = dados.length
        ? dados.map((p) => htmlCartao(p, { naLista: lista2 ? lista2.has(Number(p.id)) : null })).join('')
        : '<div class="empty">Nenhuma oferta para você no momento. Volte em breve: as ofertas mudam toda semana.<br><button type="button" class="tool" id="ofCat" style="margin-top:12px">Ver o catálogo</button></div>';
      $('ofCat')?.addEventListener('click', () => ctx.ir('/catalogo'));
      for (const p of dados) {
        const un = unidadeDaOferta.get(Number(p.id)); if (!un) continue;
        const card = grid.querySelector(`.card[data-id="${Number(p.id)}"]`); if (!card) continue;
        card.dataset.un = un;
        card.querySelectorAll('.unsel button').forEach((b) => b.classList.toggle('on', b.dataset.un === un));
        const pr = card.querySelector('.price'); if (pr) pr.innerHTML = htmlPreco(unidadeEscolhida(p, un), true, p);
      }
      ligarFotos(grid);
    }
  };
  await carregarExibicao().catch(() => {});
  // 1º caminho: a lista da Movimento (função promocoes-g360).
  try {
    const itens = await listarPromocoes(sessao.token);
    if (meu !== buscaN) return;
    const ids = [...new Set(itens.map((i) => i.produto))];
    const achados = ids.length ? await produtosPorIds(sessao.token, ids) : new Map();
    if (meu !== buscaN) return;
    const porId = new Map([...achados.values()].map((p) => [Number(p.id), p]));
    const dados = [];
    for (const id of ids) {
      const p = porId.get(id);
      if (!p || oculto(p)) continue;
      const seus = itens.filter((i) => i.produto === id);
      const naBase = seus.some((i) => i.unidade_id == null) && p.promocao;
      const naEmb = seus.find((i) => i.unidade_id != null && (p.unidades || []).some((u) => u.id === i.unidade_id && u.promocao));
      if (!naBase && !naEmb) continue;
      if (!naBase) unidadeDaOferta.set(id, naEmb.unidade_id);
      const fim = (naBase ? seus.find((i) => i.unidade_id == null) : naEmb)?.fim;
      if (fim?.data) termino.set(id, fim);
      dados.push(p);
    }
    pintar(dados);
    return;
  } catch { if (meu !== buscaN) return; /* segue para a varredura */ }
  // 2º caminho: lista desta aba, lista compartilhada ou varredura do catálogo do comprador.
  const marcar = (lista) => { for (const p of lista) { const un = unidadeComOferta(p); if (un) unidadeDaOferta.set(Number(p.id), un); const f = fimDaOferta(p); if (f?.data) termino.set(Number(p.id), f); } };
  try {
    const r = await obterOfertas(meu, (parcial, feitas, total) => { marcar(parcial); pintar(parcial, `procurando… ${Math.round((feitas / total) * 100)}%`); });
    if (r === null || meu !== buscaN) return;
    marcar(r.lista);
    if (r.fonte !== 'nuvem' || varridoHa() < INTERVALO_VARREDURA_PROPRIA) { pintar(r.lista); return; }
    // Lista compartilhada na tela já; por trás, procura ofertas que sejam só deste comprador (1 vez por dia).
    pintar(r.lista, 'conferindo ofertas só suas…');
    const minhas = await varrerCatalogo(meu, () => {}).catch(() => null);
    if (meu !== buscaN) return;
    const juntas = new Map(r.lista.map((p) => [Number(p.id), p]));
    for (const p of minhas || []) juntas.set(Number(p.id), p);
    marcar([...juntas.values()]); pintar([...juntas.values()]);
  } catch (e) {
    if (meu !== buscaN) return;
    produtosDaTela = new Map();
    grid.innerHTML = '<div class="empty g360-erro"></div>';
    mostrarMensagemErro(grid.firstElementChild, e, { aoTentarDeNovo: desenharOfertas });
  }
}

export async function desenharCatalogo() {
  if (modoOfertas && filtros.q) sairDeOfertas();
  if (modoOfertas) { await desenharOfertas(); return; }
  gravarBuscaNoEndereco();
  atualizarBanners();
  atualizarCarrinhoGuardado();
  sincronizarCarrinho();
  const grid = $('grid'); const pag = $('g360Pag');
  pag.innerHTML = '';
  document.querySelector('.bar').style.display = '';
  if (!sessao.ativa) { await desenharCatalogoPublico(grid, pag); return; }
  const meu = ++buscaN;
  // Durante a busca, os cartões anteriores ficam na tela (esmaecidos) até chegar o resultado novo.
  if (filtros.q && filtros.pagina === 1 && grid.querySelector('.card')) grid.classList.add('buscando');
  else grid.innerHTML = '<div class="empty">Carregando produtos…</div>';
  // Minha Lista em paralelo com os produtos (antes, um esperava o outro).
  const idsP = idsCarregados() === null ? carregarIds().catch(() => null) : null;
  try {
    await carregarExibicao();
    // Cliente de executivo com produtos escondidos: a lista vem antes dos produtos (no máximo 2,5 s).
    adiantarVitrine();
    const esquecer = () => { vitrine = null; busca = null; esquecerBuscasRecentes(); };
    const ocultosP = carregarOcultosComprador(() => { esquecer(); desenharCatalogo(); });
    let r;
    if (filtros.q) {
      // Busca: a API é consultada junto com a lista de escondidos (antes, esperava o vínculo do Supabase primeiro).
      // Se a lista esconder algo, tira esses produtos do resultado já calculado, sem consultar a API de novo.
      const [mudou, rr] = await Promise.all([ocultosP, resultadoBusca()]);
      r = rr;
      if (mudou && busca) {
        busca.itens = busca.itens.filter((p) => !oculto(p)); busca.semEstoque = busca.itens.filter((p) => !temEstoque(p)).length;
        buscasRecentes.clear(); vitrine = null;
        r = await resultadoBusca();
      }
    } else {
      if (await ocultosP) esquecer();
      r = await resultadoVitrine();
    }
    if (idsP) { await idsP; desenharTopo(); }
    if (meu !== buscaN) return;
    grid.classList.remove('buscando');
    const dados = r.itens;
    if (!filtros.q && !filtros.grupo && !filtros.marca && classificacoes && classificacoes.total === null) { classificacoes.total = ''; }
    const vistos = (filtros.pagina - 1) * POR_PAGINA + dados.length;
    $('cnt').innerHTML = filtros.q
      ? htmlAviso(r.aviso) + mostrando(vistos, r.total, r.aviso?.corrigida || filtros.q) + (r.semEstoque ? ` · ${r.semEstoque} sem estoque no fim da lista` : '')
      : (dados.length ? mostrando(vistos, await totalNoPortal()) : '');
    produtosDaTela = new Map(dados.map((p) => [Number(p.id), p]));
    avisarProdutosNaTela?.();
    const lista = idsCarregados();
    grid.innerHTML = dados.length ? dados.map((p) => htmlCartao(p, { naLista: lista ? lista.has(Number(p.id)) : null })).join('')
      : `<div class="empty">${filtros.q ? `Nada encontrado para “${esc(filtros.q)}”. Tente outra palavra, o código do produto ou menos palavras.` : 'Nenhum produto com estoque nesta seleção.'}${filtros.q || filtros.grupo || filtros.marca ? '<br><button type="button" class="tool" id="gLimpar" style="margin-top:12px">Limpar busca e filtros</button>' : ''}</div>`;
    $('gLimpar')?.addEventListener('click', () => { limparLoja(); desenharChips(); $('marca').value = ''; desenharCatalogo(); });
    ligarFotos(grid);
    if (dados.length) mostrarPrateleiras(grid, meu).catch(() => {});
    const paginas = r.paginas;
    if (paginas > 1 || r.temMais) {
      pag.innerHTML = `<button type="button" class="tool" id="gAnt" ${filtros.pagina <= 1 ? 'disabled' : ''}>‹ Anterior</button>
        <span>Página <b>${filtros.pagina}</b>${r.temMais ? '' : ` de ${paginas}`}</span>
        <button type="button" class="tool" id="gProx" ${filtros.pagina >= paginas && !r.temMais ? 'disabled' : ''}>Próxima ›</button>`;
      const mudar = (d) => { filtros.pagina += d; desenharCatalogo(); document.querySelector('.bar')?.scrollIntoView({ behavior: 'smooth' }); };
      $('gAnt').onclick = () => mudar(-1); $('gProx').onclick = () => mudar(1);
    }
  } catch (e) {
    if (meu !== buscaN) return;
    grid.classList.remove('buscando');
    grid.innerHTML = '<div class="empty g360-erro"></div>';
    mostrarMensagemErro(grid.firstElementChild, e, { aoTentarDeNovo: desenharCatalogo });
  }
}

/** Janela de detalhes com Minha Lista, clip do produto e "Negociar preço". */
function abrirDetalheLoja(p, aoMudarLista) {
  const lista = idsCarregados();
  const clip = clipDoProduto(p);
  abrirDetalhe(p, {
    naLista: lista ? lista.has(Number(p.id)) : null,
    aoFavoritar: async (prod, estava) => {
      if (estava) await removerDaLista(prod.id); else await incluirNaLista(prod.id);
      aoMudarLista?.(!estava);
      toast(estava ? 'Removido dos Produtos recorrentes' : 'Adicionado aos Produtos recorrentes 🔁');
      return !estava;
    },
    aoClip: clip ? () => ctx.ir('/clips', { clip: clip.id }) : null,
    videoUrl: clip ? urlClip(clip.caminho) : null,
    aoNegociar: null, // negociação só no fechamento do pedido (02/12/2026)
  });
}

function opcoesClips() {
  return {
    exigirLogin,
    abrirDetalhe: (p) => abrirDetalheLoja(p),
    naLista: (p) => { const l = idsCarregados(); return l ? l.has(Number(p.id)) : null; },
    alternarLista: async (p) => { const l = idsCarregados(); const estava = l?.has(Number(p.id)); if (estava) await removerDaLista(p.id); else await incluirNaLista(p.id); toast(estava ? 'Removido dos Produtos recorrentes' : 'Adicionado aos Produtos recorrentes 🔁'); return !estava; },
  };
}

async function cliqueCartao(e) {
  const card = e.target.closest('.card'); if (!card) return;
  if (card.classList.contains('publico')) { abrirLogin(); return; }
  const p = produtosDaTela.get(Number(card.dataset.id)); if (!p) return;
  const un = e.target.closest('.unsel [data-un]');
  if (un) {
    card.dataset.un = un.dataset.un;
    card.querySelectorAll('.unsel button').forEach((b) => b.classList.toggle('on', b === un));
    card.querySelector('.price').innerHTML = htmlPreco(unidadeEscolhida(p, un.dataset.un), true, p);
    return;
  }
  const d = e.target.closest('[data-d]');
  if (d) {
    const i = card.querySelector('.qty input');
    const r = somar(p, card.dataset.un, normalizarQuantidade(i.value) || '1', normalizarQuantidade(passoQuantidade(i.value, Number(d.dataset.d))) || '1');
    i.value = String(r.valor).replace('.', ','); if (r.msg) toast(r.msg);
    return;
  }
  if (e.target.closest('.add')) {
    const campo = card.querySelector('.qty input');
    const q = normalizarQuantidade(campo.value);
    if (!q) { toast('Quantidade inválida: use um número maior que zero, com até 4 casas depois da vírgula.'); campo.focus(); return; }
    const semSaldo = conferir(p, card.dataset.un, q); if (semSaldo) { toast(semSaldo); campo.focus(); return; }
    const r = adicionar(linhaCarrinho(p, card.dataset.un, q));
    if (r === 'analise') { toast(MSG_ANALISE); return; }
    if (r === 'limite') { toast('O carrinho aceita até 100 linhas. Envie este pedido ou remova itens.'); return; }
      if (r === 'oferta') { toast(avisoOferta()); return; }
    campo.value = '1';
    toast(`${r === 'somado' ? 'Quantidade somada' : 'Adicionado'} · ${p.nome.slice(0, 40)}${p.nome.length > 40 ? '…' : ''}`);
    return;
  }
  // Foto ou nome: abre o detalhe do produto.
  if (!e.target.closest('.fav') && (e.target.closest('.img') || e.target.closest('.name'))) {
    abrirDetalheLoja(p, (agora) => {
      const f = card.querySelector('.fav');
      if (f) { f.classList.toggle('on', agora); f.setAttribute('aria-pressed', String(agora)); f.textContent = agora ? '✓ Recorrente' : '+ Recorrente'; }
    });
    return;
  }
  const fav = e.target.closest('.fav');
  if (fav) {
    const estava = fav.classList.contains('on');
    fav.disabled = true;
    try {
      if (estava) await removerDaLista(p.id); else await incluirNaLista(p.id);
      fav.classList.toggle('on', !estava); fav.setAttribute('aria-pressed', String(!estava));
      fav.textContent = estava ? '+ Recorrente' : '✓ Recorrente';
      toast(estava ? 'Removido dos Produtos recorrentes' : 'Adicionado aos Produtos recorrentes 🔁');
    } catch (err) { toast(err.message); } finally { fav.disabled = false; }
  }
}

/* ---------------- carrinho lateral ---------------- */

export function abrirCarrinho() {
  sincronizarCarrinho();
  desenharCarrinho();
  $('drawer').classList.add('open'); $('shade').classList.add('open');
}
export function fecharCarrinho() { $('drawer').classList.remove('open'); $('shade').classList.remove('open'); liberarFotosDaTela(); }

function desenharCarrinho() {
  const it = linhasCarrinho();
  if (it.some((l) => l.semPrecoAtual)) atualizarCarrinhoGuardado(); // ainda sem o preço do momento (F5 antes do login confirmar)
  $('dBody').innerHTML = it.length ? it.map((l) => `<div class="ci" data-k="${esc(`${l.produto_id}|${l.unidade ?? ''}`)}">
      ${htmlFoto({ id: l.produto_id, nome: l.nome, fotos: (l.fotos || []).slice(0, 1) }, 'g360-mini')}
      <div class="n">${esc(l.nome)}<small>${l.precoTexto ? `${esc(dinheiro(l.precoTexto))}${l.unidade ? ` / ${esc(String(l.unidadeNome).toLowerCase())}` : ''}` : (l.unidade ? esc(l.unidadeNome) : '')}${l.seu_preco ? ' <span class="tagcg">Seu preço</span>' : ''}</small>
        <div class="qty" style="margin-top:6px;width:max-content"><button type="button" data-d="-1" aria-label="Diminuir">−</button><input type="text" inputmode="decimal" value="${esc(String(l.quantidade).replace('.', ','))}" maxlength="13" aria-label="Quantidade"><button type="button" data-d="1" aria-label="Aumentar">+</button></div></div>
      <div class="r">${l.precoTexto ? esc(dinheiro(estimar([l]).total)) : (l.semPrecoAtual ? '<small class="hint">atualizando…</small>' : '—')}<br><button type="button" class="x">Remover</button></div></div>`).join('')
    : '<div class="empty2">Seu carrinho está vazio.</div>';
  // Limite por cliente da oferta: avisa na linha (o fechamento não deixa enviar acima do limite).
  for (const x of excessosOferta(it)) {
    $('dBody').querySelectorAll(`.ci[data-k^="${x.produto_id}|"] .n`).forEach((n) => n.insertAdjacentHTML('beforeend', `<p class="rv-aviso bad lim-oferta" style="margin:6px 0 0">${esc(x.mensagem)}</p>`));
  }
  const est = estimar(it);
  $('dTot').textContent = dinheiro(est.total);
  const rot = document.querySelector('.df .t span'); if (rot) rot.textContent = 'Total estimado';
  if (!$('dEst')) document.querySelector('.df .t').insertAdjacentHTML('afterend', '<p class="hint" id="dEst" style="margin:-8px 0 12px">Os valores que valem aparecem na revisão do pedido.</p>');
  // Pedido mínimo da loja (GET loja). Quem decide se pode enviar é a revisão (pendência PEDIDO_MINIMO_LOJA).
  const minimo = ctx?.loja?.pedido_minimo;
  if (!$('dMin')) $('dEst').insertAdjacentHTML('afterend', '<p class="hint" id="dMin" style="margin:-6px 0 12px"></p>');
  $('dMin').innerHTML = minimo ? `Pedido mínimo: <b>${esc(dinheiro(minimo))}</b> em produtos (sem frete).` : '';
  $('dGo').disabled = !it.length;
  $('dGo').textContent = 'Ir para o pagamento';
  ligarFotos($('dBody'));
}

/** No carrinho: com a loja bloqueando venda sem estoque, a linha não passa do disponível guardado ao adicionar. */
function limiteLinha(pid, uni, q) {
  const oferta = conferirOferta(linhasCarrinho(), pid, uni || null, q); if (oferta) return oferta.mensagem;
  if (sessao.loja?.bloqueia_sem_estoque !== true) return null;
  const l = linhasCarrinho().find((x) => Number(x.produto_id) === pid && String(x.unidade ?? '') === String(uni || ''));
  if (!l || l.disponivel === null || l.disponivel === undefined) return null;
  return Number(q) > Number(l.disponivel) ? 'Quantidade acima do estoque disponível.' : null;
}

function cliqueCarrinho(e) {
  const r = e.target.closest('.ci'); if (!r) return;
  const [pid, uni] = r.dataset.k.split('|');
  if (e.target.classList.contains('x')) { remover(Number(pid), uni || null); return; }
  const d = e.target.closest('[data-d]');
  if (d) {
    const i = r.querySelector('.qty input');
    const novo = passoQuantidade(i.value, Number(d.dataset.d));
    if (Number(d.dataset.d) < 0 && i.value.replace(',', '.') === '1') { remover(Number(pid), uni || null); return; }
    const q = normalizarQuantidade(novo); if (!q) return;
    const msg = limiteLinha(Number(pid), uni, q); if (msg) { toast(msg); return; }
    alterarQuantidade(Number(pid), uni || null, q);
  }
}
function mudancaCarrinho(e) {
  const r = e.target.closest('.ci'); if (!r) return;
  const [pid, uni] = r.dataset.k.split('|');
  const q = normalizarQuantidade(e.target.value);
  if (!q) { toast('Quantidade inválida: use um número maior que zero.'); desenharCarrinho(); return; }
  const msg = limiteLinha(Number(pid), uni, q); if (msg) { toast(msg); desenharCarrinho(); return; }
  alterarQuantidade(Number(pid), uni || null, q);
}

/* ---------------- login (modal original) ---------------- */

let depoisDoLogin = null;

/* CPF/CNPJ lembrado: só no app instalado (o celular é do próprio cliente), nunca no navegador comum,
   que pode ser um computador compartilhado. A senha NUNCA é guardada pelo portal: quem guarda e
   preenche com o Face ID é o gerenciador de senhas do aparelho. "Usar outro CPF/CNPJ" apaga. */
const CHAVE_DOC = `g360:${String(import.meta.env.VITE_G360_LOJA || '').trim()}:comprador:documento`;
const ehAppInstalado = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
function docLembrado() { try { return ehAppInstalado() ? localStorage.getItem(CHAVE_DOC) || '' : ''; } catch { return ''; } }
function lembrarDoc(d) { try { if (d && ehAppInstalado()) localStorage.setItem(CHAVE_DOC, d); else localStorage.removeItem(CHAVE_DOC); } catch { /* sem armazenamento */ } }

function ligarLogin() {
  $('lgCad').textContent = 'Quero ser cliente';
  $('lgCad').onclick = () => { fecharModal('mLogin'); abrirCadastro(ctxCadastro()); };
  // Atalho bem visível para quem ainda não é cliente (muitos não percebem a aba lá em cima).
  if (!$('lgNovo')) $('lgForm').insertAdjacentHTML('afterend', '<button type="button" class="btn lg-novo" id="lgNovo">Ainda não é cliente? <b>Cadastre-se agora →</b></button>');
  $('lgNovo').onclick = () => { fecharModal('mLogin'); abrirCadastro(ctxCadastro()); };
  // Sem "Primeiro acesso" (23/11): quem ainda não é cliente usa "Quero ser cliente"; a equipe confere o e-mail no G360
  // e manda o link pelo painel. O "Esqueci minha senha" continua para quem já tem senha.
  $('lgEsqL').textContent = 'Esqueci minha senha';
  if (!$('lgSemSenha')) $('lgEsqL').insertAdjacentHTML('afterend', ' · <a id="lgSemSenha" href="#" role="button">Ainda não tenho senha</a>');
  $('lgSemSenha').onclick = (e) => { e.preventDefault(); fecharModal('mLogin'); abrirCadastro(ctxCadastro(), { jaCliente: true }); };
  $('lgEsqL').onclick = () => { fecharModal('mLogin'); ctx.ir('/esqueci-senha'); };
  $('lgAdm').textContent = 'Acesso da equipe Souza Ribeiro';
  $('lgAdm').onclick = () => { fecharModal('mLogin'); ctx.ir('/painel'); };
  $('lgVolta').hidden = true; $('lgEsq').hidden = true; $('lgAdmT').hidden = true;
  $('lgL').textContent = 'CPF ou CNPJ';
  const doc = $('lgC');
  doc.placeholder = 'Digite com ou sem pontuação'; doc.inputMode = 'text'; doc.maxLength = 32; doc.autocapitalize = 'characters';
  $('lgS').maxLength = 64;
  if (!$('lgOutro')) $('lgL').insertAdjacentHTML('afterend', '<button type="button" class="lg-outro" id="lgOutro" hidden>Usar outro CPF/CNPJ</button>');
  $('lgOutro').onclick = () => { lembrarDoc(''); doc.value = ''; $('lgOutro').hidden = true; doc.focus(); };
  if (!$('lgRes')) $('lgE').insertAdjacentHTML('afterend', '<div id="lgRes" aria-live="polite"></div><p class="hint" id="lgSessao"></p>');
  if (!$('lgContW')) $('lgE').insertAdjacentHTML('beforebegin', `<div class="lg-cont" id="lgContW" hidden>
    <label for="lgCont"><input type="checkbox" id="lgCont"><span>Continuar conectado</span></label>
    <small>Desmarque em computador compartilhado.</small></div>`);
  $('lgX').onclick = () => { fecharModal('mLogin'); depoisDoLogin = null; };
  // Formulário de verdade: o navegador oferece salvar o CNPJ e a senha e preenche no próximo login.
  // O Enter na senha envia o formulário (clique no botão Entrar); a página não recarrega.
  $('lgForm').onsubmit = (e) => e.preventDefault();
  $('lgC').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('lgS').focus(); } };
  $('lgS').onkeydown = null;
  $('lgOk').onclick = async () => {
    const usuario = doc.value.trim(); const senha = $('lgS').value;
    $('lgE').textContent = ''; $('lgRes').innerHTML = '';
    if (!usuario) { $('lgE').textContent = 'Digite o CPF ou CNPJ.'; doc.focus(); return; }
    if (!senha) { $('lgE').textContent = 'Digite a senha.'; $('lgS').focus(); return; }
    $('lgOk').disabled = true; $('lgOk').textContent = 'Entrando…';
    try {
      const continuar = !$('lgContW').hidden && $('lgCont').checked;
      await entrar(usuario, senha, continuar);
      lembrarDoc(usuario);
      // Para o iPhone/Safari (e o Chrome) oferecerem "Salvar senha": depois do login aceito,
      // o formulário sai da página ainda preenchido e volta vazio (mesmos elementos, mesmos eventos).
      const form = $('lgForm'); const lugar = document.createComment('lgForm');
      form.replaceWith(lugar);
      await new Promise((r) => setTimeout(r, 120));
      form.querySelector('#lgS').value = '';
      lugar.replaceWith(form);
      fecharModal('mLogin');
      ctx.aoEntrar(); pintarChamadaCadastro();
      limparEventosSessao(); registrarAcesso();
      setTimeout(() => { convidarNoRodape().catch(() => {}); }, 1500); // convite para os avisos do pedido (se ainda não ativou)
      toast(`Bem-vindo, ${sessao.comprador?.fantasia || sessao.comprador?.nome || ''}!`);
      const f = depoisDoLogin; depoisDoLogin = null; if (f) f();
    } catch (e) {
      $('lgS').value = '';
      // Sem "tentar de novo" automático: várias senhas erradas bloqueiam o login por um tempo.
      mostrarMensagemErro($('lgRes'), e);
      $('lgS').focus();
    } finally { $('lgOk').disabled = false; $('lgOk').textContent = 'Entrar'; }
  };
}

/** "Quero ser cliente" com atalhos para quem já tem cadastro: Entrar (com o documento já digitado) e Esqueci minha senha. */
function ctxCadastro() {
  return { ...ctx, abrirLogin: (documento) => { abrirLogin(); if (documento) { $('lgC').value = documento; setTimeout(() => $('lgS').focus(), 80); } } };
}

export function abrirLogin(depois = null, mensagemErro = null, mensagemOk = null) {
  depoisDoLogin = depois;
  $('lgE').textContent = mensagemErro || '';
  $('lgRes').innerHTML = mensagemOk ? `<div class="rv-aviso">${esc(mensagemOk)}</div>` : '';
  const min = Number(ctx?.loja?.sessao_minutos);
  // Continuar conectado: só com continuar_conectado_dias > 0 em GET loja; sem o campo, vale zero.
  const dias = Number(ctx?.loja?.continuar_conectado_dias);
  const comLonga = Number.isFinite(dias) && dias > 0;
  $('lgContW').hidden = !comLonga;
  $('lgCont').checked = true; // começa marcada (decisão da Souza Ribeiro, 24/11/2026); a pessoa pode desmarcar
  $('lgSessao').textContent = Number.isFinite(min)
    ? `Por segurança, a sessão encerra após ${min} minuto${min === 1 ? '' : 's'} sem uso${comLonga ? ', a menos que você marque Continuar conectado' : ''}.`
    : '';
  const semTroca = ctx?.loja?.troca_senha !== true;
  $('lgEsqL').style.display = semTroca ? 'none' : '';
  // Sem troca de senha pelo portal, a senha é do fornecedor: não oferece "Ainda não tenho senha".
  $('lgSemSenha').style.display = semTroca ? 'none' : ''; $('lgSemSenha').previousSibling.textContent = semTroca ? '' : ' · ';
  const lembrado = docLembrado();
  if (lembrado && !$('lgC').value) $('lgC').value = lembrado;
  $('lgOutro').hidden = !lembrado;
  abrirModal('mLogin');
  // Com o CPF/CNPJ já preenchido, vai direto para a senha; senão, para o documento
  // (só se a pessoa ainda não clicou em outro campo do modal).
  setTimeout(() => { if (!$('mLogin').contains(document.activeElement)) ($('lgC').value ? $('lgS') : $('lgC')).focus(); }, 50);
}

/* ---------------- Minha conta (modal original) ---------------- */


export function abrirConta() {
  const c = sessao.comprador || {};
  const troca = (sessao.loja?.troca_senha ?? ctx.loja.troca_senha) === true;
  $('contaBox').innerHTML = `<h3>Minha conta</h3><div class="sub">${esc(c.nome || '')}</div>
    <div class="rv">
      ${c.fantasia ? `<div><span>Nome fantasia</span><b>${esc(c.fantasia)}</b></div>` : ''}
      <div><span>CPF/CNPJ</span><b>${esc(c.documento || '')}</b></div>
      <div><span>Código de cliente</span><b>${esc(c.codigo ?? '')}</b></div>
      ${c.segmento?.descricao ? `<div><span>Segmento</span><b>${esc(c.segmento.descricao)}</b></div>` : ''}
    </div>
    <section class="avisos-conta" aria-labelledby="avTit"><h3 id="avTit" style="margin-top:18px">Avisos neste celular</h3><div id="avCorpo" aria-live="polite"><div class="hint">Verificando…</div></div></section>
    ${troca ? `<h3 style="margin-top:18px">Trocar senha</h3>
      <label for="tAtual">Senha atual</label><input id="tAtual" type="password" maxlength="64" autocomplete="current-password">
      <label for="tNova1">Senha nova</label><input id="tNova1" type="password" maxlength="8" autocomplete="new-password" aria-describedby="tRegra">
      ${htmlRegraSenha('tRegra')}
      <label for="tNova2">Repita a senha nova</label><input id="tNova2" type="password" maxlength="8" autocomplete="new-password">
      <div class="err" id="tErro"></div><div id="tRes" aria-live="polite"></div>`
      : '<div class="hint" style="margin-top:14px">A senha de acesso é definida pela Souza Ribeiro. Para trocar a sua, fale com o seu vendedor.</div>'}
    <div class="act"><button type="button" class="btn del" id="cSair">Sair da conta</button><button type="button" class="btn sec" id="cFechar">Fechar</button>${troca ? '<button type="button" class="btn pri" id="cTrocar">Trocar senha</button>' : ''}</div>`;
  abrirModal('mConta');
  desenharAvisos();
  $('cFechar').onclick = () => fecharModal('mConta');
  $('cSair').onclick = () => { fecharModal('mConta'); sair(); };
  const b = $('cTrocar'); if (!b) return;
  ligarRegraSenha($('tRegra'), $('tNova1'), $('tNova2'), c.codigo);
  b.onclick = async () => {
    const atual = $('tAtual'); const n1 = $('tNova1'); const n2 = $('tNova2'); const erro = $('tErro');
    erro.textContent = ''; $('tRes').innerHTML = '';
    if (!atual.value) { erro.textContent = 'Digite a senha atual.'; atual.focus(); return; }
    if (!FORMATO_SENHA.test(n1.value)) { erro.textContent = `A senha nova não segue a regra: ${REGRA}`; n1.focus(); return; }
    if (n1.value !== n2.value) { erro.textContent = 'As duas senhas novas não são iguais.'; n2.focus(); return; }
    if (c.codigo != null && n1.value === String(c.codigo)) { erro.textContent = 'A senha nova não pode ser igual ao seu código de cliente.'; n1.focus(); return; }
    b.disabled = true;
    try {
      await trocarSenha(atual.value, n1.value);
      atual.value = n1.value = n2.value = '';
      $('tRes').innerHTML = '<div class="rv-aviso"><b>Senha trocada.</b> Use a senha nova no próximo acesso. As outras sessões abertas foram encerradas.</div>';
    } catch (e) { mostrarMensagemErro($('tRes'), e); } finally { b.disabled = false; }
  };
}

/* ---------------- avisos no celular (Minha conta) ---------------- */

async function desenharAvisos(msg = '') {
  const el = $('avCorpo'); if (!el) return;
  const st = await situacaoAvisos();
  const extra = msg ? `<div class="rv-aviso" style="margin-top:8px">${esc(msg)}</div>` : '';
  if (st === 'instalar_primeiro') { el.innerHTML = '<div class="hint">No iPhone, os avisos funcionam com o app instalado. Instale pelo link "Instalar app no celular", no rodapé, e abra o portal pelo ícone na tela de início.</div>' + extra; return; }
  if (st === 'sem_suporte') { el.innerHTML = '<div class="hint">Este navegador não recebe avisos. No iPhone, use o app instalado (iOS 16.4 ou mais novo).</div>' + extra; return; }
  if (st === 'bloqueado') { el.innerHTML = '<div class="hint">Os avisos estão bloqueados para este app. Para liberar: Ajustes do celular → Notificações → Souza Ribeiro → Permitir Notificações.</div>' + extra; return; }
  if (st === 'ativo') {
    el.innerHTML = `<div class="hint">Avisos <b>ativados</b> neste celular.</div>
      <div class="avisos-acoes"><button type="button" class="btn pri" id="avTeste">Enviar aviso de teste</button><button type="button" class="btn sec" id="avDesl">Desativar</button></div>${extra}`;
    $('avTeste').onclick = async () => {
      $('avTeste').disabled = true;
      try { const r = await testarAviso(); desenharAvisos(r.enviados ? 'Aviso de teste enviado. Ele chega em alguns segundos.' : 'Não foi possível entregar o aviso neste celular. Desative e ative de novo.'); }
      catch (e) { desenharAvisos(e.message); }
    };
    $('avDesl').onclick = async () => { $('avDesl').disabled = true; try { await desativarAvisos(); desenharAvisos('Avisos desativados neste celular.'); } catch { desenharAvisos('Não foi possível desativar agora. Tente de novo.'); } };
    return;
  }
  el.innerHTML = `<div class="hint">Receba aqui no celular os avisos do seu pedido. O celular vai pedir a sua permissão.</div>
    <div class="avisos-acoes"><button type="button" class="btn pri" id="avAtivar">Ativar avisos</button></div>${extra}`;
  $('avAtivar').onclick = async () => {
    $('avAtivar').disabled = true; $('avAtivar').textContent = 'Ativando…';
    try { await ativarAvisos(); desenharAvisos('Pronto! Avisos ativados. Toque em "Enviar aviso de teste" para conferir.'); }
    catch (e) { desenharAvisos(e.message); }
  };
}

export function fecharTudo() {
  ['mLogin', 'mConta', 'mChk'].forEach(fecharModal);
  fecharCarrinho();
}

/** Termos alternativos para a busca do G360 (basta um bater): a busca, os sinônimos de frase e a medida escrita
    de outros jeitos ("5 litros" → "5l", "5lt"...). null = só a busca digitada. Máximo de 10, como no contrato. */
function termosG360(q, vs) {
  const t = [...new Set([q, ...vs.slice(1), ...variacoesMedida(q)].map((x) => x.trim().slice(0, 80)).filter(Boolean))].slice(0, 10);
  return t.length > 1 ? t : null;
}
