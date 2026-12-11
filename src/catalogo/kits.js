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
import { nomeBate, variacoes } from './busca.js';

const URL_SUPABASE = String(import.meta.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
/** Endereço público da foto de um kit do portal (Storage, balde portal-kits). */
export const urlFotoKit = (caminho) => (caminho ? `${URL_SUPABASE}/storage/v1/object/public/portal-kits/${String(caminho).split('/').map(encodeURIComponent).join('/')}` : null);

const CHAVE_LOCAL = `g360:${LOJA}:kits:v2`;
let kits = new Map(); // kit_produto_id → { kit_codigo, nome, pecas: [{ produto_id, codigo, nome, quantidade }], e no kit do portal (id < 0) categoria, secao, descricao, foto }
let carregando = null;

function aplicar(linhas) {
  const m = new Map();
  for (const k of Array.isArray(linhas) ? linhas : []) {
    const pecas = (Array.isArray(k.pecas) ? k.pecas : [])
      .map((p) => ({ produto_id: Number(p.produto_id), codigo: String(p.codigo || ''), nome: String(p.nome || ''), quantidade: String(p.quantidade || '1') }))
      .filter((p) => p.produto_id > 0 && /^[0-9]{1,4}$/.test(p.quantidade) && Number(p.quantidade) > 0);
    if (Number(k.kit_produto_id) !== 0 && Number.isSafeInteger(Number(k.kit_produto_id)) && pecas.length) m.set(Number(k.kit_produto_id), { kit_codigo: String(k.kit_codigo || ''), nome: k.nome || '', pecas, categoria: k.categoria || null, secao: k.secao || null, descricao: k.descricao || null, foto: k.foto || null });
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
      const { data, error } = await supabaseComprador().from('portal_kits').select('kit_produto_id, kit_codigo, nome, pecas, categoria, secao, descricao, foto').eq('loja', LOJA).eq('ativo', true).limit(500);
      if (error) throw error;
      aplicar(data);
      try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(data || [])); } catch { /* sem armazenamento */ }
    } catch { carregando = null; /* fica com a cópia local */ }
    return kits;
  })();
  return carregando;
}

export const ehKit = (id) => kits.has(Number(id));
/** Kit só do portal (não existe no G360): id negativo. */
export const ehKitPortal = (id) => Number(id) < 0 && kits.has(Number(id));
export const kitsDoPortal = () => [...kits.entries()].filter(([id]) => id < 0).map(([id, k]) => ({ id, ...k }));
const codigosPortal = () => new Map(kitsDoPortal().map((k) => [k.kit_codigo, k.id]));
/** Separa o que é do portal (vai montado aqui) do que vai para a API. */
export function separarFiltroKits(lista, tipo) {
  if (!Array.isArray(lista)) return { api: lista, portal: [] };
  if (tipo === 'ids') return { api: lista.filter((x) => Number(x) > 0), portal: lista.map(Number).filter((x) => ehKitPortal(x)) };
  const cp = codigosPortal();
  return { api: lista.filter((c) => !cp.has(String(c))), portal: lista.map(String).filter((c) => cp.has(c)).map((c) => cp.get(c)) };
}
/** Produto "cru" do kit do portal, no formato do catálogo (o preço e o estoque vêm depois, em montarKit). */
export function produtoKitPortal(id) {
  const k = kitDe(id);
  if (!k || id >= 0) return null;
  return { id, codigo: k.kit_codigo, nome: k.nome, descricao: k.descricao, unidade: 'KIT', fotos: [], imagem: null, foto_url: urlFotoKit(k.foto),
    grupo: null, marca: null, unidades: [], compravel: true, disponibilidade: 'disponivel', faixa_disponibilidade: 'em_estoque', preco: null, kit_do_portal: true };
}
/** Kits do portal cujo nome tem todas as palavras da busca. Usa as mesmas regras da busca dos produtos
 *  (11/12/2026): sinônimos do painel ("marmita" = "marmitex"), plural e abreviação; o pedaço de texto ou de
 *  código digitado continua valendo. */
export function kitsPortalDaBusca(q) {
  const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const ws = norm(q).split(/\s+/).filter(Boolean);
  if (!ws.length) return [];
  const vs = variacoes(q);
  return kitsDoPortal().filter((k) => {
    const texto = `${k.nome} ${k.kit_codigo}`;
    return ws.every((w) => norm(texto).includes(w)) || vs.some((v) => nomeBate(v, texto));
  }).map((k) => k.id);
}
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
