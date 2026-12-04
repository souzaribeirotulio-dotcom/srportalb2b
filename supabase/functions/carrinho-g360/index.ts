/* =====================================================================
   Função carrinho-g360: Pedidos do WhatsApp (painel, em teste desde 04/12/2026).
   A equipe põe os itens montados pela IA no carrinho do cliente no portal
   (tabela portal_carrinhos, a mesma que o portal do cliente lê ao entrar).
   O cliente confere e confirma; o pedido segue o caminho normal até o G360.

   O operador é conferido com GET operadores/me (token do painel, nunca guardado)
   e precisa estar em PEDIDOS_WHATSAPP_USUARIOS (padrão: TULIO) enquanto a tela
   está em teste. Soma com o que já estava no carrinho. Não guarda preço.
   Usa os segredos que o projeto já tem (G360_BASE_URL, G360_LOJA,
   PORTAL_ORIGENS, SUPABASE_URL, SUPABASE_SECRET_KEYS).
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
const liberados = new Set((Deno.env.get("PEDIDOS_WHATSAPP_USUARIOS") || "TULIO").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean));
const tokenOperador = /^op_[A-Za-z0-9_-]{43}$/;
const qtd = /^[0-9]{1,7}(\.[0-9]{1,4})?$/;
const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
// Soma em décimos de milésimo (texto -> inteiro), sem ponto flutuante.
const paraInt = (q: string) => { const [i, f = ""] = q.split("."); return BigInt(i) * 10000n + BigInt((f + "0000").slice(0, 4)); };
const paraTxt = (n: bigint) => { const i = n / 10000n; const f = (n % 10000n).toString().padStart(4, "0").replace(/0+$/, ""); return f ? `${i}.${f}` : `${i}`; };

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
    if (t.length > 100_000) return json(413, { mensagem: "Pedido grande demais." });
    corpo = JSON.parse(t);
  } catch { return json(400, { mensagem: "Pedido inválido." }); }
  const token = typeof corpo.token === "string" ? corpo.token : "";
  if (!tokenOperador.test(token)) return json(401, { mensagem: "Sua sessão do painel terminou. Entre novamente." });

  let usuario = "";
  try {
    const r = await fetch(`${api.href.replace(/\/$/, "")}/b2b/v1/lojas/${loja}/operadores/me`, { headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(10_000) });
    if (r.status === 401) { await r.body?.cancel(); return json(401, { mensagem: "Sua sessão do painel terminou. Entre novamente." }); }
    if (!r.ok) { await r.body?.cancel(); throw new Error(`api ${r.status}`); }
    usuario = String((await r.json())?.dados?.operador?.usuario ?? "").trim().toUpperCase();
  } catch (e) {
    console.warn("carrinho-g360: conferência falhou:", String((e as Error)?.message ?? e).slice(0, 120));
    return json(503, { mensagem: "Não foi possível conferir o acesso agora. Tente de novo em instantes." });
  }
  if (!liberados.has(usuario)) return json(403, { mensagem: "Pedidos do WhatsApp ainda está em teste e não foi liberado para o seu usuário." });

  const comprador = Number(corpo.comprador);
  if (!Number.isSafeInteger(comprador) || comprador <= 0) return json(400, { mensagem: "Cliente inválido." });
  const novos = (Array.isArray(corpo.linhas) ? corpo.linhas : []).slice(0, 100).map((l: Record<string, unknown>) => ({
    produto_id: Number(l?.produto_id), unidade: null, quantidade: String(l?.quantidade ?? ""),
    nome: texto(l?.nome, 200), codigo: texto(l?.codigo, 40), unidadeNome: texto(l?.unidadeNome, 20) || "UN",
  })).filter((l) => Number.isSafeInteger(l.produto_id) && l.produto_id > 0 && qtd.test(l.quantidade) && Number(l.quantidade) > 0);
  if (!novos.length) return json(400, { mensagem: "Nenhum item com produto e quantidade para mandar." });

  try {
    const { data: atual, error: e1 } = await admin.from("portal_carrinhos").select("linhas").eq("loja", loja).eq("comprador_codigo", comprador).maybeSingle();
    if (e1) throw e1;
    const linhas: Record<string, unknown>[] = Array.isArray(atual?.linhas) ? [...atual.linhas] : [];
    for (const n of novos) {
      const ja = linhas.find((l) => Number(l.produto_id) === n.produto_id && (l.unidade ?? null) === null);
      if (ja && qtd.test(String(ja.quantidade))) {
        const soma = paraTxt(paraInt(String(ja.quantidade)) + paraInt(n.quantidade));
        if (!qtd.test(soma)) return json(400, { mensagem: `Quantidade grande demais para ${n.codigo || n.produto_id}.` });
        ja.quantidade = soma;
      } else linhas.push(n);
    }
    if (linhas.length > 100) return json(400, { mensagem: "O carrinho do cliente passaria de 100 itens." });
    const { error: e2 } = await admin.from("portal_carrinhos").upsert({ loja, comprador_codigo: comprador, linhas, em: Date.now(), atualizado_em: new Date().toISOString() }, { onConflict: "loja,comprador_codigo" });
    if (e2) throw e2;
    return json(200, { dados: { itens: linhas.length } });
  } catch (e) {
    console.warn("carrinho-g360: falha no banco", String((e as { code?: string })?.code ?? ""), String((e as Error)?.message ?? "").slice(0, 160));
    return json(500, { mensagem: "Não foi possível pôr no carrinho agora. Tente de novo em instantes." });
  }
});
