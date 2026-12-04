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
