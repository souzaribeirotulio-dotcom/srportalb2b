/* =====================================================================
   cadastro-g360 — cadastro automático do "Quero ser cliente" no G360,
   com o usuário técnico do G360 (segredos G360_CADASTRO_USUARIO e
   G360_CADASTRO_SENHA, que só esta função lê).

   Ações (POST, só Content-Type, origens de PORTAL_ORIGENS):
   - testar → confere se o usuário técnico entra, os acessos e as situações de
     cadastro do G360. No máximo um teste a cada 2 minutos.
   - cadastrar {documento} → para um "Quero ser cliente" enviado há menos de 30 minutos
     e ainda não processado: confere o CNPJ (operadores/cadastro/cnpj), cria a ficha
     (POST operadores/clientes, categoria PORTAL, situação LIBERADO, limite R$ 500,00),
     libera o acesso (PUT .../acesso) e pede o link de senha pela ponte-g360. O pedido
     já fica aprovado: o cliente cria a senha e vê preço e compra na hora.
     CPF (decisão da Souza Ribeiro em 26/11/2026) também passa direto: sem consulta prévia
     (a API não tem para CPF), cria a ficha com RG/IE "NAO CONTRIBUINTE"; se o G360 responder
     DOCUMENTO_REPETIDO ou DOCUMENTO_E_IE_REPETIDOS, não confirma e deixa o pedido para a equipe.
     Quem já é cliente no G360 e não mandou senha, ou tem CPF, espera a equipe (decisão de 26/11/2026):
     nenhum link sai sozinho; a equipe confere a tabela de preço, libera pela ficha e gera o link pelo painel.
     Senha no cadastro (decisão da Souza Ribeiro em 26/11/2026, sem e-mail de confirmação):
     o "Quero ser cliente" manda {senha} junto. Só para a ficha que ESTA chamada acabou de criar,
     a função emite o link (POST acessos/links, X-Chave-Sistema) e grava a senha na hora
     (POST acessos/senha), tudo no servidor: o token nunca vai ao navegador nem a log.
     Ficha que já existia só recebe senha por aqui no pré-cadastro ou como cliente antigo com CNPJ (abaixo).
     Se a gravação falhar (03/12/2026), a resposta traz senha "pendente": a tela, que ainda tem a senha na memória,
     tenta de novo pela ação concluir_senha {documento, senha}. A senha nunca é guardada no servidor.
     Pré-cadastro em lote (decisão de 27/11/2026): documento que está em portal_pre_cadastro (clientes
     ativos importados pela equipe no painel) e ainda sem senha no portal → confere a ficha no G360,
     libera o acesso, grava a senha digitada e o cliente entra na hora. Opcional (portal_config
     .pre_conferir_contato): só se o WhatsApp ou o e-mail digitado for o da ficha. Até 60 por hora.
     Cliente antigo fora do lote (decisão de 02/12/2026): CNPJ que já tem ficha no G360 (cliente_id da consulta) e
     ainda não entrou no portal cria a senha no formulário e entra na hora, sem conferência de contato. CPF antigo
     continua com a equipe (a API não tem consulta prévia de CPF).
     CNPJ ou CPF inválido (CNPJ_INVALIDO, ou o G360 recusa o campo documento): apaga o pedido recém-criado
     e responde documento_invalido, para a tela pedir a correção (decisão de 02/12/2026).
     Situação irregular na Receita não trava (03/12/2026): a ficha é criada e o painel mostra o aviso.
     CNPJ já cadastrado sem cliente_id ou qualquer recusa da API:
     não cria nada e deixa o pedido para a equipe (auto_status ja_existe/revisar/erro).
   Cada ação abre a sessão do usuário técnico e encerra na hora (DELETE operadores/sessao).
   Nada de usuário, senha ou token vai para log ou para a resposta.
   ===================================================================== */
import { createClient } from "npm:@supabase/supabase-js@2.119.0";

function obrigatoria(nome: string): string {
  const v = Deno.env.get(nome)?.trim();
  if (!v || v === "<preencha>") throw new Error(`Configure ${nome}`);
  return v;
}
const API = obrigatoria("G360_BASE_URL").replace(/\/$/, "");
const LOJA = obrigatoria("G360_LOJA");
if (!/^[a-f0-9]{16}$/.test(LOJA)) throw new Error("Configure G360_LOJA");
const ORIGENS = new Set(obrigatoria("PORTAL_ORIGENS").split(",").map((o) => o.trim()));
const chave = JSON.parse(obrigatoria("SUPABASE_SECRET_KEYS")).default as string;
const admin = createClient(obrigatoria("SUPABASE_URL"), chave, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});
const base = `${API}/b2b/v1/lojas/${LOJA}/`;

async function api(caminho: string, init: RequestInit & { token?: string } = {}) {
  const headers: Record<string, string> = {};
  if (init.body) headers["Content-Type"] = "application/json";
  if (init.token) headers["Authorization"] = `Bearer ${init.token}`;
  const r = await fetch(base + caminho, { ...init, headers, redirect: "error", signal: AbortSignal.timeout(15_000) });
  let corpo: Record<string, unknown> | null = null;
  if (r.status !== 204) { try { corpo = await r.json(); } catch { corpo = null; } }
  return { status: r.status, corpo, requestId: String(corpo?.request_id ?? ""), erro: (corpo?.erro ?? null) as Record<string, unknown> | null };
}

/** Abre a sessão do usuário técnico. null + motivo quando recusa. */
async function entrar(): Promise<{ token: string | null; motivo: string; codigo?: string; requestId?: string }> {
  const usuario = Deno.env.get("G360_CADASTRO_USUARIO")?.trim() ?? "";
  const senha = Deno.env.get("G360_CADASTRO_SENHA") ?? "";
  if (!usuario || !senha) return { token: null, motivo: "segredos_ausentes" };
  const r = await api("operadores/sessoes", { method: "POST", body: JSON.stringify({ usuario, senha }) });
  const token = (r.corpo?.dados as Record<string, unknown> | undefined)?.token;
  if (r.status === 201 && typeof token === "string") return { token, motivo: "ok" };
  return { token: null, motivo: r.status === 401 ? "recusado" : r.status === 429 ? "muitas_tentativas" : "indisponivel", codigo: String(r.erro?.codigo ?? ""), requestId: r.requestId };
}

// Padrões da ficha criada pelo portal (decisão da Souza Ribeiro em 25/11/2026).
const CATEGORIA = (Deno.env.get("G360_CADASTRO_CATEGORIA") ?? "PORTAL").trim().toUpperCase();
const SITUACAO = (Deno.env.get("G360_CADASTRO_SITUACAO") ?? "LIBERADO").trim().toUpperCase();
const CATEGORIA_RESERVA = (Deno.env.get("G360_CADASTRO_CATEGORIA_RESERVA") ?? "EMPRESA").trim().toUpperCase();
const LIMITE = (Deno.env.get("G360_CADASTRO_LIMITE") ?? "500.00").trim();
const POR_HORA = 20;
const SUPABASE_URL = obrigatoria("SUPABASE_URL").replace(/\/$/, "");
const FORMATO_SENHA = /^[!-~]{6,8}$/;

/** Grava a senha da ficha recém-criada: emite o link no servidor e usa o token na hora.
 *  true = gravada; texto = motivo (código da API), sem token nem senha. */
/** Segundos do Retry-After da última recusa do G360 (429 ou 503); 0 quando não veio. */
let ultimoRetryAfter = 0;
const lerRetryAfter = (r: Response) => { const n = Number(r.headers.get("Retry-After")); return Number.isFinite(n) && n > 0 ? Math.min(Math.round(n), 3600) : 0; };
/** Falha passageira: o G360 fora do ar (5xx) ou a rede. Recusa definitiva (400, 401, 403, 404, 422) e o limite (429)
 *  nunca são repetidos sozinhos: cada pedido de link conta no limite de 3 por documento a cada 15 minutos (orientação
 *  da Movimento, 04/12/2026). */
const passageira = (x: true | string) => x !== true && (/^(link|senha)_5\d\d$/.test(x) || /^(link|senha)_INDISPONIVEL$/.test(x) || x.startsWith("falha_"));
/** Texto do motivo com a espera pedida pelo G360, quando veio (vai para a observação do pedido, sem documento nem token). */
const comEspera = (r: string) => (ultimoRetryAfter && /MUITAS_TENTATIVAS|INDISPONIVEL|_5\d\d$/.test(r) ? `${r}, espere ${ultimoRetryAfter} s` : r);
async function gravarSenhaDaFichaNova(doc: string, senha: string): Promise<true | string> {
  // Só uma nova tentativa, e só em falha passageira, depois do Retry-After (sem ele, 5 s; no máximo 30 s).
  const umaVez = () => gravarSenhaUmaVez(doc, senha).catch((e) => `falha_${(e as Error)?.name ?? "erro"}`);
  let r = await umaVez();
  if (passageira(r)) {
    await new Promise((ok) => setTimeout(ok, Math.min(30, ultimoRetryAfter || 5) * 1000));
    r = await umaVez();
  }
  return r;
}
async function gravarSenhaUmaVez(doc: string, senha: string): Promise<true | string> {
  ultimoRetryAfter = 0;
  const chaveSistema = Deno.env.get("G360_CHAVE_SISTEMA")?.trim() ?? "";
  if (!chaveSistema || chaveSistema === "<preencha>") return "sem_chave";
  const l = await fetch(base + "acessos/links", {
    method: "POST", headers: { "Content-Type": "application/json", "X-Chave-Sistema": chaveSistema },
    body: JSON.stringify({ documento: doc }), redirect: "error", signal: AbortSignal.timeout(15_000),
  });
  const lc = await l.json().catch(() => null) as Record<string, unknown> | null;
  const token = (lc?.dados as Record<string, unknown> | undefined)?.token;
  if (l.status === 429 || l.status === 503) ultimoRetryAfter = lerRetryAfter(l);
  if (l.status !== 201 || typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return `link_${(lc?.erro as Record<string, unknown> | undefined)?.codigo ?? l.status}`;
  const g = await fetch(base + "acessos/senha", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, senha_nova: senha }), redirect: "error", signal: AbortSignal.timeout(15_000),
  });
  if (g.status === 204) { await g.body?.cancel(); return true; }
  if (g.status === 429 || g.status === 503) ultimoRetryAfter = lerRetryAfter(g);
  const gc = await g.json().catch(() => null) as Record<string, unknown> | null;
  return `senha_${(gc?.erro as Record<string, unknown> | undefined)?.codigo ?? g.status}`;
}

const SEM_SENHA = "a senha não foi gravada";
const DICA_SEM_SENHA = "A tela do cliente tenta de novo sozinha; se ele fechou, peça para preencher o Quero ser cliente de novo (entra direto).";

/** Senha gravada: pedido aprovado e cliente do lote marcado. */
async function senhaGravada(id: string, codigo: number, decididoPor: string, obs: string) {
  await admin.from("portal_pre_cadastro").update({ senha_criada_em: new Date().toISOString() }).eq("loja", LOJA).eq("comprador_codigo", codigo);
  await marcar(id, { codigo_g360: codigo, em_analise: false, status: "aprovado", decidido_por: decididoPor, auto_status: "criado", auto_obs: obs });
}

/** Nova tentativa pela tela do cliente (a senha só existe no navegador dele): pedido dos últimos 30 minutos,
 *  ficha já liberada, senha ainda não gravada e cliente que nunca entrou. Uma tentativa a cada 15 segundos. */
async function concluirSenha(documentoBruto: string, senha: string): Promise<Record<string, unknown>> {
  const doc = docLimpo(documentoBruto);
  const pendente = { resultado: "analise", senha: "pendente" };
  if (!/^[A-Z0-9]{11,14}$/.test(doc)) return { resultado: "analise" };
  const { data: rows } = await admin.from("portal_cadastros").select("id, codigo_g360, auto_em, auto_obs").eq("loja", LOJA).eq("documento", doc)
    .not("codigo_g360", "is", null).like("auto_obs", `%${SEM_SENHA}%`).gte("auto_em", new Date(Date.now() - 30 * 60_000).toISOString()).limit(1);
  const k = rows?.[0] as { id: string; codigo_g360: number; auto_em: string; auto_obs: string } | undefined;
  if (!k) return { resultado: "analise" };
  const codigo = Number(k.codigo_g360);
  const { data: ac } = await admin.from("portal_acessos").select("comprador_codigo").eq("loja", LOJA).eq("comprador_codigo", codigo).limit(1);
  if (ac?.length) return { resultado: "analise" };
  if (Date.now() - Date.parse(k.auto_em) < 15_000) return pendente;
  // Recusa que não melhora esperando (sem e-mail, documento não localizado...): não tenta de novo, porque cada
  // pedido de link conta no limite do G360 (3 por documento a cada 15 minutos), mesmo os recusados (03/12/2026).
  const motivo = /\((link_[A-Z_0-9]+|senha_[A-Z_0-9]+|falha_[A-Za-z]+)[,)]/.exec(String(k.auto_obs))?.[1] ?? "";
  if (motivo && !/MUITAS_TENTATIVAS/.test(motivo) && !passageira(motivo)) return { resultado: "analise" };
  // O G360 pediu para esperar (Retry-After; sem ele, 15 minutos): não gasta outra tentativa antes disso.
  if (/MUITAS_TENTATIVAS|INDISPONIVEL|_5\d\d/.test(motivo)) {
    const pedida = Number(/espere (\d+) s/.exec(String(k.auto_obs))?.[1] ?? 0) || (/MUITAS_TENTATIVAS/.test(motivo) ? 15 * 60 : 0);
    const falta = Math.ceil((Date.parse(k.auto_em) + pedida * 1000 - Date.now()) / 1000);
    if (falta > 0) return { ...pendente, espera_s: falta };
  }
  await admin.from("portal_cadastros").update({ auto_em: new Date().toISOString() }).eq("id", k.id).eq("loja", LOJA);
  const registrar = (resultado: string) => admin.from("portal_cadastro_auto_log").insert({ loja: LOJA, acao: "cadastrar", resultado: resultado.slice(0, 60) });
  const r = await gravarSenhaDaFichaNova(doc, senha);
  if (r !== true) {
    await admin.from("portal_cadastros").update({ auto_obs: `${String(k.auto_obs).split(" mas ")[0]} mas ${SEM_SENHA} (${comEspera(r)}). ${DICA_SEM_SENHA}`.slice(0, 600), auto_em: new Date().toISOString() }).eq("id", k.id).eq("loja", LOJA);
    await registrar(`pre_retela_senha_${r}${ultimoRetryAfter ? `_ra${ultimoRetryAfter}` : ""}`.slice(0, 60));
    if (!passageira(r) && !/MUITAS_TENTATIVAS/.test(r)) return { resultado: "analise" };
    return ultimoRetryAfter ? { ...pendente, espera_s: ultimoRetryAfter } : pendente;
  }
  await senhaGravada(k.id, codigo, "Portal (senha na nova tentativa)", `Cliente ${codigo}: senha criada no formulário na nova tentativa automática. ${String(k.auto_obs).split(" mas ")[0]}.`.slice(0, 600));
  await registrar("pre_retela_criado_senha");
  return { resultado: "criado", senha: "gravada" };
}

async function sair(token: string) {
  try { await api("operadores/sessao", { method: "DELETE", token }); } catch { /* a sessão vence sozinha */ }
}

Deno.serve(async (req) => {
  const origem = req.headers.get("Origin") ?? "";
  if (!ORIGENS.has(origem)) return new Response(null, { status: 403 });
  const h = new Headers({ "Access-Control-Allow-Origin": origem, Vary: "Origin", "Content-Type": "application/json", "Cache-Control": "no-store" });
  if (req.method === "OPTIONS") {
    h.set("Access-Control-Allow-Headers", "Content-Type");
    h.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    return new Response(null, { status: 204, headers: h });
  }
  const json = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: h });
  if (req.method !== "POST") return json(405, { mensagem: "Método não permitido." });
  let corpo: Record<string, unknown>;
  try { const t = await req.text(); if (t.length > 20_000) return json(413, { mensagem: "Pedido grande demais." }); corpo = JSON.parse(t); }
  catch { return json(400, { mensagem: "Pedido inválido." }); }

  if (corpo.acao === "cadastrar") {
    const senha = typeof corpo.senha === "string" && FORMATO_SENHA.test(corpo.senha) ? corpo.senha : null;
    try { return json(200, await cadastrar(String(corpo.documento ?? ""), origem, senha)); }
    catch (e) {
      console.warn("cadastro-g360: falha no cadastro", String((e as Error)?.message ?? "").slice(0, 120));
      return json(200, { resultado: "analise" });
    }
  }
  if (corpo.acao === "concluir_senha") {
    const senha = typeof corpo.senha === "string" && FORMATO_SENHA.test(corpo.senha) ? corpo.senha : null;
    if (!senha) return json(400, { mensagem: "Pedido inválido." });
    try { return json(200, await concluirSenha(String(corpo.documento ?? ""), senha)); }
    catch (e) {
      console.warn("cadastro-g360: falha ao concluir a senha", String((e as Error)?.message ?? "").slice(0, 120));
      return json(200, { resultado: "analise", senha: "pendente" });
    }
  }
  if (corpo.acao !== "testar") return json(400, { mensagem: "Ação desconhecida." });
  try {
    // Um teste a cada 2 minutos (cada teste é um login no G360; muitos seguidos travam o usuário).
    const desde = new Date(Date.now() - 2 * 60_000).toISOString();
    const { data: rec, error: e0 } = await admin.from("portal_cadastro_auto_log").select("id").eq("loja", LOJA).eq("acao", "testar").gte("em", desde).limit(1);
    if (e0) throw e0;
    if (rec?.length) return json(429, { mensagem: "Teste feito há menos de 2 minutos. Espere um pouco." });
    await admin.from("portal_cadastro_auto_log").insert({ loja: LOJA, acao: "testar" });

    const s = await entrar();
    if (!s.token) return json(200, { login: s.motivo, codigo: s.codigo || null, request_id: s.requestId || null });
    try {
      const me = await api("operadores/me", { token: s.token });
      const form = await api("operadores/cadastro/cliente", { token: s.token });
      const sit = await api("operadores/referencias?tipo=situacao", { token: s.token });
      const cat = await api("operadores/referencias?tipo=categoria", { token: s.token });
      const d = (me.corpo?.dados ?? {}) as Record<string, unknown>;
      const op = (d.operador ?? {}) as Record<string, unknown>;
      return json(200, {
        login: "ok",
        operador: { usuario: op.usuario ?? null, nome: op.nome ?? null },
        permissoes: d.permissoes ?? null,
        formulario: form.status === 200 ? form.corpo?.dados ?? null : { erro: form.erro?.codigo ?? form.status },
        situacoes: sit.status === 200 ? sit.corpo?.dados ?? [] : { erro: sit.erro?.codigo ?? sit.status, mensagem: sit.erro?.mensagem ?? null },
        categorias: cat.status === 200 ? cat.corpo?.dados ?? [] : { erro: cat.erro?.codigo ?? cat.status, mensagem: cat.erro?.mensagem ?? null },
        categoria_procurada: CATEGORIA,
      });
    } finally { await sair(s.token); }
  } catch (e) {
    console.warn("cadastro-g360: falha", String((e as { code?: string })?.code ?? ""), String((e as Error)?.message ?? "").slice(0, 120));
    return json(500, { mensagem: "Não foi possível concluir agora. Tente de novo em instantes." });
  }
});

const docLimpo = (v: unknown) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const so = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const curto = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);

/** Marca o resultado no pedido do portal (sem documento, senha ou e-mail na observação). */
async function marcar(id: string, mud: Record<string, unknown>) {
  await admin.from("portal_cadastros").update({ ...mud, auto_em: new Date().toISOString(), atualizado_em: new Date().toISOString() }).eq("id", id).eq("loja", LOJA);
}

async function cadastrar(documentoBruto: string, origem: string, senha: string | null): Promise<Record<string, unknown>> {
  const doc = docLimpo(documentoBruto);
  // Resposta para o navegador: "criado" (link enviado) ou "analise" (a equipe segue). Nunca diz se o CNPJ já é cliente.
  const analise = { resultado: "analise" };
  if (!/^[A-Z0-9]{11,14}$/.test(doc)) return analise;
  const desde = new Date(Date.now() - 30 * 60_000).toISOString();
  const { data: rows, error: e0 } = await admin.from("portal_cadastros").update({ auto_status: "processando", auto_em: new Date().toISOString() })
    .eq("loja", LOJA).eq("documento", doc).gte("criado_em", desde).is("auto_status", null).is("codigo_g360", null).eq("status", "pendente").select("*");
  if (e0) throw e0;
  const k = rows?.[0] as Record<string, unknown> | undefined;
  if (!k) return analise;
  const id = String(k.id);
  const registrar = (resultado: string) => admin.from("portal_cadastro_auto_log").insert({ loja: LOJA, acao: "cadastrar", resultado: resultado.slice(0, 60) });
  try {
  return await processar(id, k, doc, origem, registrar, senha);
  } catch (e) {
    await marcar(id, { auto_status: "erro", auto_obs: `Falha inesperada no cadastro automático: ${String((e as Error)?.message ?? "").slice(0, 120)}` });
    throw e;
  }
}

const POR_HORA_PRE = 60;
const ultimos = (v: unknown, n: number) => so(v).slice(-n);

/** Cliente do pré-cadastro: confere a ficha no G360, libera o acesso e grava a senha digitada.
 *  null = não é um caso de pré-cadastro (segue o fluxo de sempre). Resposta = caso resolvido aqui. */
async function tentarPreCadastro(id: string, k: Record<string, unknown>, doc: string, senha: string, registrar: (r: string) => PromiseLike<unknown>): Promise<Record<string, unknown> | null> {
  const analise = { resultado: "analise" };
  const { data: pres, error: e1 } = await admin.from("portal_pre_cadastro").select("comprador_codigo, senha_criada_em").eq("loja", LOJA).eq("documento", doc).limit(3);
  if (e1) throw e1;
  if (!pres?.length) return null;
  if (pres.length > 1) {
    await marcar(id, { auto_status: "ja_existe", auto_obs: "Pré-cadastro: este documento tem mais de uma ficha no G360. A equipe escolhe a ficha, libera e gera o link." });
    await registrar("pre_varias_fichas"); return analise;
  }
  const codigo = Number(pres[0].comprador_codigo);
  // Já criou a senha pelo pré-cadastro ou já entrou no portal: nunca troca a senha por aqui (usa "Esqueci minha senha").
  const { data: ac } = await admin.from("portal_acessos").select("comprador_codigo").eq("loja", LOJA).eq("comprador_codigo", codigo).limit(1);
  if (pres[0].senha_criada_em || ac?.length) {
    await marcar(id, { auto_status: "ja_existe", auto_obs: `Pré-cadastro: o cliente ${codigo} já tem senha no portal. Ele pode usar "Esqueci minha senha".` });
    await registrar("pre_ja_tem_senha"); return analise;
  }
  const { count } = await admin.from("portal_cadastro_auto_log").select("id", { count: "exact", head: true }).eq("loja", LOJA).eq("acao", "cadastrar").like("resultado", "pre_%").gte("em", new Date(Date.now() - 3600_000).toISOString());
  if ((count ?? 0) >= POR_HORA_PRE) {
    await marcar(id, { auto_status: "revisar", auto_obs: "Pré-cadastro: muitos acessos nesta hora; este ficou para a equipe." });
    await registrar("pre_limite_hora"); return analise;
  }
  const s = await entrar();
  if (!s.token) { await marcar(id, { auto_status: "erro", auto_obs: `Pré-cadastro: usuário técnico não entrou no G360 (${s.motivo}).` }); await registrar(`pre_login_${s.motivo}`); return analise; }
  try { return await liberarESenha(id, k, doc, senha, registrar, s.token, codigo, true); }
  finally { await sair(s.token); }
}

/** Ficha que já existe no G360 (do pré-cadastro, ou cliente antigo achado pelo CNPJ): confere o documento,
 *  libera o acesso se preciso e grava a senha digitada. lote=false: cliente antigo fora do lote
 *  (decisão da Souza Ribeiro em 02/12/2026: entra na hora, sem conferência de contato, como no lote). */
async function liberarESenha(id: string, k: Record<string, unknown>, doc: string, senha: string, registrar: (r: string) => PromiseLike<unknown>, token: string, codigo: number, lote: boolean): Promise<Record<string, unknown>> {
  const analise = { resultado: "analise" };
  const rotulo = lote ? "Pré-cadastro" : "Cliente antigo";
  const pre = lote ? "pre_" : "pre_ant_";
  {
    const f = await api(`operadores/clientes/${codigo}`, { token });
    const ficha = (f.corpo?.dados ?? null) as Record<string, unknown> | null;
    if (f.status !== 200 || !ficha) {
      await marcar(id, { auto_status: "revisar", auto_obs: `${rotulo}: não abri a ficha ${codigo} no G360 (${f.erro?.codigo ?? f.status}).` }); await registrar(pre + "ficha"); return analise;
    }
    if (docLimpo(ficha.documento) !== doc) {
      await marcar(id, { auto_status: "revisar", auto_obs: `${rotulo}: o documento da ficha ${codigo} no G360 não é o digitado.` }); await registrar(pre + "documento"); return analise;
    }
    // Trava opcional (Configurações do pré-cadastro): o WhatsApp ou o e-mail digitado tem de ser o da ficha.
    const { data: cfg } = await admin.from("portal_config").select("pre_conferir_contato").eq("loja", LOJA).maybeSingle();
    if (cfg?.pre_conferir_contato) {
      const digitados = [ultimos(k.whats, 8), ultimos(k.telefone, 8)].filter((t) => t.length === 8);
      const daFicha = [ficha.telefone1, ficha.telefone2, ficha.telefone3].map((t) => ultimos(t, 8)).filter((t) => t.length === 8);
      const email = String(k.email ?? "").trim().toLowerCase();
      const daFichaEmails = String(ficha.email ?? "").toLowerCase().split(/[\s,;]+/).filter(Boolean);
      const confere = digitados.some((t) => daFicha.includes(t)) || (!!email && daFichaEmails.includes(email));
      if (!confere) {
        await marcar(id, { codigo_g360: codigo, auto_status: "ja_existe", auto_obs: `${rotulo}: o WhatsApp e o e-mail digitados não são os da ficha ${codigo} no G360. Confira com o cliente e gere o link pela ficha.` });
        await registrar(pre + "contato"); return analise;
      }
    }
    // Ficha sem e-mail (decisão da Souza Ribeiro em 03/12/2026): o G360 não gera o acesso sem e-mail
    // (CADASTRO_SEM_EMAIL). Grava na ficha o e-mail digitado no cadastro, só quando o campo está vazio.
    let emailGravado = false; let emailJunto = "";
    if (!String(ficha.email ?? "").trim()) {
      const email = String(k.email ?? "").trim().toLowerCase();
      if (/^[^\s@,;]{1,64}@[^\s@,;]+\.[^\s@,;]{2,}$/.test(email) && email.length <= 200) {
        if (ficha.pode_alterar !== true) {
          await marcar(id, { codigo_g360: codigo, auto_status: "revisar", auto_obs: `${rotulo}: a ficha ${codigo} está sem e-mail no G360 e o usuário do portal não pode alterá-la. Preencha o e-mail na ficha e peça para o cliente preencher o cadastro de novo.` });
          await registrar(pre + "sem_email_bloqueada"); return analise;
        }
        const e = await api(`operadores/clientes/${codigo}`, { method: "PUT", token, body: JSON.stringify({ versao: ficha.versao, email }) });
        if (e.status !== 200) {
          await marcar(id, { codigo_g360: codigo, auto_status: "revisar", auto_obs: `${rotulo}: a ficha ${codigo} está sem e-mail no G360 e o G360 recusou gravar o e-mail digitado (${e.erro?.codigo ?? e.status}). Complete a ficha e peça para o cliente preencher o cadastro de novo.` });
          await registrar(pre + "sem_email_" + String(e.erro?.codigo ?? e.status)); return analise;
        }
        emailGravado = true;
        const f2 = await api(`operadores/clientes/${codigo}`, { token });
        const nova = (f2.corpo?.dados ?? null) as Record<string, unknown> | null;
        if (f2.status === 200 && nova) Object.assign(ficha, nova);
      }
    } else {
      // Ficha já tem e-mail (decisão da Souza Ribeiro em 11/12/2026): o e-mail do cadastro do portal entra JUNTO
      // ("antigo; novo"), sem tirar o que estava (a nota e o boleto continuam indo para o antigo). O link de senha
      // vai para o e-mail do portal (a ponte procura ele na lista). Se o G360 recusar, segue sem travar o cadastro.
      const email = String(k.email ?? "").trim().toLowerCase();
      const atual = String(ficha.email ?? "").trim();
      const lista = atual.toLowerCase().split(/[\s,;]+/).filter(Boolean);
      const junto = `${atual}; ${email}`;
      if (/^[^\s@,;]{1,64}@[^\s@,;]+\.[^\s@,;]{2,}$/.test(email) && !lista.includes(email) && junto.length <= 200 && ficha.pode_alterar === true) {
        const e = await api(`operadores/clientes/${codigo}`, { method: "PUT", token, body: JSON.stringify({ versao: ficha.versao, email: junto }) });
        if (e.status === 200) {
          emailJunto = "ok";
          const f2 = await api(`operadores/clientes/${codigo}`, { token });
          const nova = (f2.corpo?.dados ?? null) as Record<string, unknown> | null;
          if (f2.status === 200 && nova) Object.assign(ficha, nova);
        } else { emailJunto = String(e.erro?.codigo ?? e.status); await registrar(pre + "email_junto_" + emailJunto); }
      }
    }
    if (ficha.acesso_liberado !== true) {
      const a = await api(`operadores/clientes/${codigo}/acesso`, { method: "PUT", token, body: JSON.stringify({ liberado: true, revisao: Number(ficha.revisao ?? 0) }) });
      if (a.status !== 200) {
        await marcar(id, { codigo_g360: codigo, auto_status: "revisar", auto_obs: `${rotulo}: o acesso da ficha ${codigo} não foi liberado (${a.erro?.codigo ?? a.status}). Libere pela ficha.` });
        await admin.from("portal_pre_cadastro").update({ acesso_obs: `Acesso não liberado (${a.erro?.codigo ?? a.status})` }).eq("loja", LOJA).eq("comprador_codigo", codigo);
        await registrar(pre + "acesso"); return analise;
      }
      await admin.from("portal_pre_cadastro").update({ acesso_liberado_em: new Date().toISOString(), acesso_obs: null }).eq("loja", LOJA).eq("comprador_codigo", codigo);
      // Logo depois de liberar, o G360 pode ainda não ter gravado o acesso.
      await new Promise((r) => setTimeout(r, 4000));
    }
    let r: true | string;
    try { r = await gravarSenhaDaFichaNova(doc, senha); } catch (e) { r = `falha_${(e as Error)?.name ?? "erro"}`; }
    if (r !== true) {
      await marcar(id, { codigo_g360: codigo, auto_status: "revisar", auto_obs: `${rotulo}: acesso liberado, mas ${SEM_SENHA} (${comEspera(r)}). ${DICA_SEM_SENHA}` });
      await registrar(`${pre}senha_${r}${ultimoRetryAfter ? `_ra${ultimoRetryAfter}` : ""}`.slice(0, 60));
      // Recusa definitiva: a tela não tenta de novo sozinha (fica para a equipe).
      if (!passageira(r) && !/MUITAS_TENTATIVAS/.test(r)) return { resultado: "analise" };
      return { resultado: "analise", senha: "pendente", ...(ultimoRetryAfter ? { espera_s: ultimoRetryAfter } : {}) };
    }
    const notaEmail = emailGravado ? " A ficha estava sem e-mail: o e-mail digitado no cadastro foi gravado nela."
      : emailJunto === "ok" ? " O e-mail digitado no cadastro foi acrescentado na ficha, junto do que já estava."
      : emailJunto ? ` O G360 não aceitou acrescentar o e-mail digitado na ficha (${emailJunto}): confira o e-mail da ficha.` : "";
    await senhaGravada(id, codigo, lote ? "Portal (pré-cadastro)" : "Portal (cliente antigo)", lote ? `Cliente ${codigo} do pré-cadastro: acesso liberado e senha criada no formulário.${notaEmail}` : `Cliente antigo ${codigo} (já tinha ficha no G360): acesso liberado e senha criada no formulário. Confira a tabela de preço dele.${notaEmail}`);
    await registrar(pre + "criado_senha");
    return { resultado: "criado", senha: "gravada" };
  }
}

/** Link de senha pela ponte, igual ao "esqueci minha senha": vai para o e-mail da ficha no G360
 *  (e só sai se o acesso estiver liberado lá). A resposta da ponte é sempre a mesma. */
async function pedirLink(doc: string, origem: string) {
  const p = await fetch(`${SUPABASE_URL}/functions/v1/ponte-g360`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: origem },
    body: JSON.stringify({ acao: "pedir_link", documento: doc }), redirect: "error", signal: AbortSignal.timeout(15_000),
  });
  await p.body?.cancel();
  return p;
}

const semAcentoMaiusc = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toUpperCase();

// Abreviações comuns de bairro (decisão da Souza Ribeiro em 03/12/2026: achar o bairro parecido).
const ABREV: Record<string, string> = { JD: "JARDIM", JDM: "JARDIM", JARD: "JARDIM", VL: "VILA", V: "VILA", PQ: "PARQUE", PQUE: "PARQUE", PRQ: "PARQUE",
  RES: "RESIDENCIAL", RESID: "RESIDENCIAL", CJ: "CONJUNTO", CONJ: "CONJUNTO", ST: "SETOR", SET: "SETOR", NUC: "NUCLEO", LOT: "LOTEAMENTO",
  LTO: "LOTEAMENTO", CH: "CHACARA", CHAC: "CHACARA", STA: "SANTA", STO: "SANTO", N: "NOSSA", SRA: "SENHORA", SR: "SENHOR", DR: "DOUTOR",
  PRES: "PRESIDENTE", GAL: "GENERAL", CEL: "CORONEL", PROF: "PROFESSOR", DIST: "DISTRITO", IND: "INDUSTRIAL", HAB: "HABITACIONAL" };
const PALAVRAS_GENERICAS = new Set(["JARDIM", "VILA", "PARQUE", "RESIDENCIAL", "CONJUNTO", "SETOR", "BAIRRO", "NUCLEO", "LOTEAMENTO", "CHACARA", "DE", "DA", "DO", "DAS", "DOS", "E"]);
const nomeBairro = (v: unknown) => semAcentoMaiusc(v).replace(/[.,;:'"()-]/g, " ").split(/\s+/).filter(Boolean).map((t) => ABREV[t] ?? t).join(" ");
function parecido(a: string, b: string): number {
  if (a === b) return 1;
  const m = a.length, n = b.length; if (!m || !n) return 0;
  let ant = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const at = [i];
    for (let j = 1; j <= n; j++) at[j] = Math.min(ant[j] + 1, at[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    ant = at;
  }
  return 1 - ant[n] / Math.max(m, n);
}

/** Endereço com IDs (cidade e bairro) para quando o CEP sozinho não basta (CEP geral ou bairro escrito diferente).
 *  Cidade: a do CEP. Bairro, nesta ordem: o do CEP (se tiver ID); o do G360 com o nome igual ou mais parecido
 *  (abreviações JD, VL, PQ...); e, se nada servir, o Centro como bairro provisório, com aviso para a equipe corrigir.
 *  null = não deu para achar nem a cidade (fica para a equipe). */
async function enderecoManual(token: string, cep: string, k: Record<string, unknown>, end: Record<string, unknown>): Promise<{ campos: Record<string, unknown>; obs: string } | null> {
  const r = await api(`operadores/enderecos/cep/${cep}`, { token });
  const d = (r.status === 200 ? r.corpo?.dados : null) as Record<string, unknown> | null;
  const cidade = (d?.cidade ?? {}) as { id?: number | null; nome?: string };
  const uf = String(d?.uf || k.uf || "").toUpperCase();
  let cidade_id = Number.isSafeInteger(cidade.id) ? cidade.id as number : null;
  if (!cidade_id && k.cidade && /^[A-Z]{2}$/.test(uf)) {
    const rc = await api(`operadores/enderecos/referencias?tipo=cidade&q=${encodeURIComponent(String(k.cidade).slice(0, 70))}&uf=${uf}`, { token });
    const l = Array.isArray(rc.corpo?.dados) ? rc.corpo!.dados as Array<{ id: number | null; nome: string }> : [];
    cidade_id = l.find((x) => x.id && semAcentoMaiusc(x.nome) === semAcentoMaiusc(k.cidade))?.id ?? null;
  }
  const logradouro = curto(k.logradouro || d?.logradouro || end.logradouro, 90);
  if (!cidade_id || !/^[A-Z]{2}$/.test(uf) || !logradouro) return null;
  const bairroCep = (d?.bairro ?? {}) as { id?: number | null; nome?: string };
  if (Number.isSafeInteger(bairroCep.id)) return { campos: { cidade_id, bairro_id: bairroCep.id, uf, logradouro }, obs: "" };
  const procurar = async (q: string) => {
    if (q.trim().length < 2) return [] as Array<{ id: number; nome: string }>;
    const rb = await api(`operadores/enderecos/referencias?tipo=bairro&q=${encodeURIComponent(q.slice(0, 70))}`, { token });
    return (Array.isArray(rb.corpo?.dados) ? rb.corpo!.dados as Array<{ id: number | null; nome: string }> : []).filter((x) => Number.isSafeInteger(x.id)) as Array<{ id: number; nome: string }>;
  };
  const digitados = [k.bairro, bairroCep.nome, end.bairro && (end.bairro as Record<string, unknown>).nome].map((v) => String(v ?? "").trim()).filter((v) => v.length >= 2);
  let melhor: { id: number; nome: string; nota: number; alvo: string } | null = null;
  for (const bruto of [...new Set(digitados)]) {
    const alvo = nomeBairro(bruto);
    const principal = alvo.split(" ").find((t) => !PALAVRAS_GENERICAS.has(t) && t.length >= 3) ?? "";
    const vistos = new Map<number, string>();
    for (const q of [...new Set([alvo, semAcentoMaiusc(bruto), principal])]) for (const x of await procurar(q)) vistos.set(x.id, x.nome);
    for (const [id, nome] of vistos) {
      const nota = parecido(alvo, nomeBairro(nome));
      if (!melhor || nota > melhor.nota || (nota === melhor.nota && id < melhor.id)) melhor = { id, nome, nota, alvo: bruto };
    }
  }
  if (melhor && melhor.nota >= 0.8) {
    return { campos: { cidade_id, bairro_id: melhor.id, uf, logradouro }, obs: melhor.nota < 1 ? ` Bairro "${curto(melhor.alvo, 40)}" gravado como "${curto(melhor.nome, 40)}" (o mais parecido no G360): confira.` : "" };
  }
  const centro = (await procurar("CENTRO")).filter((x) => semAcentoMaiusc(x.nome) === "CENTRO").sort((a, b) => a.id - b.id)[0];
  if (!centro) return null;
  return { campos: { cidade_id, bairro_id: centro.id, uf, logradouro }, obs: ` Bairro provisório: Centro (o bairro "${curto(digitados[0] ?? "", 40)}" não existe no G360). Corrija na ficha do G360 antes de faturar.` };
}

async function processar(id: string, k: Record<string, unknown>, doc: string, origem: string, registrar: (r: string) => PromiseLike<unknown>, senha: string | null = null): Promise<Record<string, unknown>> {
  const analise = { resultado: "analise" };
  // Pré-cadastro em lote (decisão da Souza Ribeiro em 27/11/2026): cliente ativo do G360 que está na lista
  // cria a senha no próprio formulário e entra, sem e-mail e sem aprovação.
  if (senha) {
    const pre = await tentarPreCadastro(id, k, doc, senha, registrar);
    if (pre) return pre;
  }
  // Pedido de "Já sou cliente": é cliente antigo, a equipe libera.
  const jaCliente = String(k.origem ?? "").toLowerCase().includes("já é cliente") || String(k.origem ?? "").toLowerCase().includes("ja e cliente");
  // Cliente antigo com CNPJ (decisão de 02/12/2026): com senha, segue para a consulta do CNPJ e entra na hora.
  if (jaCliente && !(senha && doc.length === 14)) {
    await marcar(id, { auto_status: "ja_existe", auto_obs: "Pedido de quem já é cliente: a equipe confere e libera o acesso." }); await registrar("ja_cliente"); return analise;
  }
  const cpf = doc.length === 11;
  if (!cpf && doc.length !== 14) { await marcar(id, { auto_status: "revisar", auto_obs: "Documento com tamanho inesperado." }); await registrar("documento"); return analise; }
  const { count } = await admin.from("portal_cadastro_auto_log").select("id", { count: "exact", head: true }).eq("loja", LOJA).eq("acao", "cadastrar").not("resultado", "like", "pre_%").gte("em", new Date(Date.now() - 3600_000).toISOString());
  if ((count ?? 0) >= POR_HORA) { await marcar(id, { auto_status: "revisar", auto_obs: "Muitos cadastros nesta hora: este ficou para a equipe." }); await registrar("limite_hora"); return analise; }

  const s = await entrar();
  if (!s.token) { await marcar(id, { auto_status: "erro", auto_obs: `Usuário técnico não entrou no G360 (${s.motivo}${s.codigo ? ` ${s.codigo}` : ""}).` }); await registrar(`login_${s.motivo}`); return analise; }
  const token = s.token;
  try {
    // 1. CNPJ na Receita (e se já existe no G360). CPF não tem consulta prévia: quem barra a duplicidade é o POST da ficha.
    const c = cpf ? { status: 200, corpo: null as Record<string, unknown> | null, requestId: "", erro: null as Record<string, unknown> | null } : await api("operadores/cadastro/cnpj", { method: "POST", token, body: JSON.stringify({ cnpj: doc }) });
    const sug = (c.corpo?.dados ?? {}) as Record<string, unknown>;
    if (c.status !== 200 && c.status !== 201 && c.erro?.codigo === "CNPJ_INVALIDO") {
      // CNPJ que não existe (decisão da Souza Ribeiro em 02/12/2026): não vira pedido para aprovar.
      // Apaga o pedido que acabou de entrar e a tela pede para corrigir o número.
      await admin.from("portal_cadastros").delete().eq("id", id).eq("loja", LOJA).eq("status", "pendente").is("codigo_g360", null);
      await registrar("cnpj_invalido"); return { resultado: "documento_invalido" };
    }
    if (c.status !== 200 && c.status !== 201) {
      await marcar(id, { auto_status: "revisar", auto_obs: `Consulta do CNPJ recusada (${c.erro?.codigo ?? c.status}${c.requestId ? `, ${c.requestId}` : ""}).` }); await registrar("cnpj_erro"); return analise;
    }
    if (sug.ja_existe === true && senha && Number.isSafeInteger(Number(sug.cliente_id)) && Number(sug.cliente_id) > 0) {
      // Cliente antigo fora do lote (decisão da Souza Ribeiro em 02/12/2026): cria a senha e entra, como o lote.
      const codigo = Number(sug.cliente_id);
      const { data: ac } = await admin.from("portal_acessos").select("comprador_codigo").eq("loja", LOJA).eq("comprador_codigo", codigo).limit(1);
      if (ac?.length) {
        await marcar(id, { codigo_g360: codigo, auto_status: "ja_existe", auto_obs: `O cliente ${codigo} já entrou no portal antes. Ele pode usar "Esqueci minha senha".` });
        await registrar("pre_ant_ja_tem_senha"); return analise;
      }
      const { count: n } = await admin.from("portal_cadastro_auto_log").select("id", { count: "exact", head: true }).eq("loja", LOJA).eq("acao", "cadastrar").like("resultado", "pre_%").gte("em", new Date(Date.now() - 3600_000).toISOString());
      if ((n ?? 0) >= POR_HORA_PRE) {
        await marcar(id, { codigo_g360: codigo, auto_status: "revisar", auto_obs: "Cliente antigo: muitos acessos nesta hora; este ficou para a equipe." });
        await registrar("pre_ant_limite_hora"); return analise;
      }
      return await liberarESenha(id, k, doc, senha, registrar, token, codigo, false);
    }
    if (jaCliente && sug.ja_existe !== true) {
      await marcar(id, { auto_status: "ja_existe", auto_obs: "Pedido de quem já é cliente, mas o CNPJ não tem cadastro no G360 (ou está fora do recorte). A equipe confere." });
      await registrar("ja_cliente_sem_ficha"); return analise;
    }
    if (sug.ja_existe === true) {
      await marcar(id, { auto_status: "ja_existe", auto_obs: sug.cliente_id ? `Já existe no G360 (código ${sug.cliente_id}). Aguardando a equipe: confira a tabela de preço, vincule o pedido a esse cliente e gere o link pela ficha.` : "Já existe no G360, fora do recorte ou em mais de um cadastro. Confira no G360." });
      // Já é cliente: espera a equipe (nenhum link sai sozinho).
      await registrar("ja_existe"); return analise;
    }
    // Situação irregular na Receita passa (decisão da Souza Ribeiro em 03/12/2026): cria a ficha e só avisa a equipe.
    const avisoReceita = sug.situacao_irregular === true ? ` Atenção: situação na Receita ${curto(sug.situacao_receita, 60) || "irregular"}.` : "";
    // 2. Categoria e situação pelo nome
    const ref = async (tipo: string, nome: string) => {
      const r = await api(`operadores/referencias?tipo=${tipo}`, { token });
      const l = Array.isArray(r.corpo?.dados) ? r.corpo!.dados as Array<{ id: number | null; nome: string }> : [];
      const norm = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toUpperCase();
      return l.find((x) => norm(x.nome) === norm(nome))?.id ?? null;
    };
    // Sem a categoria PORTAL no G360, usa a reserva (EMPRESA) para o cliente novo não parar; fica anotado no painel.
    let categoria_id = await ref("categoria", CATEGORIA);
    let catObs = avisoReceita;
    if (!categoria_id && CATEGORIA_RESERVA && CATEGORIA_RESERVA !== CATEGORIA) {
      categoria_id = await ref("categoria", CATEGORIA_RESERVA);
      if (categoria_id) catObs += ` Categoria ${CATEGORIA} não existe no G360: usei ${CATEGORIA_RESERVA}.`;
    }
    const situacao_id = await ref("situacao", SITUACAO);
    if (!categoria_id || !situacao_id) {
      await marcar(id, { auto_status: "revisar", auto_obs: `Não achei no G360 ${!categoria_id ? `a categoria ${CATEGORIA}` : `a situação ${SITUACAO}`}.` }); await registrar("referencia"); return analise;
    }
    // 3. Ficha
    const end = (sug.endereco ?? {}) as Record<string, unknown>;
    const cep = so(k.cep) || so(end.cep);
    const fone = so(k.whats) || so(k.telefone) || so(sug.telefone1);
    const corpoFicha: Record<string, unknown> = {
      documento: doc,
      nome: curto(sug.nome || sug.razao_social || k.razao_social, 90),
      ie_rg: curto(String(k.inscricao_estadual || sug.ie_rg || "NAO CONTRIBUINTE").toUpperCase(), 26),
      email: curto(k.email, 200) || null,
      telefone1: fone ? curto(fone, 60) : null,
      contato: curto(k.responsavel, 50) || null,
      categoria_id, situacao_id, limite_credito_mensal: LIMITE,
      endereco: { cep, numero: curto(k.numero || end.numero, 10), complemento: curto(k.complemento || end.complemento, 60) || null, logradouro: curto(k.logradouro || end.logradouro, 90) || null },
    };
    const fantasia = curto(k.fantasia || sug.fantasia, 90); if (fantasia) corpoFicha.fantasia = fantasia;
    // Veio pelo link de um vendedor (?v=): a ficha nasce com ele, se o usuário técnico puder escolher o vendedor
    // (editaveis de GET operadores/cadastro/cliente e opção na lista de vendedores). Senão fica anotado para a equipe.
    const vendLink = Number(k.vendedor_codigo);
    if (Number.isSafeInteger(vendLink) && vendLink > 0) {
      const fr = await api("operadores/cadastro/cliente", { token });
      const ed = ((fr.corpo?.dados ?? {}) as Record<string, unknown>).editaveis;
      const editaveis = Array.isArray(ed) ? ed.map(String) : [];
      let pode = editaveis.includes("vendedor");
      if (pode) {
        const rv = await api("operadores/referencias?tipo=vendedor", { token });
        pode = Array.isArray(rv.corpo?.dados) && (rv.corpo!.dados as Array<{ id: number | null }>).some((o) => Number(o.id) === vendLink);
      }
      if (pode) corpoFicha.vendedor_id = vendLink;
      else catObs += ` Veio pelo link do vendedor ${k.vendedor || vendLink}: confira o vendedor na ficha do G360.`;
    }
    if (!fone || cep.length !== 8 || !(corpoFicha.endereco as Record<string, unknown>).numero || !corpoFicha.email) {
      await marcar(id, { auto_status: "revisar", auto_obs: "Faltou telefone, CEP, número ou e-mail para criar a ficha." }); await registrar("dados"); return analise;
    }
    const chave = `portal-${id.replace(/-/g, "")}`;
    const postarFicha = async (corpo: Record<string, unknown>, k2: string) => {
      const r = await fetch(base + "operadores/clientes", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "Idempotency-Key": k2 },
        body: JSON.stringify(corpo), redirect: "error", signal: AbortSignal.timeout(20_000),
      });
      return { f: r, fc: await r.json().catch(() => null) as Record<string, unknown> | null };
    };
    let { f, fc } = await postarFicha(corpoFicha, chave);
    // Bairro que o G360 não acha pelo CEP (CEP geral ou bairro escrito diferente), decisão de 03/12/2026:
    // tenta de novo com a cidade do CEP e o bairro do G360 igual ou mais parecido; sem nenhum, o Centro provisório.
    const camposErro = (fc?.erro as Record<string, unknown> | undefined)?.campos;
    if (f.status === 422 && camposErro && typeof camposErro === "object" && ("bairro_id" in camposErro || "cidade_id" in camposErro)) {
      const manual = await enderecoManual(token, cep, k, end);
      if (manual) {
        ({ f, fc } = await postarFicha({ ...corpoFicha, endereco: { ...(corpoFicha.endereco as Record<string, unknown>), ...manual.campos } }, `${chave}-b`));
        catObs += manual.obs;
      }
    }
    const ficha = (fc?.dados ?? null) as Record<string, unknown> | null;
    if ((f.status !== 201 && f.status !== 200) || !ficha || !Number.isSafeInteger(ficha.id)) {
      const er = (fc?.erro ?? {}) as Record<string, unknown>;
      const campos = er.campos && typeof er.campos === "object" ? Object.keys(er.campos as object).slice(0, 6).join(", ") : "";
      const repetido = /DOCUMENTO_(E_IE_)?REPETIDO/.test(String(er.codigo ?? ""));
      if (!repetido && f.status === 422 && er.campos && typeof er.campos === "object" && "documento" in (er.campos as object)) {
        // Documento (CPF) que o G360 recusa como inválido: não vira pedido para aprovar; a tela pede para corrigir.
        await admin.from("portal_cadastros").delete().eq("id", id).eq("loja", LOJA).eq("status", "pendente").is("codigo_g360", null);
        await registrar("documento_invalido"); return { resultado: "documento_invalido" };
      }
      await marcar(id, { auto_status: repetido ? "ja_existe" : "revisar", auto_obs: `${repetido ? "Documento já tem cadastro no G360: aguardando a equipe conferir a tabela, vincular e gerar o link" : "O G360 recusou a ficha"} (${er.codigo ?? f.status}${campos ? `: ${campos}` : ""}${fc?.request_id ? `, ${fc.request_id}` : ""}).` });
      await registrar(repetido ? "repetido" : `ficha_${er.codigo ?? f.status}`); return analise;
    }
    const codigo = ficha.id as number;
    // 4. Acesso ao portal
    const a = await api(`operadores/clientes/${codigo}/acesso`, { method: "PUT", token, body: JSON.stringify({ liberado: true, revisao: Number(ficha.revisao ?? 0) }) });
    if (a.status !== 200) {
      await marcar(id, { codigo_g360: codigo, auto_status: "revisar", auto_obs: `Ficha criada (código ${codigo}), mas o acesso não foi liberado (${a.erro?.codigo ?? a.status}). Libere pela ficha.` });
      await registrar("acesso"); return analise;
    }
    // CNPJ novo (decisão da Souza Ribeiro em 25/11/2026): aprovado na hora, já vê preço e compra.
    await marcar(id, { codigo_g360: codigo, em_analise: false, status: "aprovado", decidido_por: "Portal (cadastro automático)", auto_status: "criado", auto_obs: `Ficha ${codigo} criada pelo portal com acesso liberado.${cpf ? " CPF: confira RG e nome no G360." : ""}${catObs}` });
    // Indicado por executivo: o vínculo começa a contar (cliente novo), pela mesma regra do painel.
    try {
      const v = await fetch(`${SUPABASE_URL}/functions/v1/executivos-g360`, {
        method: "POST", headers: { "Content-Type": "application/json", Origin: origem },
        body: JSON.stringify({ acao: "vinculo_ativar", token, dados: { cadastro_id: id, cliente_codigo: codigo, novo: true } }), redirect: "error", signal: AbortSignal.timeout(15_000),
      });
      await v.body?.cancel();
    } catch { /* sem executivo ou função fora: a equipe confere no painel */ }
    // 5. Link de senha (mesmo caminho do "esqueci minha senha": vai para o e-mail da ficha).
    //    Espera uns segundos: logo depois de liberar, o G360 pode ainda não ter gravado o acesso.
    await new Promise((r) => setTimeout(r, 4000));
    if (senha) {
      // Ficha criada agora por esta chamada: grava a senha já digitada no cadastro (sem e-mail).
      let r: true | string;
      try { r = await gravarSenhaDaFichaNova(doc, senha); } catch (e) { r = `falha_${(e as Error)?.name ?? "erro"}`; }
      if (r === true) {
        await marcar(id, { auto_obs: `Ficha ${codigo} criada pelo portal com acesso liberado e senha criada no cadastro.${cpf ? " CPF: confira RG e nome no G360." : ""}${catObs}` });
        await registrar("criado_senha");
        return { resultado: "criado", senha: "gravada" };
      }
      await registrar(`senha_${r}${ultimoRetryAfter ? `_ra${ultimoRetryAfter}` : ""}`.slice(0, 60));
      // A tela continua com a senha e tenta de novo (concluir_senha) só em falha passageira ou depois da espera pedida.
      await marcar(id, { auto_status: "revisar", auto_obs: `Ficha ${codigo} criada com acesso liberado, mas ${SEM_SENHA} (${comEspera(r)}). ${DICA_SEM_SENHA}${cpf ? " CPF: confira RG e nome no G360." : ""}${catObs}` });
      if (!passageira(r) && !/MUITAS_TENTATIVAS/.test(r)) return { resultado: "analise" };
      return { resultado: "criado", senha: "pendente", ...(ultimoRetryAfter ? { espera_s: ultimoRetryAfter } : {}) };
    }
    const p = await pedirLink(doc, origem);
    if (p.status !== 202) await marcar(id, { auto_obs: `Ficha ${codigo} criada com acesso liberado, mas o link de senha não saiu (${p.status}). Gere pela ficha.${catObs}` });
    await registrar("criado");
    return { resultado: "criado", senha: senha ? "email" : "nao_enviada" };
  } finally { await sair(token); }
}
