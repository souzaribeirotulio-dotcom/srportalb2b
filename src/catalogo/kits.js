/* =====================================================================
   Kits do portal (decisão da Souza Ribeiro em 01/12/2026).
   O comprador vê o kit do G360 como um produto só (nome, fotos e categoria do kit),
   mas a API não aceita preço congelado em kit. Então:
   - o preço do kit na tela é a soma do preço de cada peça para o comprador, como a API
     devolve (já com o preço congelado dele); é só exibição, nada disso vai para a API;
   - o disponível é o menor entre as peças (quantos kits dá para montar);
   - na revisão e no pedido, o carrinho manda as peças (itensParaApi), e os totais que
     valem são os da revisão.
   A lista de kits fica na tabela portal_kits (leitura liberada, gravação só pelo painel).
   ===================================================================== */
import Decimal from 'decimal.js';
import { supabaseComprador, supabaseConfigurado, LOJA } from '../api/supabase.js';

const CHAVE_LOCAL = `g360:${LOJA}:kits:v1`;
let kits = new Map(); // kit_produto_id → { kit_codigo, nome, pecas: [{ produto_id, codigo, nome, quantidade }] }
let carregando = null;

function aplicar(linhas) {
  const m = new Map();
  for (const k of Array.isArray(linhas) ? linhas : []) {
    const pecas = (Array.isArray(k.pecas) ? k.pecas : [])
      .map((p) => ({ produto_id: Number(p.produto_id), codigo: String(p.codigo || ''), nome: String(p.nome || ''), quantidade: String(p.quantidade || '1') }))
      .filter((p) => p.produto_id > 0 && /^[0-9]{1,4}$/.test(p.quantidade) && Number(p.quantidade) > 0);
    if (Number(k.kit_produto_id) > 0 && pecas.length) m.set(Number(k.kit_produto_id), { kit_codigo: String(k.kit_codigo || ''), nome: k.nome || '', pecas });
  }
  kits = m;
}
try { aplicar(JSON.parse(localStorage.getItem(CHAVE_LOCAL) || '[]')); } catch { /* sem cópia local */ }

/** Lê a lista de kits (uma vez por carregamento da página; recarregar=true busca de novo). */
export function carregarKits(recarregar = false) {
  if (carregando && !recarregar) return carregando;
  if (!supabaseConfigurado()) return Promise.resolve(kits);
  carregando = (async () => {
    try {
      const { data, error } = await supabaseComprador().from('portal_kits').select('kit_produto_id, kit_codigo, nome, pecas').eq('loja', LOJA).eq('ativo', true).limit(500);
      if (error) throw error;
      aplicar(data);
      try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(data || [])); } catch { /* sem armazenamento */ }
    } catch { carregando = null; /* fica com a cópia local */ }
    return kits;
  })();
  return carregando;
}

export const ehKit = (id) => kits.has(Number(id));
export const kitDe = (id) => kits.get(Number(id)) || null;
export const listaKits = () => [...kits.entries()].map(([id, k]) => ({ kit_produto_id: id, ...k }));

/** Ids das peças de todos os kits que aparecem na lista de produtos. */
export function pecasDosKits(produtos) {
  const ids = new Set();
  for (const p of produtos || []) for (const x of kitDe(p?.id)?.pecas || []) ids.add(x.produto_id);
  return [...ids];
}

const ORDEM = { disponivel: 0, sob_consulta: 1, indisponivel: 2 };
const vezes = (texto, n) => new Decimal(String(texto)).times(n);

/** Kit com o preço e o estoque montados pelas peças (pecas: Map produto_id → produto da API). Sem alguma peça, fica indisponível. */
export function montarKit(p, pecas) {
  const k = kitDe(p.id);
  if (!k) return p;
  let preco = new Decimal(0); let seu = false; let disponivel = null; let disp = 'disponivel'; let compravel = true; let falta = false; let aviso = null;
  for (const x of k.pecas) {
    const q = pecas.get(x.produto_id);
    if (!q || q.preco == null) { falta = true; continue; }
    preco = preco.plus(vezes(q.preco, Number(x.quantidade)));
    if (q.seu_preco) seu = true;
    if ((ORDEM[q.disponibilidade] ?? 2) > (ORDEM[disp] ?? 0)) disp = q.disponibilidade;
    if (q.compravel === false) compravel = false;
    if (q.aviso && !aviso) aviso = q.aviso;
    if (q.quantidade_disponivel != null) {
      const cabe = new Decimal(String(q.quantidade_disponivel)).div(Number(x.quantidade)).floor();
      const n = Decimal.max(cabe, 0);
      disponivel = disponivel === null ? n : Decimal.min(disponivel, n);
    }
  }
  if (falta) return { ...p, preco: null, seu_preco: null, promocao: undefined, unidades: [], compravel: false, disponibilidade: 'indisponivel', quantidade_disponivel: '0', kit_portal: true };
  const texto = preco.toFixed(2);
  return {
    ...p, preco: texto, seu_preco: seu ? texto : null, promocao: undefined, unidades: [],
    compravel: compravel && p.compravel !== false, disponibilidade: disp, aviso: aviso || p.aviso || null,
    quantidade_disponivel: disponivel === null ? null : disponivel.toFixed(0),
    faixa_disponibilidade: disp === 'indisponivel' ? 'indisponivel' : p.faixa_disponibilidade,
    kit_portal: true,
  };
}

/** Linhas do carrinho → itens da API: cada kit vira as peças; o mesmo produto na mesma unidade numa linha só. */
export function expandirItens(itens) {
  const saida = new Map();
  const somar = (produto_id, unidade, quantidade) => {
    const chave = `${produto_id}|${unidade ?? ''}`;
    const ja = saida.get(chave);
    if (ja) ja.quantidade = new Decimal(ja.quantidade).plus(quantidade).toFixed();
    else saida.set(chave, { produto_id, quantidade: new Decimal(quantidade).toFixed(), unidade: unidade ?? null });
  };
  for (const i of itens) {
    const k = i.unidade == null ? kitDe(i.produto_id) : null;
    if (!k) { somar(Number(i.produto_id), i.unidade, i.quantidade); continue; }
    for (const x of k.pecas) somar(x.produto_id, null, vezes(i.quantidade, Number(x.quantidade)));
  }
  return [...saida.values()];
}
