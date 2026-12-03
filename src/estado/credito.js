/* Limite de crédito do portal (decisão da Souza Ribeiro em 30/11/2026).
   Compra a prazo (boleto ou prazo) só com título vencido zerado e com o em aberto + o pedido dentro do
   limite. O limite é do portal (padrão R$ 2.500, a equipe ajusta por cliente no painel) e o em aberto vem
   do Contas a Receber do G360, copiado de hora em hora. O comprador lê só o dele (portal_meu_credito,
   mesma regra de acesso da Minha Lista). A regra de crédito do G360 continua valendo por cima desta. */
import Decimal from 'decimal.js';
import { garantirVinculo } from './sessao.js';
import { supabaseComprador } from '../api/supabase.js';

const VALIDADE_MS = 16 * 60 * 60 * 1000; // cópia com mais de 16 h: não bloqueia (fica só a regra do G360)
let cache = null; let cacheEm = 0;

export function limparCredito() { cache = null; cacheEm = 0; }

/** { limite, em_aberto, vencido, atualizado_em, limite_padrao } ou null se não deu para saber. */
export async function meuCredito() {
  if (cache && Date.now() - cacheEm < 60_000) return cache;
  try {
    if (!(await garantirVinculo())) return null;
    const { data, error } = await supabaseComprador().rpc('portal_meu_credito');
    if (error || !data) return null;
    cache = data; cacheEm = Date.now();
    return data;
  } catch { return null; }
}

/** Condição a prazo: boleto, prazo, "28 dias", "30/60" ou mais de uma parcela. */
export function condicaoAPrazo(c) {
  if (!c) return false;
  const d = String(c.descricao || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  return /boleto|prazo|\b\d+\s*(dd|dias)\b|\d+\/\d+/.test(d) || Number(c.parcelas) > 1;
}

/** null = pode; senão { motivo: 'vencido'|'limite', texto }. totalPedido em texto decimal com ponto. */
export function bloqueioCredito(cred, totalPedido) {
  if (!cred || !cred.atualizado_em || Date.now() - new Date(cred.atualizado_em).getTime() > VALIDADE_MS) return null;
  const brl = (v) => new Decimal(v || 0).toNumber().toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  // vencido_liberado: a equipe liberou a prazo para este cliente mesmo com vencido (03/12/2026); o limite continua.
  if (new Decimal(cred.vencido || 0).gt(0) && cred.vencido_liberado !== true) {
    return { motivo: 'vencido', texto: `Você tem ${brl(cred.vencido)} em títulos vencidos. Para comprar a prazo, regularize com a Souza Ribeiro. Você ainda pode comprar pagando com Pix ou cartão à vista.` };
  }
  const usado = new Decimal(cred.em_aberto || 0).plus(new Decimal(totalPedido || 0));
  if (usado.gt(new Decimal(cred.limite || 0))) {
    const livre = Decimal.max(0, new Decimal(cred.limite || 0).minus(new Decimal(cred.em_aberto || 0)));
    return { motivo: 'limite', texto: `Seu limite para comprar a prazo é ${brl(cred.limite)} e você já tem ${brl(cred.em_aberto)} em aberto (disponível: ${brl(livre)}). Diminua o pedido, pague com Pix ou cartão à vista, ou fale com o seu vendedor.` };
  }
  return null;
}
