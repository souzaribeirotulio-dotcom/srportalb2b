/* Limite por cliente nas ofertas (decisão da Souza Ribeiro em 30/11/2026, semana do lançamento).
   A equipe define no painel (aba Ofertas) o máximo que cada cliente pode levar de um produto num período.
   A conta é na unidade base do produto (caixa conta pelas unidades dela) e soma:
     o que já está no carrinho + o que o cliente pediu pelo portal no período (GET pedidos, sem os cancelados).
   Pedido lançado direto no G360 (fora da API) não entra na conta. Nada disso vai para a API: o portal só
   limita a quantidade no carrinho e no fechamento. */
import Decimal from 'decimal.js';
import { supabaseComprador, LOJA } from '../api/supabase.js';
import { listarPedidos, consultarPedido } from '../api/g360.js';
import { sessao } from './sessao.js';

const LIMITES_MS = 2 * 60 * 1000;
let limites = new Map();   // produto_id → { maximo: Decimal, inicio: 'AAAA-MM-DD', fim }
let limitesEm = 0; let limitesCarregando = null;
let usados = null;          // produto_id → Decimal (null = ainda não contou / não deu para contar)
let usadosDe = null;        // código do comprador da contagem
let usadosCarregando = null;
const itensPedido = new Map(); // id do pedido → itens (o pedido não muda de itens)

/** Unidades base dentro de uma embalagem pelo id da API ("CX*12.0000"); base ou desconhecida = 1. */
export function fatorUnidade(unidade) {
  const m = /\*(\d+(?:\.\d+)?)$/.exec(String(unidade || ''));
  try { const f = m ? new Decimal(m[1]) : new Decimal(1); return f.gt(0) ? f : new Decimal(1); } catch { return new Decimal(1); }
}

export function limparLimiteOferta() { usados = null; usadosDe = null; usadosCarregando = null; itensPedido.clear(); }
/** Depois de um pedido enviado: conta de novo na próxima vez. */
export function pedidoFeitoOferta() { usados = null; usadosDe = null; }

async function lerLimites() {
  if (Date.now() - limitesEm < LIMITES_MS) return limites;
  if (limitesCarregando) return limitesCarregando;
  limitesCarregando = (async () => {
    try {
      const sb = supabaseComprador(); if (!sb) return limites;
      // A regra de leitura só devolve os limites no período (horário de Brasília).
      const { data, error } = await sb.from('portal_oferta_limite').select('produto_id, maximo, inicio, fim').eq('loja', LOJA).limit(1000);
      if (error) return limites;
      const m = new Map();
      for (const r of data ?? []) { try { m.set(Number(r.produto_id), { maximo: new Decimal(r.maximo), inicio: String(r.inicio), fim: String(r.fim) }); } catch { /* linha inválida */ } }
      limites = m; limitesEm = Date.now();
      return limites;
    } catch { return limites; } finally { limitesCarregando = null; }
  })();
  return limitesCarregando;
}

async function contarUsados() {
  const token = sessao.token; const quem = sessao.comprador?.codigo;
  if (!token || !quem || !limites.size) { usados = new Map(); usadosDe = quem ?? null; return usados; }
  if (usados && usadosDe === quem) return usados;
  if (usadosCarregando) return usadosCarregando;
  usadosCarregando = (async () => {
    const desde = [...limites.values()].reduce((a, l) => (l.inicio < a ? l.inicio : a), '9999-12-31');
    const conta = new Map();
    try {
      for (let pagina = 1; pagina <= 10; pagina++) {
        const { dados, paginacao } = await listarPedidos(token, pagina, 50);
        let passou = false;
        for (const p of dados ?? []) {
          if (!p.data || p.data < desde) { passou = true; continue; }
          if (p.situacao === 'cancelado') continue;
          let itens = itensPedido.get(p.id);
          if (!itens) { itens = (await consultarPedido(token, p.id))?.itens ?? []; itensPedido.set(p.id, itens); }
          for (const i of itens) {
            const l = limites.get(Number(i.produto_id));
            if (!l || p.data < l.inicio || p.data > l.fim) continue;
            const q = new Decimal(i.quantidade || 0).times(fatorUnidade(i.unidade));
            conta.set(Number(i.produto_id), (conta.get(Number(i.produto_id)) ?? new Decimal(0)).plus(q));
          }
        }
        const total = Number(paginacao?.total) || 0;
        if (passou || pagina * 50 >= total) break;
      }
      if (sessao.comprador?.codigo !== quem) return null; // trocou de comprador no meio
      usados = conta; usadosDe = quem;
      return usados;
    } catch { return null; } finally { usadosCarregando = null; }
  })();
  return usadosCarregando;
}

/** Carrega os limites e a contagem do comprador (chamar ao abrir o catálogo, o carrinho e o fechamento). */
export async function prepararLimiteOferta() {
  await lerLimites();
  if (limites.size && sessao.ativa) await contarUsados();
}

export function limiteDoProduto(produtoId) { return limites.get(Number(produtoId)) ?? null; }

const fmt = (d) => d.toDecimalPlaces(4).toString().replace('.', ',');

/** Conferência de uma linha: quanto o cliente teria do produto com a linha nesta quantidade.
 *  linhas: as do carrinho; devolve null (pode) ou { pode (texto, na unidade da linha), maximo, usado, mensagem }. */
export function conferirOferta(linhas, produtoId, unidade, quantidade) {
  const l = limites.get(Number(produtoId)); if (!l) return null;
  const usado = (usados && usadosDe === sessao.comprador?.codigo ? usados.get(Number(produtoId)) : null) ?? new Decimal(0);
  let outras = new Decimal(0); let naLinha = new Decimal(0);
  for (const x of linhas) {
    if (Number(x.produto_id) !== Number(produtoId)) continue;
    if (String(x.unidade ?? '') === String(unidade ?? '')) { naLinha = new Decimal(x.quantidade || 0); continue; }
    outras = outras.plus(new Decimal(x.quantidade || 0).times(fatorUnidade(x.unidade)));
  }
  const f = fatorUnidade(unidade);
  const total = usado.plus(outras).plus(new Decimal(quantidade || 0).times(f));
  if (total.lte(l.maximo)) return null;
  const sobra = Decimal.max(0, l.maximo.minus(usado).minus(outras));
  const pode = sobra.div(f).floor();
  const ja = usado.gt(0) ? ` Você já pediu ${fmt(usado)} nesta oferta.` : '';
  const mais = pode.minus(naLinha);
  const fim = mais.gt(0) ? ` Você ainda pode levar mais ${fmt(mais)}${unidade ? ' nesta embalagem' : ''}.`
    : naLinha.gt(pode) ? ` Diminua para ${fmt(pode)}${unidade ? ' nesta embalagem' : ''}.` : ' Você já atingiu o limite.';
  const regra = `Limite de ${fmt(l.maximo)} por cliente nesta oferta (até ${l.fim.split('-').reverse().join('/')}).${ja}`;
  return { pode: pode.toString(), maximo: l.maximo, usado, regra, mensagem: `${regra}${fim}` };
}

/** Linhas do carrinho que passam do limite (para o carrinho e o fechamento). */
export function excessosOferta(linhas) {
  const vistos = new Set(); const fora = [];
  for (const x of linhas) {
    const pid = Number(x.produto_id); if (vistos.has(pid) || !limites.has(pid)) continue;
    vistos.add(pid);
    const r = conferirOferta(linhas, pid, x.unidade, x.quantidade);
    if (r) fora.push({ produto_id: pid, nome: x.nome, ...r });
  }
  return fora;
}
