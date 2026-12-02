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
  if (acao.startsWith("kits_")) return executarKits(acao, d, op);
  return [400, { mensagem: "Ação desconhecida." }];
}

/* ---------- Kits do portal (02/12/2026): a equipe monta o kit no painel. Kit do portal tem id negativo e não
   existe no G360: no pedido, o portal manda só as peças. Kit "do G360" usa o produto kit do G360 só para
   nome, foto e lugar no catálogo. A ficha de exibição (nome, departamento, seção) do kit do portal fica em
   portal_produtos_exibicao, com o código do kit, para ele aparecer no departamento, na seção e na busca. ---------- */
const codigoKit = /^[A-Z0-9][A-Z0-9_-]{1,38}$/;
async function executarKits(acao: string, d: Record<string, unknown>, op: number): Promise<[number, unknown]> {
  if (acao === "kits_listar") {
    const { data: ks, error } = await admin.from("portal_kits").select("kit_produto_id, kit_codigo, nome, pecas, ativo, categoria, secao, descricao, foto, atualizado_em")
      .eq("loja", loja).order("nome").limit(500);
    if (error) throw error;
    return [200, { dados: ks ?? [] }];
  }
  if (acao === "kits_foto_url") {
    const ext = ({ "image/jpeg": "jpg", "image/webp": "webp", "image/png": "png" } as Record<string, string>)[texto(d.tipo, 20)];
    const tam = Number(d.tamanho);
    if (!ext || !(tam > 0 && tam <= 3 * 1024 * 1024)) return [400, { mensagem: "Envie a foto em JPG, PNG ou WebP, com até 3 MB." }];
    const caminho = `${loja}/${crypto.randomUUID()}.${ext}`;
    const { data: u, error } = await admin.storage.from("portal-kits").createSignedUploadUrl(caminho);
    if (error) throw error;
    return [200, { dados: { caminho, token: u.token } }];
  }
  if (acao === "kits_salvar") {
    let id = Number(d.kit_produto_id);
    const doG360 = Number.isSafeInteger(id) && id > 0;
    const nome = texto(d.nome, 160);
    const pecasEntrada = Array.isArray(d.pecas) ? d.pecas.slice(0, 11) : [];
    const pecas = pecasEntrada.map((x) => x as Record<string, unknown>).map((x) => ({
      produto_id: Number(x.produto_id), codigo: texto(x.codigo, 40), nome: texto(x.nome, 160), quantidade: texto(String(x.quantidade ?? ""), 4),
    }));
    if (!pecas.length || pecas.length > 10) return [400, { mensagem: "O kit precisa de 1 a 10 peças." }];
    if (pecas.some((x) => !Number.isSafeInteger(x.produto_id) || x.produto_id <= 0 || !/^[1-9][0-9]{0,3}$/.test(x.quantidade))) return [400, { mensagem: "Cada peça precisa de um produto do G360 e de uma quantidade inteira." }];
    if (new Set(pecas.map((x) => x.produto_id)).size !== pecas.length) return [400, { mensagem: "A mesma peça apareceu duas vezes: some a quantidade numa linha só." }];
    if (doG360 && pecas.some((x) => x.produto_id === id)) return [400, { mensagem: "O kit não pode ser peça dele mesmo." }];
    if (nome.length < 2) return [400, { mensagem: "Digite o nome do kit." }];
    const categoria = texto(d.categoria, 40) || null; const secao = texto(d.secao, 40) || null;
    const descricao = texto(d.descricao, 1500) || null;
    const foto = texto(d.foto, 120);
    if (foto && !new RegExp(`^${loja}/[0-9a-f-]{36}\\.(jpg|webp|png)$`).test(foto)) return [400, { mensagem: "Foto inválida." }];
    let codigo = texto(d.kit_codigo, 40).toUpperCase();
    if (!doG360) {
      if (!categoria) return [400, { mensagem: "Escolha o departamento do kit." }];
      if (!codigo) codigo = `KITP${Date.now().toString(36).toUpperCase().slice(-6)}`;
      if (!codigoKit.test(codigo)) return [400, { mensagem: "O código do kit pode ter letras, números, - e _ (2 a 39)." }];
      // O código não pode ser de um produto do portal que não é este kit.
      const { data: igual } = await admin.from("portal_produtos_exibicao").select("produto_id").eq("loja", loja).eq("codigo", codigo).maybeSingle();
      if (igual && Number(igual.produto_id) !== id) return [409, { mensagem: "Já existe um produto com este código. Escolha outro." }];
      if (!(Number.isSafeInteger(id) && id < 0)) {
        const { data: novo, error: en } = await admin.rpc("portal_kits_novo_id");
        if (en) throw en;
        id = Number(novo);
      }
    } else if (!codigo) return [400, { mensagem: "Informe o código do kit do G360." }];
    const { data: antes } = await admin.from("portal_kits").select("foto, kit_codigo").eq("loja", loja).eq("kit_produto_id", id).maybeSingle();
    const linha = { loja, kit_produto_id: id, kit_codigo: codigo, nome, pecas, ativo: d.ativo !== false, categoria: doG360 ? null : categoria,
      secao: doG360 ? null : secao, descricao: doG360 ? null : descricao, foto: doG360 ? null : (foto || null), criado_por: op, atualizado_em: new Date().toISOString() };
    const { error } = await admin.from("portal_kits").upsert(linha, { onConflict: "loja,kit_produto_id" });
    if (error) throw error;
    if (!doG360) {
      if (antes?.kit_codigo && antes.kit_codigo !== codigo) await admin.from("portal_produtos_exibicao").delete().eq("loja", loja).eq("codigo", antes.kit_codigo).eq("produto_id", id);
      const { error: ee } = await admin.from("portal_produtos_exibicao").upsert({ loja, codigo, produto_id: id, nome, categoria, secao, descricao,
        origem: "equipe", oculto: d.ativo === false, atualizado_em: new Date().toISOString() }, { onConflict: "loja,codigo" });
      if (ee) throw ee;
      if (antes?.foto && antes.foto !== (foto || null)) await admin.storage.from("portal-kits").remove([antes.foto]);
    }
    return [200, { ok: true, kit_produto_id: id, kit_codigo: codigo }];
  }
  if (acao === "kits_apagar") {
    const id = Number(d.kit_produto_id);
    if (!Number.isSafeInteger(id) || id === 0) return [400, { mensagem: "Kit inválido." }];
    const { data: k, error } = await admin.from("portal_kits").delete().eq("loja", loja).eq("kit_produto_id", id).select("kit_codigo, foto");
    if (error) throw error;
    if (id < 0) {
      if (k?.[0]?.kit_codigo) await admin.from("portal_produtos_exibicao").delete().eq("loja", loja).eq("codigo", k[0].kit_codigo).eq("produto_id", id);
      if (k?.[0]?.foto) await admin.storage.from("portal-kits").remove([k[0].foto]);
    }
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
