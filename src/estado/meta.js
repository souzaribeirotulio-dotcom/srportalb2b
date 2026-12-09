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
    guardarCliqueGoogle(q);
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

/* Clique do Google Ads (09/12/2026): gclid (ou gbraid/wbraid, no iPhone) guardado por 90 dias, a janela do Google.
   Vai com os eventos para a função, que anota o cadastro e o pedido; o Google Ads busca essas conversões uma vez
   por dia na função google-ads-conversoes (importação off-line). Sem script do Google na página. */
const CHAVE_G = 'sr:gads:clique';
const NOVENTA_DIAS = 90 * 86400_000;
const ID_G = /^[A-Za-z0-9_-]{10,300}$/;
function guardarCliqueGoogle(q) {
  try {
    const g = {}; ['gclid', 'gbraid', 'wbraid'].forEach((k) => { const v = q.get(k); if (v && ID_G.test(v)) g[k] = v; });
    if (!Object.keys(g).length) return;
    localStorage.setItem(CHAVE_G, JSON.stringify({ ...g, ts: Date.now() }));
  } catch { /* sem armazenamento */ }
}
function lerCliqueGoogle() {
  try {
    const g = JSON.parse(localStorage.getItem(CHAVE_G) || 'null');
    if (!g || !(g.ts > Date.now() - NOVENTA_DIAS)) { localStorage.removeItem(CHAVE_G); return null; }
    return g;
  } catch { return null; }
}

/** Identificador anônimo do navegador para o Google Analytics (número aleatório + data, como o do próprio GA4),
 *  e a sessão (30 min sem uso abre outra). Não tem dado pessoal; vai só para a função, que manda ao GA4. */
function idGa() {
  try {
    let cid = localStorage.getItem('sr:ga:cid');
    if (!/^\d{6,12}\.\d{9,13}$/.test(cid || '')) { cid = `${Math.floor(Math.random() * 2147483647)}.${Math.floor(Date.now() / 1000)}`; localStorage.setItem('sr:ga:cid', cid); }
    let s = JSON.parse(localStorage.getItem('sr:ga:sess') || 'null');
    if (!s || !(s.ult > Date.now() - 30 * 60_000)) s = { id: String(Math.floor(Date.now() / 1000)) };
    s.ult = Date.now(); localStorage.setItem('sr:ga:sess', JSON.stringify(s));
    return { cid, sid: s.id };
  } catch { return null; }
}

/** evento: 'lead' | 'registro' | 'checkout' | 'compra' | 'pagina'. dados: {documento} | {token} | {token, pedido_id} | {titulo}. */
export function metaEvento(evento, dados = {}) {
  try {
    if (!URL_FN.startsWith('https://')) return;
    const o = lerOrigem();
    const ga = idGa();
    const g = evento === 'pagina' ? null : lerCliqueGoogle();
    const corpo = { evento, ...dados, url: location.origin + location.pathname, ...(o?.fbclid ? { origem: { fbclid: o.fbclid, ts: o.ts } } : {}), ...(ga ? { ga } : {}), ...(g ? { google: g } : {}) };
    if (evento === 'checkout') corpo.event_id = crypto.randomUUID?.() || String(Date.now());
    fetch(URL_FN, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), keepalive: true }).catch(() => {});
  } catch { /* nunca atrapalha */ }
}

/* Página vista (04/12/2026): a cada endereço novo, um aviso à função, que manda page_view ao GA4 e PageView ao Meta.
   Vai só o endereço sem busca nem # e o título da aba. Fora: painel da equipe, executivo e página de senha.
   Espera 1 s depois da troca (o título se acerta e redirecionamentos em sequência contam uma vez só)
   e não repete o mesmo endereço em menos de 30 min. */
const FORA = /^\/(painel|executivo|definir-senha)(\/|$)/;
let ultimaPagina = { c: '', em: 0 };
let esperaPagina = null;
function paginaMudou() {
  clearTimeout(esperaPagina);
  esperaPagina = setTimeout(() => {
    try {
      const c = location.pathname.replace(/\/+$/, '') || '/';
      if (FORA.test(c)) return;
      if (ultimaPagina.c === c && ultimaPagina.em > Date.now() - 30 * 60_000) return;
      ultimaPagina = { c, em: Date.now() };
      metaEvento('pagina', { titulo: String(document.title || '').slice(0, 100) });
    } catch { /* nunca atrapalha */ }
  }, 1000);
}
export function ligarPaginasVistas() {
  try {
    for (const m of ['pushState', 'replaceState']) {
      const orig = history[m];
      history[m] = function (...a) { const r = orig.apply(this, a); paginaMudou(); return r; };
    }
    window.addEventListener('popstate', paginaMudou);
    paginaMudou();
  } catch { /* nunca atrapalha */ }
}
