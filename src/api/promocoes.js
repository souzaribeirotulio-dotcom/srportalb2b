/* Aba Ofertas (07/12/2026): lista dos produtos em promoção do comprador logado, pela função promocoes-g360
   (a chave da API das integrações fica só nela). Vai só o token da API do comprador; a função descobre
   quem é pelo GET me. Volta só o que identifica cada item: { promocao, nome, fim, produto, unidade_id }.
   O preço que vale continua sendo o do catálogo (bloco promocao), consultado à parte pelo filtro ids. */
const URL_FN = `${String(import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '')}/functions/v1/promocoes-g360`;

export class PromocoesIndisponiveis extends Error {
  constructor(sessaoEncerrada = false) { super('Promoções indisponíveis no momento.'); this.sessaoEncerrada = sessaoEncerrada; }
}

/** Itens em promoção do comprador. Lança PromocoesIndisponiveis (sessaoEncerrada no 401). */
export async function listarPromocoes(token) {
  let r;
  try {
    r = await fetch(URL_FN, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }), signal: AbortSignal.timeout(30_000) });
  } catch { throw new PromocoesIndisponiveis(); }
  if (r.status === 401) throw new PromocoesIndisponiveis(true);
  if (!r.ok) throw new PromocoesIndisponiveis();
  const j = await r.json().catch(() => null);
  const itens = Array.isArray(j?.dados?.itens) ? j.dados.itens : null;
  if (!itens) throw new PromocoesIndisponiveis();
  return itens.filter((i) => Number.isSafeInteger(Number(i?.produto)) && Number(i.produto) > 0)
    .map((i) => ({ promocao: i.promocao, nome: i.nome ?? null, fim: i.fim ?? null, produto: Number(i.produto), unidade_id: i.unidade_id ?? null }));
}
