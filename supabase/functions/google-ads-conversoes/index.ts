/* =====================================================================
   google-ads-conversoes — lista de conversões do portal para o Google Ads (09/12/2026)

   O Google Ads busca este endereço uma vez por dia (Metas → Conversões → Uploads → Programações, fonte HTTPS)
   e importa os cadastros e pedidos de quem chegou pelo anúncio. Não precisa de token de desenvolvedor da API.

   GET, com usuário e senha (autenticação básica): segredos GADS_CSV_USUARIO e GADS_CSV_SENHA.
   Devolve CSV no modelo de importação de conversões por clique do Google:
     Parameters:TimeZone=America/Sao_Paulo
     Google Click ID,Conversion Name,Conversion Time,Conversion Value,Conversion Currency
   Nomes das conversões (têm de ser iguais aos do Google Ads): GADS_NOME_CADASTRO (padrão "Portal - Cadastro")
   e GADS_NOME_PEDIDO (padrão "Portal - Pedido").
   Vão os últimos 14 dias (?dias=1..60). O Google ignora a mesma conversão enviada de novo.
   Só cliques com gclid: os de iPhone (gbraid/wbraid) ficam guardados, mas este modelo de arquivo não os aceita.
   Segredos também usados: G360_LOJA, SUPABASE_URL, SUPABASE_SECRET_KEYS.
   ===================================================================== */
import { createClient } from "npm:@supabase/supabase-js@2.119.0";

function obrigatoria(nome: string): string {
  const v = Deno.env.get(nome)?.trim();
  if (!v || v === "<preencha>") throw new Error(`Configure ${nome}`);
  return v;
}
const LOJA = obrigatoria("G360_LOJA");
const admin = createClient(obrigatoria("SUPABASE_URL"), JSON.parse(obrigatoria("SUPABASE_SECRET_KEYS")).default as string, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});
const NOMES: Record<string, string> = {
  cadastro: Deno.env.get("GADS_NOME_CADASTRO")?.trim() || "Portal - Cadastro",
  pedido: Deno.env.get("GADS_NOME_PEDIDO")?.trim() || "Portal - Pedido",
};

const enc = new TextEncoder();
async function igual(a: string, b: string): Promise<boolean> {
  // Compara pelo hash (mesmo tamanho), sem atalho que revele a senha pelo tempo de resposta.
  const [x, y] = await Promise.all([a, b].map(async (t) => new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(t)))));
  let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}
async function autorizado(req: Request): Promise<boolean> {
  // Lidos a cada acesso: um segredo novo vale na hora, sem esperar a função reiniciar.
  const USUARIO = Deno.env.get("GADS_CSV_USUARIO")?.trim() ?? "";
  const SENHA = Deno.env.get("GADS_CSV_SENHA")?.trim() ?? "";
  if (USUARIO.length < 3 || SENHA.length < 12) { console.warn("google-ads-conversoes: segredos ausentes ou senha curta", USUARIO.length >= 3, SENHA.length >= 12); return false; }
  const h = req.headers.get("Authorization") ?? "";
  if (!h.startsWith("Basic ")) return false;
  let txt = "";
  try { txt = atob(h.slice(6).trim()); } catch { return false; }
  const i = txt.indexOf(":"); if (i < 0) return false;
  const [u, s] = [txt.slice(0, i), txt.slice(i + 1)];
  const ok = (await igual(u, USUARIO)) && (await igual(s, SENHA));
  if (!ok) console.warn("google-ads-conversoes: usuário ou senha não conferem");
  return ok;
}

/** Data e hora em Brasília, no formato aaaa-MM-dd HH:mm:ss que o Google pede. */
const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
function horaBrasilia(iso: string): string {
  const p = Object.fromEntries(fmt.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}
const celula = (v: string) => /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;

Deno.serve(async (req) => {
  const h = new Headers({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  if (req.method !== "GET" && req.method !== "HEAD") return new Response(null, { status: 405, headers: h });
  if (!(await autorizado(req))) {
    h.set("WWW-Authenticate", 'Basic realm="Conversoes do portal", charset="UTF-8"');
    return new Response("Acesso negado", { status: 401, headers: h });
  }
  const dias = Math.min(60, Math.max(1, Number(new URL(req.url).searchParams.get("dias")) || 14));
  const { data, error } = await admin.from("google_ads_conversoes")
    .select("conversao, gclid, valor, convertido_em")
    .eq("loja", LOJA).not("gclid", "is", null)
    .gte("convertido_em", new Date(Date.now() - dias * 86400_000).toISOString())
    .order("convertido_em", { ascending: true }).limit(5000);
  if (error) {
    console.warn("google-ads-conversoes: leitura falhou", error.code ?? "");
    return new Response("Erro ao ler as conversões", { status: 503, headers: h });
  }
  const linhas = [
    "Parameters:TimeZone=America/Sao_Paulo",
    "Google Click ID,Conversion Name,Conversion Time,Conversion Value,Conversion Currency",
    ...(data ?? []).map((r) => [
      celula(String(r.gclid)), celula(NOMES[r.conversao] ?? r.conversao), horaBrasilia(r.convertido_em),
      r.conversao === "pedido" && r.valor != null ? Number(r.valor).toFixed(2) : "", r.conversao === "pedido" ? "BRL" : "",
    ].join(",")),
  ];
  console.log("google-ads-conversoes: entregues", data?.length ?? 0, `(${dias} dias)`);
  h.set("Content-Type", "text/csv; charset=utf-8");
  h.set("Content-Disposition", 'inline; filename="conversoes-portal.csv"');
  return new Response(req.method === "HEAD" ? null : linhas.join("\r\n") + "\r\n", { status: 200, headers: h });
});
