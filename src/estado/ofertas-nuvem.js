/* Lista compartilhada da página de Ofertas (07/12/2026), no Supabase, só pelas funções
   portal_ofertas_ler/gravar (sessão vinculada pela ponte). Guarda só QUAIS produtos foram vistos com
   promoção e a hora da última varredura completa; nunca preço nem cliente. Cada comprador confere os
   produtos com o próprio login antes de mostrar. Falha aqui nunca impede a página: ela varre o catálogo. */
import { garantirVinculo } from './sessao.js';
import { supabaseComprador } from '../api/supabase.js';

/** { ids: number[], varridoEm: ms | 0 } ou null (sem Supabase agora). */
export async function lerOfertasGuardadas() {
  try {
    if (!(await garantirVinculo())) return null;
    const sb = supabaseComprador(); if (!sb) return null;
    const { data, error } = await sb.rpc('portal_ofertas_ler');
    if (error || !data) return null;
    const ids = (Array.isArray(data.ids) ? data.ids : []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
    return { ids, varridoEm: Date.parse(data.varrido_em || '') || 0 };
  } catch { return null; }
}

/** Grava os produtos achados numa varredura; completa = percorreu o catálogo inteiro. */
export async function gravarOfertasGuardadas(ids, completa) {
  try {
    if (!(await garantirVinculo())) return;
    const sb = supabaseComprador(); if (!sb) return;
    const lista = [...new Set(ids.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))].slice(0, 2000);
    await sb.rpc('portal_ofertas_gravar', { p_ids: lista, p_completa: completa === true });
  } catch { /* fica para a próxima varredura */ }
}
