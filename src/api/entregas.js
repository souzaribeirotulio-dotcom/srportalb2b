/* Andamento da entrega dos pedidos (SR Expedição, na SR Central).
   A função portal-pedidos da SR Central confere o token no G360 e só devolve os pedidos deste comprador.
   É informação extra: qualquer falha (rede, 401, outro ambiente) só deixa de mostrar o andamento,
   nunca encerra a sessão nem trava a tela. O token não é registrado. */
const URL_EXPEDICAO = 'https://cvhcgihumdvytjvbkxvt.supabase.co/functions/v1/portal-pedidos';
const LOJA_PRODUCAO = '5149dad76848a732'; // a SR Central só conhece os pedidos da loja de produção
const LOJA = String(import.meta.env.VITE_G360_LOJA || '').trim();

export async function andamentoDosPedidos(token, ids) {
  if (LOJA !== LOJA_PRODUCAO || !token || !ids.length) return {};
  try {
    const r = await fetch(URL_EXPEDICAO, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit',
      body: JSON.stringify({ acao: 'status', token, pedido_ids: ids.map(Number) }), signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) return {};
    return (await r.json())?.pedidos || {};
  } catch { return {}; }
}
