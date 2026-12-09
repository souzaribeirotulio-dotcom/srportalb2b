/* Chamadas à função avisos-equipe (e-mails para a equipe: cadastro novo e pedido novo) com o token do operador do G360. */
import { MENSAGEM_REDE } from './g360.js';
import { ErroPainel } from './painel.js';

const URL_AV = String(import.meta.env.VITE_PONTE_URL || '').trim().replace(/\/ponte-g360$/, '/avisos-equipe');

export async function chamarAvisos(token, acao, dados = {}) {
  if (!/\/avisos-equipe$/.test(URL_AV)) throw new ErroPainel('Os avisos não estão configurados neste site.');
  let resp;
  try {
    resp = await fetch(URL_AV, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ acao, token, dados }), credentials: 'omit', signal: AbortSignal.timeout(60000) });
  } catch { throw new ErroPainel(MENSAGEM_REDE); }
  let corpo = {};
  try { corpo = await resp.json(); } catch { /* sem corpo */ }
  if (!resp.ok) throw new ErroPainel(corpo.mensagem || 'Não foi possível concluir agora. Tente de novo em instantes.', resp.status, corpo);
  return corpo;
}
