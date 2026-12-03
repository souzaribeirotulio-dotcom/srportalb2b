/* permissoes-g360 — permissões próprias do painel (o que cada usuário do G360 vê no painel do portal).
   Desenho do CLAUDE.md (seção 11): a tabela painel_operadores não tem política para o navegador;
   quem lê e grava é esta função, que confere o token do operador com GET operadores/me e usa o
   operador.codigo dessa resposta (nunca um código vindo do navegador). Só restringe: o que o G360
   nega continua negado. Gerenciar exige a permissão 'permissoes'.
   Ações (POST, só Content-Type, origens de PORTAL_ORIGENS; token do operador no corpo):
   - {"acao":"minhas"}  → { permissoes: [...], codigo, nome }   (também registra o operador)
   - {"acao":"listar"}  → { operadores: [{ codigo, usuario, nome, permissoes, definidas, visto_em }], chaves }
   - {"acao":"salvar","codigo":N,"permissoes":[...]} → grava as permissões de N
   - {"acao":"salvar_vendedores","codigo":N,"vendedores":[códigos]} → vendedores que N vê no painel ([] = os que o G360 libera).
     Só restringe: as funções do painel cruzam com a carteira do G360 (03/12/2026).
   - {"acao":"pre_salvar","usuario":"LOGIN","permissoes":[...]} → libera antes do primeiro acesso
   - {"acao":"pre_remover","usuario":"LOGIN"}
   - {"acao":"links_vendedor"} → { meus, todos }: link de indicação (?v=<código do vendedor no G360>). O vendedor
     vê o dele (carteira do operadores/me); quem gerencia as permissões vê os de todos (lista de vendedores do painel).
   Quem entra pela primeira vez não vê nada (padrão vazio), a não ser que já tenha sido cadastrado antes. */
import { createClient } from "npm:@supabase/supabase-js@2.119.0";

function obrigatoria(nome: string): string {
  const v = Deno.env.get(nome)?.trim();
  if (!v || v === "<preencha>") throw new Error(`Configure ${nome}`);
  return v;
}
const API = obrigatoria("G360_BASE_URL").replace(/\/$/, "");
const LOJA = obrigatoria("G360_LOJA");
const ORIGENS = new Set(obrigatoria("PORTAL_ORIGENS").split(",").map((o) => o.trim()));
const chave = JSON.parse(obrigatoria("SUPABASE_SECRET_KEYS")).default as string;
const admin = createClient(obrigatoria("SUPABASE_URL"), chave, { auth: { persistSession: false, autoRefreshToken: false } });
const CHAVES = ["visita", "cli", "neg", "prod", "cong", "mrg", "intel", "souzinha", "cfg", "ocor", "vendas", "estoque", "avisos", "executivos", "remarketing", "permissoes"];

Deno.serve(async (req) => {
  const origem = req.headers.get("Origin");
  const headers = new Headers({ "Content-Type": "application/json", "Vary": "Origin", "Cache-Control": "no-store" });
  if (!origem || !ORIGENS.has(origem)) return new Response(JSON.stringify({ mensagem: "Origem não permitida." }), { status: 403, headers });
  headers.set("Access-Control-Allow-Origin", origem);
  if (req.method === "OPTIONS") {
    headers.set("Access-Control-Allow-Headers", "Content-Type"); headers.set("Access-Control-Allow-Methods", "POST, OPTIONS"); headers.set("Access-Control-Max-Age", "600");
    return new Response(null, { status: 204, headers });
  }
  const res = (s: number, c: unknown) => new Response(JSON.stringify(c), { status: s, headers });
  if (req.method !== "POST") return res(405, { mensagem: "Use POST." });
  let corpo: Record<string, unknown>;
  try { corpo = await req.json(); } catch { return res(400, { mensagem: "Pedido inválido." }); }
  const token = typeof corpo.token === "string" ? corpo.token : "";
  if (!/^op_[A-Za-z0-9_-]{20,80}$/.test(token)) return res(401, { mensagem: "Sua sessão do painel terminou. Entre novamente." });

  try {
    const me = await fetch(`${API}/b2b/v1/lojas/${LOJA}/operadores/me`, { headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(8000) });
    if (me.status === 401) return res(401, { mensagem: "Sua sessão do painel terminou. Entre novamente." });
    if (me.status !== 200) return res(503, { mensagem: "Não foi possível conferir a sessão. Tente de novo." });
    const me_dados = (await me.json())?.dados;
    const o = me_dados?.operador;
    if (!Number.isSafeInteger(o?.codigo)) return res(503, { mensagem: "Não foi possível conferir a sessão. Tente de novo." });
    const codigo = o.codigo as number;
    const usuarioOp = String(o.usuario ?? "").trim().toUpperCase().slice(0, 60);
    await admin.from("painel_operadores").upsert({ loja: LOJA, codigo, usuario: String(o.usuario ?? "").slice(0, 60), nome: String(o.nome ?? "").slice(0, 120), visto_em: new Date().toISOString() }, { onConflict: "loja,codigo" });
    // Primeiro acesso de quem já foi cadastrado antes: aplica as permissões guardadas.
    if (usuarioOp) {
      const { data: pre } = await admin.from("painel_permissoes_pre").select("permissoes").eq("loja", LOJA).eq("usuario", usuarioOp).maybeSingle();
      if (pre) {
        const { data: atual } = await admin.from("painel_operadores").select("permissoes_definidas").eq("loja", LOJA).eq("codigo", codigo).maybeSingle();
        if (!atual?.permissoes_definidas) await admin.from("painel_operadores").update({ permissoes: pre.permissoes, permissoes_definidas: true, gestor: (pre.permissoes as string[]).includes("avisos") }).eq("loja", LOJA).eq("codigo", codigo);
        await admin.from("painel_permissoes_pre").delete().eq("loja", LOJA).eq("usuario", usuarioOp);
      }
    }
    const { data: ef, error: e0 } = await admin.rpc("painel_permissoes_efetivas", { p_loja: LOJA, p_codigo: codigo });
    if (e0) throw e0;
    const minhas: string[] = ef || [];

    if (corpo.acao === "minhas") return res(200, { permissoes: minhas, codigo, nome: o.nome ?? o.usuario ?? "" });

    if (corpo.acao === "links_vendedor") {
      const normal = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
      const rotulo = (n: string) => n.toLowerCase().replace(/(^|[\s(])\p{L}/gu, (x) => x.toUpperCase());
      const carteira = (Array.isArray(me_dados?.carteira?.vendedores) ? me_dados.carteira.vendedores : []) as Array<{ codigo?: unknown; nome?: unknown }>;
      const { data, error } = await admin.from("portal_cliente_vendedor").select("vendedor_codigo, vendedor_nome").eq("loja", LOJA).gt("vendedor_codigo", 0).limit(10000);
      if (error) throw error;
      const nomes = new Map<number, string>();
      for (const r of data ?? []) if (!nomes.has(Number(r.vendedor_codigo)) && r.vendedor_nome) nomes.set(Number(r.vendedor_codigo), String(r.vendedor_nome));
      const { data: permV } = await admin.rpc("painel_vendedores_permitidos", { p_loja: LOJA, p_codigo: codigo });
      const okV = Array.isArray(permV) && permV.length ? new Set(permV.map(Number)) : null;
      const meus = (okV && me_dados?.carteira?.restrita !== true ? [...okV] : carteira.map((v) => Number(v.codigo))).filter((c) => Number.isSafeInteger(c) && c > 0 && (!okV || okV.has(c)))
        .map((c) => ({ codigo: c, nome: rotulo(nomes.get(c) ?? String(carteira.find((v) => Number(v.codigo) === c)?.nome ?? `Vendedor ${c}`)) }));
      let todos: { codigo: number; nome: string }[] = [];
      if (minhas.includes("permissoes")) {
        const { data: pv } = await admin.from("portal_vendedores").select("nome").eq("loja", LOJA).order("ordem");
        const lista = [...nomes.entries()];
        for (const v of pv ?? []) {
          const n = normal(String(v.nome)); const p1 = n.split(" ")[0];
          const achado = lista.find(([, x]) => normal(x) === n) ?? lista.find(([, x]) => normal(x).split(" ")[0] === p1);
          if (achado && !todos.some((t) => t.codigo === achado[0])) todos.push({ codigo: achado[0], nome: String(v.nome) });
        }
        if (!todos.length) todos = lista.map(([c, x]) => ({ codigo: c, nome: rotulo(x) }));
      }
      return res(200, { meus, todos });
    }

    if (!minhas.includes("permissoes")) return res(403, { mensagem: "Só quem gerencia as permissões pode ver esta tela." });

    if (corpo.acao === "listar") {
      const { data, error } = await admin.from("painel_operadores").select("codigo, usuario, nome, permissoes, permissoes_definidas, visto_em, vendedores_permitidos").eq("loja", LOJA).order("visto_em", { ascending: false });
      if (error) throw error;
      const { data: vs } = await admin.from("portal_cliente_vendedor").select("vendedor_codigo, vendedor_nome").eq("loja", LOJA).gt("vendedor_codigo", 0).limit(10000);
      const vend = new Map<number, string>();
      for (const r of vs ?? []) if (!vend.has(Number(r.vendedor_codigo)) && r.vendedor_nome) vend.set(Number(r.vendedor_codigo), String(r.vendedor_nome));
      const { data: pad } = await admin.rpc("painel_permissoes_padrao");
      const { data: pres } = await admin.from("painel_permissoes_pre").select("usuario, permissoes, criado_em").eq("loja", LOJA).order("criado_em", { ascending: false });
      return res(200, {
        chaves: CHAVES, padrao: pad || [], eu: codigo, pre: pres || [],
        vendedores: [...vend.entries()].map(([c, n]) => ({ codigo: c, nome: n })).sort((a, b) => a.nome.localeCompare(b.nome, "pt")),
        operadores: (data || []).map((x) => ({ codigo: x.codigo, usuario: x.usuario, nome: x.nome, definidas: x.permissoes_definidas, permissoes: x.permissoes_definidas ? x.permissoes : (pad || []), visto_em: x.visto_em, vendedores: x.vendedores_permitidos || [] })),
      });
    }

    if (corpo.acao === "salvar") {
      const alvo = Number(corpo.codigo);
      const lista = Array.isArray(corpo.permissoes) ? [...new Set((corpo.permissoes as unknown[]).map(String).filter((k) => CHAVES.includes(k)))] : null;
      if (!Number.isSafeInteger(alvo) || !lista) return res(400, { mensagem: "Pedido inválido." });
      if (alvo === codigo && !lista.includes("permissoes")) return res(400, { mensagem: "Você não pode tirar de si mesmo o acesso às permissões." });
      const { data: existe } = await admin.from("painel_operadores").select("codigo").eq("loja", LOJA).eq("codigo", alvo).maybeSingle();
      if (!existe) return res(404, { mensagem: "Usuário não encontrado. Ele precisa entrar no painel uma vez." });
      // "gestor" (usado pelos avisos no celular) acompanha a permissão 'avisos'.
      const { error } = await admin.from("painel_operadores").update({ permissoes: lista, permissoes_definidas: true, gestor: lista.includes("avisos") }).eq("loja", LOJA).eq("codigo", alvo);
      if (error) throw error;
      return res(200, { ok: true, permissoes: lista });
    }

    if (corpo.acao === "salvar_vendedores") {
      const alvo = Number(corpo.codigo);
      const lista = Array.isArray(corpo.vendedores) ? [...new Set((corpo.vendedores as unknown[]).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))].slice(0, 100) : null;
      if (!Number.isSafeInteger(alvo) || !lista) return res(400, { mensagem: "Pedido inválido." });
      const { data: existe } = await admin.from("painel_operadores").select("codigo").eq("loja", LOJA).eq("codigo", alvo).maybeSingle();
      if (!existe) return res(404, { mensagem: "Usuário não encontrado. Ele precisa entrar no painel uma vez." });
      const { error } = await admin.from("painel_operadores").update({ vendedores_permitidos: lista.length ? lista : null }).eq("loja", LOJA).eq("codigo", alvo);
      if (error) throw error;
      return res(200, { ok: true, vendedores: lista });
    }

    if (corpo.acao === "pre_salvar" || corpo.acao === "pre_remover") {
      const usu = typeof corpo.usuario === "string" ? corpo.usuario.trim().toUpperCase() : "";
      if (!/^[A-Z0-9._@-]{1,60}$/.test(usu)) return res(400, { mensagem: "Digite o usuário do G360 (o mesmo do login), sem espaços." });
      if (corpo.acao === "pre_remover") {
        await admin.from("painel_permissoes_pre").delete().eq("loja", LOJA).eq("usuario", usu);
        return res(200, { ok: true });
      }
      const lista = Array.isArray(corpo.permissoes) ? [...new Set((corpo.permissoes as unknown[]).map(String).filter((k) => CHAVES.includes(k)))] : null;
      if (!lista) return res(400, { mensagem: "Pedido inválido." });
      const { data: ja } = await admin.from("painel_operadores").select("codigo").eq("loja", LOJA).ilike("usuario", usu.replace(/[_%\\]/g, "\\$&")).limit(1);
      if (ja?.length) return res(409, { mensagem: "Essa pessoa já entrou no painel. Ajuste as permissões dela na lista abaixo." });
      const { error } = await admin.from("painel_permissoes_pre").upsert({ loja: LOJA, usuario: usu, permissoes: lista, criado_por: codigo }, { onConflict: "loja,usuario" });
      if (error) throw error;
      return res(200, { ok: true });
    }

    return res(400, { mensagem: "Ação desconhecida." });
  } catch (e) {
    console.error("permissoes-g360", (e as Error)?.message ?? "erro");
    return res(503, { mensagem: "Não foi possível concluir agora. Tente de novo." });
  }
});
