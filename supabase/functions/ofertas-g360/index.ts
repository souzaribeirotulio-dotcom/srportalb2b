/* =====================================================================
   Função ofertas-g360: limite por cliente nas ofertas (decisão da Souza Ribeiro em 30/11/2026).
   Aba Ofertas do painel: a equipe define o máximo que cada cliente pode levar de um produto num período.

   O navegador manda o token do operador (op_...); a função confere o operador na API do G360
   (GET operadores/me) e as permissões do painel (painel_permissoes_efetivas): Produtos ("prod") ou
   administrador ("permissoes"). Só então grava em portal_oferta_limite com a chave secreta, recortada pela loja.
   Nada do token é registrado em log. Segredos: os mesmos da painel-g360.
   ===================================================================== */
import { createClient } from "npm:@supabase/supabase-js@2.119.0";

function obrigatoria(nome: string): string {
  const v = Deno.env.get(nome)?.trim();
  if (!v || v === "<preencha>") throw new Error(`Configure ${nome}`);
  return v;
}
const api = new URL(obrigatoria("G360_BASE_URL"));
const loja = obrigatoria("G360_LOJA");
if (!/^[a-f0-9]{16}$/.test(loja)) throw new Error("Configure G360_LOJA");
const origens = new Set(obrigatoria("PORTAL_ORIGENS").split(",").map((o) => o.trim()));
const chave = JSON.parse(obrigatoria("SUPABASE_SECRET_KEYS")).default as string;
const admin = createClient(obrigatoria("SUPABASE_URL"), chave, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});

const tokenOperador = /^op_[A-Za-z0-9_-]{43}$/;
const operadores = new Map<string, { ate: number; codigo: number }>();
async function resumo(t: string): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))), (b) => b.toString(16).padStart(2, "0")).join("");
}
/** Código do operador pelo GET operadores/me (guardado 1 min pelo hash do token). null = sessão encerrada. */
async function operador(token: string): Promise<number | null> {
  const h = await resumo(token);
  const c = operadores.get(h);
  if (c && c.ate > Date.now()) return c.codigo;
  const r = await fetch(`${api.href.replace(/\/$/, "")}/b2b/v1/lojas/${loja}/operadores/me`, {
    headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(10_000),
  });
  if (r.status === 401) { operadores.delete(h); await r.body?.cancel(); return null; }
  if (!r.ok) { await r.body?.cancel(); throw new Error(`api ${r.status}`); }
  const codigo = (await r.json())?.dados?.operador?.codigo;
  if (!Number.isSafeInteger(codigo)) throw new Error("me sem operador");
  operadores.set(h, { ate: Date.now() + 60_000, codigo });
  if (operadores.size > 500) for (const [k, x] of operadores) if (x.ate < Date.now()) operadores.delete(k);
  return codigo;
}

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const data = /^\d{4}-\d{2}-\d{2}$/;
const hoje = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10); // Brasília

async function executar(acao: string, d: Record<string, unknown>, op: number): Promise<[number, unknown]> {
  if (acao === "listar") {
    // Os de agora e os futuros, mais os que terminaram nos últimos 30 dias (para reaproveitar).
    const corte = new Date(Date.now() - 33 * 86400_000).toISOString().slice(0, 10);
    const { data: ls, error } = await admin.from("portal_oferta_limite").select("produto_id, codigo, nome, maximo, inicio, fim, atualizado_em")
      .eq("loja", loja).gte("fim", corte).order("fim", { ascending: false }).limit(500);
    if (error) throw error;
    return [200, { dados: ls ?? [], hoje: hoje() }];
  }
  if (acao === "salvar") {
    const produto = Number(d.produto_id);
    const maximo = texto(String(d.maximo ?? ""), 16).replace(",", ".");
    const inicio = texto(d.inicio, 10); const fim = texto(d.fim, 10);
    if (!Number.isSafeInteger(produto) || produto <= 0) return [400, { mensagem: "Escolha o produto." }];
    if (!/^[0-9]{1,7}(\.[0-9]{1,4})?$/.test(maximo) || Number(maximo) <= 0) return [400, { mensagem: "Digite o máximo por cliente (um número maior que zero)." }];
    if (!data.test(inicio) || !data.test(fim)) return [400, { mensagem: "Escolha as datas de início e fim." }];
    if (fim < inicio) return [400, { mensagem: "A data de fim tem de ser depois do início." }];
    const { error } = await admin.from("portal_oferta_limite").upsert({ loja, produto_id: produto, maximo, inicio, fim,
      nome: texto(d.nome, 160) || null, codigo: texto(d.codigo, 40) || null, definido_por: op, atualizado_em: new Date().toISOString() }, { onConflict: "loja,produto_id" });
    if (error) throw error;
    return [200, { ok: true }];
  }
  if (acao === "remover") {
    const produto = Number(d.produto_id);
    if (!Number.isSafeInteger(produto) || produto <= 0) return [400, { mensagem: "Produto inválido." }];
    const { error } = await admin.from("portal_oferta_limite").delete().eq("loja", loja).eq("produto_id", produto);
    if (error) throw error;
    return [200, { ok: true }];
  }
  return [400, { mensagem: "Ação desconhecida." }];
}

Deno.serve(async (req) => {
  const origem = req.headers.get("Origin") ?? "";
  if (!origens.has(origem)) return new Response(null, { status: 403 });
  const h = new Headers({ "Access-Control-Allow-Origin": origem, Vary: "Origin", "Content-Type": "application/json", "Cache-Control": "no-store" });
  if (req.method === "OPTIONS") {
    h.set("Access-Control-Allow-Headers", "Content-Type");
    h.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    h.set("Access-Control-Max-Age", "600");
    return new Response(null, { status: 204, headers: h });
  }
  const json = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: h });
  if (req.method !== "POST") return json(405, { mensagem: "Método não permitido." });
  let corpo: Record<string, unknown>;
  try {
    const t = await req.text();
    if (t.length > 20_000) return json(413, { mensagem: "Pedido grande demais." });
    corpo = JSON.parse(t);
  } catch { return json(400, { mensagem: "Pedido inválido." }); }
  const token = typeof corpo.token === "string" ? corpo.token : "";
  if (!tokenOperador.test(token)) return json(401, { mensagem: "Sua sessão do painel terminou. Entre novamente." });
  let op: number | null;
  try {
    op = await operador(token);
    if (op === null) return json(401, { mensagem: "Sua sessão do painel terminou. Entre novamente." });
  } catch (e) {
    console.warn("ofertas-g360: conferência falhou:", String((e as Error)?.message ?? e).slice(0, 120));
    return json(503, { mensagem: "Não foi possível conferir o acesso agora. Tente de novo em instantes." });
  }
  try {
    const { data: perms, error: ep } = await admin.rpc("painel_permissoes_efetivas", { p_loja: loja, p_codigo: op });
    if (ep) throw ep;
    const lista: string[] = Array.isArray(perms) ? perms.map(String) : [];
    if (!lista.includes("permissoes") && !lista.includes("prod")) return json(403, { mensagem: "Seu usuário não tem acesso a esta área do painel." });
    const [s, b] = await executar(String(corpo.acao || ""), (corpo.dados ?? {}) as Record<string, unknown>, op);
    return json(s, b);
  } catch (e) {
    console.warn("ofertas-g360: falha no banco", String(corpo.acao || ""), String((e as { code?: string })?.code ?? ""), String((e as Error)?.message ?? "").slice(0, 160));
    return json(500, { mensagem: "Não foi possível concluir agora. Tente de novo em instantes." });
  }
});
