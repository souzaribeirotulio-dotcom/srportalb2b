/* =====================================================================
   meta-conversoes — eventos de conversão para o Meta pela API de Conversões, sem pixel na página
   (decisão da Souza Ribeiro em 03/12/2026; o portal não carrega script de terceiros).

   POST (só Content-Type, origens de PORTAL_ORIGENS), corpo:
     {evento: "lead", documento, origem?, url?}          → Lead, uma vez por cadastro enviado há menos de 15 min
     {evento: "registro", token, origem?, url?}          → CompleteRegistration, uma vez por comprador (primeiro login)
     {evento: "checkout", token, event_id, origem?, url?} → InitiateCheckout (no máximo 1 por minuto por comprador)
     {evento: "compra", token, pedido_id, origem?, url?} → Purchase com o valor e os itens lidos de GET pedidos/{id}
     {evento: "pagina", titulo?, origem?, url?}          → PageView (Meta) e page_view (GA4); sem token, no máximo 1 por endereço a cada 10 s por IP
   O navegador nunca manda valor: o da compra vem da API com o token do próprio comprador.
   Vai ao Meta: hash do código do cliente (external_id), IP, navegador e o clique do anúncio (fbc).
   Nunca vai: CPF/CNPJ, nome, token. Nada disso vai para log.
   Correspondência (10/12/2026, decisão da Souza Ribeiro): e-mail, telefone/WhatsApp, cidade, UF, CEP e país do cadastro
   vão ao Meta SÓ como hash SHA-256 (em, ph, ct, st, zp, country), nos eventos de cadastro, checkout e compra — nunca abertos
   e nunca em log. Lidos de portal_cadastros pelo documento (Lead) ou pelo código do comprador (os demais).
   Google Analytics 4 (04/12/2026): os mesmos eventos vão também ao GA4 pelo Measurement Protocol, sem tag na página
   (generate_lead, sign_up, begin_checkout, purchase e page_view), com o client_id que o portal guarda no próprio navegador e
   o user_id = hash do código do cliente. Segredos GA4_MEASUREMENT_ID e GA4_API_SECRET (sem eles, só o Meta).
   Google Ads (09/12/2026): com o clique do anúncio (google: {gclid|gbraid|wbraid, ts}), cadastro e pedido ficam anotados
   em google_ads_conversoes para a função google-ads-conversoes (importação off-line agendada no Google Ads).
   Segredos: META_PIXEL_ID, META_CAPI_TOKEN, META_TEST_EVENT_CODE (opcional, só nos testes),
   e os mesmos da painel-g360 (G360_BASE_URL, G360_LOJA, PORTAL_ORIGENS, SUPABASE_*).
   Responde sempre 204 ao navegador (a medição nunca atrapalha a compra).
   ===================================================================== */
import { createClient } from "npm:@supabase/supabase-js@2.119.0";

function obrigatoria(nome: string): string {
  const v = Deno.env.get(nome)?.trim();
  if (!v || v === "<preencha>") throw new Error(`Configure ${nome}`);
  return v;
}
const API = obrigatoria("G360_BASE_URL").replace(/\/$/, "");
const LOJA = obrigatoria("G360_LOJA");
const ORIGENS = new Set(obrigatoria("PORTAL_ORIGENS").split(",").map((o) => o.trim()));
const admin = createClient(obrigatoria("SUPABASE_URL"), JSON.parse(obrigatoria("SUPABASE_SECRET_KEYS")).default as string, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});
const PIXEL = Deno.env.get("META_PIXEL_ID")?.trim() ?? "";
const TOKEN_META = Deno.env.get("META_CAPI_TOKEN")?.trim() ?? "";
const TESTE = Deno.env.get("META_TEST_EVENT_CODE")?.trim() ?? "";
const VERSAO = Deno.env.get("META_GRAPH_VERSION")?.trim() || "v23.0";
const base = `${API}/b2b/v1/lojas/${LOJA}/`;
const GA4_ID = Deno.env.get("GA4_MEASUREMENT_ID")?.trim() ?? "";
const GA4_SECRET = Deno.env.get("GA4_API_SECRET")?.trim() ?? "";
const ga4Ligado = /^G-[A-Z0-9]{4,20}$/.test(GA4_ID) && GA4_SECRET.length >= 8;

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (t: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
const tokenComprador = /^[A-Za-z0-9_-]{20,200}$/;

/** Código do comprador pelo GET me (guardado 1 min pelo hash do token). null = sessão inválida. */
const mes = new Map<string, { ate: number; codigo: number }>();
async function comprador(token: string): Promise<number | null> {
  const h = await sha(token); const c = mes.get(h);
  if (c && c.ate > Date.now()) return c.codigo;
  const r = await fetch(base + "me", { headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(10_000) });
  if (!r.ok) {
    const j = await r.json().catch(() => null) as { erro?: { codigo?: string } } | null;
    console.warn("meta-conversoes: GET me recusou", r.status, j?.erro?.codigo ?? "");
    return null;
  }
  const codigo = (await r.json())?.dados?.comprador?.codigo;
  if (!Number.isSafeInteger(codigo)) return null;
  mes.set(h, { ate: Date.now() + 60_000, codigo });
  if (mes.size > 500) for (const [k, x] of mes) if (x.ate < Date.now()) mes.delete(k);
  return codigo;
}

/** Anota um evento que só pode ir uma vez. false = já tinha ido. */
async function primeiraVez(chave: string, evento: string): Promise<boolean> {
  const { error } = await admin.from("portal_meta_eventos").insert({ loja: LOJA, chave, evento });
  return !error;
}
const recentes = new Map<string, number>();
const paginasRecentes = new Map<string, number>();

type Origem = { fbclid?: unknown; ts?: unknown };
function fbc(o: Origem | undefined): string | undefined {
  const id = typeof o?.fbclid === "string" ? o.fbclid : "";
  const ts = Number(o?.ts);
  if (!/^[A-Za-z0-9_-]{10,500}$/.test(id) || !Number.isSafeInteger(ts) || ts < Date.now() - 90 * 86400_000 || ts > Date.now() + 60_000) return undefined;
  return `fb.1.${ts}.${id}`;
}
/* Google Ads (09/12/2026): o clique (gclid, ou gbraid/wbraid) vem do navegador. Cadastro e pedido de quem chegou
   pelo anúncio ficam em google_ads_conversoes, e a função google-ads-conversoes entrega ao Google Ads (importação off-line).
   Um cadastro por clique; um pedido por número de pedido. Só o clique e o valor do pedido: nada pessoal. */
type CliqueG = { gclid?: string; gbraid?: string; wbraid?: string; ts: number };
const ID_G = /^[A-Za-z0-9_-]{10,300}$/;
function lerGoogle(o: unknown): CliqueG | null {
  const g = (o ?? {}) as Record<string, unknown>;
  const ts = Number(g.ts);
  if (!Number.isSafeInteger(ts) || ts < Date.now() - 90 * 86400_000 || ts > Date.now() + 60_000) return null;
  const r: CliqueG = { ts };
  for (const k of ["gclid", "gbraid", "wbraid"] as const) if (typeof g[k] === "string" && ID_G.test(g[k] as string)) r[k] = g[k] as string;
  return r.gclid || r.gbraid || r.wbraid ? r : null;
}
async function anotarGoogle(g: CliqueG | null, conversao: "cadastro" | "pedido", chave: string, valor?: number): Promise<void> {
  if (!g) return;
  const { error } = await admin.from("google_ads_conversoes").insert({
    loja: LOJA, chave, conversao, gclid: g.gclid ?? null, gbraid: g.gbraid ?? null, wbraid: g.wbraid ?? null,
    valor: valor ?? null, clique_em: new Date(g.ts).toISOString(),
  });
  if (error && error.code !== "23505") console.warn("meta-conversoes: Google Ads não anotou", conversao, error.code ?? "");
}
/* Dados de correspondência para o Meta: normalizados como o Meta pede e enviados só como SHA-256. */
const semAcento = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function telefoneBr(t: unknown): string {
  let d = String(t ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (d.length === 10 || d.length === 11) d = "55" + d;
  return /^55\d{10,11}$/.test(d) ? d : "";
}
async function correspondencia(filtro: { doc?: string; codigo?: number }): Promise<Record<string, string[]>> {
  try {
    let q = admin.from("portal_cadastros").select("email, whats, telefone, cep, cidade, uf").eq("loja", LOJA);
    q = filtro.doc ? q.eq("documento", filtro.doc) : q.eq("codigo_g360", filtro.codigo ?? -1);
    const { data } = await q.order("criado_em", { ascending: false }).limit(1);
    const c = data?.[0] as Record<string, string | null> | undefined;
    if (!c) return {};
    const u: Record<string, string[]> = {};
    const em = String(c.email ?? "").trim().toLowerCase();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) u.em = [await sha(em)];
    const fones = [...new Set([telefoneBr(c.whats), telefoneBr(c.telefone)].filter(Boolean))];
    if (fones.length) u.ph = await Promise.all(fones.map((f) => sha(f)));
    const ct = semAcento(String(c.cidade ?? "")).toLowerCase().replace(/[^a-z]/g, "");
    if (ct) u.ct = [await sha(ct)];
    const st = String(c.uf ?? "").trim().toLowerCase();
    if (/^[a-z]{2}$/.test(st)) u.st = [await sha(st)];
    const zp = String(c.cep ?? "").replace(/\D/g, "");
    if (zp.length === 8) u.zp = [await sha(zp)];
    u.country = [await sha("br")];
    return u;
  } catch { return {}; }
}

const idClique = (g: CliqueG) => (g.gclid ?? g.gbraid ?? g.wbraid ?? "").slice(0, 120);

function urlLimpa(u: unknown, origem: string): string {
  try { const x = new URL(String(u)); if (x.origin === origem && !x.pathname.startsWith("/definir-senha")) return x.origin + x.pathname; } catch { /* */ }
  return origem + "/";
}

async function enviarMeta(ev: Record<string, unknown>): Promise<number> {
  const r = await fetch(`https://graph.facebook.com/${VERSAO}/${PIXEL}/events`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data: [ev], access_token: TOKEN_META, ...(TESTE ? { test_event_code: TESTE } : {}) }),
    redirect: "error", signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) {
    const j = await r.json().catch(() => null) as { error?: { code?: number; message?: string } } | null;
    console.warn("meta-conversoes: Meta recusou", r.status, j?.error?.code ?? "", String(j?.error?.message ?? "").slice(0, 120));
  } else await r.body?.cancel();
  return r.status;
}

/** GA4 pelo Measurement Protocol. client_id e sessão vêm do navegador (aleatórios, sem dado pessoal). */
type Ga = { cid: string; sid?: string; uid?: string; url: string };
function lerGa(c: Record<string, unknown>, url: string): Ga | null {
  const g = (c.ga ?? {}) as Record<string, unknown>;
  const cid = typeof g.cid === "string" && /^\d{6,12}\.\d{9,13}$/.test(g.cid) ? g.cid : "";
  if (!cid) return null;
  const sid = typeof g.sid === "string" && /^\d{9,13}$/.test(g.sid) ? g.sid : undefined;
  return { cid, sid, url };
}
async function enviarGa4(ga: Ga | null, nome: string, params: Record<string, unknown> = {}): Promise<void> {
  if (!ga4Ligado || !ga) return;
  try {
    const r = await fetch(`https://www.google-analytics.com/mp/collect?measurement_id=${encodeURIComponent(GA4_ID)}&api_secret=${encodeURIComponent(GA4_SECRET)}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: ga.cid, ...(ga.uid ? { user_id: ga.uid } : {}),
        events: [{ name: nome, params: { ...params, page_location: ga.url, engagement_time_msec: 1, ...(ga.sid ? { session_id: ga.sid } : {}) } }] }),
      redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) console.warn("meta-conversoes: GA4 recusou", r.status);
    await r.body?.cancel();
  } catch (e) { console.warn("meta-conversoes: GA4 falhou", String((e as Error)?.name ?? "")); }
}
/** Manda ao Meta (se configurado) e ao GA4 (se configurado). Devolve o status do Meta, ou 200 quando só o GA4 está ligado. */
async function enviarTodos(evMeta: Record<string, unknown>, ga: Ga | null, nomeGa: string, paramsGa: Record<string, unknown> = {}): Promise<number> {
  const [s] = await Promise.all([PIXEL && TOKEN_META ? enviarMeta(evMeta) : Promise.resolve(200), enviarGa4(ga, nomeGa, paramsGa)]);
  return s;
}

async function processar(c: Record<string, unknown>, req: Request, origem: string): Promise<number> {
  const evento = String(c.evento || "");
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  const ua = (req.headers.get("user-agent") ?? "").slice(0, 400);
  const user: Record<string, unknown> = { ...(ip ? { client_ip_address: ip } : {}), ...(ua ? { client_user_agent: ua } : {}) };
  const clique = fbc(c.origem as Origem); if (clique) user.fbc = clique;
  const base_ev = { event_time: Math.floor(Date.now() / 1000), action_source: "website", event_source_url: urlLimpa(c.url, origem) };
  const token = typeof c.token === "string" && tokenComprador.test(c.token) ? c.token : "";
  const ga = lerGa(c, base_ev.event_source_url);
  const gads = lerGoogle(c.google);

  // Só enquanto houver META_TEST_EVENT_CODE: um evento de teste para conferir o token e o pixel na aba "Testar eventos".
  if (evento === "teste") return TESTE ? enviarMeta({ ...base_ev, event_name: "PageView", event_id: `teste-${crypto.randomUUID()}`, user_data: user }) : 400;
  // Conferência do GA4 (04/12/2026): um evento "teste_portal" que aparece em Tempo real no Analytics.
  if (evento === "teste_ga") {
    if (!ga4Ligado || !ga) return 400;
    await enviarGa4(ga, "teste_portal");
    // Validação do Google (endpoint de depuração): mostra no log se o corpo está certo e qual ID de medição está em uso (o ID não é segredo).
    try {
      const d = await fetch(`https://www.google-analytics.com/debug/mp/collect?measurement_id=${encodeURIComponent(GA4_ID)}&api_secret=${encodeURIComponent(GA4_SECRET)}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: ga.cid, events: [{ name: "teste_portal", params: { engagement_time_msec: 1, ...(ga.sid ? { session_id: ga.sid } : {}) } }] }),
        signal: AbortSignal.timeout(10_000),
      });
      console.log("meta-conversoes: GA4 depuração", GA4_ID, d.status, JSON.stringify(await d.json().catch(() => null)).slice(0, 300), `chave ${GA4_SECRET.length} car.`);
    } catch (e) { console.warn("meta-conversoes: GA4 depuração falhou", String((e as Error)?.name ?? "")); }
    return 200;
  }
  if (evento === "pagina") {
    const k = `p:${ip}:${base_ev.event_source_url}`; const agora = Date.now();
    if ((paginasRecentes.get(k) ?? 0) > agora - 10_000) return 208;
    if (paginasRecentes.size > 5000) paginasRecentes.clear();
    paginasRecentes.set(k, agora);
    const titulo = String(c.titulo ?? "").replace(/[\u0000-\u001f<>]/g, "").slice(0, 100);
    return enviarTodos({ ...base_ev, event_name: "PageView", event_id: `pv-${crypto.randomUUID()}`, user_data: user }, ga, "page_view", titulo ? { page_title: titulo } : {});
  }
  if (evento === "lead") {
    const doc = String(c.documento ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!/^[A-Z0-9]{11,14}$/.test(doc)) return 400;
    const { data } = await admin.from("portal_cadastros").select("id").eq("loja", LOJA).eq("documento", doc).gte("criado_em", new Date(Date.now() - 15 * 60_000).toISOString()).limit(1);
    if (!data?.length) return 404;
    const h = await sha(`${LOJA}:doc:${doc}`);
    if (!(await primeiraVez(`lead:${h}`, "Lead"))) return 208;
    Object.assign(user, await correspondencia({ doc }));
    if (gads) await anotarGoogle(gads, "cadastro", `cadastro:${idClique(gads)}`);
    return enviarTodos({ ...base_ev, event_name: "Lead", event_id: `lead-${h.slice(0, 32)}`, user_data: user }, ga, "generate_lead", { currency: "BRL", value: 0 });
  }
  if (!token) return 401;
  const codigo = await comprador(token);
  if (codigo === null) return 401;
  const idCliente = await sha(`${LOJA}:${codigo}`);
  user.external_id = [idCliente];
  if (evento === "registro" || evento === "checkout" || evento === "compra") Object.assign(user, await correspondencia({ codigo }));
  if (ga) ga.uid = idCliente.slice(0, 64);

  if (evento === "registro") {
    const { data: ac } = await admin.from("portal_acessos").select("primeiro_em").eq("loja", LOJA).eq("comprador_codigo", codigo).maybeSingle();
    if (ac?.primeiro_em && new Date(ac.primeiro_em).getTime() < Date.now() - 86400_000) return 208; // já entrava antes da medição
    if (!(await primeiraVez(`registro:${codigo}`, "CompleteRegistration"))) return 208;
    // Cliente que já existia e entrou pela 1ª vez vindo do anúncio também conta como cadastro (um por clique).
    if (gads) await anotarGoogle(gads, "cadastro", `cadastro:${idClique(gads)}`);
    return enviarTodos({ ...base_ev, event_name: "CompleteRegistration", event_id: `registro-${codigo}`, user_data: user }, ga, "sign_up", { method: "portal" });
  }
  if (evento === "checkout") {
    const k = `${codigo}`; if ((recentes.get(k) ?? 0) > Date.now() - 60_000) return 208;
    recentes.set(k, Date.now());
    const id = typeof c.event_id === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(c.event_id) ? c.event_id : crypto.randomUUID();
    return enviarTodos({ ...base_ev, event_name: "InitiateCheckout", event_id: `checkout-${id}`, user_data: user }, ga, "begin_checkout", { currency: "BRL" });
  }
  if (evento === "compra") {
    const pid = Number(c.pedido_id);
    if (!Number.isSafeInteger(pid) || pid <= 0) return 400;
    const r = await fetch(base + `pedidos/${pid}`, { headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(10_000) });
    if (!r.ok) { await r.body?.cancel(); return r.status === 401 ? 401 : 404; } // só o pedido do próprio comprador
    const p = (await r.json())?.dados as Record<string, unknown> | undefined;
    const total = String(p?.total ?? "");
    if (!/^\d+(\.\d+)?$/.test(total)) return 422;
    if (!(await primeiraVez(`compra:${pid}`, "Purchase"))) return 208;
    if (gads) await anotarGoogle(gads, "pedido", `pedido:${pid}`, Number(total));
    const itens = Array.isArray(p?.itens) ? (p!.itens as Array<Record<string, unknown>>).slice(0, 100) : [];
    return enviarTodos({
      ...base_ev, event_name: "Purchase", event_id: `pedido-${pid}`, user_data: user,
      custom_data: {
        currency: "BRL", value: Number(total), order_id: String(pid), content_type: "product", num_items: itens.length,
        content_ids: itens.map((i) => String(i.produto_id)),
        contents: itens.map((i) => ({ id: String(i.produto_id), quantity: Math.max(1, Math.round(Number(i.quantidade) || 1)) })),
      },
    }, ga, "purchase", {
      currency: "BRL", value: Number(total), transaction_id: String(pid),
      items: itens.slice(0, 50).map((i) => ({ item_id: String(i.produto_id), item_name: String(i.nome ?? i.produto_id).slice(0, 100), quantity: Math.max(1, Math.round(Number(i.quantidade) || 1)) })),
    });
  }
  return 400;
}

Deno.serve(async (req) => {
  const origem = req.headers.get("Origin") ?? "";
  if (!ORIGENS.has(origem)) return new Response(null, { status: 403 });
  const h = new Headers({ "Access-Control-Allow-Origin": origem, Vary: "Origin", "Cache-Control": "no-store" });
  if (req.method === "OPTIONS") {
    h.set("Access-Control-Allow-Headers", "Content-Type"); h.set("Access-Control-Allow-Methods", "POST, OPTIONS"); h.set("Access-Control-Max-Age", "600");
    return new Response(null, { status: 204, headers: h });
  }
  if (req.method !== "POST") return new Response(null, { status: 405, headers: h });
  if (!(PIXEL && TOKEN_META) && !ga4Ligado) return new Response(null, { status: 204, headers: h }); // medição desligada
  try {
    const t = await req.text();
    if (t.length > 4000) return new Response(null, { status: 204, headers: h });
    const corpo = JSON.parse(t);
    const s = await processar(corpo, req, origem);
    // Só o nome do evento e o resultado (sem token, documento ou valor).
    console.log("meta-conversoes:", String(corpo?.evento ?? "").slice(0, 20), s, typeof corpo?.token === "string" ? `token ${corpo.token.length} car.` : "sem token");
    // O status real fica só no cabeçalho, para os testes; o navegador ignora.
    h.set("X-Meta", String(s));
  } catch (e) {
    console.warn("meta-conversoes: falha", String((e as Error)?.message ?? "").slice(0, 120));
  }
  h.set("Access-Control-Expose-Headers", "X-Meta");
  return new Response(null, { status: 204, headers: h });
});
