/* Chamadas à função /api/pedido-whatsapp (Vercel): a IA lê a mensagem do cliente e escolhe os produtos.
   Só POST + Content-Type. O token do operador vai no corpo e é conferido na API do G360 pela função. */
import { MENSAGEM_REDE } from './g360.js';

export async function chamarPedidosZap(token, acao, dados = {}) {
  let r;
  try {
    r = await fetch('/api/pedido-whatsapp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ acao, token, ...dados }), credentials: 'omit', signal: AbortSignal.timeout(60000) });
  } catch (e) {
    const err = new Error(e?.name === 'TimeoutError' ? 'A leitura demorou demais. Tente de novo.' : MENSAGEM_REDE); err.status = 0; throw err;
  }
  let d = {};
  try { d = await r.json(); } catch { /* sem corpo */ }
  if (!r.ok) { const e = new Error(d.mensagem || 'Não foi possível concluir agora.'); e.status = r.status; throw e; }
  return d;
}

/** A aba aparece? Pergunta à função (que confere o usuário no G360). Falha = não aparece. */
export async function pedidosZapLiberado(token) {
  try { return (await chamarPedidosZap(token, 'acesso')).liberado === true; } catch { return false; }
}

/* Função carrinho-g360 (Supabase): põe os itens no carrinho do cliente no portal. */
const URL_CARRINHO = String(import.meta.env.VITE_PONTE_URL || '').trim().replace(/\/ponte-g360$/, '/carrinho-g360');
export async function mandarParaCarrinho(token, comprador, linhas) {
  if (!/\/carrinho-g360$/.test(URL_CARRINHO)) throw new Error('Carrinho não configurado neste site.');
  let r;
  try {
    r = await fetch(URL_CARRINHO, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, comprador, linhas }), credentials: 'omit', signal: AbortSignal.timeout(30000) });
  } catch { const e = new Error(MENSAGEM_REDE); e.status = 0; throw e; }
  let d = {};
  try { d = await r.json(); } catch { /* sem corpo */ }
  if (!r.ok) { const e = new Error(d.mensagem || 'Não foi possível concluir agora.'); e.status = r.status; throw e; }
  return d.dados;
}

/** Situação do acesso com o motivo, para a tela explicar (em vez de sumir com a aba). */
export async function situacaoPedidosZap(token) {
  try { const d = await chamarPedidosZap(token, 'acesso'); return { liberado: d.liberado === true, mensagem: d.liberado ? '' : 'Pedidos do WhatsApp ainda está em teste e não foi liberado para o seu usuário.' }; }
  catch (e) { return { liberado: false, mensagem: e.message, status: e.status }; }
}
