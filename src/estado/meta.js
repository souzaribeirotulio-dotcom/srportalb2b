/* Conversões do Meta pelo servidor (decisão da Souza Ribeiro em 03/12/2026). Sem pixel e sem script de
   terceiros na página: o portal só avisa a função meta-conversoes, que confere e manda ao Meta.
   - Guarda o clique do anúncio (fbclid) e os utm por 7 dias, lidos só da busca (?), nunca do # da página de senha.
   - O valor da compra nunca sai daqui: a função lê o pedido na API com o token do comprador.
   - Qualquer falha é ignorada: a medição nunca atrapalha o portal. */
const URL_FN = `${String(import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '')}/functions/v1/meta-conversoes`;
const CHAVE = 'sr:meta:origem';
const SETE_DIAS = 7 * 86400_000;

export function capturarOrigemAnuncio() {
  try {
    if (location.pathname.startsWith('/definir-senha')) return;
    const q = new URLSearchParams(location.search);
    const fbclid = q.get('fbclid');
    const utm = {}; ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].forEach((k) => { const v = q.get(k); if (v) utm[k] = v.slice(0, 100); });
    if (!fbclid && !Object.keys(utm).length) return;
    const antes = lerOrigem() || {};
    localStorage.setItem(CHAVE, JSON.stringify({ ...antes, ...(fbclid ? { fbclid: fbclid.slice(0, 500), ts: Date.now() } : {}), ...(Object.keys(utm).length ? { utm } : {}), em: Date.now() }));
  } catch { /* sem armazenamento */ }
}

function lerOrigem() {
  try {
    const o = JSON.parse(localStorage.getItem(CHAVE) || 'null');
    if (!o || !(o.em > Date.now() - SETE_DIAS)) { localStorage.removeItem(CHAVE); return null; }
    return o;
  } catch { return null; }
}

/** evento: 'lead' | 'registro' | 'checkout' | 'compra'. dados: {documento} | {token} | {token, pedido_id}. */
export function metaEvento(evento, dados = {}) {
  try {
    if (!URL_FN.startsWith('https://')) return;
    const o = lerOrigem();
    const corpo = { evento, ...dados, url: location.origin + location.pathname, ...(o?.fbclid ? { origem: { fbclid: o.fbclid, ts: o.ts } } : {}) };
    if (evento === 'checkout') corpo.event_id = crypto.randomUUID?.() || String(Date.now());
    fetch(URL_FN, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), keepalive: true }).catch(() => {});
  } catch { /* nunca atrapalha */ }
}
