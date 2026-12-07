/* =====================================================================
   Função promocoes-g360: lista das promoções do comprador logado, para a aba Ofertas do portal
   (CLAUDE.md, seção 8, "Página de promoções"; contrato openapi-integracoes-promocoes.yaml).

   POST (só Content-Type, origens de PORTAL_ORIGENS), corpo: {token} — o token da API do comprador.
   1. Confere o comprador com GET me (guardado 1 min pelo hash do token, nunca pelo token aberto).
      O cliente da consulta é sempre o comprador.codigo dessa resposta: qualquer outro campo do corpo é ignorado.
   2. Chama GET integracoes/v1/empresas/{empresa}/promocoes?cliente=... na API das integrações,
      percorrendo todas as páginas (limite 50). A chave das integrações fica só aqui.
   3. Devolve só o que identifica cada item: código e nome da promoção, término, produto e unidade_id.
      Valor, meta e limite ficam de fora: o preço que vale é o do catálogo (bloco promocao).
      A lista fica guardada 2 minutos por comprador.
   Respostas: 200 {dados: {itens: [...]}} · 401 sessão inválida · 503 promoções indisponíveis.
   Segredos: G360_BASE_URL, G360_LOJA, PORTAL_ORIGENS (os mesmos da ponte-g360) e os da API das integrações:
   G360_INTEGRACOES_URL, G360_EMPRESA, G360_INTEGRACOES_CHAVE. Sem eles, responde 503.
   Nada do token nem da chave vai para log.
   ===================================================================== */

function obrigatoria(nome: string): string {
  const v = Deno.env.get(nome)?.trim();
  if (!v || v === "<preencha>") throw new Error(`Configure ${nome}`);
  return v;
}
function opcional(nome: string): string {
  const v = Deno.env.get(nome)?.trim() ?? "";
  return v === "<preencha>" ? "" : v;
}
const API = obrigatoria("G360_BASE_URL").replace(/\/$/, "");
const LOJA = obrigatoria("G360_LOJA");
if (!/^[a-f0-9]{16}$/.test(LOJA)) throw new Error("Configure G360_LOJA");
const ORIGENS = new Set(obrigatoria("PORTAL_ORIGENS").split(",").map((o) => o.trim()));
const INT_URL = opcional("G360_INTEGRACOES_URL").replace(/\/$/, "");
const EMPRESA = opcional("G360_EMPRESA");
const INT_CHAVE = opcional("G360_INTEGRACOES_CHAVE");
const integracaoPronta = /^https:\/\//.test(INT_URL) && /^[1-9][0-9]{0,9}$/.test(EMPRESA) && INT_CHAVE.length >= 8;

const tokenComprador = /^[A-Za-z0-9_-]{20,200}$/;
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (t: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));

/** Código do comprador pelo GET me. null = sessão recusada (401). */
const mes = new Map<string, { ate: number; codigo: number }>();
async function comprador(token: string): Promise<number | null> {
  const h = await sha(`${LOJA}:${token}`);
  const c = mes.get(h);
  if (c && c.ate > Date.now()) return c.codigo;
  const r = await fetch(`${API}/b2b/v1/lojas/${LOJA}/me`, { headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(10_000) });
  if (r.status === 401) { mes.delete(h); await r.body?.cancel(); return null; }
  if (!r.ok) { await r.body?.cancel(); throw new Error(`me ${r.status}`); }
  const codigo = (await r.json())?.dados?.comprador?.codigo;
  if (!Number.isSafeInteger(codigo) || codigo <= 0) throw new Error("me sem codigo");
  mes.set(h, { ate: Date.now() + 60_000, codigo });
  if (mes.size > 1000) for (const [k, x] of mes) if (x.ate < Date.now()) mes.delete(k);
  return codigo;
}

type Item = { promocao: number; nome: string | null; fim: { data: string; hora: string | null }; produto: number; unidade_id: string | null };
const listas = new Map<number, { ate: number; itens: Item[] }>();
const MAX_PAGINAS = 40;

function fimValido(f: unknown): { data: string; hora: string | null } | null {
  const o = f as { data?: unknown; hora?: unknown } | null;
  if (!o || typeof o.data !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(o.data)) return null;
  return { data: o.data, hora: typeof o.hora === "string" && /^[0-2][0-9]:[0-5][0-9]$/.test(o.hora) ? o.hora : null };
}

async function promocoes(cliente: number): Promise<Item[]> {
  const g = listas.get(cliente);
  if (g && g.ate > Date.now()) return g.itens;
  const itens: Item[] = []; const vistos = new Set<string>();
  let pagina = 1; let paginas = 1;
  do {
    const u = new URL(`${INT_URL}/integracoes/v1/empresas/${EMPRESA}/promocoes`);
    u.searchParams.set("cliente", String(cliente)); u.searchParams.set("pagina", String(pagina)); u.searchParams.set("limite", "50");
    const r = await fetch(u, { headers: { Authorization: `Bearer ${INT_CHAVE}`, Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(15_000) });
    const j = await r.json().catch(() => null) as Record<string, any> | null;
    if (!r.ok) {
      // Só o status e o código do erro (sem a chave nem o corpo).
      console.warn("promocoes-g360: integracoes recusou", r.status, String(j?.erro?.codigo ?? j?.codigo ?? "").slice(0, 40), String(j?.request_id ?? "").slice(0, 60));
      throw new Error(`integracoes ${r.status}`);
    }
    for (const pr of Array.isArray(j?.dados?.promocoes) ? j!.dados.promocoes : []) {
      const codigo = Number(pr?.promocao); if (!Number.isSafeInteger(codigo)) continue;
      const nome = typeof pr?.nome === "string" ? pr.nome.slice(0, 120) : null;
      for (const it of Array.isArray(pr?.itens) ? pr.itens : []) {
        const produto = Number(it?.produto); if (!Number.isSafeInteger(produto) || produto <= 0) continue;
        const unidade_id = typeof it?.unidade_id === "string" && it.unidade_id ? it.unidade_id.slice(0, 20) : null;
        const fim = fimValido(it?.fim) ?? fimValido(pr?.fim); if (!fim) continue;
        const k = `${produto}|${unidade_id ?? ""}`; if (vistos.has(k)) continue; vistos.add(k);
        itens.push({ promocao: codigo, nome, fim, produto, unidade_id });
      }
    }
    paginas = Math.min(MAX_PAGINAS, Math.max(1, Math.ceil(Number(j?.paginacao?.total ?? 0) / 50)));
    pagina += 1;
  } while (pagina <= paginas);
  listas.set(cliente, { ate: Date.now() + 120_000, itens });
  if (listas.size > 1000) for (const [k, x] of listas) if (x.ate < Date.now()) listas.delete(k);
  return itens;
}

Deno.serve(async (req) => {
  const origem = req.headers.get("Origin") ?? "";
  if (!ORIGENS.has(origem)) return new Response(null, { status: 403 });
  const h = new Headers({ "Access-Control-Allow-Origin": origem, Vary: "Origin", "Cache-Control": "no-store", "Content-Type": "application/json" });
  if (req.method === "OPTIONS") {
    h.set("Access-Control-Allow-Headers", "Content-Type"); h.set("Access-Control-Allow-Methods", "POST, OPTIONS"); h.set("Access-Control-Max-Age", "600");
    return new Response(null, { status: 204, headers: h });
  }
  const resp = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: h });
  if (req.method !== "POST") return resp(405, { mensagem: "Método não aceito." });
  let corpo: Record<string, unknown> | null = null;
  try { const t = await req.text(); if (t.length <= 2000) corpo = JSON.parse(t); } catch { /* corpo inválido */ }
  const token = typeof corpo?.token === "string" && tokenComprador.test(corpo.token) && !corpo.token.startsWith("op_") ? corpo.token : "";
  if (!token) return resp(401, { mensagem: "Sessão inválida. Entre novamente." });
  if (!integracaoPronta) { console.warn("promocoes-g360: faltam os segredos da API das integrações"); return resp(503, { mensagem: "Promoções indisponíveis no momento." }); }
  try {
    const cliente = await comprador(token);
    if (cliente === null) return resp(401, { mensagem: "Sessão inválida. Entre novamente." });
    const itens = await promocoes(cliente);
    console.log("promocoes-g360: ok", itens.length, "itens");
    return resp(200, { dados: { itens } });
  } catch (e) {
    console.warn("promocoes-g360: falha", String((e as Error)?.message ?? "").slice(0, 80));
    return resp(503, { mensagem: "Promoções indisponíveis no momento." });
  }
});
