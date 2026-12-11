/* =====================================================================
   Motor de busca do portal.
   O G360 só acha quando cada palavra aparece igual no nome dele (ex.:
   "descartável" não acha "DESC."). Aqui a busca roda primeiro sobre os nomes
   do portal + nomes do G360 (memória), tolerando:
     - acento, maiúsculas, plural ("copos" → "copo");
     - abreviação do G360 ("descartavel" acha "desc", "transparente" acha "transp");
     - começo de palavra ("deterg" acha "detergente") e 1 letra errada ("detergnte");
     - sinônimos comuns ("lixo" ~ "saco para lixo", "papel toalha" ~ "toalha interfolhada").
   Depois a API confirma preço e estoque dos mais relevantes.
   ===================================================================== */

export const normalizar = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/(\d),(\d)/g, '$1.$2').replace(/[^a-z0-9.]+/g, ' ').replace(/(^|\s)\.|\.(\s|$)/g, ' ').trim();

const PARADAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'com', 'para', 'p', 'c', 'em', 'a', 'o', 'as', 'os', 'un', 'und', 'unid']);

/** Singular simples do português. */
function singular(w) {
  if (w.length <= 3 || /\d/.test(w)) return w;
  if (w.endsWith('oes') || w.endsWith('aes')) return `${w.slice(0, -3)}ao`;
  if (w.endsWith('ais')) return `${w.slice(0, -3)}al`;
  if (w.endsWith('eis')) return `${w.slice(0, -3)}el`;
  if (w.endsWith('res') || w.endsWith('zes') || w.endsWith('ses')) return w.slice(0, -2);
  if (w.endsWith('ns')) return `${w.slice(0, -2)}m`;
  if (w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

// Palavra que o cliente digita → formas que aparecem nos cadastros.
const SINONIMOS = {
  descartavel: ['desc', 'descart'], transparente: ['transp', 'cristal'], branco: ['bco', 'branca'], preto: ['pto', 'preta'],
  higienico: ['hig'], interfolhado: ['interf', 'interfolha'], liquido: ['liq'], reforcado: ['ref', 'reforc'],
  sabonete: ['sab', 'sabon'], detergente: ['deterg', 'det'], desinfetante: ['desinf'], alcool: ['alc'], embalagem: ['emb'],
  lixo: ['lix'], sanitaria: ['sanit', 'cloro'], agua: ['agua'], guardanapo: ['guard'], toalha: ['toalha', 'tolha'],
  litro: ['l', 'lt', 'lts'], quilo: ['kg'], kilo: ['kg'], grama: ['g', 'gr', 'grs'], metro: ['m', 'mt', 'mts'],
  pacote: ['pct', 'pc'], caixa: ['cx'], fardo: ['fd'], rolo: ['rl', 'rolao'], unidade: ['un', 'und'],
  copinho: ['copo'], garfinho: ['garfo'], colherzinha: ['colher'], vasilha: ['pote'], marmita: ['marmitex', 'marmiteiro'],
  sacola: ['sacola', 'sacolinha'], sacolinha: ['sacola'], sacolao: ['sacola'], papelao: ['papelao', 'caixa'],
  bombril: ['palha', 'la'], durex: ['fita'], maizena: ['amido'], gilete: ['lamina', 'aparelho'], cotonete: ['haste'],
};

// Sinônimos cadastrados pela equipe (painel → Configurações). Palavra → formas; frase → frases.
let EXTRA = new Map();
let FRASES = [];
/** linhas: [{ termo, equivalentes: [] }]. Vale nos dois sentidos. */
export function definirSinonimos(linhas) {
  EXTRA = new Map(); FRASES = [];
  const liga = (a, b) => {
    if (!a || !b || a === b) return;
    if (a.includes(' ') || b.includes(' ')) FRASES.push([a, b]);
    else EXTRA.set(a, [...new Set([...(EXTRA.get(a) || []), b])]);
  };
  for (const l of linhas || []) {
    const t = normalizar(l.termo).split(' ').map(singular).join(' ');
    for (const e of l.equivalentes || []) {
      const q = normalizar(e).split(' ').map(singular).join(' ');
      liga(t, q); liga(q, t);
    }
  }
}

/** A busca e as variações dela pelos sinônimos de frase ("papel de mao" → "papel toalha"). */
export function variacoes(consulta) {
  const base = normalizar(consulta).split(' ').map(singular).join(' ');
  const out = new Set([base]);
  for (const [de, para] of FRASES) if (` ${base} `.includes(` ${de} `)) out.add(` ${base} `.replace(` ${de} `, ` ${para} `).trim());
  return [...out].slice(0, 6);
}

/** A busca com cada palavra trocada pelos sinônimos de palavra do painel ("marmita" → "marmitex"), para mandar
 *  também à busca do G360, que só acha a palavra igual. Sem isso, produto que não tem nome no portal (como os kits
 *  cadastrados no G360) não aparecia pelo sinônimo (11/12/2026). */
export function variacoesSinonimo(consulta) {
  const ws = normalizar(consulta).split(' ').filter(Boolean);
  const out = new Set();
  ws.forEach((w, i) => {
    for (const s of EXTRA.get(singular(w)) || []) if (s.length >= 4) out.add([...ws.slice(0, i), s, ...ws.slice(i + 1)].join(' '));
  });
  return [...out].slice(0, 4);
}

/**
 * Medidas escritas de jeitos diferentes viram uma forma só, colada no número:
 * "5 litros", "5 lt", "5lts", "5L", "5 l" → "5l"; "500 ml" → "500ml"; "1 kg", "1 quilo" → "1kg";
 * "500 g", "500gr", "500 gramas" → "500g"; "10 metros", "10mt" → "10m". Vale para o nome do produto e para a busca.
 */
const MEDIDAS = [
  [/(\d+(?:\.\d+)?) ?(?:mililitros?|ml)(?![a-z0-9])/g, '$1ml'],
  [/(\d+(?:\.\d+)?) ?(?:litros?|lts?|l)(?![a-z0-9])/g, '$1l'],
  [/(\d+(?:\.\d+)?) ?(?:quilos?|kilos?|kgs?)(?![a-z0-9])/g, '$1kg'],
  [/(\d+(?:\.\d+)?) ?(?:gramas?|grs?|g)(?![a-z0-9])/g, '$1g'],
  [/(\d+(?:\.\d+)?) ?(?:metros?|mts?|m)(?![a-z0-9])/g, '$1m'],
  [/(\d+(?:\.\d+)?) ?(?:centimetros?|cm)(?![a-z0-9])/g, '$1cm'],
  [/(\d+(?:\.\d+)?) ?(?:milimetros?|mm)(?![a-z0-9])/g, '$1mm'],
];
export function medidas(texto) {
  let t = normalizar(texto);
  for (const [re, por] of MEDIDAS) t = t.replace(re, por);
  return t;
}

/** Jeitos de escrever cada medida nos cadastros do G360 (a busca dele exige a palavra igual). */
const GRAFIAS = { l: ['l', 'lt', 'lts', ' litros', ' l'], ml: ['ml', ' ml'], kg: ['kg', ' kg'], g: ['g', 'gr', ' g'], m: ['m', 'mt', ' metros'] };
/**
 * Variações da busca com a medida escrita de outros jeitos, para mandar à busca do G360:
 * "agua sanitaria 5 litros" → "agua sanitaria 5l", "agua sanitaria 5lt", ... (o produto que ainda não tem
 * nome no portal só aparece por ela). Sem medida na busca, devolve lista vazia.
 */
export function variacoesMedida(consulta) {
  const base = medidas(consulta);
  const m = base.match(/(^|\s)(\d+(?:\.\d+)?)(ml|l|kg|g|m)(?=\s|$)/);
  if (!m) return [];
  return GRAFIAS[m[3]].map((g) => base.replace(`${m[2]}${m[3]}`, `${m[2]}${g}`).replace(/\s+/g, ' ').trim());
}

function tokens(texto) {
  return medidas(texto).split(' ').filter((w) => w && !PARADAS.has(w)).map(singular);
}

/**
 * O nome tem todas as palavras da busca (com as mesmas tolerâncias da busca local)?
 * Usado para filtrar o que a busca do G360 devolve: ela acha "5" e "litros" em qualquer produto.
 */
export function nomeBate(consulta, nome) {
  const ws = [...new Set(tokens(nome))];
  const tams = tamanhoDaBusca(consulta);
  const qs = tokens(consulta).filter((q) => !tams.includes(q)).flatMap((q) => (/^[a-z]{3,}\d+$/.test(q) ? q.match(/^([a-z]+)(\d+)$/).slice(1) : [q]));
  if (!qs.length) return false;
  const colado = qs.join('');
  if (colado.length >= 5 && medidas(nome).replace(/\s/g, '').includes(colado)) return true;
  return qs.every((q) => pontoPalavra(q, ws) > 0);
}

/** Distância de edição ≤ 1 (troca, falta ou sobra de uma letra). */
function quase(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; let j = 0; let dif = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i += 1; j += 1; continue; }
    dif += 1; if (dif > 1) return false;
    if (a.length > b.length) i += 1; else if (b.length > a.length) j += 1; else { i += 1; j += 1; }
  }
  return dif + (a.length - i) + (b.length - j) <= 1;
}

/** Quanto uma palavra da busca bate com as palavras do produto (0 = não bate). */
function pontoPalavra(q, palavras) {
  const formas = [q, ...(SINONIMOS[q] || []), ...(EXTRA.get(q) || [])];
  let melhor = 0;
  for (const w of palavras) {
    for (const f of formas) {
      if (w === f) return 6;
      // Começo de palavra ("deterg" → "detergente"). Forma curta de sinônimo ("det") só vale inteira, senão "det" achava "Detectora".
      if (f.length >= 2 && w.startsWith(f) && (f === q || f.length >= 5)) melhor = Math.max(melhor, f === q ? 4 : 3);
      // Abreviação no nome ("Tamp" → tampa, "Inset" → inseticida): só com 4+ letras (as de 3 estão nos sinônimos:
      // "alc", "det", "sab") e só se a forma curta for mais rara que a palavra inteira no catálogo. Sem isso,
      // "Mares" (→ "mar") batia com marmitex, "Pra Festa" com prato e "Saco" com sacola.
      else if (w.length >= 4 && f.startsWith(w) && f.length > w.length && abreviacao(w, f)) {
        // "descartavel" → "desc" é abreviação (3). Mas se o resto também é palavra ("superlimpo" → "super" + "limpo"),
        // a busca era de duas palavras juntas, e bater só a primeira vale pouco (1).
        melhor = Math.max(melhor, composta(f) ? 1 : 3);
      }
      // 1 letra errada: só para a palavra digitada e só se ela não existe no catálogo (erro de digitação).
      // Palavra certa não vira outra: "toalha" não acha "folha", "caneta" não acha "canela", "touca" não acha "louça".
      else if (f === q && f.length >= 5 && w.length >= 4 && !VOCABULARIO.has(q) && quase(f, w)) melhor = Math.max(melhor, 2);
    }
  }
  return melhor;
}

let indice = null; // [{ codigo, produto_id, palavras, nome, categoria }]
/** A palavra do nome é abreviação da buscada? Abreviação é rara; palavra comum ("saco", "pra") é palavra de verdade. */
function abreviacao(w, f) { return (FREQ.get(w) || 0) * 2 <= Math.max(1, FREQ.get(f) || 0) || !VOCABULARIO.has(w); }
let VOCABULARIO = new Set(); // palavras de 3+ letras que existem nos nomes
let FREQ = new Map();         // palavra → em quantos produtos aparece (para escolher a correção mais comum)
const COMPOSTAS = new Map();
/** A busca é duas palavras do catálogo coladas? ("superlimpo" = "super" + "limpo"; "descartavel" não é.) */
function composta(f) {
  if (!COMPOSTAS.has(f)) {
    let sim = false;
    for (let i = 3; i <= f.length - 3 && !sim; i += 1) sim = VOCABULARIO.has(f.slice(0, i)) && VOCABULARIO.has(f.slice(i));
    COMPOSTAS.set(f, sim);
  }
  return COMPOSTAS.get(f);
}

// Tamanhos de luva, avental, roupa etc. "(P)", "Tam. G", "GG". Número antes ("500 g", "10 m") é medida, não tamanho.
const TAMANHOS = new Set(['pp', 'p', 'm', 'g', 'gg', 'xg', 'xgg', 'eg', 'egg', 'xp', 'xxg']);
function tamanhosDe(texto) {
  const w = normalizar(texto).split(' '); const out = new Set();
  w.forEach((x, i) => { if (TAMANHOS.has(x) && !/\d$/.test(w[i - 1] || '')) out.add(x); });
  return out;
}
/** Tamanho pedido na busca. O "p" só conta no fim ("luva p"), porque no meio costuma ser "para" ("saco p lixo"). */
function tamanhoDaBusca(consulta) {
  const w = normalizar(consulta).split(' ').filter(Boolean);
  return w.filter((x, i) => TAMANHOS.has(x) && (x !== 'p' || i === w.length - 1) && i > 0 && !/\d$/.test(w[i - 1]));
}

/** Monta o índice a partir dos registros do portal (nome do portal + nome do G360 + código). */
export function indexar(linhas) {
  indice = linhas.map((r) => ({
    codigo: String(r.codigo), produto_id: r.produto_id, categoria: r.categoria, nome: r.nome,
    // Palavras-chave da equipe (ex.: "carrinho" no Carro Funcional) contam como se estivessem no nome.
    palavras: [...new Set(tokens(`${r.nome} ${r.nome_g360 || ''} ${(r.palavras_chave || '').replace(/,/g, ' ')}`))], tam: new Set([...tamanhosDe(r.nome), ...tamanhosDe(r.nome_g360)]), cod: normalizar(r.codigo).replace(/\s/g, ''),
    // Nome "colado" (sem espaços), para achar "superlimpo" em "Super Limpo" e "papel toalha" em "PAPELTOALHA".
    junto: [r.nome, r.nome_g360 || '', ...(r.palavras_chave || '').split(',')].map((x) => medidas(x).replace(/\s/g, '')).join('|'),
  }));
  VOCABULARIO = new Set(indice.flatMap((it) => it.palavras).filter((w) => w.length >= 3 && /^[a-z]+$/.test(w))); COMPOSTAS.clear();
  FREQ = new Map(); indice.forEach((it) => it.palavras.forEach((w) => { if (VOCABULARIO.has(w)) FREQ.set(w, (FREQ.get(w) || 0) + 1); }));
}

export function indexado() { return !!indice; }

/** Distância de edição (Levenshtein) com limite: para de contar acima de max. */
function distancia(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let ant = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i]; let menor = i;
    for (let j = 1; j <= b.length; j += 1) {
      cur[j] = Math.min(ant[j] + 1, cur[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < menor) menor = cur[j];
    }
    if (menor > max) return max + 1;
    ant = cur;
  }
  return ant[b.length];
}

/**
 * "Você quis dizer": troca cada palavra que não existe no catálogo pela mais parecida que existe
 * ("liva preta" → "luva preta", "papel sofite" → "papel sulfite"). Devolve a busca corrigida ou null.
 * Até 1 letra de diferença em palavras de 3 a 5 letras, até 2 nas maiores. Entre as parecidas, vale primeiro
 * a de tamanho mais próximo e a mais comum, mas só fica a correção que, junto com as outras palavras, acha produto
 * ("sofite" também fica a 2 letras de "soft", só que "papel soft" não acha nada).
 */
export function corrigirBusca(consulta) {
  if (!indice) return null;
  const palavras = normalizar(consulta).split(' ').filter(Boolean);
  const opcoes = palavras.map((w) => {
    const s = singular(w);
    if (w.length < 3 || /\d/.test(w) || PARADAS.has(w) || VOCABULARIO.has(s) || VOCABULARIO.has(w)
      || SINONIMOS[s] || EXTRA.has(s) || [...VOCABULARIO].some((v) => v.startsWith(s))) return [w];
    const max = s.length <= 5 ? 1 : 2;
    const achadas = [];
    for (const v of VOCABULARIO) {
      const d = distancia(s, v, max);
      if (d <= max) achadas.push({ v, d, t: Math.abs(v.length - s.length), f: FREQ.get(v) || 0 });
    }
    achadas.sort((x, y) => x.d - y.d || x.t - y.t || y.f - x.f);
    return achadas.length ? achadas.slice(0, 6).map((x) => x.v) : [w];
  });
  if (opcoes.every((o, i) => o.length === 1 && o[0] === palavras[i])) return null;
  // Combinações na ordem de preferência (no máximo 40); a primeira que acha produto é a sugestão.
  let combos = [[]];
  for (const o of opcoes) { combos = combos.flatMap((c) => o.map((x) => [...c, x])).slice(0, 40); }
  for (const c of combos) {
    const q = c.join(' ');
    if (q !== palavras.join(' ') && buscarUma(q).length) return q;
  }
  return null;
}

/**
 * Busca local. Devolve [{ codigo, produto_id, pontos }] do mais ao menos relevante.
 * Todas as palavras precisam bater; se nada bater, aceita quem bate na maioria.
 */
export function buscarLocal(consulta, opcoes = {}) {
  const melhor = new Map();
  // A palavra digitada vale mais que o sinônimo: em "fibra", as fibras vêm antes das esponjas Scotch-Brite
  // (sinônimo "scotch brite" = "fibra" cadastrado no painel). O sinônimo entra, mas numa faixa abaixo.
  variacoes(consulta).forEach((v, i) => {
    // O bônus do tipo (primeira palavra) só vale para o que a pessoa digitou, não para o sinônimo.
    for (const r0 of buscarUma(v, { ...opcoes, tipo: i === 0 })) {
      const r = i === 0 || r0.pontos >= 1000 ? r0 : { ...r0, pontos: r0.pontos * 0.7 };
      if (!melhor.has(r.codigo) || melhor.get(r.codigo).pontos < r.pontos) melhor.set(r.codigo, r);
    }
  });
  return [...melhor.values()].sort((a, b) => b.pontos - a.pontos || a.nome.localeCompare(b.nome, 'pt')).slice(0, opcoes.max || 150);
}

function buscarUma(consulta, { categoria = '', max = 150, tipo = true } = {}) {
  if (!indice) return [];
  // "alcool70" → "alcool 70": letra colada em número vira duas palavras (códigos como "P-110" não passam por aqui).
  // O tamanho ("luva nitrilica p") não é exigido: ele sobe quem é do tamanho, e os outros tamanhos vêm logo depois.
  const tams = tamanhoDaBusca(consulta);
  const qs = tokens(consulta).filter((q) => !tams.includes(q)).flatMap((q) => (/^[a-z]{3,}\d+$/.test(q) ? q.match(/^([a-z]+)(\d+)$/).slice(1) : [q]));
  if (!qs.length) return [];
  const cod = normalizar(consulta).replace(/\s/g, '');
  const colado = qs.join('');
  const res = []; const parciais = []; const tipos = [];
  for (const it of indice) {
    if (categoria && it.categoria !== categoria) continue;
    if (cod && it.cod === cod) { res.push({ ...it, pontos: 1000 }); continue; }
    let soma = 0; let bateu = 0;
    qs.forEach((q, i) => { const p = pontoPalavra(q, it.palavras); if (p) { bateu += 1; soma += p + (i === 0 && it.palavras[0]?.startsWith(q) ? 3 : 0); } });
    // A busca inteira aparece no nome, junta ou separada ("superlimpo" ↔ "Super Limpo"): é o que a pessoa procurava.
    // Vale o mesmo que a palavra exata: "Multi Uso" e "Multiuso" ficam empatados para "multiuso".
    if (colado.length >= 5 && it.junto.includes(colado) && !it.palavras.some((w) => w.includes(colado))) {
      bateu = qs.length; soma = Math.max(soma, qs.length * 6 + (it.junto.startsWith(colado) ? 3 : 0));
    }
    if (tams.length && tams.some((t) => it.tam.has(t))) soma += 12;
    // A primeira palavra costuma ser o tipo do produto ("cabo vassoura" = um cabo). Quem começa com ela vem antes
    // de quem só a tem no meio ("Vassoura ... com Cabo"). Pedido da Souza Ribeiro em 03/12/2026.
    const doTipo = tipo && qs[0].length >= 3 && pontoPalavra(qs[0], it.palavras.slice(0, 1)) >= 4;
    if (bateu === qs.length) res.push({ ...it, pontos: soma + 10 + (doTipo ? 20 : 0), doTipo });
    else {
      if (doTipo) tipos.push({ ...it, pontos: 26 + soma, doTipo });
      if (qs.length >= 3 && bateu >= Math.ceil(qs.length * 0.66)) parciais.push({ ...it, pontos: soma });
    }
  }
  // Nenhum produto do tipo tem todas as palavras (os cabos não têm "vassoura" no nome):
  // entram os do tipo do mesmo departamento dos achados, logo depois deles e antes de quem só cita o tipo.
  if (res.length && !res.some((r) => r.doTipo)) {
    const deps = new Set(res.map((r) => r.categoria).filter(Boolean));
    for (const t of tipos) if (deps.has(t.categoria)) res.push(t);
  }
  const lista = res.length ? res : parciais;
  return lista.sort((a, b) => b.pontos - a.pontos || a.nome.localeCompare(b.nome, 'pt')).slice(0, max);
}

/** Tem estoque para vender agora (prioridade na vitrine e na busca). */
export function temEstoque(p) {
  if (p?.compravel !== true || p?.disponibilidade !== 'disponivel') return false;
  // Com a quantidade ligada no G360, "0" = acabou.
  return p.quantidade_disponivel === null || p.quantidade_disponivel === undefined || Number(p.quantidade_disponivel) > 0;
}
