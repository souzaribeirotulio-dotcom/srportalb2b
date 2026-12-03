/* Pagamento pelo Mercado Pago (função portal-pagamentos da SR Central).
   A função confere o token do comprador no G360, refaz a revisão e cria o link com o total do G360:
   o portal nunca manda valor. Só fetch + POST + Content-Type. O token não é registrado. */
const LOJA_PRODUCAO = '5149dad76848a732'; // a SR Central só conhece os pedidos da loja de produção
const LOJA = String(import.meta.env.VITE_G360_LOJA || '').trim();
// Endereço próprio só nos testes locais (simulador); em produção, a função da SR Central.
const URL_PAG = String(import.meta.env.VITE_PAGAMENTO_URL || '').trim()
  || (LOJA === LOJA_PRODUCAO ? 'https://cvhcgihumdvytjvbkxvt.supabase.co/functions/v1/portal-pagamentos' : '');

export class ErroPagamento extends Error {
  constructor(mensagem, status) { super(mensagem); this.status = status; }
}

async function chamar(corpo, ms = 25000) {
  let r;
  try {
    r = await fetch(URL_PAG, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit',
      body: JSON.stringify(corpo), signal: AbortSignal.timeout(ms),
    });
  } catch { throw new ErroPagamento('Não foi possível falar com o servidor de pagamento. Confira a conexão e tente de novo.', 0); }
  let j = null; try { j = await r.json(); } catch { /* sem corpo */ }
  if (!r.ok) throw new ErroPagamento(j?.mensagem || 'Não foi possível concluir agora. Tente de novo.', r.status);
  return j || {};
}

let cfg = null; // { token, pr }
/** O "Pagar agora" está ligado para este comprador? Qualquer falha: não (o pedido segue como sempre). */
export function pagamentoDisponivel(token) {
  if (!URL_PAG || !token) return Promise.resolve({ disponivel: false });
  if (cfg && cfg.token === token) return cfg.pr;
  // Falha passageira (G360 lento, 503): tenta de novo uma vez e não guarda a falha,
  // senão o "Pagar agora" some até o comprador sair e entrar de novo (caso de 03/12/2026).
  const pedir = () => chamar({ acao: 'config', token }, 10000);
  const atual = { token, pr: null };
  atual.pr = pedir()
    .catch(() => new Promise((ok) => setTimeout(ok, 2000)).then(pedir))
    .catch(() => { if (cfg === atual) cfg = null; return { disponivel: false }; });
  cfg = atual;
  return atual.pr;
}
export function esquecerPagamentoDisponivel() { cfg = null; }

export const criarPagamento = (token, corpo) => chamar({ acao: 'criar', token, corpo });
export const situacaoPagamentos = (token, id) => chamar(id ? { acao: 'situacao', token, id } : { acao: 'situacao', token }).then((r) => r.pagamentos || []);
/** Meus pedidos: pagamentos dos últimos 7 dias que ainda não viraram pedido (aguardando, vencido, pago sem pedido). */
export const pagamentosSemPedido = (token) => chamar({ acao: 'situacao', token, todos: true }).then((r) => r.pagamentos || []);
export const descartarPagamento = (token, id) => chamar({ acao: 'descartar', token, id });
export const vincularPagamento = (token, id, pedidoId) => chamar({ acao: 'vincular', token, id, pedido_id: Number(pedidoId) });
export const falhaPagamento = (token, id, codigo, mensagem) => chamar({ acao: 'falha', token, id, codigo: String(codigo || ''), mensagem: String(mensagem || '') });

/** Mesma regra da função, só para mostrar a opção (quem decide é a função, com a revisão do G360). */
export function condicaoPermitePagarAgora(c, ids = []) {
  if (!c) return false;
  if (ids.length) return ids.map(Number).includes(Number(c.id));
  const d = String(c.descricao || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (/boleto|prazo|\b\d+\s*(dd|dias)\b|\d+\/\d+/.test(d)) return false;
  if (Number(c.parcelas) > 1) return false;
  return c.pix === true || /\bpix\b|cartao|credito|debito/.test(d);
}
