/* Link de indicação do vendedor: portal.../?v=<código do vendedor no G360> guarda o código neste
   navegador por 90 dias (vale o último link usado). O "Quero ser cliente" manda o código; quem confere se
   o vendedor existe é o servidor. Não gera comissão: só marca de quem é o cliente novo.
   O código some do endereço na hora, sem recarregar a página. */
import { LOJA } from '../api/supabase.js';

const CHAVE = `g360:${LOJA}:vendedor-link`;
const DIAS = 90;
const valido = (c) => /^[0-9]{1,6}$/.test(c) && Number(c) > 0;

export function capturarLinkVendedor() {
  try {
    const u = new URL(location.href);
    if (!u.searchParams.has('v')) return;
    const c = String(u.searchParams.get('v') || '').replace(/\D/g, '');
    if (valido(c)) localStorage.setItem(CHAVE, JSON.stringify({ c, ate: Date.now() + DIAS * 86400000 }));
    u.searchParams.delete('v');
    history.replaceState(history.state, '', u.pathname + u.search + u.hash);
  } catch { /* navegador sem armazenamento: segue sem o código */ }
}

/** Código do vendedor guardado (ou '' se não houver ou se passou dos 90 dias). */
export function vendedorDoLink() {
  try {
    const g = JSON.parse(localStorage.getItem(CHAVE) || 'null');
    if (g && valido(g.c) && g.ate > Date.now()) return g.c;
    if (g) localStorage.removeItem(CHAVE);
  } catch { /* sem armazenamento */ }
  return '';
}

export const linkDoVendedor = (codigo) => `${location.origin}/?v=${encodeURIComponent(codigo)}`;
